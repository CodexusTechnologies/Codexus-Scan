import { h, iconEl, iconBtn, toast, pickFiles, sheet, btn } from '../lib/ui.js';
import { detectDocumentDetailed, initDetector, sharpness } from '../lib/detect.js';
import { AutoCapture, HINTS, frameSignature } from '../lib/autocapture.js';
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
  let raf = 0, timer = 0, alive = true, capturing = false, qrPaused = false;
  let liveQuad = null, shownQuad = null, lastFound = 0, state = 'searching';
  const auto = new AutoCapture();
  const sigCanvas = document.createElement('canvas');
  const captured = [];
  initDetector();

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
  const shutter = h('button', { class: 'shutter', type: 'button', 'aria-label': 'Capture', onClick: () => capture(true) }, h('i'));
  const autoBtn = iconBtn('auto', 'Auto capture', () => {
    settings.autoCapture = !settings.autoCapture; saveSettings(); syncTop(); auto.reset(); updateHint();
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
    mode = m; auto.reset(); drawModes(); syncTop(); updateHint();
  }
  function syncTop() {
    autoBtn.classList.toggle('active', settings.autoCapture);
    autoBtn.style.visibility = mode === 'qr' ? 'hidden' : 'visible';
    shutter.style.visibility = mode === 'qr' ? 'hidden' : 'visible';
    view.classList.toggle('qr-mode', mode === 'qr');
  }
  function updateHint(text) {
    if (text) { hint.textContent = text; return; }
    if (mode === 'qr') { hint.textContent = 'Align the QR code inside the frame'; return; }
    if (mode === 'id' && state !== 'waitNext' && (state === 'searching' || !settings.autoCapture)) {
      hint.textContent = captured.length ? 'Now flip the card and capture the back' : 'Capture the front of the ID card';
      return;
    }
    hint.textContent = state === 'waitNext' && mode === 'id' ? 'Flip the card to the back' : HINTS[state] || HINTS.searching;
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
      if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      track = stream.getVideoTracks()[0];
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      torchBtn.style.display = caps.torch ? '' : 'none';
      // Keep the camera focusing continuously where supported (sharper text).
      if (caps.focusMode && caps.focusMode.includes('continuous')) {
        track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
      detectLoop();
      drawLoop();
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

  // Detection runs as fast as the device allows without blocking the preview.
  function detectLoop() {
    if (!alive) return;
    const t0 = performance.now();
    if (!capturing && video.videoWidth) {
      if (mode === 'qr') {
        liveQuad = null;
        if (!qrPaused) { const data = scanQR(video); if (data) showQR(data); }
      } else {
        const r = detectDocumentDetailed(video, { work: 400, refine: false, prior: liveQuad });
        const now = performance.now();
        if (r) { liveQuad = r.quad; lastFound = now; } else if (now - lastFound > 300) liveQuad = null;
        const steadying = state === 'steadying' || state === 'focusing';
        const result = auto.update(now, r ? r.quad : null, {
          auto: settings.autoCapture,
          sharpness: r && steadying ? sharpness(video) : null,
          signature: auto.armed ? null : frameSignature(video, sigCanvas)
        });
        setState(result.state, result.progress);
        if (result.fire) capture(false);
      }
    }
    const spent = performance.now() - t0;
    timer = setTimeout(detectLoop, Math.max(50, Math.min(250, spent * 1.2)));
  }

  // The outline glides smoothly toward the latest detection.
  function drawLoop() {
    if (!alive) return;
    raf = requestAnimationFrame(drawLoop);
    if (!liveQuad || mode === 'qr' || !video.videoWidth) { shownQuad = null; setPoly(null); return; }
    const target = mapToView(liveQuad);
    shownQuad = shownQuad ? shownQuad.map((p, i) => [p[0] + (target[i][0] - p[0]) * 0.45, p[1] + (target[i][1] - p[1]) * 0.45]) : target;
    setPoly(shownQuad);
  }

  function setState(next, progress = 0) {
    if (next !== state) { state = next; updateHint(); }
    overlay.classList.toggle('locked', next === 'steadying' && progress > 0.4 || next === 'ready' || next === 'focusing');
    shutter.style.setProperty('--p', settings.autoCapture && mode !== 'qr' ? progress : 0);
  }

  /** Full resolution still: a real photo where the camera supports it, otherwise the video frame. */
  async function grabStill() {
    const frame = document.createElement('canvas');
    frame.width = video.videoWidth; frame.height = video.videoHeight;
    frame.getContext('2d').drawImage(video, 0, 0);
    let photo = null;
    const android = /Android/i.test(navigator.userAgent);
    if (android && 'ImageCapture' in window && track) {
      try {
        const blob = await Promise.race([new window.ImageCapture(track).takePhoto(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]);
        photo = await createImageBitmap(blob);
      } catch { photo = null; }
    }
    return { frame, photo };
  }

  async function capture(manual) {
    if (capturing || !video.videoWidth) return;
    capturing = true;
    const quadAtShot = liveQuad;
    const signature = frameSignature(video, sigCanvas);
    flashFx.classList.remove('go'); void flashFx.offsetWidth; flashFx.classList.add('go');
    if (navigator.vibrate) navigator.vibrate(30);
    try {
      const { frame, photo } = await grabStill();
      let pending = null;
      if (photo) {
        const sameShape = Math.abs(photo.width / photo.height - frame.width / frame.height) < 0.01;
        pending = await prepareImage(photo, { prior: sameShape ? quadAtShot : null });
        if (!pending.detected && !sameShape) pending = null; // fall back to the video frame
      }
      if (!pending) pending = await prepareImage(frame, { prior: quadAtShot });
      captured.push(pending);
      stackImg.src = URL.createObjectURL(pending.original);
      drawStack();
      auto.markCaptured(quadAtShot || pending.quad, signature, performance.now());
      if (mode === 'single' || params.single) return finish();
      if (mode === 'id' && captured.length >= 2) return finish();
      setState('waitNext');
    } catch (e) {
      console.error(e); toast('Capture failed, please try again');
    } finally {
      capturing = false;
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
    alive = false;
    cancelAnimationFrame(raf); clearTimeout(timer);
    if (stream) stream.getTracks().forEach((t) => t.stop());
  };
}
