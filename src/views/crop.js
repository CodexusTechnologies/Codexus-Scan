import { h, iconEl, iconBtn, btn, toast, busy } from '../lib/ui.js';
import { detectDocument, initDetector, fullQuad, insetQuad } from '../lib/detect.js';
import { loadImage, canvasOf, rotate, toBlob } from '../lib/imaging.js';
import { createDocument, addPages, composeIdCard, processPage, touchDoc } from '../lib/services.js';
import * as db from '../lib/db.js';
import { go, back } from '../router.js';

export default function crop(root, params) {
  if (!params.pending || !params.pending.length) { go('home', {}, { replace: true }); return; }
  const items = params.pending.map((p) => ({ ...p, quad: p.quad.map((c) => c.slice()) }));
  let index = 0;
  let img = null;

  const canvas = h('canvas', { class: 'crop-canvas' });
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'crop-svg');
  const shade = document.createElementNS(svgNS, 'path');
  shade.setAttribute('class', 'crop-shade');
  const poly = document.createElementNS(svgNS, 'polygon');
  poly.setAttribute('class', 'crop-poly');
  svg.append(shade, poly);
  // Edge handles move a whole side; corner handles move one corner.
  const mids = [0, 1, 2, 3].map((i) => {
    const r = document.createElementNS(svgNS, 'rect');
    r.setAttribute('class', 'crop-mid'); r.setAttribute('width', 26); r.setAttribute('height', 26);
    r.setAttribute('rx', 13); r.dataset.m = i;
    svg.append(r); return r;
  });
  const handles = [0, 1, 2, 3].map((i) => {
    const c = document.createElementNS(svgNS, 'circle');
    c.setAttribute('class', 'crop-handle'); c.setAttribute('r', 13); c.dataset.i = i;
    svg.append(c); return c;
  });
  const loupe = h('canvas', { class: 'loupe', width: 120, height: 120 });
  const stage = h('div', { class: 'crop-stage' }, h('div', { class: 'crop-wrap' }, canvas, svg), loupe);
  const counter = h('div', { class: 'crop-counter' });
  const title = params.mode === 'id' ? 'ID card edges' : 'Adjust edges';

  const prevBtn = iconBtn('left', 'Previous page', () => show(index - 1));
  const nextBtn = iconBtn('right', 'Next page', () => show(index + 1));

  const view = h('div', { class: 'view crop' },
    h('header', { class: 'topbar dark' }, iconBtn('back', 'Back', () => back(), 'on-dark'),
      h('div', { class: 'title-col' }, h('div', { class: 'title' }, title), counter),
      btn(params.recrop ? 'Apply' : 'Continue', 'check', finish, 'accent')),
    stage,
    h('div', { class: 'crop-tools' },
      prevBtn,
      tool('wand', 'Auto', autoDetect),
      tool('crop', 'Full page', () => { items[index].quad = fullQuad(); draw(); }),
      tool('rotate', 'Rotate', rotateItem),
      items.length > 1 ? tool('trash', 'Remove', removeItem) : null,
      nextBtn));
  root.append(view);

  function tool(icon, label, fn) {
    return h('button', { class: 'tool-btn', type: 'button', onClick: fn }, iconEl(icon, 22), h('span', {}, label));
  }

  async function show(i) {
    index = Math.max(0, Math.min(items.length - 1, i));
    img = await loadImage(items[index].original);
    counter.textContent = items.length > 1 ? `Page ${index + 1} of ${items.length}` : 'Drag the corners to fine tune';
    prevBtn.style.visibility = index > 0 ? 'visible' : 'hidden';
    nextBtn.style.visibility = index < items.length - 1 ? 'visible' : 'hidden';
    layout();
  }

  function layout() {
    if (!img) return;
    const r = stage.getBoundingClientRect();
    const pad = 36;
    const s = Math.min((r.width - pad * 2) / img.naturalWidth, (r.height - pad * 2) / img.naturalHeight);
    const w = Math.round(img.naturalWidth * s), hgt = Math.round(img.naturalHeight * s);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr; canvas.height = hgt * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = hgt + 'px';
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    svg.setAttribute('width', w); svg.setAttribute('height', hgt);
    svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
    draw();
  }

  function draw() {
    const w = parseFloat(canvas.style.width), hh = parseFloat(canvas.style.height);
    const q = items[index].quad.map(([x, y]) => [x * w, y * hh]);
    poly.setAttribute('points', q.map((p) => p.join(',')).join(' '));
    shade.setAttribute('d', `M0 0H${w}V${hh}H0Z M${q.map((p) => p.join(' ')).join(' L')} Z`);
    handles.forEach((c, i) => { c.setAttribute('cx', q[i][0]); c.setAttribute('cy', q[i][1]); });
    mids.forEach((r, i) => {
      const a = q[i], b = q[(i + 1) % 4];
      r.setAttribute('x', (a[0] + b[0]) / 2 - 13); r.setAttribute('y', (a[1] + b[1]) / 2 - 13);
    });
  }

  // dragging corners
  let drag = -1, edge = -1, edgeStart = null;
  svg.addEventListener('pointerdown', (e) => {
    const i = e.target.dataset && e.target.dataset.i;
    const m = e.target.dataset && e.target.dataset.m;
    if (m != null) {
      edge = +m; edgeStart = { pt: local(e), quad: items[index].quad.map((p) => p.slice()) };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (i == null) {
      // grab the closest corner if the touch is near one
      const pt = local(e); let best = -1, bd = 48;
      const w = parseFloat(canvas.style.width), hh = parseFloat(canvas.style.height);
      items[index].quad.forEach(([x, y], k) => { const d = Math.hypot(x * w - pt[0], y * hh - pt[1]); if (d < bd) { bd = d; best = k; } });
      if (best < 0) return;
      drag = best;
    } else drag = +i;
    svg.setPointerCapture(e.pointerId);
    loupe.classList.add('show');
    move(e);
  });
  svg.addEventListener('pointermove', (e) => {
    if (drag >= 0) move(e);
    else if (edge >= 0) moveEdge(e);
  });
  const end = () => { drag = -1; edge = -1; loupe.classList.remove('show'); };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);

  function local(e) {
    const r = svg.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function move(e) {
    const [x, y] = local(e);
    const w = parseFloat(canvas.style.width), hh = parseFloat(canvas.style.height);
    items[index].quad[drag] = [Math.min(1, Math.max(0, x / w)), Math.min(1, Math.max(0, y / hh))];
    draw();
    // magnifier
    const ctx = loupe.getContext('2d');
    const sx = (x / w) * img.naturalWidth, sy = (y / hh) * img.naturalHeight, z = 60;
    ctx.clearRect(0, 0, 120, 120);
    ctx.drawImage(img, sx - z / 2, sy - z / 2, z, z, 0, 0, 120, 120);
    ctx.strokeStyle = '#01FFFF'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(60, 48); ctx.lineTo(60, 72); ctx.moveTo(48, 60); ctx.lineTo(72, 60); ctx.stroke();
    const sr = stage.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
    const left = cr.left - sr.left + x < sr.width / 2 ? sr.width - 136 : 16;
    loupe.style.left = left + 'px';
  }

  function moveEdge(e) {
    // Slide the side along its normal so it stays parallel while dragging.
    const [x, y] = local(e);
    const w = parseFloat(canvas.style.width), hh = parseFloat(canvas.style.height);
    const q0 = edgeStart.quad, i = edge, j = (edge + 1) % 4;
    const ax = q0[i][0] * w, ay = q0[i][1] * hh, bx = q0[j][0] * w, by = q0[j][1] * hh;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    const d = (x - edgeStart.pt[0]) * nx + (y - edgeStart.pt[1]) * ny;
    const q = q0.map((p) => p.slice());
    for (const k of [i, j]) {
      q[k] = [Math.min(1, Math.max(0, (q0[k][0] * w + nx * d) / w)), Math.min(1, Math.max(0, (q0[k][1] * hh + ny * d) / hh))];
    }
    items[index].quad = q;
    draw();
  }

  async function autoDetect() {
    await initDetector();
    const q = detectDocument(img, 900);
    if (q) { items[index].quad = q; draw(); toast('Edges detected'); } else { items[index].quad = insetQuad(0.04); draw(); toast('No clear edges found, adjust manually'); }
  }

  async function rotateItem() {
    const it = items[index];
    const c = rotate((() => { const k = canvasOf(img.naturalWidth, img.naturalHeight); k.getContext('2d').drawImage(img, 0, 0); return k; })(), 1);
    it.original = await toBlob(c, 'image/jpeg', 0.93);
    // rotate quad clockwise: (x, y) -> (1 - y, x)
    const q = it.quad.map(([x, y]) => [1 - y, x]);
    it.quad = [q[3], q[0], q[1], q[2]];
    show(index);
  }

  function removeItem() {
    items.splice(index, 1);
    show(Math.min(index, items.length - 1));
  }

  async function finish() {
    const b = busy('Enhancing your scan');
    try {
      if (params.recrop) {
        const page = await db.getPage(params.pageId);
        page.original = items[0].original; page.quad = items[0].quad;
        await processPage(page); page.ocr = null; await db.putPage(page);
        const doc = await db.getDoc(page.docId); await touchDoc(doc);
        b.done(); back(); return;
      }
      let pending = items;
      if (params.mode === 'id') pending = [await composeIdCard(items[0], items[1])];
      let doc;
      if (params.docId) {
        doc = await db.getDoc(params.docId); await addPages(doc, pending);
        b.done(); toast(`${pending.length} page${pending.length > 1 ? 's' : ''} added`); back(); return;
      } else {
        doc = await createDocument(pending, params.mode === 'id' ? 'ID Card ' + db.newDocName().replace('Scan ', '') : undefined);
      }
      b.done();
      go('doc', { id: doc.id, then: params.then }, { replace: true });
    } catch (e) { b.done(); console.error(e); toast('Something went wrong while saving'); }
  }

  const ro = new ResizeObserver(() => layout());
  ro.observe(stage);
  show(0);
  return () => ro.disconnect();
}
