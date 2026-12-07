// Codexus Edge AI: finds the document outline in a photo and returns four corners
// (normalized 0..1, order: top left, top right, bottom right, bottom left).
//
// Pipeline
//  1. Candidates come from several independent views of the image: edge maps at three
//     sensitivities, a brightness mask and a low saturation (paper colour) mask.
//  2. Every candidate quadrilateral is scored by how well real straight edges run along
//     all four sides (edge direction aware), by the contrast across its border and by shape.
//  3. For still photos the winning outline is refined: each side is re-fitted to the exact
//     edge line at high resolution with sub pixel accuracy, then the corners are intersected.
//
// OpenCV (WebAssembly) is loaded on demand and runs fully offline. If it cannot load, a
// built in pure JavaScript candidate finder is used instead.

let cv = null;
let loading = null;

export function detectorReady() { return !!cv; }

export function initDetector() {
  if (cv) return Promise.resolve(true);
  if (loading) return loading;
  loading = new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(false);
    const s = document.createElement('script');
    s.src = new URL('./vendor/opencv.js', document.baseURI).href;
    s.async = true;
    s.onload = () => {
      const started = Date.now();
      let waitingOnPromise = false;
      const poll = () => {
        const c = window.cv;
        if (c && c.Mat && c.findContours) { cv = c; resolve(true); return; }
        // Newer OpenCV builds expose a promise that resolves to the module.
        if (c && typeof c.then === 'function' && !waitingOnPromise) {
          waitingOnPromise = true;
          c.then((m) => {
            if (m && m.Mat && m.findContours) { window.cv = m; cv = m; resolve(true); }
          }, () => {});
        }
        if (Date.now() - started > 20000) { resolve(false); return; }
        setTimeout(poll, 30);
      };
      poll();
    };
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return loading;
}

// ---------------------------------------------------------------------------
// Public API

/** Returns the four normalized corners, or null when no document is found. */
export function detectDocument(source, work = 900, opts = {}) {
  const r = detectDocumentDetailed(source, { work, ...opts });
  return r ? r.quad : null;
}

/**
 * Detailed detection. Options:
 *  work    longest side budget (the live preview uses a small value)
 *  refine  re-fit edges at high resolution (default true for work >= 600)
 *  prior   a previous quad, used to prefer a consistent result in the live preview
 */
export function detectDocumentDetailed(source, { work = 900, refine, prior = null, debug = null } = {}) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh) return null;
  const doRefine = refine == null ? work >= 600 : refine;

  const findSide = Math.min(work >= 600 ? 560 : 400, Math.max(sw, sh));
  const small = grab(source, sw, sh, findSide);
  const img = prepare(small);
  img.fast = work < 600;

  const tight = Math.max(1, Math.round(img.diag / 400));
  const loose = Math.max(2, Math.round(img.diag * 0.012));
  const pick = (list) => {
    // Stage 1: tolerant scoring of every candidate to build a shortlist.
    const shortlist = [];
    for (const q of list) {
      const s = scoreQuad(q, img, prior, loose);
      if (s) shortlist.push({ quad: q, ...s });
    }
    shortlist.sort((a, b) => b.score - a.score);
    // Stage 2: snap the best few onto the actual edges, then score strictly.
    let top = null;
    for (const c of shortlist.slice(0, img.fast ? 4 : 10)) {
      const options = [c.quad];
      const snapped = snapQuad(c.quad, img);
      if (snapped) options.push(snapped);
      for (const q of options) {
        const s = scoreQuad(q, img, prior, tight);
        if (s && (!top || s.score > top.score)) top = { quad: q, ...s };
      }
    }
    return top;
  };
  const cands = cv ? candidatesCV(small, img) : candidatesJS(img);
  // Closed outlines first (they describe whole regions), straight line outlines second.
  let best = pick(cands);
  const convincing = (b) => b && b.support >= 0.62 && b.contrast >= 0.35 && b.paper >= 0.6;
  if (!convincing(best) && img.lineCands && img.lineCands.length) {
    const alt = pick(img.lineCands);
    if (alt && (!best || alt.score > best.score * 1.1)) best = alt;
  }
  // Grow sides that stopped at a printed line or a shadow while the same paper continues.
  if (best && img.lines && img.lines.length && TUNE.grow) {
    const grown = growQuad(best.quad, img);
    if (grown) {
      const s2 = scoreQuad(grown, img, prior, tight);
      if (s2 && s2.support >= best.support * 0.85) best = { quad: grown, ...s2, score: Math.max(s2.score, best.score) };
    }
  }
  if (debug) {
    debug.candidates = cands.length + ((img.lineCands || []).length);
    cands.push(...(img.lineCands || []));
    debug.best = best && { score: best.score, support: best.support, contrast: best.contrast, paper: best.paper };
    debug.gRef = img.gRef;
    if (debug.truth) {
      const tq = debug.truth.map(([x, y]) => [x * (img.w - 1), y * (img.h - 1)]);
      debug.truthScore = scoreQuad(tq, img, null);
      debug.truthFound = cands.some((q) => q.every((p, i) => Math.hypot(p[0] - tq[i][0], p[1] - tq[i][1]) < img.diag * 0.02));
    }
  }
  // Accept when real edges clearly run along the outline; weak contrast (white paper on a
  // white desk) is fine as long as all four sides are well supported.
  if (!isDocument(best)) return null;

  let quad = best.quad.map(([x, y]) => [x / (img.w - 1), y / (img.h - 1)]);
  if (doRefine) {
    const refSide = Math.min(1600, Math.max(sw, sh));
    const big = refSide > findSide * 1.2 ? prepare(grab(source, sw, sh, refSide)) : img;
    const refined = refineQuad(quad, big);
    if (refined) quad = refined;
  }
  quad = quad.map(([x, y]) => [clamp01(x), clamp01(y)]);
  return { quad, score: best.score, support: best.support, contrast: best.contrast, area: best.area };
}

