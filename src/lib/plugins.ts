import { hasHeifIrot, readOrientation } from './imageImport'
import type { DecoderPlugin, ExporterPlugin, LayoutPlugin } from './types'

// Lazy-loaded so the ~3 MB WASM decoder is only fetched/parsed when a HEIC file is actually imported.
// The `csp` build of heic-to avoids unsafe-eval, which Tauri/Capacitor WebViews may block.
let heicModule: typeof import('heic-to/csp') | null = null
async function getHeic() {
  if (!heicModule) heicModule = await import('heic-to/csp')
  return heicModule
}

// --- Decoders (plugin point) -------------------------------------------------

const imageDecoder: DecoderPlugin = {
  id: 'native-image',
  label: 'Native image',
  extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'bmp'],
  canDecode(file) {
    const ext = extOf(file.name)
    return this.extensions.includes(ext) || file.type.startsWith('image/')
  },
  async decode(file) {
    return file
  },
}

const heicDecoder: DecoderPlugin = {
  id: 'heic-wasm',
  label: 'HEIC/HEIF (WASM)',
  extensions: ['heic', 'heif'],
  canDecode(file) {
    const ext = extOf(file.name)
    return this.extensions.includes(ext) || file.type === 'image/heic' || file.type === 'image/heif'
  },
  async decode(file) {
    const { heicTo, isHeic } = await getHeic()
    // Try fast check first; fall back to extension match.
    let heic = false
    try {
      heic = await isHeic(file)
    } catch {
      heic = this.extensions.includes(extOf(file.name))
    }
    if (!heic && !this.extensions.includes(extOf(file.name))) {
      throw new Error('Not a HEIC file')
    }
    const out = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 })
    return out
  },
}

export const DECODERS: DecoderPlugin[] = [heicDecoder, imageDecoder]

export function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.slice(i + 1).toLowerCase() : ''
}

export function isSupportedFile(file: File): boolean {
  return DECODERS.some((d) => d.canDecode(file))
}

export async function decodeFile(
  file: File,
): Promise<{ blob: Blob; sourceType: string; manualOrientation?: number }> {
  const ext = extOf(file.name)
  const decoder = DECODERS.find((d) => d.canDecode(file))
  if (!decoder) throw new Error(`Unsupported format: ${ext || file.type || 'unknown'}`)
  const blob = await decoder.decode(file)

  // HEIC: libheif applies `irot` during decode and treats EXIF Orientation as
  // informational, so only fall back to EXIF when no `irot` property exists
  // (early EXIF-only iPhone files). Native formats are oriented by the
  // browser's `from-image` decoding during normalization.
  let manualOrientation: number | undefined
  if (decoder.id === 'heic-wasm' && !(await hasHeifIrot(file))) {
    manualOrientation = await readOrientation(file)
  }

  return { blob, sourceType: ext ? ext.toUpperCase() : file.type || 'image', manualOrientation }
}

// --- Exporters ---------------------------------------------------------------

export const EXPORTERS: ExporterPlugin[] = [
  {
    id: 'jpg',
    label: 'JPG',
    mime: 'image/jpeg',
    ext: 'jpg',
    encode: (canvas, quality) => canvasToBlob(canvas, 'image/jpeg', quality),
  },
  {
    id: 'png',
    label: 'PNG',
    mime: 'image/png',
    ext: 'png',
    encode: (canvas) => canvasToBlob(canvas, 'image/png'),
  },
  {
    id: 'webp',
    label: 'WebP',
    mime: 'image/webp',
    ext: 'webp',
    encode: (canvas, quality) => canvasToBlob(canvas, 'image/webp', quality),
  },
]

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Export failed'))), type, quality)
  })
}

// --- Layouts -----------------------------------------------------------------

function grid(cols: number, rows: number): LayoutPlugin {
  const cells = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({ x: c / cols, y: r / rows, w: 1 / cols, h: 1 / rows })
    }
  }
  return { id: `grid-${cols}x${rows}`, name: `Grid ${cols}×${rows}`, minPhotos: cells.length, maxPhotos: cells.length, cells }
}

