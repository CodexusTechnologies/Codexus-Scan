// On device text recognition. English ships inside the app; other languages download once on demand.
import { createWorker } from 'tesseract.js';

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

/** Returns plain text plus word boxes (in pixels of the given image). */
export async function recognize(imageBlob, lang = 'eng', onProgress) {
  const w = await getWorker(lang, onProgress);
  const { data } = await w.recognize(imageBlob, {}, { text: true, blocks: true });
  const words = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const word of line.words || []) {
          if (word.text && word.text.trim() && word.confidence > 25) {
            words.push({ text: word.text, bbox: word.bbox, line: line.bbox });
          }
        }
      }
    }
  }
  return { text: (data.text || '').trim(), words, confidence: data.confidence };
}
