# Phase 1 report — Colleger core editor

Date: 2026-12-18

## Implemented

- Direct canvas interaction:
  - hit-test cells and select the tapped/dragged photo
  - drag to pan, mouse-wheel and toolbar zoom, pinch zoom/pan with two pointers
  - double-click a cell to reset that photo crop
- Photo reorder:
  - HTML5 drag-and-drop thumbnails with a drop indicator
  - earlier/later arrow buttons for the selected photo
  - delete/clear-all, with layout suggestion kept in sync
- Geometry hardening:
  - padding and gap resolve against canvas size and clamp so every cell stays positive
  - pan/scale values clamped in the store and renderer
- Offline draft:
  - decoded photo blobs plus layout/settings/selection autosaved to IndexedDB after 600ms idle
  - draft restored on launch; unavailable storage degrades gracefully
- Mobile comfort:
  - bottom Photos/Edit/Controls tabs below the `lg` breakpoint
  - larger tap targets and non-passive wheel handling over the canvas

## Verified

- `npm run build`: passes (HEIC decoder remains a lazy chunk).
- `npm run lint`: passes.
- Production preview in Chromium:
  - restored draft after reload (`Draft restored: 3 photo(s).`)
  - zoom buttons changed selected photo scale 1.00× → 1.40×
  - move-later reordered photos (sample-0.jpg became Photo 1; stored before canvas test: sample-0, HEIC, sample-1)
  - synthetic pointer drag over the canvas changed the first photo `panX` 0 → -0.224 in the persisted draft
  - no console errors after reload

## Notes

- Browser accessibility snapshots do not expose synthetic pointer coordinates or some icon-only buttons, so canvas drag verification used `PointerEvent` dispatch on the real canvas. This verifies handler/store/persistence logic, and a physical/direct browser drag should still be checked during final QA.
- The native Tauri/Android WebView checks from Phase 0 remain pending toolchains.