// ---------------------------------------------------------------------------
// Image preparation

function grab(source, sw, sh, side) {
  const s = Math.min(1, side / Math.max(sw, sh));
  const w = Math.max(8, Math.round(sw * s)), h = Math.max(8, Math.round(sh * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

function prepare(imageData) {
  const { width: w, height: h, data } = imageData;
  const gray = new Float32Array(w * h);
  const sat = new Float32Array(w * h);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    gray[j] = 0.299 * r + 0.587 * g + 0.114 * b;
    sat[j] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  const blur = boxBlur(boxBlur(gray, w, h, 1), w, h, 1);
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = blur[i - w - 1], b = blur[i - w], c = blur[i - w + 1];
      const d = blur[i - 1], f = blur[i + 1];
      const g = blur[i + w - 1], hh = blur[i + w], k = blur[i + w + 1];
      const X = (c + 2 * f + k) - (a + 2 * d + g);
      const Y = (g + 2 * hh + k) - (a + 2 * b + c);
      gx[i] = X; gy[i] = Y; mag[i] = Math.hypot(X, Y);
    }
  }
  const smp = [];
  for (let i = 0; i < mag.length; i += 7) smp.push(mag[i]);
  smp.sort((a, b) => a - b);
  const gRef = Math.min(220, Math.max(14, smp[Math.floor(smp.length * 0.97)] || 40));
  return { w, h, gray, blur, sat, gx, gy, mag, gRef, diag: Math.hypot(w, h) };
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

// ---------------------------------------------------------------------------
// Candidate generation with OpenCV

function candidatesCV(imageData, img) {
  const out = [];
  const mats = [];
  const keep = (m) => { mats.push(m); return m; };
  try {
    const src = keep(cv.matFromImageData(imageData));
    const gray = keep(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    const blur = keep(new cv.Mat());
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    const k3 = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    const k5 = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5)));

    // Edge maps: automatic, very sensitive (low contrast scenes) and conservative.
    const med = median(blur.data);
    const autoLo = Math.max(8, 0.33 * med * 0.5), autoHi = Math.max(24, Math.min(255, 0.66 * med * 0.5 + 30));
    for (const [lo, hi] of img.fast ? [[autoLo, autoHi]] : [[autoLo, autoHi], [6, 18], [25, 75]]) {
      const e = new cv.Mat();
      try {
        cv.Canny(blur, e, lo, hi, 3, true);
        cv.dilate(e, e, k3, new cv.Point(-1, -1), 1);
        collect(e, cv.RETR_LIST, out, img);
      } finally { e.delete(); }
    }

    // Straight lines: robust to clutter and to edges that are only partly visible.
    // Kept apart as a second tier, used when no closed outline is convincing.
    const lineOut = [];
    lineCandidates(blur, img, lineOut);
    img.lineCands = dedupe(lineOut, img);

    // Bright regions: paper is usually lighter than its surroundings.
    const th = keep(new cv.Mat());
    cv.threshold(blur, th, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    cv.morphologyEx(th, th, cv.MORPH_OPEN, k5);
    collect(th, cv.RETR_EXTERNAL, out, img);

    // Neutral colour regions: paper has low saturation, wood and cloth usually do not.
    const satBytes = new Uint8Array(img.sat.length);
    for (let i = 0; i < satBytes.length; i++) satBytes[i] = Math.min(255, img.sat[i] * 2);
    const satMat = keep(cv.matFromArray(img.h, img.w, cv.CV_8UC1, satBytes));
    cv.GaussianBlur(satMat, satMat, new cv.Size(5, 5), 0);
    const ts = keep(new cv.Mat());
    cv.threshold(satMat, ts, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
    cv.morphologyEx(ts, ts, cv.MORPH_OPEN, k5);
    collect(ts, cv.RETR_EXTERNAL, out, img);
  } finally {
    for (const m of mats) { try { m.delete(); } catch { /* already freed */ } }
  }
  return dedupe(out, img);
}

function lineCandidates(blur, img, out) {
  // Each edge map gets its own line shortlist, so a strongly patterned background in one
  // map cannot crowd the page edges out of every shortlist.
  const configs = img.fast
    ? [[14, 42, 30, 0.07]]
    : [[14, 42, 30, 0.07], [10, 30, 24, 0.04], [30, 90, 24, 0.04]];
  for (const [lo, hi, votes, minLen] of configs) {
    const segs = [];
    const e = new cv.Mat(), lines = new cv.Mat();
    try {
      cv.Canny(blur, e, lo, hi, 3, true);
      cv.HoughLinesP(e, lines, 1, Math.PI / 180, votes, img.diag * minLen, img.diag * 0.03);
      const d = lines.data32S;
      // Read every segment whatever the matrix layout (rows or columns, by OpenCV version).
      for (let i = 0; i + 3 < d.length; i += 4) segs.push([d[i], d[i + 1], d[i + 2], d[i + 3]]);
    } finally { e.delete(); lines.delete(); }
    quadsFromSegments(segs, img, out);
  }
}

function quadsFromSegments(segs, img, out) {
  // Merge collinear segments into full lines (normal form theta, rho).
  const groups = [];
  for (const [x1, y1, x2, y2] of segs) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    let th = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
    let rho = x1 * Math.cos(th) + y1 * Math.sin(th);
    if (rho < 0) { rho = -rho; th += Math.PI; }
    th = ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const g = groups.find((G) => {
      let dt = Math.abs(G.th - th); dt = Math.min(dt, 2 * Math.PI - dt);
      return dt < 0.05 && Math.abs(G.rho - rho) < img.diag * 0.012;
    });
    if (g) { g.pts.push([x1, y1, len], [x2, y2, len]); g.w += len; g.th = (g.th * (g.w - len) + th * len) / g.w; g.rho = (g.rho * (g.w - len) + rho * len) / g.w; }
    else groups.push({ th, rho, w: len, pts: [[x1, y1, len], [x2, y2, len]] });
  }
  groups.sort((a, b) => b.w - a.w);
  const lines = groups.slice(0, img.fast ? 16 : 20).map((g) => {
    const L = fitLine(g.pts.map(([x, y, w]) => ({ x, y, g: w })));
    return L ? { ...L, w: g.w } : null;
  }).filter(Boolean);
  (img.lines = img.lines || []).push(...lines);
  // The image borders act as lines when the page runs off the frame.
  const W = img.w - 1, H = img.h - 1;
  lines.push({ px: 0, py: 0, dx: 1, dy: 0, border: true }, { px: 0, py: H, dx: 1, dy: 0, border: true },
    { px: 0, py: 0, dx: 0, dy: 1, border: true }, { px: W, py: 0, dx: 0, dy: 1, border: true });

  const angle = (a, b) => { const c = Math.abs(a.dx * b.dx + a.dy * b.dy); return Math.acos(Math.min(1, c)); };
  const distTo = (L, x, y) => Math.abs((x - L.px) * -L.dy + (y - L.py) * L.dx);
  const pairs = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j];
      if (a.border && b.border) continue;
      if (angle(a, b) > 0.5) continue;
      if (distTo(a, b.px, b.py) < img.diag * 0.1) continue;
      pairs.push([a, b]);
    }
  }
  // Strongest pairs first, so the best combinations are always tried.
  const pw = (p) => (p[0].w || 0) + (p[1].w || 0);
  pairs.sort((a, b) => pw(b) - pw(a));
  const borderPairs = [[lines[lines.length - 4], lines[lines.length - 3]], [lines[lines.length - 2], lines[lines.length - 1]]];
  const all = pairs.slice(0, img.fast ? 40 : 60).concat(borderPairs);
  const margin = img.diag * 0.02;
  const cap = img.fast ? 900 : 2000;
  let made = 0;
  for (let i = 0; i < all.length && made < cap; i++) {
    for (let j = i + 1; j < all.length && made < cap; j++) {
      const [a1, a2] = all[i], [b1, b2] = all[j];
      if (angle(a1, b1) < 0.6) continue;
      const pts = [intersect(a1, b1), intersect(b1, a2), intersect(a2, b2), intersect(b2, a1)];
      if (pts.some((p) => !p || p[0] < -margin || p[1] < -margin || p[0] > W + margin || p[1] > H + margin)) continue;
      const q = orderCorners(pts.map(([x, y]) => [Math.min(W, Math.max(0, x)), Math.min(H, Math.max(0, y))]));
      if (polyArea(q) < img.w * img.h * 0.04) continue;
      out.push(q); made++;
    }
  }
}

