// Codexus Edge AI: finds the document outline in a photo and returns four corners
// (normalized 0..1, order: top left, top right, bottom right, bottom left).

const WORK = 360;

export function detectDocument(source, work = WORK) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh) return null;
  const scale = work / Math.max(sw, sh);
  const w = Math.max(8, Math.round(sw * scale));
  const h = Math.max(8, Math.round(sh * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Luminance with a saturation penalty: paper is bright and neutral.
  let gray = new Float32Array(w * h);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    gray[j] = 0.299 * r + 0.587 * g + 0.114 * b - 0.35 * (max - min);
  }
  const br = Math.max(2, Math.round(3 * work / WORK));
  gray = boxBlur(boxBlur(gray, w, h, br), w, h, br);

  const t = otsu(gray);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = gray[i] > t ? 1 : 0;

  const comp = largestComponent(mask, w, h);
  if (!comp) return null;
  const area = comp.count / (w * h);
  if (area < 0.04 || area > 0.97) return null;

  const hull = convexHull(comp.border);
  if (hull.length < 4) return null;
  const quad = bestQuad(hull);
  if (!quad) return null;
  const qa = polyArea(quad) / (w * h);
  if (qa < 0.035) return null;
  return quad.map(([x, y]) => [clamp01(x / (w - 1)), clamp01(y / (h - 1))]);
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0; const row = y * w;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / d;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / d;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function otsu(gray) {
  const hist = new Float64Array(256);
  for (const v of gray) hist[Math.min(255, Math.max(0, v | 0))]++;
  const total = gray.length;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = i; }
  }
  return thr;
}

function largestComponent(mask, w, h) {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best = null, id = 0;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    id++;
    let sp = 0, count = 0; const border = [];
    stack[sp++] = s; label[s] = id;
    while (sp) {
      const p = stack[--sp]; count++;
      const x = p % w, y = (p / w) | 0;
      let edge = false;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nb) {
        if (q < 0) { edge = true; continue; }
        if (!mask[q]) { edge = true; continue; }
        if (!label[q]) { label[q] = id; stack[sp++] = q; }
      }
      if (edge) border.push([x, y]);
    }
    if (!best || count > best.count) best = { count, border };
  }
  return best;
}

function convexHull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

function polyArea(q) {
  let a = 0;
  for (let i = 0; i < q.length; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % q.length]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a) / 2;
}

// Tries many orientations and keeps the quadrilateral of largest area built from hull extremes.
function bestQuad(hull) {
  let best = null, bestArea = 0;
  for (let deg = 0; deg < 90; deg += 3) {
    const t = (deg * Math.PI) / 180;
    const dirs = [t + Math.PI * 1.25, t + Math.PI * 1.75, t + Math.PI * 0.25, t + Math.PI * 0.75];
    const q = dirs.map((a) => {
      const dx = Math.cos(a), dy = Math.sin(a);
      let bp = hull[0], bv = -Infinity;
      for (const p of hull) { const v = p[0] * dx + p[1] * dy; if (v > bv) { bv = v; bp = p; } }
      return bp;
    });
    const area = polyArea(q);
    if (area > bestArea) { bestArea = area; best = q; }
  }
  return best ? orderCorners(best) : null;
}

export function orderCorners(pts) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const sorted = pts.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  // start from the point closest to top left
  let start = 0, bestV = Infinity;
  sorted.forEach((p, i) => { const v = p[0] + p[1]; if (v < bestV) { bestV = v; start = i; } });
  return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]);
}

export const fullQuad = () => [[0, 0], [1, 0], [1, 1], [0, 1]];
export const insetQuad = (m = 0.06) => [[m, m], [1 - m, m], [1 - m, 1 - m], [m, 1 - m]];
