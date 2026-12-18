# Third-party notices

VibeFrames is an offline, local-first application. No photo data is uploaded.

## heic-to (HEIC/HEIF decoder)

- Package: `heic-to` 1.6.7
- Upstream: https://github.com/hoppergee/heic-to
- License: **LGPL-3.0-or-later** (`docs/licenses/heic-to-LICENSE.txt`)
- Bundled as a lazy-loaded, separate chunk (`heic-to-*.js`) and only loaded when a HEIC/HEIF file is imported.
- The bundled build uses the CSP-compatible distribution (`heic-to/csp`) so no `eval` is required inside desktop/mobile WebViews.

Because this dependency is LGPL-licensed, distribution of the packaged desktop/mobile apps must include the license text and an offer enabling users to obtain/modify the decoder source and relink it. Keep `public/licenses/heic-to-LICENSE.txt` inside the app bundle and reproduce this notice in installer/about screens before public release.

## Other runtime libraries

- React / React DOM — MIT
- Zustand — MIT
- Lucide React — ISC
- exifr — MIT

See `package-lock.json` for exact resolved versions.

## Test fixture

`tests/fixtures/basic-8bit-srgb.heic` is a CC0 public-domain sample from https://heic.fyi/samples/basic-8bit-srgb.heic (SHA-256 `3FE7D32E5568F8BFD6B5D3290E61AC9B964D08464D388FA064F69CDDDDFEE82C`). It is used only for automated/manual test verification, not bundled into production assets.