function collect(binary, mode, out, img) {
  const contours = new cv.MatVector();
  const hier = new cv.Mat();
  try {
    cv.findContours(binary, contours, hier, mode, cv.CHAIN_APPROX_SIMPLE);
    const minArea = img.w * img.h * 0.04;
    const n = contours.size();
    const list = [];
    for (let i = 0; i < n; i++) {
      const c = contours.get(i);
      const hull = new cv.Mat();
      cv.convexHull(c, hull, false, true);
      const area = cv.contourArea(hull);
      if (area >= minArea) list.push({ hull, area }); else hull.delete();
      c.delete();
    }
    list.sort((a, b) => b.area - a.area);
    list.slice(0, 12).forEach(({ hull }) => {
      const q = quadFromHull(hull);
      if (q) out.push(q);
    });
    list.forEach(({ hull }) => hull.delete());
  } finally {
    contours.delete(); hier.delete();
  }
}

function quadFromHull(hull) {
  const peri = cv.arcLength(hull, true);
  for (const e of [0.015, 0.02, 0.03, 0.045, 0.06, 0.08, 0.1]) {
    const approx = new cv.Mat();
    cv.approxPolyDP(hull, approx, e * peri, true);
    const rows = approx.data32S.length / 2;
    if (rows === 4) {
      const d = approx.data32S;
      const q = [[d[0], d[1]], [d[2], d[3]], [d[4], d[5]], [d[6], d[7]]];
      approx.delete();
      return orderCorners(q);
    }
    approx.delete();
    if (rows < 4) break;
  }
  const pts = [];
  for (let i = 0; i + 1 < hull.data32S.length; i += 2) pts.push([hull.data32S[i], hull.data32S[i + 1]]);
  return pts.length >= 4 ? bestQuad(pts) : null;
}

