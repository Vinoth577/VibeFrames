import type { CollageSettings, PhotoItem } from './types'

const DB_NAME = 'colleger'
const STORE = 'drafts'
const KEY = 'current'
const VERSION = 1

export interface SavedPhoto extends Omit<PhotoItem, 'url'> {}

export interface SavedDraft {
  version: number
  savedAt: number
  photos: SavedPhoto[]
  layoutId: string
  settings: CollageSettings
  selectedId: string | null
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'))
  })
}

export async function saveDraft(draft: SavedDraft): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(draft, KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('Draft save failed'))
      tx.onabort = () => reject(tx.error ?? new Error('Draft save aborted'))
    })
  } finally {
    db.close()
  }
}

export async function loadDraft(): Promise<SavedDraft | null> {
  const db = await openDb()
  try {
    const value = await new Promise<SavedDraft | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(KEY)
      req.onsuccess = () => resolve(req.result as SavedDraft | undefined)
      req.onerror = () => reject(req.error ?? new Error('Draft load failed'))
    })
    if (!value || value.version !== VERSION || !Array.isArray(value.photos)) return null
    return value
  } finally {
    db.close()
  }
}

export function revivePhotos(saved: SavedPhoto[]): PhotoItem[] {
  return saved.map((p) => ({
    ...p,
    // Drafts saved before Phase 2 have no original-size fields.
    originalWidth: p.originalWidth ?? p.width,
    originalHeight: p.originalHeight ?? p.height,
    wasResized: p.wasResized ?? false,
    url: URL.createObjectURL(p.blob),
  }))
}
