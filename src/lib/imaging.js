// Image pipeline: perspective correction, rotation, scan filters, adjustments and stamps.

export const MAX_SIDE = 2800;

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const url = src instanceof Blob ? URL.createObjectURL(src) : src;
    const img = new Image();
    img.onload = () => { if (src instanceof Blob) URL.revokeObjectURL(url); resolve(img); };
    img.onerror = reject;
    img.src = url;
  });
}

export function canvasOf(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

export function toBlob(canvas, type = 'image/jpeg', quality = 0.9) {
  return new Promise((r) => canvas.toBlob(r, type, quality));
}

export function blobToDataURL(blob) {
  return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
}

/** Downscale any drawable so its longest side is at most max. */
export function fit(source, max = MAX_SIDE) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  const s = Math.min(1, max / Math.max(w, h));
  const c = canvasOf(w * s, h * s);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export async function thumbnail(canvas, max = 360) {
  const c = fit(canvas, max);
  return blobToDataURL(await toBlob(c, 'image/jpeg', 0.8));
}

// ---------- Perspective ----------
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let max = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[max][i])) max = r;
    [A[i], A[max]] = [A[max], A[i]]; [b[i], b[max]] = [b[max], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
    x[i] = s / A[i][i];
  }
  return x;
}

/** Homography mapping points src[i] -> dst[i]. */
function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [...h, 1];
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Warps the region inside quad (normalized corners) into a flat rectangle. */
export function warpPerspective(img, quad, maxSide = MAX_SIDE) {
  const sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
  const isFull = quad.every(([x, y], i) => Math.abs(x - [0, 1, 1, 0][i]) < 1e-3 && Math.abs(y - [0, 0, 1, 1][i]) < 1e-3);
  if (isFull) return fit(img, maxSide);

  const pts = quad.map(([x, y]) => [x * sw, y * sh]);
  let W = Math.max(dist(pts[0], pts[1]), dist(pts[3], pts[2]));
  let H = Math.max(dist(pts[0], pts[3]), dist(pts[1], pts[2]));
  // Recover the real proportions of the page (a tilted camera makes the far edge look shorter).
  const ratio = snapToPaper(estimateAspect(pts, sw, sh) ?? H / W);
  const side = Math.max(W, H);
  if (ratio >= 1) { H = side; W = side / ratio; } else { W = side; H = side * ratio; }
  const s = Math.min(1, maxSide / Math.max(W, H));
  W = Math.round(W * s); H = Math.round(H * s);

  const srcC = canvasOf(sw, sh);
  const sctx = srcC.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(img, 0, 0);
  const src = sctx.getImageData(0, 0, sw, sh).data;

  const out = canvasOf(W, H);
  const octx = out.getContext('2d');
  const od = octx.createImageData(W, H);
  const d = od.data;
  // inverse mapping: destination -> source
  const m = homography([[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], pts);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const z = m[6] * x + m[7] * y + m[8];
      const fx = (m[0] * x + m[1] * y + m[2]) / z;
      const fy = (m[3] * x + m[4] * y + m[5]) / z;
      const x0 = Math.max(0, Math.min(sw - 2, fx | 0)), y0 = Math.max(0, Math.min(sh - 2, fy | 0));
      const ax = Math.min(1, Math.max(0, fx - x0)), ay = Math.min(1, Math.max(0, fy - y0));
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = src[i00 + k] + (src[i10 + k] - src[i00 + k]) * ax;
        const bot = src[i01 + k] + (src[i11 + k] - src[i01 + k]) * ax;
        d[o + k] = top + (bot - top) * ay;
      }
      d[o + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

/**
 * Estimates the true height / width ratio of a rectangle photographed in perspective
 * (Zhang and He, "Whiteboard scanning and image enhancement"). Corners: TL, TR, BR, BL in pixels.
 * Returns null only when the corners are degenerate.
 */
export function estimateAspect(pts, sw, sh) {
  const u0 = sw / 2, v0 = sh / 2;
  const m = (p) => [p[0] - u0, p[1] - v0, 1];
  const m1 = m(pts[0]), m2 = m(pts[1]), m4 = m(pts[2]), m3 = m(pts[3]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const c14 = cross(m1, m4);
  const k2 = dot(c14, m3) / dot(cross(m2, m4), m3);
  const k3 = dot(c14, m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]);
  const n3 = m3.map((v, i) => k3 * v - m1[i]);
  const edgeRatio = (dist(pts[0], pts[3]) + dist(pts[1], pts[2])) / (dist(pts[0], pts[1]) + dist(pts[3], pts[2]));
  const diag = Math.hypot(sw, sh);
  // Recover the focal length from the photo. With a tilt in only one direction it cannot be
  // measured, so a typical phone and webcam lens (about 0.8 x the image diagonal) is assumed.
  let f2 = NaN;
  if (Math.abs(n2[2] * n3[2]) > 1e-9) f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  if (!(f2 > 0) || !isFinite(f2) || Math.sqrt(f2) < diag * 0.3 || Math.sqrt(f2) > diag * 4) f2 = (0.8 * diag) ** 2;
  const w2 = (n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2;
  const h2 = (n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2;
  const r = Math.sqrt(h2 / w2);
  if (!isFinite(r) || r <= 0) return null;
  // Guard against unstable estimates far from what the photo shows.
  if (r / edgeRatio > 2 || edgeRatio / r > 2) return null;
  return r;
}

/** Standard paper proportions (long side / short side). */
export const PAPER_RATIOS = [
  { id: 'a4', ratio: 297 / 210 },
  { id: 'letter', ratio: 11 / 8.5 },
  { id: 'legal', ratio: 14 / 8.5 },
  { id: 'id', ratio: 85.6 / 53.98 }
];

/** Snaps a height / width ratio to a standard paper shape when it is within 4%. */
export function snapToPaper(r) {
  const long = r >= 1 ? r : 1 / r;
  let best = null, bestErr = 0.04;
  for (const p of PAPER_RATIOS) {
    const err = Math.abs(long - p.ratio) / p.ratio;
    if (err < bestErr) { bestErr = err; best = p.ratio; }
  }
  if (!best) return r;
  return r >= 1 ? best : 1 / best;
}

export function rotate(canvas, quarterTurns) {
  const t = ((quarterTurns % 4) + 4) % 4;
  if (!t) return canvas;
  const swap = t % 2 === 1;
  const c = canvasOf(swap ? canvas.height : canvas.width, swap ? canvas.width : canvas.height);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((t * Math.PI) / 2);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}

// ---------- Filters ----------
export const FILTERS = [
  { id: 'original', name: 'Original' },
  { id: 'magic', name: 'Magic Color' },
  { id: 'clean', name: 'Clean Light' },
  { id: 'gray', name: 'Grayscale' },
  { id: 'bw', name: 'Black & White' },
  { id: 'eco', name: 'Eco Print' }
];

/**
 * Estimates how the paper is lit so uneven light and soft shadows can be removed while real
 * content (shaded table cells, coloured boxes, photos) is kept.
 *  1. The page is split into blocks; each block's paper colour is its bright 90th percentile.
 *  2. A smooth lighting surface (quadratic) is fitted to the brightest blocks, per channel.
 *  3. A block only slightly darker than that surface is uneven light and is corrected locally;
 *     a clearly darker block is content and keeps the smooth surface, so it is not washed out.
 * The block map is then scaled up on the GPU, which keeps this fast on phones.
 */
function lightingMap(data, w, h, strong = true) {
  const f = Math.max(12, Math.round(Math.max(w, h) / 48));
  const bw = Math.max(2, Math.ceil(w / f)), bh = Math.max(2, Math.ceil(h / f));
  const block = new Float32Array(bw * bh * 3);
  const lum = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const L = [], idx = [];
      for (let y = by * f; y < Math.min(h, by * f + f); y += 2) {
        for (let x = bx * f; x < Math.min(w, bx * f + f); x += 2) {
          const i = (y * w + x) * 4;
          L.push(data[i] + data[i + 1] + data[i + 2]); idx.push(i);
        }
      }
      const order = L.map((v, i) => i).sort((a, b) => L[a] - L[b]);
      const pick = idx[order[Math.floor(order.length * 0.9)]] ?? 0;
      const o = (by * bw + bx) * 3;
      block[o] = data[pick]; block[o + 1] = data[pick + 1]; block[o + 2] = data[pick + 2];
      lum[by * bw + bx] = (block[o] + block[o + 1] + block[o + 2]) / 3;
    }
  }
  // Robust quadratic fit to the upper envelope (paper), per channel.
  const feats = (x, y) => [1, x, y, x * x, x * y, y * y];
  const sorted = Array.from(lum).sort((a, b) => a - b);
  const thr = sorted[Math.floor(sorted.length * 0.5)];
  const surf = [0, 1, 2].map((ch) => {
    let use = [];
    for (let i = 0; i < lum.length; i++) if (lum[i] >= thr) use.push(i);
    let coef = null;
    for (let iter = 0; iter < 3; iter++) {
      const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), b = new Array(6).fill(0);
      for (const i of use) {
        const fx = feats((i % bw) / bw, Math.floor(i / bw) / bh), v = block[i * 3 + ch];
        for (let r = 0; r < 6; r++) { b[r] += fx[r] * v; for (let c = 0; c < 6; c++) A[r][c] += fx[r] * fx[c]; }
      }
      for (let r = 0; r < 6; r++) A[r][r] += 1e-3;
      coef = solve(A, b);
      const next = use.filter((i) => {
        const fx = feats((i % bw) / bw, Math.floor(i / bw) / bh);
        const pred = fx.reduce((s, v, k) => s + v * coef[k], 0);
        return block[i * 3 + ch] >= pred * 0.95;
      });
      if (next.length < 8) break;
      use = next;
    }
    return coef;
  });
  // Strong mode: the local paper colour (with a 3 x 3 block maximum so text does not count)
  // follows shadows closely. Strongly coloured or very dark blocks are content and keep the
  // smooth surface. Gentle mode keeps everything that dips clearly below the smooth surface.
  const dil = new Float32Array(block.length);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) for (let ch = 0; ch < 3; ch++) {
    let m = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = by + dy, xx = bx + dx;
      if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue;
      m = Math.max(m, block[(yy * bw + xx) * 3 + ch]);
    }
    dil[(by * bw + bx) * 3 + ch] = 0.5 * m + 0.5 * block[(by * bw + bx) * 3 + ch];
  }
  const img = new ImageData(bw, bh);
  for (let i = 0; i < bw * bh; i++) {
    const fx = feats((i % bw) / bw, Math.floor(i / bw) / bh);
    const sm = [0, 1, 2].map((ch) => Math.max(40, fx.reduce((s, v, k) => s + v * surf[ch][k], 0)));
    const lo = [0, 1, 2].map((ch) => dil[i * 3 + ch]);
    const satLocal = Math.max(...lo) - Math.min(...lo), satSmooth = Math.max(...sm) - Math.min(...sm);
    const dip = (lo[0] + lo[1] + lo[2]) / (sm[0] + sm[1] + sm[2]);
    let useLocal;
    if (strong) useLocal = dip > 0.35 && satLocal - satSmooth < 45;
    else useLocal = dip >= 0.86;
    for (let ch = 0; ch < 3; ch++) img.data[i * 4 + ch] = Math.max(40, Math.min(255, useLocal ? lo[ch] : sm[ch]));
    img.data[i * 4 + 3] = 255;
  }
  // Soften block edges, then scale up with smoothing.
  const small = canvasOf(bw, bh);
  small.getContext('2d').putImageData(img, 0, 0);
  const soft = canvasOf(bw, bh);
  const sctx = soft.getContext('2d');
  if ('filter' in sctx) { sctx.filter = 'blur(1px)'; }
  sctx.drawImage(small, 0, 0);
  const big = canvasOf(w, h);
  const bctx = big.getContext('2d', { willReadFrequently: true });
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(soft, 0, 0, w, h);
  return bctx.getImageData(0, 0, w, h).data;
}

