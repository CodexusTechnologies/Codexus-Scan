import jsQR from 'jsqr';

let scratch;
export function scanQR(video) {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return null;
  const s = Math.min(1, 720 / Math.max(w, h));
  scratch = scratch || document.createElement('canvas');
  scratch.width = Math.round(w * s); scratch.height = Math.round(h * s);
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, scratch.width, scratch.height);
  const img = ctx.getImageData(0, 0, scratch.width, scratch.height);
  const res = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  return res ? res.data : null;
}

export function classifyQR(text) {
  if (/^https?:\/\//i.test(text)) return { kind: 'Website', action: 'Open link' };
  if (/^WIFI:/i.test(text)) return { kind: 'WiFi network', action: null };
  if (/^mailto:/i.test(text)) return { kind: 'Email', action: 'Send email' };
  if (/^tel:/i.test(text)) return { kind: 'Phone number', action: 'Call' };
  if (/^BEGIN:VCARD/i.test(text)) return { kind: 'Contact card', action: null };
  return { kind: 'Text', action: null };
}
