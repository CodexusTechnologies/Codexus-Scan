// Auto capture decision logic, kept separate from the camera screen so it can be tested.
//
// A photo is taken only when all of these are true:
//  * a document has been found continuously for the hold time (about one second)
//  * its corners have stayed still (no hand shake or movement)
//  * it is big enough in the frame to give a sharp scan
//  * the picture is in focus (sharpness close to the best seen recently)
// After a capture in batch mode it waits until the page really changes (removed, turned,
// moved or replaced) before it can capture again, so the same page is never taken twice.

export const HINTS = {
  searching: 'Point the camera at a document',
  tooSmall: 'Move closer to the document',
  steadying: 'Hold steady',
  focusing: 'Hold still while focusing',
  ready: 'Capturing',
  waitNext: 'Captured. Place the next page',
  manual: 'Tap the shutter to capture'
};

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const quadMove = (a, b) => Math.max(...a.map((p, i) => dist(p, b[i])));

function area(q) {
  let s = 0;
  for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; s += x1 * y2 - x2 * y1; }
  return Math.abs(s) / 2;
}

export class AutoCapture {
  constructor({ holdMs = 1000, moveTol = 0.014, minArea = 0.1, lostMs = 350 } = {}) {
    Object.assign(this, { holdMs, moveTol, minArea, lostMs });
    this.reset();
  }

  reset() {
    this.history = [];         // recent { t, quad }
    this.steadySince = null;
    this.lastSeen = 0;
    this.sharp = [];           // recent sharpness values
    this.armed = true;
    this.captured = null;      // { quad, signature, t }
  }

  /** Call after every capture. signature: small grayscale thumbnail of the frame. */
  markCaptured(quad, signature, now) {
    this.armed = false;
    this.captured = { quad, signature, t: now };
    this.history = [];
    this.steadySince = null;
  }

  /**
   * now: time in ms, quad: detected corners (normalized) or null,
   * sharpness: number or null (only needed while steadying), signature: optional thumbnail.
   * Returns { state, progress, fire }.
   */
  update(now, quad, { sharpness = null, signature = null, auto = true } = {}) {
    if (quad) this.lastSeen = now;
    const lost = !quad && now - this.lastSeen > this.lostMs;

    // Waiting for the next page after a capture.
    if (!this.armed) {
      const c = this.captured;
      const changed = lost ||
        (quad && quadMove(quad, c.quad) > 0.08) ||
        (signature && c.signature && signatureDiff(signature, c.signature) > 14);
      if (changed && now - c.t > 600) { this.armed = true; this.history = []; this.steadySince = null; }
      else return { state: 'waitNext', progress: 0, fire: false };
    }

    if (!quad) {
      if (lost) { this.history = []; this.steadySince = null; }
      return { state: 'searching', progress: 0, fire: false };
    }
    if (!auto) return { state: 'manual', progress: 0, fire: false };
    if (area(quad) < this.minArea) {
      this.history = []; this.steadySince = null;
      return { state: 'tooSmall', progress: 0, fire: false };
    }

    // Stability: every recent position within tolerance of the current one.
    this.history.push({ t: now, quad });
    this.history = this.history.filter((h) => now - h.t <= this.holdMs + 200);
    const moved = this.history.some((h) => quadMove(h.quad, quad) > this.moveTol);
    if (moved) {
      // keep only the most recent run of still positions
      this.history = [{ t: now, quad }];
      this.steadySince = now;
    } else if (this.steadySince == null) this.steadySince = now;

    const held = now - this.steadySince;
    const progress = Math.min(1, held / this.holdMs);
    if (sharpness != null) {
      this.sharp.push(sharpness);
      if (this.sharp.length > 10) this.sharp.shift();
    }
    if (progress < 1) return { state: 'steadying', progress, fire: false };

    // Focus check: current sharpness close to the best recent value.
    if (sharpness != null && this.sharp.length >= 3) {
      const best = Math.max(...this.sharp);
      if (sharpness < best * 0.7) return { state: 'focusing', progress: 0.95, fire: false };
    }
    return { state: 'ready', progress: 1, fire: true };
  }
}

/** Mean absolute difference of two equally sized grayscale thumbnails (0..255). */
export function signatureDiff(a, b) {
  if (!a || !b || a.length !== b.length) return 255;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/** 24 x 24 grayscale thumbnail of any drawable, used to notice when the page changes. */
export function frameSignature(source, canvas) {
  const c = canvas || document.createElement('canvas');
  c.width = 24; c.height = 24;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, 24, 24);
  const d = ctx.getImageData(0, 0, 24, 24).data;
  const out = new Uint8Array(576);
  for (let i = 0, j = 0; j < 576; i += 4, j++) out[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
  return out;
}
