# Building and releasing Codexus Scan

Codexus Scan has one shared engine in `src/` and a thin native shell for each platform. This guide explains how to build every version yourself and how the automatic release pipeline works.

## Requirements

<table>
  <tr><th align="left">Target</th><th align="left">Tools</th></tr>
  <tr><td>All</td><td>Node.js 22 or newer, npm</td></tr>
  <tr><td>Android</td><td>Android Studio (latest), Android SDK 36, JDK 21</td></tr>
  <tr><td>iOS and iPadOS</td><td>macOS with Xcode 16 or newer</td></tr>
  <tr><td>HarmonyOS</td><td>DevEco Studio 5 or newer, HarmonyOS SDK API 12 or newer</td></tr>
  <tr><td>Windows</td><td>Windows 10 or 11</td></tr>
  <tr><td>macOS</td><td>macOS with Xcode command line tools</td></tr>
</table>

## The shared engine

```bash
npm install
npm run dev       # live development server at http://localhost:5173
npm run build     # production build in dist/
```

`npm run build` also copies the offline OCR engine and the English language pack into the app (see `scripts/prepare-assets.mjs`).

## Android

```bash
npm run android:sync          # build the engine and copy it into android/
npx cap open android          # open in Android Studio
npm run android:apk           # or build a release APK from the command line
```

The APK is created at `android/app/build/outputs/apk/release/app-release.apk`.

**Signing.** Release builds read these environment variables:

<table>
  <tr><th align="left">Variable</th><th align="left">Meaning</th></tr>
  <tr><td><code>CODEXUS_KEYSTORE_PATH</code></td><td>Path to your keystore file</td></tr>
  <tr><td><code>CODEXUS_KEYSTORE_PASSWORD</code></td><td>Keystore password</td></tr>
  <tr><td><code>CODEXUS_KEY_ALIAS</code></td><td>Key alias</td></tr>
  <tr><td><code>CODEXUS_KEY_PASSWORD</code></td><td>Key password</td></tr>
</table>

Without them the release build is signed with the standard debug key, which installs on any device but cannot be uploaded to Google Play.

Create a keystore once and keep it safe, because every future update must use the same key:

```bash
keytool -genkeypair -v -keystore codexus.jks -alias codexus -keyalg RSA -keysize 2048 -validity 10000
```

## iOS

```bash
npm run ios:sync
npx cap open ios
```

In Xcode select the **App** target, open **Signing and Capabilities**, choose your team, then use **Product, Archive** to publish to TestFlight or the App Store.

## HarmonyOS

```bash
npm run harmony:sync      # copies the engine into harmonyos/entry/src/main/resources/rawfile/www
```

Open the `harmonyos` folder in DevEco Studio, set up signing in **File, Project Structure, Signing Configs**, then use **Build, Build Hap(s)/APP(s)**. The native shell lives in `harmonyos/entry/src/main/ets` and hosts the shared engine in ArkWeb, with a small bridge for saving files.

## Windows, macOS and Linux

```bash
npm run desktop       # run the desktop app locally
npm run dist:win      # Windows 10 and 11: installer and portable app
npm run dist:win7     # Windows 7, 8 and 8.1: classic installer (32 and 64 bit) and portable app
npm run dist:mac      # release/Codexus-Scan-macOS.dmg
npm run dist:linux    # release/Codexus-Scan-Linux.AppImage
```

The desktop shell is in `desktop/`. Packaging settings are in `electron-builder.yml`, and in `electron-builder-classic.yml` for the Windows 7 and 8 edition, which uses Electron 22, the last runtime that supports those Windows versions.

## Automatic releases

The workflow in `.github/workflows/release.yml` runs on every push to `main` and on every pull request, and uploads all installers as build artifacts.

Publishing is automatic. When `main` contains a version number in `package.json` that has not been released yet, the workflow creates the tag and the GitHub Release with every installer attached. To ship a new version:

```bash
npm version 1.1.0 --no-git-tag-version
git commit -am "Codexus Scan 1.1.0"
git push origin main
```

Pushing a tag such as `v1.1.0` also works.

The release does not wait for the iOS build, because that build runs on GitHub's macOS machines, which are sometimes busy. Every other installer is published right away, and the iOS job attaches `Codexus-Scan-iOS.ipa` (and updates `SHA256SUMS.txt`) as soon as it finishes. If GitHub cannot find a macOS machine at all, run the workflow again from the Actions tab.

Update `docs/RELEASE_NOTES.md` before tagging, because its text becomes the release description.

### Optional signing secrets

Add these in **Settings, Secrets and variables, Actions** of the repository. Every one of them is optional.

<table>
  <tr><th align="left">Secret</th><th align="left">Used for</th></tr>
  <tr><td><code>ANDROID_KEYSTORE_BASE64</code></td><td>Your keystore file encoded with <code>base64</code></td></tr>
  <tr><td><code>ANDROID_KEYSTORE_PASSWORD</code>, <code>ANDROID_KEY_ALIAS</code>, <code>ANDROID_KEY_PASSWORD</code></td><td>Android signing details</td></tr>
  <tr><td><code>WINDOWS_CERTIFICATE_BASE64</code>, <code>WINDOWS_CERTIFICATE_PASSWORD</code></td><td>Code signing certificate (PFX) for the Windows installer</td></tr>
  <tr><td><code>MAC_CERTIFICATE_BASE64</code>, <code>MAC_CERTIFICATE_PASSWORD</code></td><td>Developer ID Application certificate (P12) for macOS</td></tr>
</table>

## Branding

<table>
  <tr><th align="left">What</th><th align="left">Where</th></tr>
  <tr><td>Colors, fonts, spacing</td><td><code>src/styles/app.css</code> (the variables at the top)</td></tr>
  <tr><td>App name and identifiers</td><td><code>capacitor.config.json</code>, <code>electron-builder.yml</code>, <code>harmonyos/AppScope/app.json5</code>, <code>package.json</code></td></tr>
  <tr><td>Company logo</td><td><code>assets/brand/</code></td></tr>
  <tr><td>App icon (vector master and rendered masters)</td><td><code>assets/brand/app-icon/</code>; <code>python3 scripts/build-app-icon.py</code> rebuilds the SVG files, then render them at 1024 px to the matching PNG masters</td></tr>
  <tr><td>Every platform icon and splash screen</td><td>run <code>python3 scripts/generate-icons.py</code> after changing the masters</td></tr>
</table>
