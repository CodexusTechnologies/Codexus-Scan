// Application services shared by all screens.
import * as db from './db.js';
import { renderPage, thumbnail, toBlob, loadImage, fit, canvasOf, warpPerspective, rotate, MAX_SIDE } from './imaging.js';
import { detectDocumentDetailed, initDetector, insetQuad } from './detect.js';

export const settings = {
  defaultFilter: 'magic',
  autoCapture: true,
  pageSize: 'auto',
  quality: 'balanced',
  ocrLang: 'eng',
  searchablePdf: true,
  theme: 'system',
  sound: true
};

export async function loadSettings() {
  Object.assign(settings, await db.kvGet('settings', {}));
  applyTheme();
}
export async function saveSettings() {
  await db.kvSet('settings', { ...settings });
  applyTheme();
}
export function applyTheme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

/**
 * Turns any image (File, Blob, canvas, bitmap) into a pending page with an auto detected outline.
 * prior: the outline seen in the live camera, used when the still photo is hard to read and
 * to reject a detection that jumped to something else.
 */
export async function prepareImage(source, { prior = null } = {}) {
  await initDetector();
  let canvas;
  if (source instanceof HTMLCanvasElement || (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap)) canvas = fit(source, MAX_SIDE);
  else canvas = fit(await loadImage(source), MAX_SIDE);
  const blob = await toBlob(canvas, 'image/jpeg', 0.93);
  const found = detectDocumentDetailed(canvas, { work: 900 });
  let quad = found ? found.quad : null;
  if (quad && prior) {
    const moved = Math.max(...quad.map((p, i) => Math.hypot(p[0] - prior[i][0], p[1] - prior[i][1])));
    if (moved > 0.08) quad = prior; // the still and the live view disagree: trust what the user saw
  }
  if (!quad && prior) quad = prior;
  return { original: blob, quad: quad || insetQuad(0.02), rotation: 0, detected: !!found };
}

export async function processPage(page) {
  const c = await renderPage(page);
  page.image = await toBlob(c, 'image/jpeg', 0.9);
  page.thumb = await thumbnail(c);
  page.width = c.width; page.height = c.height;
  return page;
}

export async function createDocument(pending, name) {
  const doc = { id: db.uid(), name: name || db.newDocName(), created: Date.now(), updated: Date.now(), pageIds: [] };
  await addPages(doc, pending);
  return doc;
}

export async function addPages(doc, pending) {
  for (const p of pending) {
    const page = {
      id: db.uid(), docId: doc.id, original: p.original, quad: p.quad, rotation: p.rotation || 0,
      filter: p.filter || settings.defaultFilter, adjust: { brightness: 0, contrast: 0 }, stamps: [], ocr: null
    };
    await processPage(page);
    await db.putPage(page);
    doc.pageIds.push(page.id);
  }
  await touchDoc(doc);
}

export async function touchDoc(doc) {
  doc.updated = Date.now();
  const first = doc.pageIds[0] ? await db.getPage(doc.pageIds[0]) : null;
  doc.thumb = first ? first.thumb : null;
  await db.putDoc(doc);
}

/** ID card mode: places the front and back of a card on one printable page. */
export async function composeIdCard(front, back) {
  const W = 1654, H = 2339; // A4 at 200 dpi
  const page = canvasOf(W, H);
  const ctx = page.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  // Real ID card size (ISO 7810 ID-1: 85.6 x 53.98 mm) so printed copies are true to size.
  const cardW = (85.6 / 210) * W;
  const cardH = (53.98 / 297) * H;
  const parts = [front, back].filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const img = await loadImage(parts[i].original);
    let c = warpPerspective(img, parts[i].quad, 1600);
    c = rotate(c, parts[i].rotation || 0);
    if (c.height > c.width) c = rotate(c, 1);
    const cw = cardW, ch = cardH;
    const y = i === 0 ? H * 0.18 : H * 0.18 + ch + 20 / 297 * H;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.12)'; ctx.shadowBlur = 18;
    ctx.drawImage(c, (W - cw) / 2, y, cw, ch);
    ctx.restore();
  }
  return { original: await toBlob(page, 'image/jpeg', 0.93), quad: [[0, 0], [1, 0], [1, 1], [0, 1]], rotation: 0, filter: 'original' };
}

export async function duplicateDocument(doc) {
  const pages = await db.getPages(doc);
  const copy = { id: db.uid(), name: doc.name + ' copy', created: Date.now(), updated: Date.now(), pageIds: [] };
  for (const p of pages) {
    const np = { ...p, id: db.uid(), docId: copy.id };
    await db.putPage(np); copy.pageIds.push(np.id);
  }
  await touchDoc(copy);
  return copy;
}

export async function mergeDocuments(docs) {
  const target = { id: db.uid(), name: 'Merged ' + db.newDocName().replace('Scan ', ''), created: Date.now(), updated: Date.now(), pageIds: [] };
  for (const d of docs) {
    for (const p of await db.getPages(d)) {
      const np = { ...p, id: db.uid(), docId: target.id };
      await db.putPage(np); target.pageIds.push(np.id);
    }
  }
  await touchDoc(target);
  return target;
}

export const safeName = (s) => (s || 'Codexus Scan').replace(/[^\p{L}\p{N} ._]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Codexus Scan';
