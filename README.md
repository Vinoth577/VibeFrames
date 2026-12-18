# VibeFrames

Offline photo collage maker for desktop and mobile â€” one React/TypeScript codebase packaged with Tauri (Windows desktop) and Capacitor (Android).

> Phase 0 status: scaffold + HEIC decoder spike complete. The core editor runs in the browser with local-only processing. Native installers still require Rust (Tauri) and Android SDK (Capacitor) toolchains on this machine.

## Features (current spike)

- Add photos via drag-drop or picker: JPG, PNG, WebP, AVIF, GIF, BMP, **HEIC/HEIF**
- HEIC decoding fully offline via a bundled WASM decoder (`heic-to/csp`)
- Memory-safe imports: EXIF orientation baked in, huge photos prepared at â‰¤2560px working size (original dimensions retained in metadata), alpha preserved, 12-photo and 100 MB-file guards, low-memory export clamping
- Pixlr-style flow: add photos â†’ pick auto-suggested/template layout â†’ customize â†’ export
- 20 layout templates for 1â€“12 photos with visual previews; 9 photos get Grid 3Ã—3 / Center Feature / Feature Top / Columns Mix, and 10 photos get Grid 5Ã—2 / Feature Left / Feature Top / Rows 4+6. The clean grid is auto-suggested by photo count.
- Aspect ratios: 1:1, 4:5, 9:16, 16:9, 3:2, 4:3
- Spacing, padding, corner radius, background color
- Per-photo zoom/pan crop on the canvas (drag, pinch, mouse wheel, double-click reset)
- Drag thumbnails to reorder, plus earlier/later arrows for the selected photo
- Autosaved offline draft (IndexedDB), restored on the next launch
- Mobile bottom tabs (Photos / Edit / Controls) with 44px touch targets
- Export JPG/PNG/WebP with quality and 1080/2048/4096px long-edge sizes
- No accounts, no network calls, no uploads

## Development

```powershell
npm install
npm run dev
```

### Production web build

```powershell
npm run build
npm run preview
```

### Desktop (Tauri)

Requires Rust toolchain and WebView2 runtime (Windows).

```powershell
npm run tauri dev
npm run tauri build
```

### Android (Capacitor)

Requires Android SDK / Android Studio.

```powershell
npm run build
npm run cap:sync
npm run cap:open:android
```

## Architecture

- `src/lib/plugins.ts` â€” plugin registries for decoders, exporters, and layouts
- `src/lib/canvas.ts` â€” WYSIWYG Canvas renderer (preview and export use the same paths)
- `src/store/useCollageStore.ts` â€” Zustand app state and import pipeline
- `src-tauri/` â€” Tauri 2 desktop shell
- `android/` â€” Capacitor Android shell
- `tests/fixtures/` â€” local test images (HEIC sample is CC0)

## Phase 0 verification performed

- `npm run build` passes (HEIC decoder is code-split into a lazy chunk).
- Production preview loaded in Chromium with real HEIC + JPG files; canvas rendered all 3 images, no console errors, no external network requests.
- Real HEIC sample decoded to a 1600Ã—1200 bitmap locally and was exported as a 2048px JPG.
- WebView2 runtime is installed, but Tauri build/dev cannot run here because Rust/Cargo is absent.
- Android SDK/ADB is absent, so Android WebView verification is still pending.

See `THIRD_PARTY_NOTICES.md` for licensing details (especially LGPL HEIC decoder obligations).