function median(u8) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < u8.length; i++) hist[u8[i]]++;
  let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= u8.length / 2) return v; }
  return 128;
}

function dedupe(list, img) {
  const out = [];
  const tol = img.diag * 0.012;
  for (const q of list) {
    if (!out.some((o) => q.every((p, i) => Math.hypot(p[0] - o[i][0], p[1] - o[i][1]) < tol))) out.push(q);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fallback candidate generation without OpenCV (brightness and saturation masks)

function candidatesJS(img) {
  const out = [];
  for (const channel of ['bright', 'neutral']) {
    const vals = channel === 'bright' ? img.blur : img.sat.map((v) => 255 - Math.min(255, v * 2));
    const t = otsu(vals);
    const mask = new Uint8Array(img.w * img.h);
    for (let i = 0; i < mask.length; i++) mask[i] = vals[i] > t ? 1 : 0;
    for (const comp of components(mask, img.w, img.h, img.w * img.h * 0.04)) {
      const hull = convexHull(comp);
      if (hull.length >= 4) { const q = bestQuad(hull); if (q) out.push(q); }
    }
  }
  return dedupe(out, img);
}

function otsu(vals) {
  const hist = new Float64Array(256);
  for (const v of vals) hist[Math.min(255, Math.max(0, v | 0))]++;
  const total = vals.length;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += i * hist[i];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; thr = i; }
  }
  return thr;
}

