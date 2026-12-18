# Phase 0 report — Colleger

Date: 2026-12-18

## Done

- Created greenfield workspace in `C:\Users\Vinoth k\projects\colleger`.
- Vite + React 19 + TypeScript + Tailwind 4 + Zustand core app.
- Plugin registries for decoders, layouts, exporters (`src/lib/plugins.ts`).
- Canvas renderer with aspect ratio, gap, padding, corners, background, cover-fit crop (`src/lib/canvas.ts`).
- Desktop Tauri 2 shell scaffold (`src-tauri/`).
- Android Capacitor shell scaffold (`android/`).
- HEIC decoder spike using `heic-to/csp`, lazy-loaded as a separate ~3.2 MB chunk.
- Tauri CSP adjusted for blob web workers + WASM.
- Third-party notices and LGPL obligations recorded (`THIRD_PARTY_NOTICES.md`).
- Local CC0 HEIC fixture and two generated JPG fixtures (`tests/fixtures/`).

## Verified

- `npm run build`: passes.
- `npm run lint`: passes.
- `npm run preview` in Chromium:
  - imported 1 HEIC + 2 JPG files;
  - decoded HEIC locally to 1600×1200;
  - rendered 3-image collage without console errors;
  - downloaded 2048px JPG export (446,590 bytes);
  - network log contained only `127.0.0.1:4173`, `blob:` and `data:` URLs — no external calls.
- WebView2 runtime 159.0.4402.55 is installed.

## Blocked on this machine

- Tauri cannot build/dev: Rust, Cargo, and Visual Studio Build Tools with MSVC/Windows SDK are not installed.
- Android WebView cannot be verified: no Android SDK/ADB/emulator/device.

## Phase 0 exit criteria status

| Criterion | Status |
|---|---|
| Scaffold web + Tauri + Capacitor | Done |
| One real HEIC converts offline in web engine | Done |
| Decoder license checked for distribution | Done (LGPL-3.0 obligations documented) |
| One real HEIC converts offline in WebView2 shell | Pending toolchain install |
| One real HEIC converts offline in Android WebView | Pending Android SDK/device |

## Next

Install Rust + VS Build Tools + Android SDK, then build both shells and rerun the HEIC fixture through each native WebView. After that, proceed to Phase 1 (core editor polish) or Phase 2 (memory-safe big-photo handling).
