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

/** Estimates the paper illumination so shadows and uneven light can be removed. */
function backgroundMap(data, w, h) {
  const f = 16;
  const bw = Math.max(1, Math.ceil(w / f)), bh = Math.max(1, Math.ceil(h / f));
  const bg = new Float32Array(bw * bh * 3);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      // brightest ~ 90th percentile inside the block represents paper
      const lum = [];
      const samples = [];
      for (let y = by * f; y < Math.min(h, by * f + f); y += 2) {
        for (let x = bx * f; x < Math.min(w, bx * f + f); x += 2) {
          const i = (y * w + x) * 4;
          lum.push(data[i] + data[i + 1] + data[i + 2]);
          samples.push(i);
        }
      }
      const order = lum.map((v, i) => i).sort((a, b) => lum[a] - lum[b]);
      const pick = samples[order[Math.floor(order.length * 0.9)]] ?? 0;
      const o = (by * bw + bx) * 3;
      bg[o] = data[pick]; bg[o + 1] = data[pick + 1]; bg[o + 2] = data[pick + 2];
    }
  }
  // smooth the map with a max then blur pass to bridge text regions
  const sm = new Float32Array(bg.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) for (let k = 0; k < 3; k++) {
      let s = 0, n = 0, mx = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue;
        const v = bg[(yy * bw + xx) * 3 + k]; s += v; n++; if (v > mx) mx = v;
      }
      sm[(y * bw + x) * 3 + k] = pass === 0 ? mx * 0.6 + (s / n) * 0.4 : s / n;
    }
    bg.set(sm);
  }
  return { bg, bw, bh, f };
}

function sampleBg(map, x, y, k) {
  const { bg, bw, bh, f } = map;
  const gx = Math.min(bw - 1.001, Math.max(0, x / f - 0.5)), gy = Math.min(bh - 1.001, Math.max(0, y / f - 0.5));
  const x0 = gx | 0, y0 = gy | 0, ax = gx - x0, ay = gy - y0;
  const x1 = Math.min(bw - 1, x0 + 1), y1 = Math.min(bh - 1, y0 + 1);
  const a = bg[(y0 * bw + x0) * 3 + k], b = bg[(y0 * bw + x1) * 3 + k];
  const c = bg[(y1 * bw + x0) * 3 + k], d = bg[(y1 * bw + x1) * 3 + k];
  return (a + (b - a) * ax) * (1 - ay) + (c + (d - c) * ax) * ay;
}

export function applyFilter(canvas, filter, { brightness = 0, contrast = 0 } = {}) {
  const w = canvas.width, h = canvas.height;
  const out = canvasOf(w, h);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0);
  if (filter === 'original' && !brightness && !contrast) return out;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const needsBg = filter !== 'original';
  const map = needsBg ? backgroundMap(d, w, h) : null;
  const cf = (259 * (contrast * 1.2 + 255)) / (255 * (259 - contrast * 1.2));
  const bAdd = brightness * 1.1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = d[i], g = d[i + 1], b = d[i + 2];
      if (map) {
        r = Math.min(255, (r / Math.max(40, sampleBg(map, x, y, 0))) * 255);
        g = Math.min(255, (g / Math.max(40, sampleBg(map, x, y, 1))) * 255);
        b = Math.min(255, (b / Math.max(40, sampleBg(map, x, y, 2))) * 255);
      }
      switch (filter) {
        case 'magic': {
          // deepen ink, lift paper, boost color
          const l = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = 1.35;
          r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
          r = curve(r); g = curve(g); b = curve(b);
          break;
        }
        case 'clean':
          r = curve(r, 0.6); g = curve(g, 0.6); b = curve(b, 0.6);
          break;
        case 'gray': {
          const l = curve(0.299 * r + 0.587 * g + 0.114 * b, 0.7);
          r = g = b = l; break;
        }
        case 'bw': {
          const l = 0.299 * r + 0.587 * g + 0.114 * b;
          const v = l < 175 ? Math.max(0, (l - 120) * 1.2) : 255;
          r = g = b = l < 120 ? 0 : v; break;
        }
        case 'eco': {
          const l = 0.299 * r + 0.587 * g + 0.114 * b;
          const v = l > 200 ? 255 : 90 + l * 0.55;
          r = g = b = v; break;
        }
        default: break;
      }
      if (contrast) { r = cf * (r - 128) + 128; g = cf * (g - 128) + 128; b = cf * (b - 128) + 128; }
      if (brightness) { r += bAdd; g += bAdd; b += bAdd; }
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

// S curve that pushes paper to white and ink to rich black.
function curve(v, strength = 1) {
  const n = Math.min(1, Math.max(0, v / 255));
  const white = 0.86, black = 0.18 * strength;
  let o = (n - black) / (white - black);
  o = Math.min(1, Math.max(0, o));
  o = o < 0.5 ? 2 * o * o : 1 - 2 * (1 - o) * (1 - o);
  return (n * (1 - strength) + o * strength) * 255;
}

/** Draws signature / text stamps. Positions are relative to the page (0..1). */
export async function drawStamps(canvas, stamps = []) {
  if (!stamps.length) return canvas;
  const ctx = canvas.getContext('2d');
  for (const s of stamps) {
    if (s.type === 'image') {
      const img = await loadImage(s.src);
      const w = s.w * canvas.width;
      const h = w * (img.naturalHeight / img.naturalWidth);
      ctx.drawImage(img, s.x * canvas.width, s.y * canvas.height, w, h);
    } else if (s.type === 'text') {
      const size = s.size * canvas.width;
      ctx.font = `600 ${size}px Manrope, system-ui, sans-serif`;
      ctx.fillStyle = s.color || '#0b0b3b';
      ctx.textBaseline = 'top';
      ctx.fillText(s.text, s.x * canvas.width, s.y * canvas.height);
    }
  }
  return canvas;
}

/** Full render of a stored page into its final scanned image. */
export async function renderPage(page, { maxSide = MAX_SIDE } = {}) {
  const img = await loadImage(page.original);
  let c = warpPerspective(img, page.quad, maxSide);
  c = rotate(c, page.rotation || 0);
  c = applyFilter(c, page.filter || 'magic', page.adjust || {});
  await drawStamps(c, page.stamps || []);
  return c;
}
