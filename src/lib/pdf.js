// PDF creation: page sizes, compression levels, searchable text layer, watermark and password lock.
import { jsPDF } from 'jspdf';
import { fit, toBlob, blobToDataURL, loadImage } from './imaging.js';

export const PAGE_SIZES = {
  auto: { name: 'Fit to scan' },
  a4: { name: 'A4', w: 595.28, h: 841.89 },
  letter: { name: 'US Letter', w: 612, h: 792 },
  legal: { name: 'US Legal', w: 612, h: 1008 },
  a5: { name: 'A5', w: 419.53, h: 595.28 }
};

export const QUALITY = {
  high: { name: 'High quality', max: 2800, q: 0.92 },
  balanced: { name: 'Balanced', max: 2000, q: 0.8 },
  small: { name: 'Smallest file', max: 1400, q: 0.6 }
};

const MM = 72 / 25.4;
const STANDARD = [
  { w: 210, h: 297 }, // A4
  { w: 215.9, h: 279.4 }, // US Letter
  { w: 215.9, h: 355.6 }, // US Legal
  { w: 148, h: 210 } // A5 (same shape as A4, A4 wins first)
];

/**
 * Fit to scan: a page that matches a standard paper shape becomes exactly that size
 * (so it prints at 100%), anything else keeps its own shape at a printable width.
 */
export function autoPageSize(iw, ih) {
  const portrait = ih >= iw;
  const long = Math.max(iw, ih) / Math.min(iw, ih);
  for (const p of STANDARD) {
    if (Math.abs(long - p.h / p.w) / (p.h / p.w) < 0.02) {
      const s = p.w * MM, l = p.h * MM;
      return portrait ? { pw: s, ph: l } : { pw: l, ph: s };
    }
  }
  // Non standard shapes (receipts, cards, whiteboards): short side 210 mm, other side follows the scan.
  const short = 210 * MM;
  return portrait ? { pw: short, ph: short * long } : { pw: short * long, ph: short };
}

/**
 * pages: [{ image: Blob (processed scan), ocr?: {words}, width, height }]
 */
export async function buildPDF(pages, opts = {}) {
  const { size = 'auto', quality = 'balanced', searchable = true, watermark = '', password = '', title = 'Codexus Scan' } = opts;
  const qual = QUALITY[quality] || QUALITY.balanced;
  let doc = null;

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const img = await loadImage(p.image);
    const c = fit(img, qual.max);
    const dataUrl = await blobToDataURL(await toBlob(c, 'image/jpeg', qual.q));
    const iw = c.width, ih = c.height;

    let pw, ph;
    if (size === 'auto') ({ pw, ph } = autoPageSize(iw, ih)); else {
      const s = PAGE_SIZES[size];
      const landscape = iw > ih;
      pw = landscape ? s.h : s.w; ph = landscape ? s.w : s.h;
    }
    const orientation = pw > ph ? 'landscape' : 'portrait';
    if (!doc) {
      const init = { unit: 'pt', format: [pw, ph], orientation, compress: true };
      if (password) init.encryption = { userPassword: password, ownerPassword: password + '#codexus', userPermissions: ['print', 'copy'] };
      doc = new jsPDF(init);
      doc.setProperties({ title, creator: 'Codexus Scan by Codexus Technologies', producer: 'Codexus Scan' });
    } else {
      doc.addPage([pw, ph], orientation);
    }

    const scale = Math.min(pw / iw, ph / ih);
    const dw = iw * scale, dh = ih * scale;
    const ox = (pw - dw) / 2, oy = (ph - dh) / 2;

    doc.addImage(dataUrl, 'JPEG', ox, oy, dw, dh, undefined, 'FAST');

    // Invisible text layer makes the PDF searchable and selectable. Words keep their
    // position and direction, also on pages whose text was read sideways.
    if (searchable && p.ocr && p.ocr.words && p.ocr.words.length) {
      const sx = dw / p.width, sy = dh / p.height;
      doc.setFont('helvetica', 'normal');
      if (opts._showText) doc.setTextColor(230, 0, 40);
      for (const w of p.ocr.words) {
        const angle = w.angle || 0;
        const vertical = angle === 90 || angle === 270;
        const size = (w.size ?? (w.bbox.y1 - w.bbox.y0)) * (vertical ? sx : sy);
        const length = (w.length ?? (w.bbox.x1 - w.bbox.x0)) * (vertical ? sy : sx);
        const hpt = Math.max(2, size);
        doc.setFontSize(hpt * 1.05);
        const tw = doc.getTextWidth(w.text) || 1;
        const base = w.base || [w.bbox.x0, w.bbox.y1];
        // nudge the baseline up a little (descenders) in the direction of the text's "up"
        const up = [[0, -1], [-1, 0], [0, 1], [1, 0]][(angle / 90) % 4];
        const x = ox + base[0] * sx + up[0] * hpt * 0.15, y = oy + base[1] * sy + up[1] * hpt * 0.15;
        doc.text(w.text, x, y, { renderingMode: opts._showText ? 'fill' : 'invisible', horizontalScale: Math.max(0.05, length / tw), angle });
      }
    }

    if (opts._showText) doc.setTextColor(0, 0, 0);

    if (watermark) {
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: 0.14 }));
      doc.setTextColor(2, 1, 129);
      doc.setFont('helvetica', 'bold');
      // Size the watermark from its measured width so it always fits inside the page.
      const a = (35 * Math.PI) / 180;
      doc.setFontSize(100);
      const w100 = doc.getTextWidth(watermark) || 1, h100 = 100 * 0.75;
      const k = Math.min((0.85 * pw) / (w100 * Math.cos(a) + h100 * Math.sin(a)), (0.85 * ph) / (w100 * Math.sin(a) + h100 * Math.cos(a)));
      const fs = Math.min(140, 100 * k);
      doc.setFontSize(fs);
      // jsPDF rotates around the start point, so place the start so the text is centred.
      const tw = (w100 * fs) / 100, th = (h100 * fs) / 100;
      const x = pw / 2 - (tw / 2) * Math.cos(a) - (th / 2) * Math.sin(a);
      const y = ph / 2 + (tw / 2) * Math.sin(a) - (th / 2) * Math.cos(a) + th * 0.35;
      doc.text(watermark, x, y, { angle: 35 });
      doc.restoreGraphicsState();
    }
  }
  return doc.output('blob');
}

export async function buildLongImage(blobs) {
  const imgs = await Promise.all(blobs.map(loadImage));
  const w = Math.min(1600, Math.max(...imgs.map((i) => i.naturalWidth)));
  const heights = imgs.map((i) => (i.naturalHeight * w) / i.naturalWidth);
  const gap = 16;
  const c = document.createElement('canvas');
  c.width = w; c.height = Math.round(heights.reduce((a, b) => a + b, 0) + gap * (imgs.length - 1));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e8ebf5'; ctx.fillRect(0, 0, c.width, c.height);
  let y = 0;
  imgs.forEach((im, i) => { ctx.drawImage(im, 0, y, w, heights[i]); y += heights[i] + gap; });
  return toBlob(c, 'image/jpeg', 0.88);
}
