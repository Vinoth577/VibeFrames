# Phase 2 report — HEIC + large-photo handling

Date: 2026-12-18

## Implemented

- Import normalization (`src/lib/imageImport.ts`), applied once per photo:
  - EXIF orientation baked into pixels for native formats via `createImageBitmap(... { imageOrientation: 'from-image' })`, with a scaled-decode fast path for huge photos when EXIF size tags are present; result is always re-checked and canvas-downscaled if needed.
  - HEIC handled per the HEIF model: libheif applies `irot` transforms during decode and EXIF Orientation is informational, so a manual rotation is applied **only** when the file has no `irot` property (early EXIF-only iPhone files). This avoids double-rotating conformant files.
  - Working size capped at 2560px long edge for anything larger (the >1080px preview and 2048px default export do not need more); prepared blob is what is rendered, cached, exported, and stored in the offline draft. Original display dimensions are retained on each photo (`originalWidth/Height`, `wasResized`) and shown in the UI.
  - Alpha-safe re-encoding: PNG stays PNG, WebP stays WebP, other formats with transparency become PNG, opaque photos become JPEG.
  - Guards: files over 100 MB and photos over 80 MP are rejected with a friendly per-file error; a collage holds at most 12 photos (extras are skipped with a message instead of silently not rendering).
- Export hardening (`src/App.tsx`, `src/lib/canvas.ts`):
  - renders to an offscreen canvas (preview no longer flickers/resizes), refuses exports over ~20 MP, and clamps 4096px requests to 2048px on low-memory devices (`deviceMemory ≤ 3` or ≤2 cores) with an explanation in the UI/status line.
  - success and failure are reported in the status line/error banner (previously export failures were console-only).
- Per-photo canvas cache eviction on delete; draft-autosave failures now surface an error banner instead of failing silently.

## Verified (production preview, Chromium)

Imported four files in one batch — no console errors in a fresh tab, no external network requests:

| Fixture | Result |
|---|---|
| `large-4000x3000.jpg` (12 MP) | prepared at 2560×1920 JPEG; original 4000×3000 retained in metadata |
| `rotated-exif6.jpg` (stored 1600×1200, EXIF Orientation=6) | displayed portrait 1200×1600; pixel samples confirm quadrants rotated 90° CW (stored TL red → TR, BL blue → TL, etc.) |
| `alpha-3000x2000.png` (left half transparent) | prepared at 2560×1707 **PNG**; transparent half shows background in the collage, magenta half exact |
| `basic-8bit-srgb.heic` (CC0) | decoded offline at 1600×1200, unchanged |

- Draft persisted all four prepared blobs with correct types/sizes (IndexedDB inspected), and restored after reload (`Draft restored: 4 photo(s).`).
- Export produced `colleger-collage-2048px.jpg` (209 KB, 2048×2048) with the success status line shown.
- `npm run build` and `npm run lint` pass. `exifr` loads as a separate lazy chunk (~74 KB), only when a photo is imported.

## Notes / limits

- A synthetic HEIC sample whose *pixels* were rotated but which carries neither `irot` nor EXIF orientation cannot be auto-corrected by any conformant viewer (libheif included); it was removed from fixtures rather than misleading future tests.
- The scaled-decode fast path requires EXIF size tags; photos without them take the full-decode + canvas-downscale path (still memory-safe for retained state, with a transient decode spike).
- Pre-Phase-2 drafts restore as saved; newly imported photos are normalized.
- Native Tauri/Android WebView verification from Phase 0 remains pending toolchains.