function components(mask, w, h, minCount) {
  const label = new Int32Array(w * h), stack = new Int32Array(w * h);
  const found = []; let id = 0;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    id++; let sp = 0, count = 0; const border = [];
    stack[sp++] = s; label[s] = id;
    while (sp) {
      const p = stack[--sp]; count++;
      const x = p % w, y = (p / w) | 0; let edge = false;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q < 0 || !mask[q]) { edge = true; continue; }
        if (!label[q]) { label[q] = id; stack[sp++] = q; }
      }
      if (edge) border.push([x, y]);
    }
    if (count >= minCount) found.push(border);
  }
  return found.sort((a, b) => b.length - a.length).slice(0, 4);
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

// Largest quadrilateral built from hull extremes over many orientations.
function bestQuad(hull) {
  let best = null, bestArea = 0;
  for (let deg = 0; deg < 90; deg += 3) {
    const t = (deg * Math.PI) / 180;
    const q = [t + Math.PI * 1.25, t + Math.PI * 1.75, t + Math.PI * 0.25, t + Math.PI * 0.75].map((a) => {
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
  let start = 0, bestV = Infinity;
  sorted.forEach((p, i) => { const v = p[0] + p[1]; if (v < bestV) { bestV = v; start = i; } });
  return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]);
}

// ---------------------------------------------------------------------------
// Scoring

function sample(arr, img, x, y) {
  const xi = Math.min(img.w - 1, Math.max(0, Math.round(x)));
  const yi = Math.min(img.h - 1, Math.max(0, Math.round(y)));
  return arr[yi * img.w + xi];
}

/** How strongly a real edge, parallel to the side, runs along segment a to b (0..1). */
function sideSupport(a, b, img, search) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const n = Math.max(16, Math.min(80, Math.round(len / 4)));
  let sum = 0, hits = 0;
  for (let i = 0; i < n; i++) {
    const t = 0.06 + (0.88 * i) / (n - 1);
    const px = a[0] + dx * t, py = a[1] + dy * t;
    let bestG = 0;
    for (let o = -search; o <= search; o++) {
      const x = px + nx * o, y = py + ny * o;
      const g = Math.abs(sample(img.gx, img, x, y) * nx + sample(img.gy, img, x, y) * ny);
      if (g > bestG) bestG = g;
    }
    const v = Math.min(1, bestG / img.gRef);
    sum += v; if (v > 0.3) hits++;
  }
  return 0.5 * (sum / n) + 0.5 * (hits / n);
}

function onBorder(a, b, img) {
  const m = Math.max(3, img.diag * 0.012);
  return (a[0] < m && b[0] < m) || (a[1] < m && b[1] < m) ||
    (a[0] > img.w - 1 - m && b[0] > img.w - 1 - m) || (a[1] > img.h - 1 - m && b[1] > img.h - 1 - m);
}

function angleAt(p, a, b) {
  const v1 = [a[0] - p[0], a[1] - p[1]], v2 = [b[0] - p[0], b[1] - p[1]];
  const c = (v1[0] * v2[0] + v1[1] * v2[1]) / ((Math.hypot(...v1) * Math.hypot(...v2)) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

function isConvex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < 1e-6) return false;
    if (!sign) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) return false;
  }
  return true;
}

/**
 * Final decision: is this really a document? Real edges must run along the outline, and
 * the inside must look like paper. Weak contrast (white paper on a white desk) is only
 * accepted with very clear paper and edge evidence, so empty scenes are not mistaken.
 */
function isDocument(b) {
  if (!b || b.support < 0.6) return false;
  if (b.contrast >= 0.5 && b.paper >= 0.3) return true;
  if (b.contrast >= 0.15 && b.paper >= 0.45) return true;
  return b.support >= 0.85 && b.paper >= 0.8 && !b.borderSides;
}

// Scoring weights, tuned on a labelled test set (see tests/README.md).
const TUNE = { sup: 1.6, c0: 0.6, area: 0.35, p0: 0.5, pexp: 1, grow: true };

