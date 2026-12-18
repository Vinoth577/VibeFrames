export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface LayoutPlugin {
  id: string
  name: string
  minPhotos: number
  maxPhotos: number
  /** Cells in normalized 0..1 coordinates */
  cells: Rect[]
}

export interface DecoderPlugin {
  id: string
  label: string
  extensions: string[]
  canDecode(file: File): boolean
  decode(file: File): Promise<Blob>
}

export interface ExporterPlugin {
  id: string
  label: string
  mime: string
  ext: string
  encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob>
}

export interface PhotoItem {
  id: string
  name: string
  /** Original file type label shown in UI */
  sourceType: string
  url: string
  /** Decoded/local blob; kept for offline draft restore */
  blob: Blob
  /** Prepared working dimensions (<= 2560px long edge after Phase 2 import). */
  width: number
  height: number
  /** Display dimensions before downscaling, after orientation. */
  originalWidth: number
  originalHeight: number
  wasResized: boolean
  /** Pan/zoom within its cell: offset in -1..1, scale >= 1 */
  panX: number
  panY: number
  scale: number
}

export type AspectPreset = { id: string; label: string; w: number; h: number } | { id: string; label: string; w: 0; h: 0 }

export interface CollageSettings {
  aspectId: string
  gap: number
  padding: number
  radius: number
  bg: string
  exportFormat: 'image/jpeg' | 'image/png' | 'image/webp'
  quality: number
  exportSize: number
}
