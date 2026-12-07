import { h, iconEl, iconBtn, btn, busy, toast } from '../lib/ui.js';
import { FILTERS, loadImage, warpPerspective, rotate, applyFilter, drawStamps, fit } from '../lib/imaging.js';
import { processPage, touchDoc } from '../lib/services.js';
import * as db from '../lib/db.js';
import { go, back } from '../router.js';

export default function editor(root, params) {
  let page, base, previewBase;
  const preview = h('canvas', { class: 'edit-canvas' });
  const strip = h('div', { class: 'filter-strip' });
  const bright = h('input', { type: 'range', min: -60, max: 60, value: 0 });
  const contr = h('input', { type: 'range', min: -60, max: 60, value: 0 });

  const view = h('div', { class: 'view editor' },
    h('header', { class: 'topbar dark' }, iconBtn('back', 'Back', () => back(), 'on-dark'),
      h('div', { class: 'title-col' }, h('div', { class: 'title' }, 'Enhance page')),
      btn('Save', 'check', save, 'accent')),
    h('div', { class: 'edit-stage' }, preview),
    h('div', { class: 'edit-panel' },
      strip,
      h('div', { class: 'sliders' },
        h('label', { class: 'slider' }, iconEl('sun', 20), h('span', {}, 'Brightness'), bright),
        h('label', { class: 'slider' }, iconEl('contrast', 20), h('span', {}, 'Contrast'), contr)),
      h('div', { class: 'row center gap' },
        btn('Rotate', 'rotate', async () => { page.rotation = ((page.rotation || 0) + 1) % 4; await rebuildBase(); }, 'ghost on-dark-btn'),
        btn('Crop', 'crop', () => go('crop', { pending: [{ original: page.original, quad: page.quad }], recrop: true, pageId: page.id }), 'ghost on-dark-btn'),
        btn('Reset', 'wand', () => { bright.value = 0; contr.value = 0; page.filter = 'magic'; drawStrip(); renderPreview(); }, 'ghost on-dark-btn'))));
  root.append(view);

  async function rebuildBase() {
    const img = await loadImage(page.original);
    base = rotate(warpPerspective(img, page.quad, 1400), page.rotation || 0);
    previewBase = fit(base, 180);
    drawStrip();
    renderPreview();
  }

  function drawStrip() {
    strip.innerHTML = '';
    for (const f of FILTERS) {
      const c = applyFilter(previewBase, f.id);
      c.className = 'filter-thumb';
      strip.append(h('button', { class: `filter ${page.filter === f.id ? 'active' : ''}`, type: 'button', onClick: () => { page.filter = f.id; drawStrip(); renderPreview(); } }, c, h('span', {}, f.name)));
    }
  }

  let pending = 0;
  function renderPreview() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(async () => {
      const adj = { brightness: +bright.value, contrast: +contr.value };
      const c = applyFilter(base, page.filter, adj);
      await drawStamps(c, page.stamps || [], page.rotation || 0);
      preview.width = c.width; preview.height = c.height;
      preview.getContext('2d').drawImage(c, 0, 0);
    });
  }
  bright.addEventListener('input', renderPreview);
  contr.addEventListener('input', renderPreview);

  async function save() {
    const b = busy('Saving page');
    page.adjust = { brightness: +bright.value, contrast: +contr.value };
    page.ocr = null;
    await processPage(page);
    await db.putPage(page);
    await touchDoc(await db.getDoc(page.docId));
    b.done(); toast('Page updated', 'ok');
    back();
  }

  (async () => {
    page = await db.getPage(params.pageId);
    if (!page) return back();
    bright.value = page.adjust?.brightness || 0;
    contr.value = page.adjust?.contrast || 0;
    await rebuildBase();
  })();
}