function scoreQuad(q, img, prior, search = Math.max(1, Math.round(img.diag / 400))) {
  if (!isConvex(q)) return null;
  const area = polyArea(q) / (img.w * img.h);
  if (area < 0.04 || area > 0.995) return null;
  for (let i = 0; i < 4; i++) {
    const ang = angleAt(q[i], q[(i + 3) % 4], q[(i + 1) % 4]);
    if (ang < 40 || ang > 140) return null;
  }
  const lens = [0, 1, 2, 3].map((i) => Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1]));
  if (Math.min(...lens) < img.diag * 0.05) return null;
  if (lens[0] / lens[2] > 3 || lens[2] / lens[0] > 3 || lens[1] / lens[3] > 3 || lens[3] / lens[1] > 3) return null;

  let borderSides = 0;
  const sup = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    if (onBorder(a, b, img)) { borderSides++; sup.push(0.55); } else sup.push(sideSupport(a, b, img, search));
  }
  if (borderSides > 2) return null;
  const support = 0.6 * Math.min(...sup) + 0.4 * (sup.reduce((s, v) => s + v, 0) / 4);

  // Contrast across the border: medians of an inside band versus an outside band.
  // Medians ignore text, so a printed rule inside the page (paper on both sides) scores near zero.
  const off = Math.max(2, img.diag * 0.012);
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const med = (arr) => { const a = arr.slice().sort((x, y) => x - y); return a[a.length >> 1]; };
  const diffs = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    if (onBorder(a, b, img)) continue;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len, ny = dx / len;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }
    const inL = [], outL = [], inS = [], outS = [];
    for (let t = 0.08; t <= 0.92; t += 0.035) {
      const px = a[0] + dx * t, py = a[1] + dy * t;
      for (const k of [1, 2]) {
        const ix = px + nx * off * k, iy = py + ny * off * k, ox = px - nx * off * k, oy = py - ny * off * k;
        inL.push(sample(img.blur, img, ix, iy)); inS.push(sample(img.sat, img, ix, iy));
        outL.push(sample(img.blur, img, ox, oy)); outS.push(sample(img.sat, img, ox, oy));
      }
    }
    diffs.push((med(inL) - med(outL)) - 0.6 * (med(inS) - med(outS)));
  }
  // Every real side separates paper from background, so each needs its own contrast.
  // A printed rule or separator inside the page has paper on both sides and scores near zero.
  const meanDiff = diffs.length ? diffs.reduce((s, v) => s + v, 0) / diffs.length : 0;
  const sgn = Math.sign(meanDiff) || 1;
  const per = diffs.map((d) => Math.max(0, Math.min(1, (d * sgn) / 30)));
  const contrast = per.length ? 0.4 * (per.reduce((s, v) => s + v, 0) / per.length) + 0.6 * Math.min(...per) : 0.3;
  const brighterInside = meanDiff > 0 ? 1 : 0.75;

  const paper = paperness(q, img);
  const T = TUNE;
  let score = Math.pow(support, T.sup) * (T.c0 + (1 - T.c0) * contrast) * brighterInside * Math.pow(area, T.area) * (T.p0 + (1 - T.p0) * Math.pow(paper, T.pexp));
  if (borderSides) score *= 0.85;
  if (prior) {
    const pq = prior.map(([x, y]) => [x * (img.w - 1), y * (img.h - 1)]);
    const d = Math.max(...q.map((p, i) => Math.hypot(p[0] - pq[i][0], p[1] - pq[i][1]))) / img.diag;
    if (d < 0.04) score *= 1.15;
  }
  return { score, support, contrast, area, paper, borderSides };
}

/**
 * How much the inside looks like a sheet of paper: a mostly even, low colour surface
 * (text and small graphics are fine). A patch of patterned cloth or wood scores low.
 */
function paperness(q, img) {
  const vals = [];
  // Jittered sampling so a regular pattern (checks, tiles) cannot line up with the grid.
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let ia = 0; ia < 12; ia++) {
    for (let ib = 0; ib < 12; ib++) {
      const a = 0.1 + (ia + rnd()) * (0.8 / 12), b = 0.1 + (ib + rnd()) * (0.8 / 12);
      const top = [q[0][0] + (q[1][0] - q[0][0]) * a, q[0][1] + (q[1][1] - q[0][1]) * a];
      const bot = [q[3][0] + (q[2][0] - q[3][0]) * a, q[3][1] + (q[2][1] - q[3][1]) * a];
      const x = top[0] + (bot[0] - top[0]) * b, y = top[1] + (bot[1] - top[1]) * b;
      vals.push([sample(img.blur, img, x, y), sample(img.sat, img, x, y)]);
    }
  }
  const lum = vals.map((v) => v[0]).sort((x, y) => x - y);
  const base = lum[Math.floor(lum.length * 0.75)]; // paper background is the bright majority
  let good = 0;
  for (const [l, sat] of vals) if (Math.abs(l - base) < 32 && sat < 45) good++;
  return good / vals.length;
}

