// On device text recognition. English ships inside the app; other languages download once on demand.
import { createWorker } from 'tesseract.js';
import { loadImage, rotate } from './imaging.js';

const base = new URL('./ocr/', document.baseURI).href;
const REMOTE_LANGS = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data';
let worker = null;
let workerLang = null;

export const OCR_LANGUAGES = [
  { id: 'eng', name: 'English', bundled: true },
  { id: 'sin', name: 'Sinhala' },
  { id: 'tam', name: 'Tamil' },
  { id: 'hin', name: 'Hindi' },
  { id: 'ara', name: 'Arabic' },
  { id: 'chi_sim', name: 'Chinese (Simplified)' },
  { id: 'jpn', name: 'Japanese' },
  { id: 'kor', name: 'Korean' },
  { id: 'fra', name: 'French' },
  { id: 'deu', name: 'German' },
  { id: 'spa', name: 'Spanish' },
  { id: 'por', name: 'Portuguese' },
  { id: 'rus', name: 'Russian' },
  { id: 'ita', name: 'Italian' }
];

async function getWorker(lang, onProgress) {
  if (worker && workerLang === lang) return worker;
  if (worker) { await worker.terminate(); worker = null; }
  const bundled = lang === 'eng';
  worker = await createWorker(lang, 1, {
    workerPath: base + 'worker.min.js',
    corePath: base + 'core',
    langPath: bundled ? base + 'lang' : `${REMOTE_LANGS}/${lang}/4.0.0_best_int`,
    workerBlobURL: false,
    gzip: !bundled,
    logger: (m) => onProgress && m.progress != null && onProgress(m.status, m.progress)
  });
  workerLang = lang;
  return worker;
}

/** Page as a canvas: enlarged when small (OCR needs letters about 20 px tall), rotated if asked. */
async function toCanvas(img, side, turns) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const s = side / Math.max(w, h);
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return turns ? rotate(c, turns) : c;
}

function collectWords(data) {
  const lines = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const words = (line.words || []).filter((w) => w.text && w.text.trim());
        if (!words.length) continue;
        const conf = words.reduce((s, w) => s + w.confidence, 0) / words.length;
        lines.push({ words, conf, para });
      }
    }
  }
  return lines;
}

/** Text built only from confident lines, so table borders and specks do not become letters. */
function cleanText(lines) {
  let out = '', lastPara = null;
  for (const l of lines) {
    const good = l.words.filter((w) => w.confidence >= 30);
    if (!good.length || l.conf < 45) continue;
    const text = good.map((w) => w.text).join(' ');
    const letters = (text.match(/[\p{L}\p{N}]/gu) || []).length;
    if (letters < Math.max(1, text.replace(/\s/g, '').length * 0.5)) continue;
    if (lastPara && l.para !== lastPara) out += '\n';
    out += text + '\n';
    lastPara = l.para;
  }
  return out.trim();
}

/**
 * Maps a point from a frame rotated `turns` quarter turns clockwise back to the page frame.
 * rw is the width of the rotated frame.
 */
function unrotate([x, y], turns, rw, rh) {
  let px = x, py = y, W = rw, H = rh;
  for (let i = 0; i < turns; i++) { const nx = py, ny = W - px; px = nx; py = ny; const t = W; W = H; H = t; }
  return [px, py];
}

/**
 * Returns text plus word placements in pixels of the page image.
 * Pages photographed sideways or upside down are detected automatically: when confidence is
 * low the other orientations are tried on a small copy and the clearly best one is used.
 */
export async function recognize(imageBlob, lang = 'eng', onProgress) {
  const w = await getWorker(lang, onProgress);
  const page = await loadImage(imageBlob);
  const pw = page.naturalWidth, ph = page.naturalHeight;

  // Small pages are enlarged; big ones are read as they are.
  const side = Math.max(pw, ph) < 1200 ? 1600 : Math.max(pw, ph);
  const scale = side / Math.max(pw, ph);
  let turns = 0;
  let { data } = await w.recognize(scale === 1 ? imageBlob : await toCanvas(page, side, 0), {}, { text: true, blocks: true });
  if ((data.confidence || 0) < 60) {
    let bestConf = data.confidence || 0, bestTurns = 0;
    for (const t of [1, 3, 2]) {
      const c = await toCanvas(page, Math.min(side, 1100), t);
      const r = await w.recognize(c, {}, { text: true });
      if ((r.data.confidence || 0) > bestConf + 12) { bestConf = r.data.confidence; bestTurns = t; }
    }
    if (bestTurns) {
      turns = bestTurns;
      data = (await w.recognize(await toCanvas(page, side, turns), {}, { text: true, blocks: true })).data;
    }
  }

  const rw = (turns % 2 ? ph : pw) * scale, rh = (turns % 2 ? pw : ph) * scale;
  const lines = collectWords(data);
  const words = [];
  for (const l of lines) {
    if (l.conf < 40) continue;
    for (const word of l.words) {
      if (word.confidence < 30) continue;
      const b = word.bbox;
      const back = (p) => unrotate(p, turns, rw, rh).map((v) => v / scale);
      const corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(back);
      const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
      words.push({
        text: word.text,
        bbox: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
        base: back([b.x0, b.y1]), // start of the baseline on the page
        size: (b.y1 - b.y0) / scale, length: (b.x1 - b.x0) / scale,
        angle: turns ? (turns * 90) % 360 : 0
      });
    }
  }
  return { text: cleanText(lines), words, confidence: data.confidence, orientation: turns * 90 };
}
