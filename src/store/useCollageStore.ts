import { create } from 'zustand'
import { clearImageCache, removeCachedImage } from '../lib/canvas'
import { MAX_FILE_BYTES, formatBytes, normalizeDecodedImage } from '../lib/imageImport'
import { decodeFile, EXPORTERS, LAYOUTS, suggestLayout } from '../lib/plugins'
import { loadDraft, revivePhotos, saveDraft } from '../lib/storage'
import { clamp } from '../lib/canvas'
import type { CollageSettings, LayoutPlugin, PhotoItem } from '../lib/types'

function uid() {
  return Math.random().toString(36).slice(2, 10)
}

export const MAX_PHOTOS = 12

async function fileToPhoto(file: File): Promise<PhotoItem> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`File is too large (${formatBytes(file.size)}). Maximum is ${formatBytes(MAX_FILE_BYTES)}.`)
  }
  const { blob, sourceType, manualOrientation } = await decodeFile(file)
  const prepared = await normalizeDecodedImage(blob, { manualOrientation })
  return {
    id: uid(),
    name: file.name,
    sourceType,
    url: URL.createObjectURL(prepared.blob),
    blob: prepared.blob,
    width: prepared.width,
    height: prepared.height,
    originalWidth: prepared.originalWidth,
    originalHeight: prepared.originalHeight,
    wasResized: prepared.wasResized,
    panX: 0,
    panY: 0,
    scale: 1,
  }
}

export const defaultSettings: CollageSettings = {
  aspectId: '1:1',
  gap: 12,
  padding: 12,
  radius: 0,
  bg: '#111318',
  exportFormat: 'image/jpeg',
  quality: 0.92,
  exportSize: 2048,
}

interface State {
  photos: PhotoItem[]
  layout: LayoutPlugin
  settings: CollageSettings
  selectedId: string | null
  busy: boolean
  hydrated: boolean
  status: string
  error: string | null
  init: () => Promise<void>
  addFiles: (files: FileList | File[]) => Promise<void>
  removePhoto: (id: string) => void
  clearAll: () => void
  select: (id: string | null) => void
  setLayout: (layout: LayoutPlugin) => void
  setSettings: (patch: Partial<CollageSettings>) => void
  resetStyle: () => void
  movePhoto: (from: number, to: number) => void
  moveSelected: (delta: number) => void
  updatePhoto: (id: string, patch: Partial<Pick<PhotoItem, 'panX' | 'panY' | 'scale'>>) => void
  resetPhoto: (id: string) => void
  notice: (message: string, isError?: boolean) => void
  clearError: () => void
}