// ---------------------------------------------------------------------------
// Sub pixel refinement of each side at high resolution

function paperBase(q, img) {
  const lum = [];
  for (let a = 0.15; a <= 0.85; a += 0.1) for (let b = 0.15; b <= 0.85; b += 0.1) {
    const top = [q[0][0] + (q[1][0] - q[0][0]) * a, q[0][1] + (q[1][1] - q[0][1]) * a];
    const bot = [q[3][0] + (q[2][0] - q[3][0]) * a, q[3][1] + (q[2][1] - q[3][1]) * a];
    lum.push(sample(img.blur, img, top[0] + (bot[0] - top[0]) * b, top[1] + (bot[1] - top[1]) * b));
  }
  lum.sort((x, y) => x - y);
  return lum[Math.floor(lum.length * 0.75)];
}

/** Fraction of paper looking samples in the strip between segment a-b and segment c-d. */
function stripPaper(a, b, c, d, img, base) {
  let good = 0, n = 0;
  for (let u = 0.1; u <= 0.9; u += 0.1) {
    const p = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    const r = [c[0] + (d[0] - c[0]) * u, c[1] + (d[1] - c[1]) * u];
    for (let v = 0.2; v <= 0.8; v += 0.2) {
      const x = p[0] + (r[0] - p[0]) * v, y = p[1] + (r[1] - p[1]) * v;
      const l = sample(img.blur, img, x, y), sat = sample(img.sat, img, x, y);
      if (l > base - 45 && sat < 45) good++;
      n++;
    }
  }
  return good / n;
}

function growQuad(q0, img) {
  let q = q0.map((p) => p.slice());
  let changed = false;
  const W = img.w - 1, H = img.h - 1, margin = img.diag * 0.02;
  const tight = Math.max(1, Math.round(img.diag / 400));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      if (onBorder(a, b, img)) continue;
      const side = lineThrough(a, b);
      const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      let nx = -side.dy, ny = side.dx;
      if ((mx - cx) * nx + (my - cy) * ny < 0) { nx = -nx; ny = -ny; } // outward
      const extent = Math.hypot(mx - cx, my - cy);
      const base = paperBase(q, img);
      const prev = lineThrough(q[(i + 3) % 4], q[i]), next = lineThrough(q[(i + 1) % 4], q[(i + 2) % 4]);
      let pick = null, pickD = 0;
      for (const L of img.lines) {
        if (Math.acos(Math.min(1, Math.abs(L.dx * side.dx + L.dy * side.dy))) > 0.12) continue;
        const d = (L.px - mx) * nx + (L.py - my) * ny - ((L.px - mx) * L.dx + (L.py - my) * L.dy) * (L.dx * nx + L.dy * ny);
        if (d < img.diag * 0.012 || d > extent * 0.7) continue;
        const p1 = intersect(prev, L), p2 = intersect(L, next);
        if (!p1 || !p2) continue;
        if ([p1, p2].some((p) => p[0] < -margin || p[1] < -margin || p[0] > W + margin || p[1] > H + margin)) continue;
        const nq = q.map((p) => p.slice());
        nq[i] = [Math.min(W, Math.max(0, p1[0])), Math.min(H, Math.max(0, p1[1]))];
        nq[(i + 1) % 4] = [Math.min(W, Math.max(0, p2[0])), Math.min(H, Math.max(0, p2[1]))];
        if (!isConvex(nq)) continue;
        if (stripPaper(a, b, nq[i], nq[(i + 1) % 4], img, base) < 0.7) continue;
        if (sideSupport(nq[i], nq[(i + 1) % 4], img, tight) < 0.5) continue;
        if (d > pickD) { pickD = d; pick = nq; }
      }
      if (pick) { q = pick; changed = true; }
    }
  }
  return changed ? q : null;
}

