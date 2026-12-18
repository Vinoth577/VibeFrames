/**
 * Import normalization: EXIF orientation baking + memory-safe working size.
 *
 * Why this exists (Phase 2):
 * - Phone photos are often 12–48 MP. Keeping every original at full resolution
 *   in object URLs, the canvas cache, and IndexedDB drafts exhausts RAM on
 *   low-end phones. Imported photos are therefore prepared once, at a working
 *   size of at most 2560px on the long edge — far above the 1080px preview and
 *   enough for the 2048px default export — and the prepared blob is what we
 *   cache, render, and persist.
 * - EXIF orientation must be *baked* into pixels, because subsequent canvas
 *   draws, exports, and restores must all agree. Native formats are decoded
 *   with `imageOrientation: 'from-image'` (Chromium/WebKit apply EXIF).
 * - HEIC is special: libheif already applies HEIF `irot` transforms while
 *   decoding, and its EXIF Orientation tag is informational only. Applying
 *   that EXIF tag again would double-rotate conformant files. We therefore
 *   only apply a manual rotation for HEIC when the file has *no* `irot`
 *   property (some early iPhone files carry EXIF orientation only).
 */

export const WORKING_MAX_EDGE = 2560
export const MAX_FILE_BYTES = 100 * 1024 * 1024
export const MAX_PHOTO_PIXELS = 80_000_000

export interface NormalizedImage {
  blob: Blob
  /** Prepared (working) dimensions — what the editor renders. */
  width: number
  height: number
  /** Display dimensions before downscaling (after orientation). */
  originalWidth: number
  originalHeight: number
  wasResized: boolean
  /** Manual orientation applied on top of decoding (HEIC EXIF fallback), 1 = none. */
  manualOrientation: number
}

// exifr transform table (deg/scale to apply to stored pixels to display them).
const ROTATIONS: Record<number, { deg: number; scaleX: number; scaleY: number; swapped: boolean }> = {
  1: { deg: 0, scaleX: 1, scaleY: 1, swapped: false },
  2: { deg: 0, scaleX: -1, scaleY: 1, swapped: false },
  3: { deg: 180, scaleX: 1, scaleY: 1, swapped: false },
  4: { deg: 180, scaleX: -1, scaleY: 1, swapped: false },
  5: { deg: 90, scaleX: 1, scaleY: -1, swapped: true },
  6: { deg: 90, scaleX: 1, scaleY: 1, swapped: true },
  7: { deg: 270, scaleX: 1, scaleY: -1, swapped: true },
  8: { deg: 270, scaleX: 1, scaleY: 1, swapped: true },
}

export function fitWithin(w: number, h: number, maxEdge: number) {
  const long = Math.max(w, h)
  if (long <= maxEdge || long === 0) return { width: w, height: h, scale: 1 }
  const scale = maxEdge / long
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  }
}

export async function readOrientation(source: Blob): Promise<number | undefined> {
  try {
    const { orientation } = await import('exifr')
    const value = await orientation(source)
    return typeof value === 'number' && value >= 1 && value <= 8 ? value : undefined
  } catch {
    return undefined
  }
}

interface ExifSize {
  width?: number
  height?: number
  orientation?: number
}

async function readExifSize(source: Blob): Promise<ExifSize> {
  try {
    const { parse } = await import('exifr')
    const tags = (await parse(source, {
      pick: ['Orientation', 'ImageWidth', 'ImageLength', 'PixelXDimension', 'PixelYDimension'],
      // Keep numeric tag values (e.g. Orientation: 6, not 'Rotate 90 CW').
      translateValues: false,
    })) as Record<string, unknown> | undefined
    if (!tags) return {}
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)
    return {
      width: num(tags.ImageWidth) ?? num(tags.PixelXDimension),
      height: num(tags.ImageLength) ?? num(tags.PixelYDimension),
      orientation: num(tags.Orientation),
    }
  } catch {
    return {}
  }
}

/**
 * Detect a HEIF `irot` property. Conformant files store orientation there and
 * libheif has already applied it to the decoded pixels, so the informational
 * EXIF Orientation tag must NOT be applied again. The box is exactly 9 bytes:
 * uint32 size (9) + "irot" + 1 payload byte.
 */
export async function hasHeifIrot(file: Blob): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    for (let i = 4; i + 8 < bytes.length; i++) {
      if (bytes[i] === 0x69 && bytes[i + 1] === 0x72 && bytes[i + 2] === 0x6f && bytes[i + 3] === 0x74) {
        const size = (bytes[i - 4] << 24) | (bytes[i - 3] << 16) | (bytes[i - 2] << 8) | bytes[i - 1]
        if (size === 9) return true
      }
    }
    return false
  } catch {
    return false
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image preparation failed'))), type, quality)
  })
}

