# Changelog

## 1.2.1

* New Codexus Scan app icon on every platform, built as a sharp vector from the approved design
* Android adaptive, round and Android 13 themed icons, iOS, macOS, Windows, Linux, HarmonyOS and web icons
* Splash screens and the app header use the new icon

## 1.2.0: accuracy and export audit

Edge detection
* New detection engine built on OpenCV, running fully offline: edge maps, straight line search, brightness and paper colour masks
* Every outline is checked for real edges on all four sides, contrast across the border and a paper like inside
* Corners are re-fitted to the true paper edge with sub pixel accuracy
* Sides cut short at a printed line or shadow are extended to the real paper edge
* Works on white desks, light wood, patterned cloth and cluttered tables; empty scenes are no longer mistaken for documents

Auto capture
* Captures only when the page is found, large enough, held still for about one second and in focus
* Batch mode waits for the page to change, so the same page is never captured twice
* A progress ring on the shutter and clear guidance (move closer, hold steady, focusing)
* Uses the full resolution camera photo where the device supports it
* The outline seen in the camera is kept if the still photo is harder to read

Scan quality
* New lighting correction: removes shadows and uneven light while keeping shaded table cells and coloured boxes
* Black and White uses a local threshold, so faint text stays and shaded areas do not turn black
* Eco Print blends smoothly into white with no blotches
* Crop screen has edge handles to move a whole side at once
* Signatures and stamps now turn with the page when it is rotated

Text recognition
* Pages photographed sideways or upside down are read automatically
* Small pages are enlarged before reading; low confidence fragments (table lines, specks) are left out
* The hidden text layer in searchable PDFs follows the words exactly, also on sideways pages

Export, on every platform
* Android and iOS: Save keeps the file in Documents, Codexus Scan and says where; large files are written in pieces; Share sends every page, not only the first
* Android 10 and older: the storage permission for Documents is now requested
* Windows, macOS and Linux: several pages go to one folder you choose instead of one dialog per page; Share opens the macOS share menu
* Browser and HarmonyOS: several pages arrive as one ZIP file; Share works even after a long export
* PNG is now rendered losslessly from the original photo
* Duplicate file names get a number instead of overwriting
* PDF watermark always fits inside the page

## 1.1.0

* New Codexus Scan Classic for Windows 7 SP1, Windows 8 and Windows 8.1, in both 32 bit and 64 bit
* New portable Windows apps that run without installation, for Windows 10 and 11 and for Windows 7 and 8

## 1.0.2

* Tilted photos now keep the real shape of the paper instead of coming out squashed
* Fit to scan exports A4, US Letter and US Legal pages at their exact paper size
* Pages that are not a standard size keep their own shape at a printable width
* ID card copies are printed at real card size (85.6 by 54 mm) on A4
* Small receipts and cards are detected more reliably, with more precise corners

## 1.0.1

* Offline English text recognition now works out of the box on Android and HarmonyOS 2 to 4

## 1.0.0

The first release of Codexus Scan.

* Live document edge detection with auto capture
* Single, batch, ID card and QR code camera modes
* Perspective correction with a precision magnifier
* Filters: Original, Magic Color, Clean Light, Grayscale, Black and White, Eco Print
* Brightness, contrast and rotation controls
* Offline OCR with 14 languages and searchable PDF export
* Signatures, initials, date stamp and approval stamp
* PDF watermark and password protection
* Export as PDF, JPG, PNG, long image and text
* Document library with search, merge, duplicate and page reordering
* Light and dark themes
* Apps for Android, iOS, HarmonyOS, Windows, macOS and Linux