/** Snaps a candidate (pixel coordinates) onto nearby edges at the same resolution. */
function snapQuad(q, img) {
  const n = q.map(([x, y]) => [x / (img.w - 1), y / (img.h - 1)]);
  const r = refineQuad(n, img, 0.02);
  return r ? r.map(([x, y]) => [x * (img.w - 1), y * (img.h - 1)]) : null;
}

function refineQuad(quad, img, reach = 0.012) {
  const q = quad.map(([x, y]) => [x * (img.w - 1), y * (img.h - 1)]);
  const range = Math.max(4, Math.round(img.diag * reach));
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    if (onBorder(a, b, img)) { lines.push(lineThrough(a, b)); continue; }
    lines.push(fitSide(a, b, img, range) || lineThrough(a, b));
  }
  const out = [];
  for (let i = 0; i < 4; i++) {
    const p = intersect(lines[(i + 3) % 4], lines[i]);
    if (!p) return null;
    if (Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) > img.diag * (reach * 2.5)) return null;
    out.push(p);
  }
  if (!isConvex(out)) return null;
  return out.map(([x, y]) => [x / (img.w - 1), y / (img.h - 1)]);
}

function lineThrough(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  return { px: a[0], py: a[1], dx: dx / len, dy: dy / len };
}

function fitSide(a, b, img, range) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const n = Math.max(20, Math.min(120, Math.round(len / 6)));
  let maxG = 0;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const t = 0.08 + (0.84 * i) / (n - 1);
    const px = a[0] + dx * t, py = a[1] + dy * t;
    const prof = [];
    for (let o = -range; o <= range; o++) {
      const x = px + nx * o, y = py + ny * o;
      prof.push(Math.abs(sample(img.gx, img, x, y) * nx + sample(img.gy, img, x, y) * ny));
    }
    let bestO = 0, bestG = -1;
    for (let k = 1; k < prof.length - 1; k++) if (prof[k] > bestG) { bestG = prof[k]; bestO = k; }
    const gm = prof[bestO - 1] ?? bestG, gp = prof[bestO + 1] ?? bestG;
    const den = gm - 2 * bestG + gp;
    const sub = den !== 0 ? (0.5 * (gm - gp)) / den : 0;
    const o = bestO - range + Math.max(-0.5, Math.min(0.5, sub));
    raw.push({ x: px + nx * o, y: py + ny * o, g: bestG });
    if (bestG > maxG) maxG = bestG;
  }
  const pts = raw.filter((r) => r.g > maxG * 0.35 && r.g > img.gRef * 0.12);
  if (pts.length < n * 0.4) return null;
  let line = fitLine(pts);
  for (let iter = 0; iter < 3 && line; iter++) {
    const tol = Math.max(1.2, img.diag * 0.0025) * (3 - iter);
    const inl = pts.filter((p) => Math.abs((p.x - line.px) * -line.dy + (p.y - line.py) * line.dx) < tol);
    if (inl.length < n * 0.35) break;
    line = fitLine(inl);
  }
  return line;
}

function fitLine(pts) {
  let sw = 0, mx = 0, my = 0;
  for (const p of pts) { sw += p.g; mx += p.x * p.g; my += p.y * p.g; }
  if (!sw) return null;
  mx /= sw; my /= sw;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { const ex = p.x - mx, ey = p.y - my; sxx += p.g * ex * ex; syy += p.g * ey * ey; sxy += p.g * ex * ey; }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { px: mx, py: my, dx: Math.cos(theta), dy: Math.sin(theta) };
}

function intersect(l1, l2) {
  const den = l1.dx * l2.dy - l1.dy * l2.dx;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / den;
  return [l1.px + l1.dx * t, l1.py + l1.dy * t];
}

// ---------------------------------------------------------------------------
// Helpers used by the camera

/** Laplacian variance on a small grayscale copy: higher means sharper. */
export function sharpness(source) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw) return 0;
  const { width: w, height: h, data } = grab(source, sw, sh, 320);
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  let sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    sum += l; sum2 += l * l; n++;
  }
  const m = sum / n;
  return sum2 / n - m * m;
}

export const fullQuad = () => [[0, 0], [1, 0], [1, 1], [0, 1]];
export const insetQuad = (m = 0.06) => [[m, m], [1 - m, m], [1 - m, 1 - m], [m, 1 - m]];
