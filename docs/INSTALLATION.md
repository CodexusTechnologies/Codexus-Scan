# Installing Codexus Scan

Every download link below always points to the newest release. You can also browse every version on the [Releases page](https://github.com/CodexusTechnologies/Codexus-Scan/releases).

## Android

**Download:** [Codexus Scan for Android](https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-Android.apk)

**Requires:** Android 7.0 or newer

1. Open the link on your phone or tablet.
2. When the download finishes, tap the notification or open **Files, Downloads**.
3. Android may ask you to allow your browser to install unknown apps. Tap **Settings**, switch on **Allow from this source**, then go back.
4. Tap **Install**, then **Open**.
5. Allow the camera when Codexus Scan asks for it.

**Updating:** install the newer APK over the old one. Your documents are kept.

## iPhone and iPad

**Download:** [Codexus Scan for iOS](https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-iOS.ipa)

**Requires:** iOS or iPadOS 15 or newer

Apple only allows apps from the App Store, TestFlight, or apps signed with your own Apple Account. The IPA file is prepared for signing, so you can install it with a sideloading tool:

1. Install [AltStore](https://altstore.io) or [Sideloadly](https://sideloadly.io) on your Windows PC or Mac.
2. Connect your iPhone or iPad with a cable and trust the computer.
3. Drag the Codexus Scan IPA into the tool and sign in with your Apple Account when asked.
4. On the device open **Settings, General, VPN and Device Management**, tap your account and choose **Trust**.
5. Open Codexus Scan and allow the camera.

Organisations with an Apple Developer account can publish the same app through TestFlight or the App Store. See [BUILDING.md](BUILDING.md#ios).

## HarmonyOS

### HarmonyOS 2, 3, 4 and 4.2

These versions run Android apps. Install the [Android APK](https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-Android.apk) exactly as described in the Android section. If **Pure mode** blocks it, open **Settings, System and updates, Pure mode** and allow the installation.

### HarmonyOS NEXT and HarmonyOS 5

These versions use native HarmonyOS packages that must be signed for your device.

1. Download the [HarmonyOS package](https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-HarmonyOS-Project.zip) and unzip it.
2. Install [DevEco Studio](https://developer.huawei.com/consumer/en/deveco-studio/) 5 or newer and sign in with a Huawei ID.
3. Open the unzipped folder in DevEco Studio.
4. Turn on **Developer options** and **USB debugging** on your device, then connect it.
5. Open **File, Project Structure, Signing Configs** and tick **Automatically generate signature**.
6. Press **Run**. Codexus Scan installs and opens on your device.

## Windows

Codexus Scan comes in two editions for Windows, each as an installer or a portable app that runs without installation.

<table>
  <tr><th align="left">Your Windows</th><th align="left">Installer</th><th align="left">Portable app</th></tr>
  <tr><td>Windows 10 and 11 (64 bit)</td><td><a href="https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-Setup-Windows.exe">Codexus Scan Setup</a></td><td><a href="https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-Portable-Windows.exe">Codexus Scan Portable</a></td></tr>
  <tr><td>Windows 7 SP1, 8 and 8.1 (32 bit or 64 bit)</td><td><a href="https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-Setup-Windows-7-8.exe">Codexus Scan Classic Setup</a></td><td><a href="https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-Portable-Windows-7-8.exe">Codexus Scan Classic Portable</a></td></tr>
</table>

Not sure which Windows you have? Press **Windows key + R**, type `winver` and press **Enter**.

### Installer

1. Run the setup file.
2. If Microsoft Defender SmartScreen shows a blue window, click **More info** and then **Run anyway**.
3. Choose where to install and click **Install**.
4. Start Codexus Scan from the Start menu or the desktop shortcut.

The classic installer contains both the 32 bit and 64 bit app and installs the right one automatically.

### Portable app

1. Save the portable file anywhere you like, for example your Desktop or a USB drive.
2. Double click it to start Codexus Scan. Nothing is installed and no administrator rights are needed.

The classic portable app is a 32 bit build, so it runs on every Windows version from 7 to 11.

### Windows 7 notes

* Windows 7 needs **Service Pack 1**. If the app does not start, install SP1 and the latest updates from Windows Update.
* Very old webcams without Windows 7 drivers cannot be used for scanning, but importing photos always works.

### Camera

Codexus Scan works with built in laptop cameras and USB webcams. On Windows 10 and 11, if the camera does not appear, open **Settings, Privacy and security, Camera** and make sure desktop apps are allowed.

### Uninstall

Use **Settings, Apps, Installed apps** on Windows 10 and 11, or **Control Panel, Programs and Features** on Windows 7 and 8. The portable app is removed simply by deleting its file.

## macOS

**Download:** [Codexus Scan for macOS](https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-macOS.dmg)

**Requires:** macOS 11 Big Sur or newer. One universal app for Apple silicon and Intel Macs.

1. Open the DMG file.
2. Drag **Codexus Scan** onto the **Applications** folder.
3. Open **Applications**, right click **Codexus Scan** and choose **Open**, then **Open** again. You only need to do this once.
4. If macOS still blocks it, open **System Settings, Privacy and Security** and click **Open Anyway**.
5. Allow camera access to scan with your Mac camera or an iPhone through Continuity Camera.

## Linux

**Download:** [Codexus Scan for Linux](https://github.com/CodexusTechnologies/Codexus-Scan/releases/latest/download/Codexus-Scan-Linux.AppImage)

```bash
chmod +x Codexus-Scan-Linux.AppImage
./Codexus-Scan-Linux.AppImage
```

## Checking your download

Each release includes `SHA256SUMS.txt`. Compare it with the checksum of your file:

* Windows (PowerShell): `Get-FileHash .\Codexus-Scan-Setup-Windows.exe`
* macOS and Linux: `shasum -a 256 Codexus-Scan-macOS.dmg`

## Troubleshooting

<table>
  <tr><th align="left">Problem</th><th align="left">Solution</th></tr>
  <tr><td>Camera shows "Camera not available"</td><td>Allow camera access for Codexus Scan in your device privacy settings, then reopen the scanner. You can always import photos instead.</td></tr>
  <tr><td>Edges are not detected</td><td>Place the page on a darker surface with good light. You can drag the corners by hand or tap <b>Full page</b>.</td></tr>
  <tr><td>A language for text recognition will not load</td><td>Extra languages download once and then work offline. Connect to the internet the first time you use one.</td></tr>
  <tr><td>Android says the app is not installed</td><td>Uninstall any older test version of Codexus Scan first, then install again.</td></tr>
</table>
