import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ImagePlus,
  LayoutGrid,
  Loader2,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  ASPECTS,
  MAX_EXPORT_PIXELS,
  canvasDimensions,
  clamp,
  effectiveExportSize,
  hitTestCell,
  pointerToCanvas,
  renderCollage,
  type CellRect,
} from './lib/canvas'
import { formatBytes } from './lib/imageImport'
import { EXPORTERS, layoutsForCount, suggestLayout } from './lib/plugins'
import { MAX_PHOTOS, useCollageStore } from './store/useCollageStore'
import type { PhotoItem } from './lib/types'

type Gesture =
  | {
      mode: 'pan'
      photoId: string
      photoIndex: number
      startX: number
      startY: number
      startPanX: number
      startPanY: number
    }
  | {
      mode: 'pinch'
      photoId: string
      photoIndex: number
      startDist: number
      startScale: number
      startMidX: number
      startMidY: number
      startPanX: number
      startPanY: number
    }

type MobileTab = 'photos' | 'edit' | 'controls'

function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string') {
        reject(new Error('Could not read exported image'))
        return
      }
      resolve(result.split(',')[1] ?? '')
    }
    reader.onerror = () => reject(new Error('Could not read exported image'))
    reader.readAsDataURL(blob)
  })
}

type SaveOutcome =
  | { mode: 'downloaded' }
  | { mode: 'gallery'; location: string }
  | { mode: 'shared' }

/**
 * Save the finished collage.
 *
 * - Web/Tauri: blob `<a download>` works normally.
 * - Android: a browser download does nothing inside the Capacitor WebView (and
 *   the share sheet is missing a "save" target on some phones), so the image
 *   is written straight into the gallery (Pictures/VibeFrames) through our
 *   native SaveImage plugin. The share sheet stays as a fallback only.
 */
async function saveCollageBlob(blob: Blob, name: string): Promise<SaveOutcome> {
  const { Capacitor } = await import('@capacitor/core')
  if (!Capacitor.isNativePlatform()) {
    downloadBlob(blob, name)
    return { mode: 'downloaded' }
  }
  const data = await blobToBase64(blob)

  if (Capacitor.getPlatform() === 'android') {
    try {
      const { SaveImage } = await import('./lib/nativeSave')
      const saved = await SaveImage.saveImage({
        filename: name,
        data,
        mimeType: blob.type || 'image/jpeg',
      })
      return { mode: 'gallery', location: saved.path }
    } catch (err) {
      // Fall through to the share sheet so the user still has a way to save.
      console.warn('Gallery save failed; falling back to share sheet', err)
    }
  }

  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ])
  const written = await Filesystem.writeFile({
    path: name,
    data,
    directory: Directory.Cache,
  })
  await Share.share({
    title: 'VibeFrames collage',
    text: 'My collage made with VibeFrames',
    url: written.uri,
    dialogTitle: 'Save or share your collage',
  })
  return { mode: 'shared' }
}

function panFromDrag(photo: PhotoItem, cell: CellRect, dx: number, dy: number, startPanX: number, startPanY: number) {
  const base = Math.max(cell.w / photo.width, cell.h / photo.height)
  const s = base * Math.max(1, photo.scale)
  const maxSx = Math.max(0, (photo.width - cell.w / s) / 2)
  const maxSy = Math.max(0, (photo.height - cell.h / s) / 2)
  return {
    panX: maxSx > 0 ? clamp(startPanX - dx / s / maxSx, -1, 1) : 0,
    panY: maxSy > 0 ? clamp(startPanY - dy / s / maxSy, -1, 1) : 0,
  }
}