export function applyFilter(canvas, filter, { brightness = 0, contrast = 0 } = {}) {
  const w = canvas.width, h = canvas.height;
  const out = canvasOf(w, h);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0);
  if (filter === 'original' && !brightness && !contrast) return out;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const bg = filter !== 'original' ? lightingMap(d, w, h, filter !== 'clean') : null;
  const local = filter === 'bw' ? localMean(d, bg, w, h) : null;
  const cf = (259 * (contrast * 1.2 + 255)) / (255 * (259 - contrast * 1.2));
  const bAdd = brightness * 1.1;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (bg) {
      r = Math.min(255, (r / bg[i]) * 255);
      g = Math.min(255, (g / bg[i + 1]) * 255);
      b = Math.min(255, (b / bg[i + 2]) * 255);
    }
    switch (filter) {
      case 'magic': {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        const sat = 1.3;
        r = curve(l + (r - l) * sat); g = curve(l + (g - l) * sat); b = curve(l + (b - l) * sat);
        break;
      }
      case 'clean':
        r = curve(r, 0.55); g = curve(g, 0.55); b = curve(b, 0.55);
        break;
      case 'gray': {
        const l = curve(0.299 * r + 0.587 * g + 0.114 * b, 0.7);
        r = g = b = l; break;
      }
      case 'bw': {
        // Local threshold: ink is anything clearly darker than its own neighbourhood, so faint
        // text stays black and large shaded areas do not turn into black blocks.
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        const m = Math.min(250, local[i >> 2]);
        const t = Math.min(m * 0.83, 200);
        const v = l <= t - 18 ? 0 : l >= t + 6 ? 255 : ((l - (t - 18)) / 24) * 255;
        r = g = b = v; break;
      }
      case 'eco': {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        // Lighter ink to save toner, with a smooth blend into white (no blotches).
        const ink = 95 + l * 0.6;
        const k = Math.min(1, Math.max(0, (l - 195) / 40));
        const t = k * k * (3 - 2 * k);
        r = g = b = Math.min(255, ink * (1 - t) + 255 * t); break;
      }
      default: break;
    }
    if (contrast) { r = cf * (r - 128) + 128; g = cf * (g - 128) + 128; b = cf * (b - 128) + 128; }
    if (brightness) { r += bAdd; g += bAdd; b += bAdd; }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** Local mean of the lighting corrected luminance (window about 1/30 of the page). */
