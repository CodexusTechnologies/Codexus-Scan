import { h, iconEl, iconBtn, toast, pickFiles, sheet, btn } from '../lib/ui.js';
import { detectDocument } from '../lib/detect.js';
import { prepareImage, settings, saveSettings } from '../lib/services.js';
import { scanQR, classifyQR } from '../lib/qr.js';
import { copyText, openExternal } from '../lib/platform.js';
import * as db from '../lib/db.js';
import { go, back } from '../router.js';
import { importImages } from './home.js';

const MODES = [
  { id: 'single', label: 'Document' },
  { id: 'batch', label: 'Batch' },
  { id: 'id', label: 'ID Card' },
  { id: 'qr', label: 'QR Code' }
];

export default function camera(root, params) {
  let mode = params.mode || 'single';
  let stream = null, track = null, torch = false;
  let raf = 0, lastDetect = 0, stableCount = 0, lastQuad = null, capturing = false, qrPaused = false;
  const captured = [];

  const video = h('video', { class: 'cam-video', playsinline: true, muted: true, autoplay: true });
  const svgNS = 'http://www.w3.org/2000/svg';
  const overlay = document.createElementNS(svgNS, 'svg');
  overlay.setAttribute('class', 'cam-overlay');
  overlay.setAttribute('viewBox', '0 0 1 1');
  overlay.setAttribute('preserveAspectRatio', 'none');
  const poly = document.createElementNS(svgNS, 'polygon');
  overlay.append(poly);

  const hint = h('div', { class: 'cam-hint' }, 'Point at a document');
  const flashFx = h('div', { class: 'cam-flash' });
  const stackCount = h('span', { class: 'stack-count' });
  const stackImg = h('img', { alt: '' });
  const stack = h('button', { class: 'cam-stack', type: 'button', onClick: finish, 'aria-label': 'Review captures' }, stackImg, stackCount);
  const doneBtn = h('button', { class: 'cam-done', type: 'button', onClick: finish }, iconEl('check', 22), h('span', {}, 'Done'));
  const shutter = h('button', { class: 'shutter', type: 'button', 'aria-label': 'Capture', onClick: () => capture() }, h('i'));
  const autoBtn = iconBtn('auto', 'Auto capture', () => {
    settings.autoCapture = !settings.autoCapture; saveSettings(); syncTop();
    toast(settings.autoCapture ? 'Auto capture on' : 'Auto capture off');
  }, 'on-dark');
  const torchBtn = iconBtn('flash', 'Flash', toggleTorch, 'on-dark');
  const fallback = h('div', { class: 'cam-fallback hidden' },
    iconEl('camera', 44), h('h3', {}, 'Camera not available'),
    h('p', {}, 'Allow camera access in your device settings, or import photos you already have.'),
    btn('Import images', 'image', async () => importImages(await pickFiles(), { docId: params.docId, fromCamera: true }), 'primary'));

  const modeBar = h('div', { class: 'mode-bar' });
  function drawModes() {
    modeBar.innerHTML = '';
    if (params.docId) return; // adding pages to an existing document
    for (const m of MODES) {
      modeBar.append(h('button', { class: `mode ${m.id === mode ? 'active' : ''}`, type: 'button', onClick: () => setMode(m.id) }, m.label));
    }
  }
  function setMode(m) {
    if (captured.length && m !== mode) { toast('Finish the current capture first'); return; }
    mode = m; drawModes(); syncTop(); updateHint();
  }
  function syncTop() {
    autoBtn.classList.toggle('active', settings.autoCapture);
    autoBtn.style.visibility = mode === 'qr' ? 'hidden' : 'visible';
    shutter.style.visibility = mode === 'qr' ? 'hidden' : 'visible';
    view.classList.toggle('qr-mode', mode === 'qr');
  }
  function updateHint(text) {
    if (text) { hint.textContent = text; return; }
    if (mode === 'qr') hint.textContent = 'Align the QR code inside the frame';
    else if (mode === 'id') hint.textContent = captured.length ? 'Now flip the card and capture the back' : 'Capture the front of the ID card';
    else hint.textContent = settings.autoCapture ? 'Hold steady, capturing automatically' : 'Point at a document and tap the shutter';
  }

  const view = h('div', { class: 'view camera' },
    h('div', { class: 'cam-stage' }, video, overlay, h('div', { class: 'qr-frame' }), flashFx, fallback),
    h('div', { class: 'cam-top' }, iconBtn('close', 'Close', () => back(), 'on-dark'), hint, h('div', { class: 'row gap-s' }, torchBtn, autoBtn)),
    h('div', { class: 'cam-bottom' }, modeBar,
      h('div', { class: 'cam-controls' },
        h('button', { class: 'cam-side', type: 'button', onClick: async () => importImages(await pickFiles(), { docId: params.docId, fromCamera: true }), 'aria-label': 'Import' }, iconEl('image', 24), h('span', {}, 'Import')),
        shutter,
        h('div', { class: 'cam-side right' }, stack, doneBtn))));
  root.append(view);
  drawModes(); syncTop(); updateHint(); drawStack();

  function drawStack() {
    const n = captured.length;
    stack.style.display = n ? 'block' : 'none';
    doneBtn.style.display = n && mode !== 'single' ? 'flex' : 'none';
    stackCount.textContent = n;
  }

  async function start() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
      track = stream.getVideoTracks()[0];
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      torchBtn.style.display = caps.torch ? '' : 'none';
      loop();
    } catch (e) {
      console.warn('camera', e);
      fallback.classList.remove('hidden');
      hint.textContent = '';
      torchBtn.style.display = 'none';
    }
  }

  async function toggleTorch() {
    if (!track) return;
    torch = !torch;
    try { await track.applyConstraints({ advanced: [{ torch }] }); torchBtn.classList.toggle('active', torch); } catch { toast('Flash is not supported on this camera'); }
  }

  function setPoly(q) {
    if (!q) { poly.setAttribute('points', ''); return; }
    poly.setAttribute('points', q.map(([x, y]) => `${x},${y}`).join(' '));
  }

  function mapToView(q) {
    // video uses object-fit: cover, so map normalized video coords to the visible stage
    const vw = video.videoWidth, vh = video.videoHeight, sw = video.clientWidth, sh = video.clientHeight;
    const s = Math.max(sw / vw, sh / vh);
    const dw = vw * s, dh = vh * s, ox = (sw - dw) / 2, oy = (sh - dh) / 2;
    return q.map(([x, y]) => [(x * dw + ox) / sw, (y * dh + oy) / sh]);
  }

  function loop(t = 0) {
    raf = requestAnimationFrame(loop);
    if (capturing || !video.videoWidth) return;
    if (mode === 'qr') {
      setPoly(null);
      if (qrPaused || t - lastDetect < 180) return;
      lastDetect = t;
      const data = scanQR(video);
      if (data) showQR(data);
      return;
    }
    if (t - lastDetect < 140) return;
    lastDetect = t;
    const q = detectDocument(video);
    if (!q) { setPoly(null); stableCount = 0; lastQuad = null; overlay.classList.remove('locked'); return; }
    setPoly(mapToView(q));
    const moved = lastQuad ? Math.max(...q.map((p, i) => Math.hypot(p[0] - lastQuad[i][0], p[1] - lastQuad[i][1]))) : 1;
    stableCount = moved < 0.018 ? stableCount + 1 : 0;
    lastQuad = q;
    overlay.classList.toggle('locked', stableCount > 4);
    if (settings.autoCapture && stableCount >= 11) { stableCount = 0; capture(); }
  }

  async function capture() {
    if (capturing || !video.videoWidth) return;
    capturing = true;
    flashFx.classList.remove('go'); void flashFx.offsetWidth; flashFx.classList.add('go');
    try {
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      const pending = await prepareImage(c);
      captured.push(pending);
      stackImg.src = URL.createObjectURL(pending.original);
      drawStack();
      if (navigator.vibrate) navigator.vibrate(30);
      if (mode === 'single' || params.single) return finish();
      if (mode === 'id' && captured.length >= 2) return finish();
      updateHint(mode === 'batch' ? `${captured.length} captured. Keep going or tap Done` : null);
      setTimeout(() => { if (mode === 'batch') updateHint(); }, 1800);
    } finally {
      setTimeout(() => { capturing = false; }, 900);
    }
  }

  function finish() {
    if (!captured.length) return;
    go('crop', { pending: captured.slice(), docId: params.docId, mode: mode === 'id' ? 'id' : 'scan' }, { replace: true });
  }

  function showQR(data) {
    qrPaused = true;
    if (navigator.vibrate) navigator.vibrate(40);
    const info = classifyQR(data);
    db.kvGet('qrHistory', []).then((list) => db.kvSet('qrHistory', [{ data, at: Date.now() }, ...list].slice(0, 50)));
    const close = sheet('QR code found', h('div', { class: 'qr-result' },
      h('div', { class: 'pill' }, info.kind),
      h('pre', { class: 'qr-data' }, data),
      h('div', { class: 'row gap wrap' },
        btn('Copy', 'copy', async () => { await copyText(data); toast('Copied'); }, 'ghost'),
        info.kind === 'Website' ? btn('Open link', 'share', () => openExternal(data), 'primary') : null,
        btn('Scan again', 'qr', () => close(), 'ghost'))), { onClose: () => setTimeout(() => { qrPaused = false; }, 600) });
  }

  start();
  return () => {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach((t) => t.stop());
  };
}