export const useCollageStore = create<State>((set, get) => ({
  photos: [],
  layout: suggestLayout(0),
  settings: defaultSettings,
  selectedId: null,
  busy: false,
  hydrated: false,
  status: 'Ready. Add photos to start.',
  error: null,

  async init() {
    if (get().hydrated) return
    set({ busy: true, status: 'Restoring local draft...' })
    try {
      const draft = await loadDraft()
      if (draft?.photos?.length) {
        clearImageCache()
        const photos = revivePhotos(draft.photos)
        const layout = LAYOUTS.find((l) => l.id === draft.layoutId) ?? suggestLayout(photos.length)
        set({
          photos,
          layout,
          settings: { ...defaultSettings, ...draft.settings },
          selectedId: draft.selectedId && photos.some((p) => p.id === draft.selectedId) ? draft.selectedId : photos[0]?.id ?? null,
          status: `Draft restored: ${photos.length} photo(s).`,
        })
      } else {
        set({ status: 'Ready. Add photos to start.' })
      }
    } catch (e) {
      set({ status: 'Draft restore skipped. Local storage is unavailable.', error: e instanceof Error ? e.message : String(e) })
    } finally {
      set({ hydrated: true, busy: false })
    }
  },

  async addFiles(files) {
    const list = Array.from(files)
    if (list.length === 0) return
    set({ busy: true, error: null, status: `Importing ${list.length} photo(s)...` })
    const added: PhotoItem[] = []
    const errors: string[] = []
    for (const file of list) {
      if (get().photos.length + added.length >= MAX_PHOTOS) {
        errors.push(`${file.name}: skipped — a collage can hold at most ${MAX_PHOTOS} photos.`)
        continue
      }
      try {
        const photo = await fileToPhoto(file)
        added.push(photo)
        const sizeNote = photo.wasResized
          ? `prepared at ${photo.width}×${photo.height} from ${photo.originalWidth}×${photo.originalHeight}`
          : `${photo.width}×${photo.height}`
        set({ status: `Imported ${file.name} (${photo.sourceType}, ${sizeNote})` })
      } catch (e) {
        errors.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const photos = [...get().photos, ...added]
    set({
      photos,
      layout: photos.length ? suggestLayout(photos.length) : get().layout,
      busy: false,
      status: `Loaded ${photos.length} photo(s).${errors.length ? ` ${errors.length} failed.` : ''}`,
      error: errors.length ? errors.join('\n') : null,
      selectedId: added[0]?.id ?? get().selectedId,
    })
  },

  removePhoto(id) {
    const photos = get().photos.filter((p) => p.id !== id)
    const removed = get().photos.find((p) => p.id === id)
    if (removed) {
      URL.revokeObjectURL(removed.url)
      removeCachedImage(removed.url)
    }
    set({
      photos,
      layout: photos.length ? suggestLayout(photos.length) : suggestLayout(0),
      selectedId: get().selectedId === id ? photos[0]?.id ?? null : get().selectedId,
      status: `Removed photo. ${photos.length} photo(s) remain.`,
    })
  },

  clearAll() {
    get().photos.forEach((p) => URL.revokeObjectURL(p.url))
    clearImageCache()
    set({
      photos: [],
      layout: suggestLayout(0),
      selectedId: null,
      status: 'Cleared. Add photos to start.',
      error: null,
    })
  },

  select(id) {
    set({ selectedId: id })
  },

  setLayout(layout) {
    set({ layout, status: `Layout: ${layout.name}` })
  },

  setSettings(patch) {
    set({ settings: { ...get().settings, ...patch } })
  },

  resetStyle() {
    set({ settings: defaultSettings, status: 'Style settings reset.' })
  },

  movePhoto(from, to) {
    const photos = [...get().photos]
    if (from < 0 || from >= photos.length || to < 0 || to >= photos.length || from === to) return
    const [item] = photos.splice(from, 1)
    photos.splice(to, 0, item)
    set({ photos, status: `Moved photo ${from + 1} → ${to + 1}.` })
  },

  moveSelected(delta) {
    const state = get()
    const from = state.photos.findIndex((p) => p.id === state.selectedId)
    if (from < 0) return
    state.movePhoto(from, clamp(from + delta, 0, state.photos.length - 1))
  },

  updatePhoto(id, patch) {
    set({
      photos: get().photos.map((p) => {
        if (p.id !== id) return p
        return {
          ...p,
          ...(patch.panX !== undefined ? { panX: clamp(patch.panX, -1, 1) } : {}),
          ...(patch.panY !== undefined ? { panY: clamp(patch.panY, -1, 1) } : {}),
          ...(patch.scale !== undefined ? { scale: clamp(patch.scale, 1, 4) } : {}),
        }
      }),
    })
  },

  resetPhoto(id) {
    get().updatePhoto(id, { panX: 0, panY: 0, scale: 1 })
    set({ status: 'Photo crop reset.' })
  },

  notice(message, isError = false) {
    set({ status: message, error: isError ? message : get().error })
  },

  clearError() {
    set({ error: null })
  },
}))

let saveTimer: ReturnType<typeof setTimeout> | undefined
useCollageStore.subscribe((state, prev) => {
  if (!state.hydrated || state.busy) return
  if (
    state.photos === prev.photos &&
    state.layout === prev.layout &&
    state.settings === prev.settings &&
    state.selectedId === prev.selectedId
  ) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const s = useCollageStore.getState()
    void saveDraft({
      version: 1,
      savedAt: Date.now(),
      photos: s.photos.map(({ url: _url, ...photo }) => photo),
      layoutId: s.layout.id,
      settings: s.settings,
      selectedId: s.selectedId,
    }).catch(() => {
      // Draft autosave is best-effort; editing must never be blocked by storage
      // errors, but the user should know the draft may not survive a restart.
      if (useCollageStore.getState().error === null) {
        useCollageStore.setState({
          error: 'Could not autosave the draft (device storage may be full). Your collage still works in this session.',
        })
      }
    })
  }, 600)
})

export { EXPORTERS }