function localMean(d, bg, w, h) {
  const n = w * h, L = new Float32Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    L[j] = 0.299 * Math.min(255, (d[i] / bg[i]) * 255) + 0.587 * Math.min(255, (d[i + 1] / bg[i + 1]) * 255) + 0.114 * Math.min(255, (d[i + 2] / bg[i + 2]) * 255);
  }
  const r = Math.max(4, Math.round(Math.max(w, h) / 60));
  const tmp = new Float32Array(n), out = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    let acc = 0; const row = y * w;
    for (let x = -r; x <= r; x++) acc += L[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / (2 * r + 1);
      acc += L[row + Math.min(w - 1, x + r + 1)] - L[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

// S curve that pushes paper to white and ink to rich black.
function curve(v, strength = 1) {
  const n = Math.min(1, Math.max(0, v / 255));
  // White point high enough that light shading and pale colours survive.
  const white = 0.95, black = 0.16 * strength;
  let o = (n - black) / (white - black);
  o = Math.min(1, Math.max(0, o));
  o = o < 0.5 ? 2 * o * o : 1 - 2 * (1 - o) * (1 - o);
  return (n * (1 - strength) + o * strength) * 255;
}

/**
 * Draws signature and stamp images. Positions are relative (0..1) to the page as it looked
 * when the stamp was placed (stamp.rot quarter turns); if the page was rotated afterwards,
 * the stamp turns with the page so it stays on the same spot of the document.
 */
export async function drawStamps(canvas, stamps = [], rotation = 0) {
  if (!stamps.length) return canvas;
  const ctx = canvas.getContext('2d');
  for (const s of stamps) {
    if (s.type !== 'image') continue;
    const img = await loadImage(s.src);
    const k = (((rotation - (s.rot ?? rotation)) % 4) + 4) % 4;
    // size of the page when the stamp was placed
    const ow = k % 2 ? canvas.height : canvas.width, oh = k % 2 ? canvas.width : canvas.height;
    const sw = s.w * ow, sh = sw * (img.naturalHeight / img.naturalWidth);
    let cx = s.x * ow + sw / 2, cy = s.y * oh + sh / 2, W = ow, H = oh;
    for (let i = 0; i < k; i++) { const nx = H - cy, ny = cx; cx = nx; cy = ny; const t = W; W = H; H = t; }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((k * Math.PI) / 2);
    ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
    ctx.restore();
  }
  return canvas;
}

/** Full render of a stored page into its final scanned image. */
export async function renderPage(page, { maxSide = MAX_SIDE } = {}) {
  const img = await loadImage(page.original);
  let c = warpPerspective(img, page.quad, maxSide);
  c = rotate(c, page.rotation || 0);
  c = applyFilter(c, page.filter || 'magic', page.adjust || {});
  await drawStamps(c, page.stamps || [], page.rotation || 0);
  return c;
}
