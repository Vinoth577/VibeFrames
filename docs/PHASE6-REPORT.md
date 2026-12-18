# Phase 6 report — Windows .exe, release signing, GitHub Release

Date: 2026-12-19

## Windows desktop (.exe) — Tauri ✅

- Installed Rust 1.100.1 (MSVC toolchain) via rustup for the current user.
- Visual Studio Build Tools 2026 + MSVC (14.51) + Windows SDK 10.0.26100 were already present on this PC under `C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools` (winget only failed because the package was already installed). `tauri info` does not detect the instance because `vswhere` returns no instance for it, but the actual compiler/linker chain works.
- `npx tauri build` → **exit 0** in ~6 min:
  - `src-tauri/target/release/vibeframes.exe` (8.62 MB portable app)
  - `bundle/msi/VibeFrames_0.1.0_x64_en-US.msi` (3.35 MiB)
  - `bundle/nsis/VibeFrames_0.1.0_x64-setup.exe` (2.45 MiB)
- Launch smoke test: started `vibeframes.exe`, window appeared titled “VibeFrames — Offline Photo Collage Maker” and stayed running; closed after test.
- `src-tauri/Cargo.lock` committed for reproducible builds; `src-tauri/gen/` (generated schemas) git-ignored.
- Note: installers are **unsigned** — Windows SmartScreen may warn ("More info → Run anyway") until a code-signing certificate is purchased.

## Android release signing ✅

- Generated upload keystore `android/release/vibeframes-upload.jks` (RSA 2048, 10-year validity); credentials in git-ignored `android/keystore.properties`. **Back both up** — losing them means no further Play Store updates under this listing.
- `android/app/build.gradle` reads the keystore via `signingConfigs.release` (falls back to unsigned if the properties file is absent).
- `gradlew assembleRelease bundleRelease` → BUILD SUCCESSFUL:
  - `vibeframes-release.apk` (1.85 MB, `apksigner verify` exit 0; contains all web assets incl. the HEIC decoder chunk)
  - `app-release.aab` (2.3 MB, `jarsigner`: *jar verified*, self-signed upload cert as expected)
- Both artifacts attached to GitHub Release v1.0.0; the AAB is the file to upload to Play Console.

## GitHub

- Repo: https://github.com/Vinoth577/VibeFrames (public, created 2026-12-19 after rename Colleger → VibeFrames)
- Commits: `21a1efa` initial v1, `9d7ea4d` release signing, plus this Phase 6 commit.
- GitHub Release **v1.0.0** attaches the Windows setup `.exe`, MSI, release APK, and Play AAB with download counts via the Releases page. Build outputs (target/, APK/AAB copies, keystore) remain git-ignored.

## Still pending (needs user action/hardware)

- **On-device test**: emulator cannot boot on this PC (firmware virtualization off, hypervisor driver missing). Install `vibeframes-release.apk` on a real Android phone, or enable VT-x in BIOS + Windows Hypervisor Platform and boot the prepared `colleger` AVD.
- Play Console upload (paid developer account) using the release AAB, plus store listing assets/screenshots.
- Optional: code-signing certificate for the Windows installers; Tauri auto-update; iOS build (needs a Mac).
