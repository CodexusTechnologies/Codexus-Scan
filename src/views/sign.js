import { h, iconEl, iconBtn, btn, busy, toast, sheet } from '../lib/ui.js';
import { processPage, touchDoc } from '../lib/services.js';
import * as db from '../lib/db.js';
import { back } from '../router.js';

const INKS = ['#0b0b3b', '#020181', '#0057d9', '#c0262d'];

export default function sign(root, params) {
  let page, imgUrl, stamp = null; // { src, x, y, w, ratio }
  const pageImg = h('img', { class: 'sign-page', alt: '' });
  const stampEl = h('div', { class: 'stamp hidden' }, h('img', { alt: '' }), h('span', { class: 'stamp-resize' }));
  const size = h('input', { type: 'range', min: 8, max: 80, value: 32 });
  const wrap = h('div', { class: 'sign-wrap' }, pageImg, stampEl);

  const view = h('div', { class: 'view sign' },
    h('header', { class: 'topbar dark' }, iconBtn('back', 'Back', () => back(), 'on-dark'),
      h('div', { class: 'title-col' }, h('div', { class: 'title' }, 'Sign and stamp')),
      btn('Apply', 'check', apply, 'accent')),
    h('div', { class: 'sign-stage' }, wrap),
    h('div', { class: 'edit-panel' },
      h('label', { class: 'slider' }, iconEl('zap', 20), h('span', {}, 'Size'), size),
      h('div', { class: 'row center gap wrap' },
        btn('Signature', 'sign', signaturePad, 'ghost on-dark-btn'),
        btn('Date stamp', 'stamp', () => useText(new Date().toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })), 'ghost on-dark-btn'),
        btn('Approved', 'check', () => useText('APPROVED', true), 'ghost on-dark-btn'),
        btn('Initials', 'edit', () => signaturePad(true), 'ghost on-dark-btn'))));
  root.append(view);

  size.addEventListener('input', () => { if (stamp) { stamp.w = size.value / 100; place(); } });

  function place() {
    if (!stamp) return;
    stampEl.classList.remove('hidden');
    stampEl.querySelector('img').src = stamp.src;
    Object.assign(stampEl.style, { left: stamp.x * 100 + '%', top: stamp.y * 100 + '%', width: stamp.w * 100 + '%' });
  }

  function setStamp(src, ratio) {
    stamp = { src, x: 0.55, y: 0.78, w: size.value / 100, ratio };
    const ph = pageImg.clientHeight / pageImg.clientWidth;
    if (stamp.y + stamp.w * ratio / ph > 0.98) stamp.y = Math.max(0, 0.98 - stamp.w * ratio / ph);
    if (stamp.x + stamp.w > 0.98) stamp.x = 0.98 - stamp.w;
    place();
  }

  // drag stamp
  let drag = null;
  stampEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const r = wrap.getBoundingClientRect();
    drag = { dx: e.clientX - r.left - stamp.x * r.width, dy: e.clientY - r.top - stamp.y * r.height, resize: e.target.classList.contains('stamp-resize'), sx: e.clientX, w0: stamp.w };
    stampEl.setPointerCapture(e.pointerId);
  });
  stampEl.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = wrap.getBoundingClientRect();
    if (drag.resize) {
      stamp.w = Math.min(0.9, Math.max(0.05, drag.w0 + (e.clientX - drag.sx) / r.width));
      size.value = Math.round(stamp.w * 100);
    } else {
      stamp.x = Math.min(1 - stamp.w, Math.max(0, (e.clientX - r.left - drag.dx) / r.width));
      stamp.y = Math.min(0.98, Math.max(0, (e.clientY - r.top - drag.dy) / r.height));
    }
    place();
  });
  stampEl.addEventListener('pointerup', () => { drag = null; });

  function useText(text, boxed = false) {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const fs = 120;
    ctx.font = `800 ${fs}px Manrope, system-ui, sans-serif`;
    const w = ctx.measureText(text).width + (boxed ? 100 : 20);
    c.width = w; c.height = fs * 1.6;
    ctx.font = `800 ${fs}px Manrope, system-ui, sans-serif`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const color = boxed ? '#1a7f37' : '#020181';
    ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 12;
    if (boxed) { ctx.globalAlpha = 0.9; roundRect(ctx, 8, 8, c.width - 16, c.height - 16, 26); ctx.stroke(); }
    ctx.fillText(text, c.width / 2, c.height / 2 + 6);
    setStamp(c.toDataURL('image/png'), c.height / c.width);
  }

  async function signaturePad(initials = false) {
    const saved = await db.kvGet('signatures', []);
    let ink = INKS[0];
    const pad = h('canvas', { class: 'sig-pad' });
    const savedRow = h('div', { class: 'sig-saved' });
    const inks = h('div', { class: 'row gap-s' });
    const drawInks = () => { inks.innerHTML = ''; INKS.forEach((c) => inks.append(h('button', { class: `ink ${c === ink ? 'active' : ''}`, style: { background: c }, type: 'button', 'aria-label': 'Ink color', onClick: () => { ink = c; drawInks(); } }))); };
    drawInks();
    const drawSaved = () => {
      savedRow.innerHTML = '';
      saved.forEach((s, i) => savedRow.append(h('div', { class: 'sig-item' },
        h('button', { type: 'button', class: 'sig-use', onClick: () => { close(); setStamp(s.src, s.ratio); } }, h('img', { src: s.src, alt: 'Saved signature' })),
        h('button', { type: 'button', class: 'sig-del', 'aria-label': 'Remove', onClick: async () => { saved.splice(i, 1); await db.kvSet('signatures', saved); drawSaved(); } }, iconEl('close', 14)))));
    };
    drawSaved();
    const close = sheet(initials ? 'Draw your initials' : 'Draw your signature', h('div', { class: 'sig-sheet' },
      saved.length ? h('div', {}, h('div', { class: 'muted small' }, 'Saved'), savedRow) : null,
      pad,
      h('div', { class: 'row between wrap gap' }, inks,
        h('div', { class: 'row gap-s' }, btn('Clear', null, () => { strokes.length = 0; redraw(); }, 'ghost'), btn('Use', 'check', use, 'primary')))), { wide: true });

    const ctx = pad.getContext('2d');
    const strokes = []; let cur = null;
    requestAnimationFrame(() => {
      const r = pad.getBoundingClientRect(); const dpr = devicePixelRatio || 1;
      pad.width = r.width * dpr; pad.height = r.height * dpr; ctx.scale(dpr, dpr); redraw();
    });
    function redraw() {
      const r = pad.getBoundingClientRect();
      ctx.clearRect(0, 0, r.width, r.height);
      ctx.strokeStyle = '#c5c9e6'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(20, r.height * 0.72); ctx.lineTo(r.width - 20, r.height * 0.72); ctx.stroke(); ctx.setLineDash([]);
      for (const s of strokes) drawStroke(ctx, s, ink, 1);
    }
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); cur = [pt(e)]; strokes.push(cur); });
    pad.addEventListener('pointermove', (e) => { if (!cur) return; cur.push(pt(e)); redraw(); });
    pad.addEventListener('pointerup', () => { cur = null; });
    function pt(e) { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5]; }

    async function use() {
      if (!strokes.length) return toast('Draw first');
      const all = strokes.flat();
      const minX = Math.min(...all.map((p) => p[0])) - 8, maxX = Math.max(...all.map((p) => p[0])) + 8;
      const minY = Math.min(...all.map((p) => p[1])) - 8, maxY = Math.max(...all.map((p) => p[1])) + 8;
      const scale = 3;
      const c = document.createElement('canvas');
      c.width = (maxX - minX) * scale; c.height = (maxY - minY) * scale;
      const k = c.getContext('2d'); k.scale(scale, scale); k.translate(-minX, -minY);
      for (const s of strokes) drawStroke(k, s, ink, 1);
      const src = c.toDataURL('image/png'), ratio = c.height / c.width;
      saved.unshift({ src, ratio }); await db.kvSet('signatures', saved.slice(0, 6));
      close(); setStamp(src, ratio);
    }
  }

  async function apply() {
    if (!stamp) return toast('Add a signature or stamp first');
    const b = busy('Placing on page');
    page.stamps = [...(page.stamps || []), { type: 'image', src: stamp.src, x: stamp.x, y: stamp.y, w: stamp.w, rot: page.rotation || 0 }];
    await processPage(page); await db.putPage(page); await touchDoc(await db.getDoc(page.docId));
    b.done(); toast('Signed', 'ok'); back();
  }

  (async () => {
    page = await db.getPage(params.pageId);
    if (!page) return back();
    imgUrl = URL.createObjectURL(page.image);
    pageImg.src = imgUrl;
    if (!params.noPad) setTimeout(() => signaturePad(), 250);
  })();
  return () => imgUrl && URL.revokeObjectURL(imgUrl);
}

function drawStroke(ctx, s, color) {
  ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 1; i < s.length; i++) {
    const [x0, y0] = s[i - 1], [x1, y1, p] = s[i];
    const speed = Math.hypot(x1 - x0, y1 - y0);
    ctx.lineWidth = Math.max(1.4, 3.6 - speed * 0.08) * (0.7 + (p || 0.5) * 0.6);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
