# VibeFrames

Offline photo collage maker for desktop and mobile — one React/TypeScript codebase packaged with Tauri (Windows desktop) and Capacitor (Android). No accounts, no uploads: every photo is processed locally on your device.

## Download

**Android APK (direct link):**
https://github.com/Vinoth577/VibeFrames/releases/latest/download/vibeframes-release.apk

Install it on your phone, then allow "install from this source/browser" when Android asks. That latest-link always points to the newest release APK.

Other downloads (Windows setup `.exe`, MSI, all versions):
https://github.com/Vinoth577/VibeFrames/releases

## Features

- Add photos via drag-and-drop or picker: JPG, PNG, WebP, AVIF, GIF, BMP, **HEIC/HEIF** (decoded fully offline with a bundled WASM decoder)
- Memory-safe imports: EXIF orientation baked in, photos over 2560px prepared at a working size (original dimensions kept in metadata), alpha preserved, 100 MB / 12-photo guards
- Pixlr-style flow: add photos -> auto-suggested layout -> customize -> export
- 20 layout templates for 1-12 photos with visual previews. 9 photos: Grid 3x3, Center Feature, Feature Top, Columns Mix. 10 photos: Grid 5x2, Feature Left, Feature Top, Rows 4+6
- Aspect ratios 1:1, 4:5, 9:16, 16:9, 3:2, 4:3; spacing, padding, corner radius, background color
- Per-photo crop on the canvas: drag to pan, pinch/scroll to zoom, double-click to reset
- Reorder by dragging thumbnails or with arrows; autosaved offline draft (IndexedDB)
- Mobile-friendly bottom tabs (Photos / Edit / Controls) with large touch targets
- Export JPG/PNG/WebP (quality + 1080/2048/4096px), clamped automatically on low-memory devices

## Development

```powershell
npm install
npm run dev        # web editor in the browser
npm run build      # production web build
npm run android:debug   # build + sync + debug APK
```

Android release build (signed; needs `android/keystore.properties` + keystore locally, both git-ignored):

```powershell
npm run android:sync
cd android; .\gradlew.bat assembleRelease bundleRelease
```

Windows desktop (needs Rust + MSVC + Windows SDK):

```powershell
npx tauri build    # produces .exe installer + MSI under src-tauri/target/release/bundle
```

## Project layout

- `src/lib/plugins.ts` — decoder/exporter/layout plugin registries
- `src/lib/imageImport.ts` — EXIF orientation + working-size import normalization
- `src/lib/canvas.ts` — WYSIWYG canvas renderer (preview = export)
- `src/store/useCollageStore.ts` — app state, import pipeline, draft autosave
- `src-tauri/` — Tauri 2 desktop shell (scaffold/buildable)
- `android/` — Capacitor Android shell
- `docs/` — phase reports (0-6), `THIRD_PARTY_NOTICES.md` — licenses (incl. LGPL HEIC decoder)

## Status

v1.0.0: web app, Windows installers, and signed Android APK/AAB are built and published under Releases. On-device testing on a physical phone/emulator with hardware acceleration is the remaining QA step. Windows installers are unsigned, so SmartScreen may warn ("More info -> Run anyway").
