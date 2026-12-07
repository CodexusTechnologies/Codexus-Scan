# Codexus Scan quality tests

These browser harnesses measure the scanning engine with real code, outside the app interface.
Start the harness server from the project folder:

```bash
npm run build            # prepares the OpenCV and OCR engines in src/public
ln -s ../src/public/vendor tests/vendor
ln -s ../src/public/ocr tests/ocr
ln -s /path/to/your/test/photos tests/data
node_modules/.bin/vite --config tests/vite.config.js
```

Then open the pages (or drive them with a browser automation tool):

* `detect.html` runs edge detection on a list of photos and reports corners, timing and scores. Pass known corners as `truth` to see how the correct outline scores.
* `filters.html` runs detection, perspective correction and every scan filter.
* `ocr.html` runs text recognition, including automatic page orientation.
* `pdf.html` builds PDFs with the searchable text layer (`_showText` draws it in red so alignment can be checked).
* `aspect.html` checks that the real page proportions are recovered.
* `platform.html` exposes saving, sharing and ZIP creation; set `window.__codexusNativeMock` to simulate the Android and iOS file system.

## Results of the 1.2.0 audit

Measured on 60 synthetic photos with exact ground truth (camera correct perspective; white desk, light wood, dark desk, checked cloth, carpet and cluttered scenes), 10 real phone photos, and 12 empty scenes.

| Measure | Before | After |
|---|---|---|
| Accurate outline (corner error under 1% of the photo diagonal) | 18 of 60 | 46 of 60 |
| Usable outline (under 3%) | 38 of 60 | 52 of 60 |
| White paper on a white desk, usable | 0 of 10 | 7 of 10 |
| Real phone photos detected correctly | 6 of 10 | 10 of 10 |
| Empty scenes wrongly detected as a document | not measured | 1 of 12 (a pale card) |
| Live preview detection time per frame (desktop browser) | not measured | about 50 ms |
| Median page shape error after perspective correction | | 1.8% |

Auto capture, tested with a scripted camera feed (page sliding in, held still, removed, second page left in view): exactly one capture per page, none while moving, no repeat of a page that stays in view.