async function decodeBitmap(blob: Blob, resizeTo?: { width: number; height: number }): Promise<ImageBitmap> {
  const attempts: ImageBitmapOptions[] = []
  if (resizeTo) {
    attempts.push({
      imageOrientation: 'from-image',
      resizeWidth: resizeTo.width,
      resizeHeight: resizeTo.height,
      resizeQuality: 'high',
    })
  }
  attempts.push({ imageOrientation: 'from-image' })
  attempts.push({})

  let lastError: unknown
  for (const options of attempts) {
    try {
      return await createImageBitmap(blob, options)
    } catch (e) {
      lastError = e
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not decode this image')
}

function sourceHasAlpha(source: CanvasImageSource, sw: number, sh: number): boolean {
  try {
    const thumb = document.createElement('canvas')
    const size = 24
    thumb.width = size
    thumb.height = size
    const ctx = thumb.getContext('2d', { willReadFrequently: true })
    if (!ctx) return false
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, size, size)
    const data = ctx.getImageData(0, 0, size, size).data
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true
    }
    return false
  } catch {
    return false
  }
}

function pickOutputType(blob: Blob, source: CanvasImageSource, sw: number, sh: number): { type: string; quality?: number } {
  if (blob.type === 'image/png') return { type: 'image/png' }
  if (blob.type === 'image/webp') return { type: 'image/webp', quality: 0.92 }
  // JPEG and HEIC-decoded JPEG never carry alpha. Anything else (GIF/BMP/AVIF)
  // is kept lossless if it has transparency, otherwise stored as JPEG.
  if (blob.type !== 'image/jpeg' && blob.type !== 'image/jpg' && sourceHasAlpha(source, sw, sh)) {
    return { type: 'image/png' }
  }
  return { type: 'image/jpeg', quality: 0.92 }
}

/**
 * Draw `source` onto an output canvas applying an EXIF-style transform and
 * downscale. `manualOrientation` is 1 for everything except the HEIC
 * EXIF-only fallback.
 */
function drawNormalized(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  manualOrientation: number,
) {
  const rotation = ROTATIONS[manualOrientation] ?? ROTATIONS[1]
  const displayW = rotation.swapped ? sh : sw
  const displayH = rotation.swapped ? sw : sh
  const fit = fitWithin(displayW, displayH, WORKING_MAX_EDGE)

  const canvas = document.createElement('canvas')
  canvas.width = fit.width
  canvas.height = fit.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas not supported')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  if (manualOrientation === 1) {
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, fit.width, fit.height)
  } else {
    const dw = sw * fit.scale
    const dh = sh * fit.scale
    ctx.translate(fit.width / 2, fit.height / 2)
    ctx.rotate((rotation.deg * Math.PI) / 180)
    ctx.scale(rotation.scaleX, rotation.scaleY)
    ctx.drawImage(source, 0, 0, sw, sh, -dw / 2, -dh / 2, dw, dh)
  }
  return { canvas, width: fit.width, height: fit.height }
}

export async function normalizeDecodedImage(
  blob: Blob,
  options: { manualOrientation?: number } = {},
): Promise<NormalizedImage> {
  const manualOrientation = options.manualOrientation && options.manualOrientation >= 1 && options.manualOrientation <= 8
    ? options.manualOrientation
    : 1

  // Fast path for huge native photos: ask the browser for a scaled decode so
  // the full-resolution bitmap may never be materialized. Correctness does
  // not depend on this — the result is re-checked and downscaled below.
  let bitmap: ImageBitmap | null = null
  if (manualOrientation === 1) {
    const exif = await readExifSize(blob)
    const rotation = ROTATIONS[exif.orientation ?? 1] ?? ROTATIONS[1]
    const rawW = exif.width
    const rawH = exif.height
    if (rawW && rawH) {
      const displayW = rotation.swapped ? rawH : rawW
      const displayH = rotation.swapped ? rawW : rawH
      if (displayW * displayH > MAX_PHOTO_PIXELS) {
        throw new Error(`Photo is too large (${displayW}×${displayH}). Please use a smaller copy.`)
      }
      if (Math.max(displayW, displayH) > WORKING_MAX_EDGE) {
        const target = fitWithin(displayW, displayH, WORKING_MAX_EDGE)
        try {
          bitmap = await decodeBitmap(blob, target)
        } catch {
          bitmap = null
        }
      }
    }
  }

  bitmap ??= await decodeBitmap(blob)
  try {
    const sw = bitmap.width
    const sh = bitmap.height
    const rotation = ROTATIONS[manualOrientation] ?? ROTATIONS[1]
    const displayW = rotation.swapped ? sh : sw
    const displayH = rotation.swapped ? sw : sh

    if (displayW * displayH > MAX_PHOTO_PIXELS) {
      throw new Error(`Photo is too large (${displayW}×${displayH}). Please use a smaller copy.`)
    }

    const needsReencode = manualOrientation !== 1 || Math.max(displayW, displayH) > WORKING_MAX_EDGE
    if (!needsReencode) {
      return {
        blob,
        width: sw,
        height: sh,
        originalWidth: displayW,
        originalHeight: displayH,
        wasResized: false,
        manualOrientation,
      }
    }

    const { canvas, width, height } = drawNormalized(bitmap, sw, sh, manualOrientation)
    const output = pickOutputType(blob, bitmap, sw, sh)
    const prepared = await canvasToBlob(canvas, output.type, output.quality)
    return {
      // Some browsers silently fall back to PNG for WebP; whatever type the
      // blob reports is what the editor/draft will use from here on.
      blob: prepared,
      width,
      height,
      originalWidth: displayW,
      originalHeight: displayH,
      wasResized: true,
      manualOrientation,
    }
  } finally {
    bitmap.close()
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