export default function App() {
  const {
    photos,
    layout,
    settings,
    selectedId,
    busy,
    hydrated,
    status,
    error,
    init,
    addFiles,
    removePhoto,
    clearAll,
    select,
    setLayout,
    setSettings,
    resetStyle,
    movePhoto,
    moveSelected,
    updatePhoto,
    resetPhoto,
    notice,
    clearError,
  } = useCollageStore()

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const cellsRef = useRef<CellRect[]>([])
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const gestureRef = useRef<Gesture | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const [rendering, setRendering] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [previewSize, setPreviewSize] = useState({ w: 0, h: 0 })
  const [mobileTab, setMobileTab] = useState<MobileTab>('edit')

  const availableLayouts = useMemo(() => {
    const count = Math.max(1, photos.length)
    const list = layoutsForCount(count)
    return list.length ? list : [suggestLayout(count)]
  }, [photos.length])

  const selected = photos.find((p) => p.id === selectedId) ?? null
  const selectedIndex = photos.findIndex((p) => p.id === selectedId)
  const exportSize = effectiveExportSize(settings.exportSize)
  const exportClamped = exportSize !== settings.exportSize

  useEffect(() => {
    void init()
  }, [init])

  // Keep the active layout valid when the photo count changes.
  useEffect(() => {
    if (photos.length === 0) return
    const ok = photos.length >= layout.minPhotos && photos.length <= layout.maxPhotos
    if (!ok) setLayout(suggestLayout(photos.length))
  }, [photos.length, layout, setLayout])

  // Live preview render.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    setRendering(true)
    renderCollage(canvas, photos, layout, settings, 1080)
      .then((result) => {
        if (cancelled) return
        cellsRef.current = result.cells
        setPreviewSize({ w: result.width, h: result.height })
      })
      .catch((e) => {
        if (!cancelled) console.error(e)
      })
      .finally(() => {
        if (!cancelled) setRendering(false)
      })
    return () => {
      cancelled = true
    }
  }, [photos, layout, settings])

  // Wheel zoom uses a non-passive listener so it can block page scroll over the canvas.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent) => {
      if (cellsRef.current.length === 0) return
      e.preventDefault()
      const p = pointerToCanvas(canvas, e.clientX, e.clientY)
      const index = hitTestCell(cellsRef.current, p.x, p.y)
      if (index === null) return
      const photo = photos[index]
      if (!photo) return
      select(photo.id)
      const factor = Math.exp(-e.deltaY * 0.0015)
      updatePhoto(photo.id, { scale: clamp(photo.scale * factor, 1, 4) })
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [photos, select, updatePhoto])

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    await addFiles(files)
    if (fileRef.current) fileRef.current.value = ''
  }

  function onDropFiles(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    void onFiles(e.dataTransfer.files)
  }

  function onReorderDrop(e: React.DragEvent, to: number) {
    e.preventDefault()
    const from = Number(e.dataTransfer.getData('text/plain'))
    if (Number.isFinite(from)) movePhoto(from, to)
    setDragIndex(null)
    setDropIndex(null)
  }

  function onCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas || cellsRef.current.length === 0) return
    e.preventDefault()
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic pointer events (and some WebViews) do not support capture; drag still works.
    }
    const p = pointerToCanvas(canvas, e.clientX, e.clientY)
    pointersRef.current.set(e.pointerId, p)

    if (pointersRef.current.size === 1) {
      const index = hitTestCell(cellsRef.current, p.x, p.y)
      if (index === null) return
      const photo = photos[index]
      if (!photo) return
      select(photo.id)
      gestureRef.current = {
        mode: 'pan',
        photoId: photo.id,
        photoIndex: index,
        startX: p.x,
        startY: p.y,
        startPanX: photo.panX,
        startPanY: photo.panY,
      }
      return
    }

    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()]
      const active = gestureRef.current
      const photo = active ? photos.find((p2) => p2.id === active.photoId) : null
      if (!photo) return
      gestureRef.current = {
        mode: 'pinch',
        photoId: photo.id,
        photoIndex: active?.photoIndex ?? 0,
        startDist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
        startScale: photo.scale,
        startMidX: (a.x + b.x) / 2,
        startMidY: (a.y + b.y) / 2,
        startPanX: photo.panX,
        startPanY: photo.panY,
      }
    }
  }

  function onCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas || !pointersRef.current.has(e.pointerId)) return
    e.preventDefault()
    const p = pointerToCanvas(canvas, e.clientX, e.clientY)
    pointersRef.current.set(e.pointerId, p)
    const gesture = gestureRef.current
    if (!gesture) return

    const photo = photos.find((item) => item.id === gesture.photoId)
    const cell = cellsRef.current.find((c) => c.photoIndex === gesture.photoIndex)
    if (!photo || !cell) return

    if (gesture.mode === 'pinch' && pointersRef.current.size >= 2) {
      const [a, b] = [...pointersRef.current.values()]
      const dist = Math.hypot(b.x - a.x, b.y - a.y)
      const midX = (a.x + b.x) / 2
      const midY = (a.y + b.y) / 2
      const scale = clamp((gesture.startScale * dist) / gesture.startDist, 1, 4)
      const moved = panFromDrag(
        { ...photo, scale },
        cell,
        midX - gesture.startMidX,
        midY - gesture.startMidY,
        gesture.startPanX,
        gesture.startPanY,
      )
      updatePhoto(photo.id, { scale, ...moved })
      return
    }

    if (gesture.mode === 'pan' && pointersRef.current.size === 1) {
      const moved = panFromDrag(
        photo,
        cell,
        p.x - gesture.startX,
        p.y - gesture.startY,
        gesture.startPanX,
        gesture.startPanY,
      )
      updatePhoto(photo.id, moved)
    }
  }

  function onCanvasPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    try {
      if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    } catch {
      // Capture is best-effort.
    }
    pointersRef.current.delete(e.pointerId)
    if (pointersRef.current.size < 2 && gestureRef.current?.mode === 'pinch') gestureRef.current = null
    if (pointersRef.current.size === 0) gestureRef.current = null
  }

  function onCanvasDoubleClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas || cellsRef.current.length === 0) return
    const p = pointerToCanvas(canvas, e.clientX, e.clientY)
    const index = hitTestCell(cellsRef.current, p.x, p.y)
    if (index === null) return
    const photo = photos[index]
    if (!photo) return
    select(photo.id)
    resetPhoto(photo.id)
  }

  function zoomSelected(delta: number) {
    if (!selected) return
    updatePhoto(selected.id, { scale: clamp(selected.scale + delta, 1, 4) })
  }

  async function handleExport() {
    if (photos.length === 0 || exporting) return
    const exporter = EXPORTERS.find((x) => x.mime === settings.exportFormat) ?? EXPORTERS[0]
    const dims = canvasDimensions(settings, exportSize)
    if (dims.width * dims.height > MAX_EXPORT_PIXELS) {
      notice(`Export is too large (${dims.width}×${dims.height}). Choose a smaller export size.`, true)
      return
    }
    setExporting(true)
    try {
      // Render offscreen so the live preview never flickers or loses its size.
      const canvas = document.createElement('canvas')
      await renderCollage(canvas, photos, layout, settings, exportSize)
      const blob = await exporter.encode(canvas, settings.quality)
      const name = `vibeframes-collage-${exportSize}px.${exporter.ext}`
      const outcome = await saveCollageBlob(blob, name)
      canvas.width = 0
      canvas.height = 0
      const size = `${formatBytes(blob.size)}, ${dims.width}×${dims.height}`
      notice(
        outcome.mode === 'gallery'
          ? `Saved ${name} (${size}) to your Gallery → ${outcome.location}.`
          : outcome.mode === 'shared'
            ? `Collage ready (${size}) — in the share sheet choose Photos or Files to save ${name} on your phone.`
            : `Exported ${name} (${size})${exportClamped ? ' — reduced from your selected size for this device’s memory' : ''}.`,
      )
    } catch (e) {
      console.error(e)
      const msg = e instanceof Error ? e.message : String(e)
      if (/cancel/i.test(msg)) {
        notice('Sharing cancelled — the collage was not saved.')
      } else {
        notice(`Export failed: ${msg}. Try a smaller export size.`, true)
      }
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#0f1115] text-[#eef2f7]">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0f1115]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300">
              <LayoutGrid size={20} />
            </div>
            <div>
              <div className="text-lg font-semibold leading-tight">VibeFrames</div>
              <div className="hidden text-xs text-white/50 sm:block">Offline photo collage maker</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*,.heic,.heif,.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp"
              multiple
              className="hidden"
              onChange={(e) => void onFiles(e.target.files)}
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-violet-600 px-3 py-2.5 text-sm font-medium text-white hover:bg-violet-500 active:bg-violet-700 sm:px-4"
            >
              <ImagePlus size={18} /> <span className="hidden sm:inline">Add photos</span>
            </button>
            <button
              onClick={() => void handleExport()}
              disabled={photos.length === 0 || exporting}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-3 py-2.5 text-sm font-medium text-white hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4"
            >
              {exporting ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
              <span className="hidden sm:inline">Export</span>
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div className="mx-auto mt-3 flex max-w-[1600px] items-start justify-between gap-3 px-4">
          <div className="w-full rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 whitespace-pre-wrap">
            {error}
          </div>
          <button onClick={clearError} className="mt-2 text-white/50 hover:text-white" aria-label="Dismiss error">
            <X size={18} />
          </button>
        </div>
      )}

      <main className="mx-auto grid max-w-[1600px] gap-4 px-4 py-4 pb-24 lg:grid-cols-[300px_minmax(0,1fr)_320px] lg:pb-4">
        {/* Photos */}
        <section className={`rounded-2xl border border-white/10 bg-white/[0.03] p-4 ${mobileTab === 'photos' ? 'block' : 'hidden'} lg:block`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white/90">Photos ({photos.length}/{MAX_PHOTOS})</h2>
            {photos.length > 0 && (
              <button onClick={clearAll} className="inline-flex min-h-9 items-center gap-1 text-xs text-white/50 hover:text-red-300">
                <Trash2 size={13} /> Clear
              </button>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDropFiles}
            onClick={() => fileRef.current?.click()}
            className={`mb-3 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition ${
              dragOver ? 'border-violet-400 bg-violet-500/10' : 'border-white/15 bg-white/[0.02] hover:border-white/30'
            }`}
          >
            <ImagePlus className="mb-2 text-white/50" size={26} />
            <div className="text-sm text-white/80">Drag & drop photos here</div>
            <div className="mt-1 text-xs text-white/40">or tap to browse · HEIC supported</div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {photos.map((p, i) => (
              <button
                key={p.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', String(i))
                  setDragIndex(i)
                }}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDropIndex(i)
                }}
                onDrop={(e) => onReorderDrop(e, i)}
                onDragEnd={() => {
                  setDragIndex(null)
                  setDropIndex(null)
                }}
                onClick={() => select(p.id)}
                className={`group relative aspect-square min-h-16 overflow-hidden rounded-lg border ${
                  selectedId === p.id ? 'border-violet-400 ring-2 ring-violet-400/30' : 'border-white/10'
                } ${dragIndex === i ? 'opacity-40' : ''} ${dropIndex === i && dragIndex !== i ? 'ring-2 ring-white/40' : ''}`}
                title={`${p.name} (${p.sourceType}) — drag to reorder`}
              >
                <img src={p.url} alt={p.name} className="h-full w-full object-cover" draggable={false} />
                <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white/90">{i + 1}</span>
                <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[9px] uppercase text-white/80">
                  {p.sourceType}
                </span>
                <span
                  role="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation()
                    removePhoto(p.id)
                  }}
                  className="absolute right-1 top-1 rounded bg-black/70 p-1 text-white/90 hover:bg-red-600 lg:hidden lg:group-hover:block"
                >
                  <Trash2 size={12} />
                </span>
              </button>
            ))}
          </div>

          {photos.length === 0 && (
            <p className="mt-4 text-center text-xs text-white/35">
              Add 2–12 photos. Your photos stay on this device (offline).
            </p>
          )}
          {photos.length > 1 && (
            <p className="mt-3 text-center text-[11px] text-white/35">Drag thumbnails to reorder, or use the arrows on the photo panel.</p>
          )}
        </section>

        {/* Canvas */}
        <section className={`min-w-0 flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-4 ${mobileTab === 'edit' ? 'flex' : 'hidden'} lg:flex`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white/90">Preview</h2>
            <div className="flex items-center gap-2 text-xs text-white/40">
              <button onClick={() => zoomSelected(-0.2)} className="rounded-lg border border-white/10 p-2 text-white/70 hover:bg-white/5" aria-label="Zoom out">
                <ZoomOut size={14} />
              </button>
              <button onClick={() => zoomSelected(0.2)} className="rounded-lg border border-white/10 p-2 text-white/70 hover:bg-white/5" aria-label="Zoom in">
                <ZoomIn size={14} />
              </button>
              <button
                onClick={() => selected && resetPhoto(selected.id)}
                disabled={!selected}
                className="rounded-lg border border-white/10 p-2 text-white/70 hover:bg-white/5 disabled:opacity-40"
                aria-label="Reset selected crop"
              >
                <RotateCcw size={14} />
              </button>
              <span className="hidden sm:inline">
                {previewSize.w > 0 ? `${previewSize.w}×${previewSize.h} preview · ${exportSize}px export` : '—'}
              </span>
              {(busy || rendering || (hydrated === false && !error)) && (
                <span className="inline-flex items-center gap-1 text-violet-300">
                  <Loader2 size={12} className="animate-spin" /> working
                </span>
              )}
            </div>
          </div>
          <div className="flex min-h-[320px] flex-1 items-center justify-center overflow-auto rounded-xl bg-[#0a0b0e] p-3 sm:p-4">
            <canvas
              ref={canvasRef}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              onPointerCancel={onCanvasPointerUp}
              onDoubleClick={onCanvasDoubleClick}
              className="max-h-[68vh] w-auto max-w-full touch-none rounded-sm shadow-2xl"
              style={{ background: settings.bg }}
              aria-label="Collage canvas. Drag to pan, pinch or scroll to zoom, double-click to reset a photo."
            />
          </div>
          <p className="mt-3 text-xs text-white/40">{status}</p>
          <p className="mt-1 text-[11px] text-white/30">Tip: drag inside a photo to reposition it · pinch/scroll to zoom · double-click to reset.</p>
        </section>

        {/* Controls */}
        <section className={`space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 ${mobileTab === 'controls' ? 'block' : 'hidden'} lg:block`}>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white/90">Layout</h2>
              <button onClick={resetStyle} className="text-xs text-white/45 hover:text-violet-300">Reset style</button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {availableLayouts.map((l) => (
                <button
                  key={l.id}
                  onClick={() => setLayout(l)}
                  aria-pressed={layout.id === l.id}
                  className={`min-h-11 rounded-lg border p-1.5 text-xs ${
                    layout.id === l.id
                      ? 'border-violet-400 bg-violet-500/15 text-violet-200'
                      : 'border-white/10 text-white/70 hover:border-white/25 hover:bg-white/[0.03]'
                  }`}
                >
                  <span className="relative block aspect-[4/3] w-full overflow-hidden rounded-[4px] bg-black/30" aria-hidden="true">
                    {l.cells.map((cell, i) => (
                      <span
                        key={i}
                        className="absolute border border-[#14161a] bg-violet-400/80"
                        style={{
                          left: `${cell.x * 100}%`,
                          top: `${cell.y * 100}%`,
                          width: `${cell.w * 100}%`,
                          height: `${cell.h * 100}%`,
                        }}
                      />
                    ))}
                  </span>
                  <span className="mt-1 block leading-tight">{l.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-sm font-semibold text-white/90">Aspect ratio</h2>
            <div className="flex flex-wrap gap-2">
              {ASPECTS.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setSettings({ aspectId: a.id })}
                  className={`min-h-10 rounded-lg border px-3 py-1.5 text-xs ${
                    settings.aspectId === a.id
                      ? 'border-violet-400 bg-violet-500/15 text-violet-200'
                      : 'border-white/10 text-white/70 hover:border-white/25'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white/90">Style</h2>
            <LabelRow label={`Spacing ${settings.gap}px`}>
              <input type="range" min={0} max={60} value={settings.gap} onChange={(e) => setSettings({ gap: Number(e.target.value) })} className="w-full accent-violet-500" />
            </LabelRow>
            <LabelRow label={`Padding ${settings.padding}px`}>
              <input type="range" min={0} max={80} value={settings.padding} onChange={(e) => setSettings({ padding: Number(e.target.value) })} className="w-full accent-violet-500" />
            </LabelRow>
            <LabelRow label={`Corner ${settings.radius}px`}>
              <input type="range" min={0} max={80} value={settings.radius} onChange={(e) => setSettings({ radius: Number(e.target.value) })} className="w-full accent-violet-500" />
            </LabelRow>
            <LabelRow label="Background">
              <div className="flex items-center gap-2">
                <input type="color" value={settings.bg} onChange={(e) => setSettings({ bg: e.target.value })} className="h-10 w-14 rounded border border-white/10 bg-transparent p-0" />
                <span className="text-xs text-white/50">{settings.bg}</span>
              </div>
            </LabelRow>
          </div>

          {selected && (
            <div className="space-y-3 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white/90">Photo {selectedIndex + 1}</h2>
                <div className="flex gap-1">
                  <button
                    onClick={() => moveSelected(-1)}
                    disabled={selectedIndex <= 0}
                    className="rounded-lg border border-white/10 p-2 text-white/70 hover:bg-white/5 disabled:opacity-30"
                    aria-label="Move photo earlier"
                  >
                    <ArrowLeft size={14} />
                  </button>
                  <button
                    onClick={() => moveSelected(1)}
                    disabled={selectedIndex < 0 || selectedIndex >= photos.length - 1}
                    className="rounded-lg border border-white/10 p-2 text-white/70 hover:bg-white/5 disabled:opacity-30"
                    aria-label="Move photo later"
                  >
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
              <div className="text-xs text-white/50 break-all">
                {selected.name} · {selected.sourceType} · {selected.width}×{selected.height} working
                {selected.wasResized && ` · ${selected.originalWidth}×${selected.originalHeight} original`}
                {' · '}{formatBytes(selected.blob.size)}
              </div>
              <LabelRow label={`Zoom ${selected.scale.toFixed(2)}x`}>
                <input type="range" min={1} max={4} step={0.01} value={selected.scale} onChange={(e) => updatePhoto(selected.id, { scale: Number(e.target.value) })} className="w-full accent-violet-500" />
              </LabelRow>
              <LabelRow label={`Pan X ${selected.panX.toFixed(2)}`}>
                <input type="range" min={-1} max={1} step={0.01} value={selected.panX} onChange={(e) => updatePhoto(selected.id, { panX: Number(e.target.value) })} className="w-full accent-violet-500" />
              </LabelRow>
              <LabelRow label={`Pan Y ${selected.panY.toFixed(2)}`}>
                <input type="range" min={-1} max={1} step={0.01} value={selected.panY} onChange={(e) => updatePhoto(selected.id, { panY: Number(e.target.value) })} className="w-full accent-violet-500" />
              </LabelRow>
              <button
                onClick={() => resetPhoto(selected.id)}
                className="min-h-10 inline-flex items-center gap-1 text-xs text-violet-300 hover:text-violet-200"
              >
                <RotateCcw size={13} /> Reset crop
              </button>
            </div>
          )}

          <div className="space-y-3 border-t border-white/10 pt-4">
            <h2 className="text-sm font-semibold text-white/90">Export</h2>
            <LabelRow label="Format">
              <select
                value={settings.exportFormat}
                onChange={(e) => setSettings({ exportFormat: e.target.value as typeof settings.exportFormat })}
                className="min-h-11 w-full rounded-lg border border-white/10 bg-[#16181d] px-3 py-2 text-sm"
              >
                {EXPORTERS.map((x) => (
                  <option key={x.id} value={x.mime}>{x.label}</option>
                ))}
              </select>
            </LabelRow>
            <LabelRow label={`Quality ${Math.round(settings.quality * 100)}%`}>
              <input type="range" min={0.5} max={1} step={0.01} value={settings.quality} onChange={(e) => setSettings({ quality: Number(e.target.value) })} className="w-full accent-violet-500" />
            </LabelRow>
            <LabelRow label="Size (long edge)">
              <select
                value={settings.exportSize}
                onChange={(e) => setSettings({ exportSize: Number(e.target.value) })}
                className="min-h-11 w-full rounded-lg border border-white/10 bg-[#16181d] px-3 py-2 text-sm"
              >
                {[1080, 2048, 4096].map((s) => (
                  <option key={s} value={s}>{s}px</option>
                ))}
              </select>
              {exportClamped && (
                <p className="mt-1 text-[11px] text-amber-300/90">Reduced to 2048px on this device to prevent out-of-memory.</p>
              )}
              <p className="mt-1 text-[11px] text-white/35">Photos are prepared at up to 2560px for smooth, memory-safe editing.</p>
            </LabelRow>
            <button
              onClick={() => void handleExport()}
              disabled={photos.length === 0 || exporting}
              className="min-h-12 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-medium text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {exporting ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
              Download collage
            </button>
            <p className="text-[11px] leading-relaxed text-white/35">
              Photos are processed locally on your device. Edits are autosaved as an offline draft.
            </p>
          </div>
        </section>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0f1115]/95 backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-3">
          <TabButton active={mobileTab === 'photos'} onClick={() => setMobileTab('photos')} icon={<ImagePlus size={18} />} label="Photos" />
          <TabButton active={mobileTab === 'edit'} onClick={() => setMobileTab('edit')} icon={<LayoutGrid size={18} />} label="Edit" />
          <TabButton active={mobileTab === 'controls'} onClick={() => setMobileTab('controls')} icon={<RotateCcw size={18} />} label="Controls" />
        </div>
      </nav>

      <footer className="hidden px-4 pb-6 text-center text-[11px] text-white/30 lg:block">
        VibeFrames v1.0.0 · Local-only · No uploads · Autosave on
      </footer>
    </div>
  )
}

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex min-h-16 flex-col items-center justify-center gap-1 text-xs ${active ? 'text-violet-300' : 'text-white/45'}`}
    >
      {icon}
      {label}
    </button>
  )
}

function LabelRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-xs text-white/60">{label}</div>
      {children}
    </label>
  )
}
