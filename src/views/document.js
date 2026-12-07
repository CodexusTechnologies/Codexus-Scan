import { h, iconEl, iconBtn, btn, toast, busy, sheet, confirmDialog, promptDialog, pickFiles } from '../lib/ui.js';
import * as db from '../lib/db.js';
import { touchDoc, processPage, settings, safeName, duplicateDocument } from '../lib/services.js';
import { recognize, OCR_LANGUAGES } from '../lib/ocr.js';
import { copyText, saveFiles } from '../lib/platform.js';
import { go, back } from '../router.js';
import { openExport } from './export.js';
import { importImages } from './home.js';

export default function documentView(root, params) {
  let doc = null, pages = [];
  let viewerIndex = -1;

  const titleEl = h('button', { class: 'doc-title', type: 'button', onClick: rename });
  const sub = h('div', { class: 'muted small' });
  const grid = h('div', { class: 'page-grid' });
  const viewer = h('div', { class: 'viewer hidden' });

  const view = h('div', { class: 'view document' },
    h('header', { class: 'topbar' }, iconBtn('back', 'Back', () => go('home', {}, { replace: true })),
      h('div', { class: 'title-col center' }, titleEl, sub),
      iconBtn('more', 'More', docMenu)),
    h('main', { class: 'content' }, grid),
    h('nav', { class: 'action-bar' },
      action('plus', 'Add', addMenu),
      action('text', 'Text', () => ocrSheet()),
      action('sign', 'Sign', () => pickPageFor('sign')),
      action('edit', 'Edit', () => pickPageFor('edit')),
      action('pdf', 'Export', () => openExport(doc, pages), 'primary-action')),
    viewer);
  root.append(view);

  function action(icon, label, fn, cls = '') {
    return h('button', { class: `action ${cls}`, type: 'button', onClick: fn }, iconEl(icon, 22), h('span', {}, label));
  }

  async function load() {
    doc = await db.getDoc(params.id);
    if (!doc) { go('home', {}, { replace: true }); return; }
    pages = await db.getPages(doc);
    draw();
    if (params.then === 'ocr') { params.then = null; ocrSheet(); }
  }

  function draw() {
    titleEl.textContent = doc.name;
    sub.textContent = `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`;
    grid.innerHTML = '';
    pages.forEach((p, i) => {
      grid.append(h('div', { class: 'page-card' },
        h('button', { class: 'page-thumb', type: 'button', onClick: () => openViewer(i) },
          h('img', { src: p.thumb, alt: `Page ${i + 1}` }),
          p.ocr ? h('span', { class: 'ocr-tag' }, 'Text') : null),
        h('div', { class: 'page-foot' },
          h('button', { class: 'mini', type: 'button', 'aria-label': 'Move left', disabled: i === 0, onClick: () => movePage(i, -1) }, iconEl('left', 16)),
          h('span', {}, i + 1),
          h('button', { class: 'mini', type: 'button', 'aria-label': 'Move right', disabled: i === pages.length - 1, onClick: () => movePage(i, 1) }, iconEl('right', 16)))));
    });
    grid.append(h('button', { class: 'page-card add', type: 'button', onClick: addMenu }, iconEl('plus', 30), h('span', {}, 'Add page')));
    if (viewerIndex >= 0) drawViewer();
  }

  async function movePage(i, d) {
    const j = i + d;
    [doc.pageIds[i], doc.pageIds[j]] = [doc.pageIds[j], doc.pageIds[i]];
    [pages[i], pages[j]] = [pages[j], pages[i]];
    await touchDoc(doc); draw();
  }

  async function rename() {
    const name = await promptDialog('Rename document', doc.name);
    if (name) { doc.name = name; await touchDoc(doc); draw(); }
  }

  function addMenu() {
    const close = sheet('Add pages', h('div', { class: 'menu' },
      btn('Scan with camera', 'camera', () => { close(); go('camera', { mode: 'batch', docId: doc.id }); }, 'menu-item'),
      btn('Import images', 'image', async () => { close(); importImages(await pickFiles(), { docId: doc.id }); }, 'menu-item')));
  }

  function docMenu() {
    const close = sheet(doc.name, h('div', { class: 'menu' },
      btn('Rename', 'edit', () => { close(); rename(); }, 'menu-item'),
      btn('Apply filter to all pages', 'wand', () => { close(); filterAll(); }, 'menu-item'),
      btn('Duplicate document', 'copy', async () => { close(); const c = await duplicateDocument(doc); toast('Duplicated'); go('doc', { id: c.id }); }, 'menu-item'),
      btn('Delete document', 'trash', async () => {
        close();
        if (await confirmDialog('Delete document', `Delete "${doc.name}"? This cannot be undone.`, 'Delete', true)) { await db.deleteDoc(doc); go('home', {}, { replace: true }); }
      }, 'menu-item danger-text')));
  }

  async function filterAll() {
    const { FILTERS } = await import('../lib/imaging.js');
    const close = sheet('Filter for every page', h('div', { class: 'menu' }, FILTERS.map((f) => btn(f.name, 'wand', async () => {
      close();
      const b = busy('Applying ' + f.name);
      for (let i = 0; i < pages.length; i++) {
        b.update(`Page ${i + 1} of ${pages.length}`, i / pages.length);
        pages[i].filter = f.id; await processPage(pages[i]); await db.putPage(pages[i]);
      }
      await touchDoc(doc); b.done(); draw();
    }, 'menu-item'))));
  }

  function pickPageFor(kind) {
    if (pages.length === 1) return openTool(kind, 0);
    const close = sheet(kind === 'sign' ? 'Choose a page to sign' : 'Choose a page to edit', h('div', { class: 'pick-grid' },
      pages.map((p, i) => h('button', { class: 'pick', type: 'button', onClick: () => { close(); openTool(kind, i); } }, h('img', { src: p.thumb, alt: '' }), h('span', {}, i + 1)))));
  }
  function openTool(kind, i) {
    go(kind === 'sign' ? 'sign' : 'editor', { docId: doc.id, pageId: pages[i].id });
  }

  // ---------- page viewer ----------
  function openViewer(i) { viewerIndex = i; viewer.classList.remove('hidden'); drawViewer(); }
  function closeViewer() { viewerIndex = -1; viewer.classList.add('hidden'); }
  function drawViewer() {
    const p = pages[viewerIndex];
    if (!p) return closeViewer();
    const url = URL.createObjectURL(p.image);
    viewer.innerHTML = '';
    viewer.append(
      h('div', { class: 'viewer-top' }, iconBtn('close', 'Close', closeViewer, 'on-dark'), h('span', {}, `Page ${viewerIndex + 1} of ${pages.length}`), h('span', { style: { width: '44px' } })),
      h('div', { class: 'viewer-stage' },
        viewerIndex > 0 ? iconBtn('left', 'Previous', () => { viewerIndex--; drawViewer(); }, 'on-dark nav-l') : null,
        h('img', { src: url, alt: '', onLoad: () => setTimeout(() => URL.revokeObjectURL(url), 1000) }),
        viewerIndex < pages.length - 1 ? iconBtn('right', 'Next', () => { viewerIndex++; drawViewer(); }, 'on-dark nav-r') : null),
      h('div', { class: 'viewer-actions' },
        vAction('edit', 'Edit', () => openTool('edit', viewerIndex)),
        vAction('crop', 'Crop', () => go('crop', { pending: [{ original: p.original, quad: p.quad }], recrop: true, pageId: p.id })),
        vAction('rotate', 'Rotate', async () => { p.rotation = ((p.rotation || 0) + 1) % 4; p.ocr = null; const b = busy('Rotating'); await processPage(p); await db.putPage(p); await touchDoc(doc); b.done(); draw(); }),
        vAction('text', 'Text', () => ocrSheet(viewerIndex)),
        vAction('sign', 'Sign', () => openTool('sign', viewerIndex)),
        vAction('trash', 'Delete', async () => {
          if (!(await confirmDialog('Delete page', 'Remove this page from the document?', 'Delete', true))) return;
          await db.deletePage(p.id); doc.pageIds.splice(viewerIndex, 1); pages.splice(viewerIndex, 1);
          if (!pages.length) { await db.deleteDoc(doc); go('home', {}, { replace: true }); return; }
          viewerIndex = Math.min(viewerIndex, pages.length - 1); await touchDoc(doc); draw();
        })));
  }
  function vAction(icon, label, fn) { return h('button', { class: 'v-action', type: 'button', onClick: fn }, iconEl(icon, 22), h('span', {}, label)); }

  // ---------- OCR ----------
  async function ocrSheet(only) {
    const targets = only != null ? [pages[only]] : pages;
    const langSel = h('select', { class: 'input' }, OCR_LANGUAGES.map((l) => h('option', { value: l.id, selected: l.id === settings.ocrLang }, l.name + (l.bundled ? ' (offline)' : ''))));
    const area = h('textarea', { class: 'ocr-text', placeholder: 'Recognized text appears here', spellcheck: false });
    const stats = h('div', { class: 'muted small' });
    const fill = () => {
      area.value = targets.map((p, i) => (targets.length > 1 ? `Page ${pages.indexOf(p) + 1}\n` : '') + (p.ocr ? p.ocr.text : '')).join('\n\n').trim();
      const words = area.value.split(/\s+/).filter(Boolean).length;
      stats.textContent = area.value ? `${words} words recognized` : '';
    };
    async function run(force) {
      const lang = langSel.value;
      const need = targets.filter((p) => force || !p.ocr || p.ocr.lang !== lang);
      if (!need.length) return fill();
      const b = busy(lang === 'eng' ? 'Reading text on your device' : 'Preparing language pack');
      try {
        for (let i = 0; i < need.length; i++) {
          const p = need[i];
          const r = await recognize(p.image, lang, (status, prog) => b.update(`Page ${i + 1} of ${need.length}: ${status}`, (i + prog) / need.length));
          p.ocr = { ...r, lang };
          await db.putPage(p);
        }
        settings.ocrLang = lang;
        draw();
      } catch (e) {
        console.error(e); toast(lang === 'eng' ? 'Text recognition failed' : 'Language pack needs an internet connection the first time');
      } finally { b.done(); }
      fill();
    }
    fill();
    sheet(only != null ? `Text on page ${only + 1}` : 'Extract text', h('div', { class: 'ocr-sheet' },
      h('div', { class: 'row gap' }, langSel, btn('Recognize', 'zap', () => run(true), 'primary')),
      area, stats,
      h('div', { class: 'row gap wrap' },
        btn('Copy text', 'copy', async () => { await copyText(area.value); toast('Text copied'); }, 'ghost'),
        btn('Save as TXT', 'download', async () => { const r = await saveFiles([{ blob: new Blob([area.value], { type: 'text/plain' }), filename: safeName(doc.name) + '.txt' }]); if (r.ok) toast('Saved' + (r.where ? ' to ' + r.where : ''), 'ok'); }, 'ghost'))), { wide: true });
    if (targets.some((p) => !p.ocr)) run(false);
  }

  load();
  const onFocus = () => load();
  window.addEventListener('codexus:refresh', onFocus);
  return () => window.removeEventListener('codexus:refresh', onFocus);
}