export const LAYOUTS: LayoutPlugin[] = [
  { id: '1', name: 'Single', minPhotos: 1, maxPhotos: 1, cells: [{ x: 0, y: 0, w: 1, h: 1 }] },
  { id: '2h', name: '2 Horizontal', minPhotos: 2, maxPhotos: 2, cells: [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] },
  { id: '2v', name: '2 Vertical', minPhotos: 2, maxPhotos: 2, cells: [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }] },
  { id: '3-big-left', name: '3 Feature Left', minPhotos: 3, maxPhotos: 3, cells: [{ x: 0, y: 0, w: 0.6, h: 1 }, { x: 0.6, y: 0, w: 0.4, h: 0.5 }, { x: 0.6, y: 0.5, w: 0.4, h: 0.5 }] },
  { id: '3-big-top', name: '3 Feature Top', minPhotos: 3, maxPhotos: 3, cells: [{ x: 0, y: 0, w: 1, h: 0.6 }, { x: 0, y: 0.6, w: 0.5, h: 0.4 }, { x: 0.5, y: 0.6, w: 0.5, h: 0.4 }] },
  grid(2, 2),
  { id: '5-mix', name: '5 Mix', minPhotos: 5, maxPhotos: 5, cells: [
    { x: 0, y: 0, w: 0.5, h: 0.66 }, { x: 0.5, y: 0, w: 0.5, h: 0.33 }, { x: 0.5, y: 0.33, w: 0.5, h: 0.33 },
    { x: 0, y: 0.66, w: 0.5, h: 0.34 }, { x: 0.5, y: 0.66, w: 0.5, h: 0.34 },
  ]},
  grid(3, 2),
  grid(2, 3),
  { id: '7-mix', name: '7 Mix', minPhotos: 7, maxPhotos: 7, cells: [
    { x: 0, y: 0, w: 1/3, h: 0.5 }, { x: 1/3, y: 0, w: 1/3, h: 0.5 }, { x: 2/3, y: 0, w: 1/3, h: 0.5 },
    { x: 0, y: 0.5, w: 0.25, h: 0.5 }, { x: 0.25, y: 0.5, w: 0.25, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.25, h: 0.5 }, { x: 0.75, y: 0.5, w: 0.25, h: 0.5 },
  ]},
  grid(4, 2),
  grid(3, 3),
  { id: '9-center', name: '9 Center Feature', minPhotos: 9, maxPhotos: 9, cells: [
    { x: 0, y: 0, w: 1/3, h: 0.3 }, { x: 1/3, y: 0, w: 1/3, h: 0.3 }, { x: 2/3, y: 0, w: 1/3, h: 0.3 },
    { x: 0, y: 0.3, w: 0.25, h: 0.45 }, { x: 0.25, y: 0.3, w: 0.5, h: 0.45 }, { x: 0.75, y: 0.3, w: 0.25, h: 0.45 },
    { x: 0, y: 0.75, w: 1/3, h: 0.25 }, { x: 1/3, y: 0.75, w: 1/3, h: 0.25 }, { x: 2/3, y: 0.75, w: 1/3, h: 0.25 },
  ]},
  { id: '9-feature-top', name: '9 Feature Top', minPhotos: 9, maxPhotos: 9, cells: [
    { x: 0, y: 0, w: 1, h: 0.35 },
    { x: 0, y: 0.35, w: 0.25, h: 0.325 }, { x: 0.25, y: 0.35, w: 0.25, h: 0.325 }, { x: 0.5, y: 0.35, w: 0.25, h: 0.325 }, { x: 0.75, y: 0.35, w: 0.25, h: 0.325 },
    { x: 0, y: 0.675, w: 0.25, h: 0.325 }, { x: 0.25, y: 0.675, w: 0.25, h: 0.325 }, { x: 0.5, y: 0.675, w: 0.25, h: 0.325 }, { x: 0.75, y: 0.675, w: 0.25, h: 0.325 },
  ]},
  { id: '9-columns', name: '9 Columns Mix', minPhotos: 9, maxPhotos: 9, cells: [
    { x: 0, y: 0, w: 1/3, h: 0.6 }, { x: 0, y: 0.6, w: 1/3, h: 0.4 },
    { x: 1/3, y: 0, w: 1/3, h: 0.4 }, { x: 1/3, y: 0.4, w: 1/3, h: 0.3 }, { x: 1/3, y: 0.7, w: 1/3, h: 0.3 },
    { x: 2/3, y: 0, w: 1/3, h: 0.25 }, { x: 2/3, y: 0.25, w: 1/3, h: 0.25 }, { x: 2/3, y: 0.5, w: 1/3, h: 0.25 }, { x: 2/3, y: 0.75, w: 1/3, h: 0.25 },
  ]},
  grid(5, 2),
  { id: '10-feature-left', name: '10 Feature Left', minPhotos: 10, maxPhotos: 10, cells: [
    { x: 0, y: 0, w: 0.4, h: 1 },
    { x: 0.4, y: 0, w: 0.2, h: 1/3 }, { x: 0.6, y: 0, w: 0.2, h: 1/3 }, { x: 0.8, y: 0, w: 0.2, h: 1/3 },
    { x: 0.4, y: 1/3, w: 0.2, h: 1/3 }, { x: 0.6, y: 1/3, w: 0.2, h: 1/3 }, { x: 0.8, y: 1/3, w: 0.2, h: 1/3 },
    { x: 0.4, y: 2/3, w: 0.2, h: 1/3 }, { x: 0.6, y: 2/3, w: 0.2, h: 1/3 }, { x: 0.8, y: 2/3, w: 0.2, h: 1/3 },
  ]},
  { id: '10-feature-top', name: '10 Feature Top', minPhotos: 10, maxPhotos: 10, cells: [
    { x: 0, y: 0, w: 1, h: 0.4 },
    { x: 0, y: 0.4, w: 1/3, h: 0.2 }, { x: 1/3, y: 0.4, w: 1/3, h: 0.2 }, { x: 2/3, y: 0.4, w: 1/3, h: 0.2 },
    { x: 0, y: 0.6, w: 1/3, h: 0.2 }, { x: 1/3, y: 0.6, w: 1/3, h: 0.2 }, { x: 2/3, y: 0.6, w: 1/3, h: 0.2 },
    { x: 0, y: 0.8, w: 1/3, h: 0.2 }, { x: 1/3, y: 0.8, w: 1/3, h: 0.2 }, { x: 2/3, y: 0.8, w: 1/3, h: 0.2 },
  ]},
  { id: '10-rows-4-6', name: '10 Rows 4+6', minPhotos: 10, maxPhotos: 10, cells: [
    { x: 0, y: 0, w: 0.25, h: 0.5 }, { x: 0.25, y: 0, w: 0.25, h: 0.5 }, { x: 0.5, y: 0, w: 0.25, h: 0.5 }, { x: 0.75, y: 0, w: 0.25, h: 0.5 },
    { x: 0, y: 0.5, w: 1/6, h: 0.5 }, { x: 1/6, y: 0.5, w: 1/6, h: 0.5 }, { x: 2/6, y: 0.5, w: 1/6, h: 0.5 },
    { x: 3/6, y: 0.5, w: 1/6, h: 0.5 }, { x: 4/6, y: 0.5, w: 1/6, h: 0.5 }, { x: 5/6, y: 0.5, w: 1/6, h: 0.5 },
  ]},
  grid(4, 3),
]

export function suggestLayout(count: number): LayoutPlugin {
  const exact = LAYOUTS.find((l) => l.minPhotos === count && l.maxPhotos === count && l.id.startsWith('grid'))
    || LAYOUTS.find((l) => l.minPhotos === count && l.maxPhotos === count)
  if (exact) return exact
  // pick the one whose capacity fits or is closest above
  const fit = LAYOUTS.filter((l) => l.maxPhotos >= count).sort((a, b) => a.maxPhotos - b.maxPhotos)[0]
  return fit || LAYOUTS[LAYOUTS.length - 1]
}

export function layoutsForCount(count: number): LayoutPlugin[] {
  return LAYOUTS.filter((l) => count >= l.minPhotos && count <= l.maxPhotos)
}
