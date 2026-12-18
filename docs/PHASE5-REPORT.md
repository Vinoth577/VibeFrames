# Phase 5 report — Capacitor Android build (Phase 4/Tauri skipped by request)

Date: 2026-12-18

## Environment installed on this PC

- Java 25.0.3 was already present (`C:\Program Files\Java\jdk-25.0.3`); Gradle wrapper is 9.8.2.
- Android SDK command-line tools (build 17093898) installed to `%LOCALAPPDATA%\Android\Sdk`.
- Packages installed: `platform-tools` 37.0.3, `platforms/android-37.0`, `build-tools/37.0.0`.
  (New SDK CLI uses slash package paths, e.g. `platforms/android-37.0`; semicolon form gets split by PowerShell/cmd.)
- `android/local.properties` points at the SDK.

## App changes for Android

- Real Colleger launcher icons generated at every density (legacy + adaptive foreground) from the Phase 0 icon.
- `npm run android:sync` / `npm run android:debug` scripts added.

## APK build — verified ✅

```powershell
npm run build
npx cap sync android
cd android; .\gradlew.bat assembleDebug
```

- Result: **BUILD SUCCESSFUL** (62 tasks).
- Artifact: `android/app/build/outputs/apk/debug/app-debug.apk`, copied to project root as `vibeframes-debug.apk` for easy transfer to a phone.
- `aapt dump badging`: package `com.colleger.app`, versionCode 1, versionName 1.0, minSdk 26, targetSdk/compileSdk 37, application-label **Colleger**, only `INTERNET` permission (+ Capacitor's dynamic-receiver permission).
- `apksigner verify`: exit 0 (debug-signed; a personal release keystore is needed before Play Store upload).

## Emulator verification

- Installed `emulator` + `system-images/android-37.0/google_apis/x86_64` (~7 GB extracted) and created AVD `colleger`.
- Boot attempt failed on this PC: `x86_64 emulation currently requires hardware acceleration!` — the Android Emulator hypervisor driver is not installed and firmware virtualization reports **No** (`emulator -accel-check` exit 6). Enabling Intel VT-x/AMD-V in BIOS plus the Windows Hypervisor Platform feature (admin + reboot) is required before any emulator test here.
- Until then: APK correctness is verified by build + badging + signature only; on-device launch and HEIC-in-Android-WebView testing remain pending a real phone (sideload `vibeframes-debug.apk`) or an accelerator-enabled PC. The AVD is ready to boot once acceleration is enabled.

## Rename to VibeFrames (2026-12-19, before first GitHub push)

- Display/product name changed Colleger → **VibeFrames**: web header/title/footer, export filenames (`vibeframes-collage-*.jpg`), Android `app_name`, Capacitor `appName`, Tauri product/window names, npm package name, README/notices.
- Intentionally unchanged (invisible internal identifiers): Android `applicationId`/`namespace` `com.colleger.app` and the IndexedDB draft database name, so existing installs/drafts do not break.
- Web build + `cap sync` + `assembleDebug` re-run after the rename: BUILD SUCCESSFUL in 13s; `aapt` confirms `application-label:'VibeFrames'`; root copy renamed to `vibeframes-debug.apk` (5.81 MB).
- Historical phase reports (Phases 0–4) keep the original Colleger name as written at the time.
