// Copies the offline OCR engine and the bundled English language pack into the web app.
import { cpSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'src/public/ocr');
const nm = join(root, 'node_modules');
mkdirSync(join(out, 'core'), { recursive: true });
mkdirSync(join(out, 'lang'), { recursive: true });

cpSync(join(nm, 'tesseract.js/dist/worker.min.js'), join(out, 'worker.min.js'));
for (const f of ['tesseract-core.wasm.js', 'tesseract-core-simd.wasm.js', 'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  const src = join(nm, 'tesseract.js-core', f);
  if (existsSync(src)) cpSync(src, join(out, 'core', f));
}
// Stored uncompressed: Android packaging silently unpacks .gz assets, so a plain file works everywhere.
writeFileSync(join(out, 'lang/eng.traineddata'), gunzipSync(readFileSync(join(nm, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'))));
console.log('OCR engine prepared in src/public/ocr');
