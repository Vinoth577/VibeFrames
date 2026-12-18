import type { CollageSettings, LayoutPlugin, PhotoItem, Rect } from './types'

export const ASPECTS = [
  { id: '1:1', label: '1:1', w: 1, h: 1 },
  { id: '4:5', label: '4:5', w: 4, h: 5 },
  { id: '9:16', label: '9:16', w: 9, h: 16 },
  { id: '16:9', label: '16:9', w: 16, h: 9 },
  { id: '3:2', label: '3:2', w: 3, h: 2 },
  { id: '4:3', label: '4:3', w: 4, h: 3 },
] as const

export interface CellRect extends Rect {
  photoIndex: number
}

export function getAspect(settings: CollageSettings) {
  return ASPECTS.find((a) => a.id === settings.aspectId) ?? ASPECTS[0]
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image failed to load'))
    img.src = url
  })
}

const imageCache = new Map<string, Promise<HTMLImageElement>>()
function getImage(url: string) {
  let p = imageCache.get(url)
  if (!p) {
    p = loadImage(url)
    imageCache.set(url, p)
  }
  return p
}

export function clearImageCache() {
  imageCache.clear()
}

export function removeCachedImage(url: string) {
  imageCache.delete(url)
}

/** Hard ceiling for a single export canvas (~20 MP ≈ 80 MB of RGBA memory). */
export const MAX_EXPORT_PIXELS = 20_000_000

interface DeviceHints {
  deviceMemory?: number
  hardwareConcurrency?: number
}

/**
 * Clamp the requested export long edge on low-memory devices so a 4096px
 * export cannot OOM a phone WebView. Desktop-class devices keep the choice.
 */
export function effectiveExportSize(requested: number, hints: DeviceHints = {}) {
  const memory = hints.deviceMemory ?? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const cores = hints.hardwareConcurrency ?? navigator.hardwareConcurrency
  const lowMemory = (typeof memory === 'number' && memory <= 3) || (typeof cores === 'number' && cores <= 2)
  return lowMemory && requested > 2048 ? 2048 : requested
}

export function canvasDimensions(settings: CollageSettings, exportSize: number) {
  const aspect = getAspect(settings)
  const long = Math.max(64, Math.round(exportSize))
  const W = aspect.w >= aspect.h ? long : Math.round((long * aspect.w) / aspect.h)
  const H = aspect.h >= aspect.w ? long : Math.round((long * aspect.h) / aspect.w)
  return { width: W, height: H }
}

/** Resolve spacing values against the requested canvas size, keeping all cells positive. */
export function getGeometry(layout: LayoutPlugin, settings: CollageSettings, W: number, H: number) {
  const ref = 1080
  const factor = Math.max(W, H) / ref
  const pad = Math.min(settings.padding * factor, Math.max(0, Math.min(W, H) / 4))
  const innerX = pad
  const innerY = pad
  const innerW = Math.max(1, W - pad * 2)
  const innerH = Math.max(1, H - pad * 2)
  const minCellW = Math.min(...layout.cells.map((c) => c.w * innerW), innerW)
  const minCellH = Math.min(...layout.cells.map((c) => c.h * innerH), innerH)
  const gap = Math.max(0, Math.min(settings.gap * factor, minCellW * 0.9, minCellH * 0.9))
  const radius = Math.max(0, settings.radius * factor)

  const cells: CellRect[] = layout.cells.map((cell, photoIndex) => ({
    x: innerX + cell.x * innerW + gap / 2,
    y: innerY + cell.y * innerH + gap / 2,
    w: Math.max(1, cell.w * innerW - gap),
    h: Math.max(1, cell.h * innerH - gap),
    photoIndex,
  }))

  return { gap, pad, radius, cells }
}

export function hitTestCell(cells: CellRect[], x: number, y: number): number | null {
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i]
    if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return i
  }
  return null
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

/** Draw an image into a destination rect using "cover" fit plus pan/scale. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  panX: number,
  panY: number,
  scale: number,
) {
  const iw = img.naturalWidth
  const ih = img.naturalHeight
  const base = Math.max(dw / iw, dh / ih)
  const s = base * Math.max(1, scale)
  const sw = dw / s
  const sh = dh / s
  const maxSx = Math.max(0, (iw - sw) / 2)
  const maxSy = Math.max(0, (ih - sh) / 2)
  const sx = (iw - sw) / 2 - clamp(panX, -1, 1) * maxSx
  const sy = (ih - sh) / 2 - clamp(panY, -1, 1) * maxSy
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh)
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export async function renderCollage(
  canvas: HTMLCanvasElement,
  photos: PhotoItem[],
  layout: LayoutPlugin,
  settings: CollageSettings,
  exportSize?: number,
) {
  const { width: W, height: H } = canvasDimensions(settings, exportSize ?? settings.exportSize)
  const { radius, cells } = getGeometry(layout, settings, W, H)
  const visibleCells = cells.filter((c) => c.photoIndex < photos.length)

  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas not supported')

  ctx.fillStyle = settings.bg
  ctx.fillRect(0, 0, W, H)

  const images = await Promise.all(visibleCells.map((c) => getImage(photos[c.photoIndex].url)))

  visibleCells.forEach((cell, i) => {
    const photo = photos[cell.photoIndex]
    const img = images[i]
    if (!photo || !img) return

    ctx.save()
    drawRoundedRect(ctx, cell.x, cell.y, cell.w, cell.h, radius)
    ctx.clip()
    ctx.fillStyle = settings.bg
    ctx.fillRect(cell.x, cell.y, cell.w, cell.h)
    drawCover(ctx, img, cell.x, cell.y, cell.w, cell.h, photo.panX, photo.panY, photo.scale)
    ctx.restore()
  })

  return { width: W, height: H, cells: visibleCells }
}

/** Convert a pointer event position into canvas pixel coordinates. */
export function pointerToCanvas(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
  const rect = canvas.getBoundingClientRect()
  return {
    x: ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
    y: ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
  }
}
