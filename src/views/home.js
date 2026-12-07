import { h, iconEl, iconBtn, btn, toast, formatDate, pickFiles, busy, confirmDialog, sheet } from '../lib/ui.js';
import * as db from '../lib/db.js';
import { prepareImage, duplicateDocument, mergeDocuments } from '../lib/services.js';
import { go } from '../router.js';
import { openSettings } from './settings.js';
import appIconUrl from '../assets/app-icon.png';

export function importImages(files, params = {}) {
  const imgs = files.filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) { toast('Please choose image files'); return; }
  const b = busy('Preparing your images');
  (async () => {
    const pending = [];
    for (let i = 0; i < imgs.length; i++) {
      b.update(`Detecting edges ${i + 1} of ${imgs.length}`, i / imgs.length);
      pending.push(await prepareImage(imgs[i]));
    }
    b.done();
    go('crop', { pending, ...params }, { replace: !!params.fromCamera });
  })().catch((e) => { b.done(); toast('Could not open that image'); console.error(e); });
}

export default function home(root) {
  let query = '';
  let selecting = false;
  const selected = new Set();
  let docs = [];

  const tools = [
    { id: 'scan', label: 'Scan Document', desc: 'Auto edge capture', icon: 'scan', run: () => go('camera', { mode: 'single' }) },
    { id: 'batch', label: 'Batch Scan', desc: 'Many pages fast', icon: 'layers', run: () => go('camera', { mode: 'batch' }) },
    { id: 'import', label: 'Import Images', desc: 'From gallery or files', icon: 'image', run: async () => importImages(await pickFiles()) },
    { id: 'id', label: 'ID Card', desc: 'Both sides, one page', icon: 'idcard', run: () => go('camera', { mode: 'id' }) },
    { id: 'ocr', label: 'Image to Text', desc: 'Extract text, offline', icon: 'text', run: async () => importImages(await pickFiles({ multiple: false }), { then: 'ocr' }) },
    { id: 'qr', label: 'QR Code', desc: 'Read any QR code', icon: 'qr', run: () => go('camera', { mode: 'qr' }) }
  ];

  const list = h('div', { class: 'doc-grid' });
  const countEl = h('span', { class: 'muted' });
  const selBar = h('div', { class: 'select-bar' });

  const searchInput = h('input', { class: 'search-input', placeholder: 'Search your documents', type: 'search' });
  searchInput.addEventListener('input', () => { query = searchInput.value.toLowerCase(); draw(); });

  const view = h('div', { class: 'view home' },
    h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, h('img', { src: appIconUrl, alt: 'Codexus Scan', class: 'brand-mark' }),
        h('div', {}, h('div', { class: 'brand-name' }, 'Codexus ', h('b', {}, 'Scan')), h('div', { class: 'brand-sub' }, 'by Codexus Technologies'))),
      h('div', { class: 'row gap-s' }, iconBtn('settings', 'Settings', () => openSettings()))),
    h('main', { class: 'content' },
      h('section', { class: 'hero' },
        h('div', { class: 'hero-text' },
          h('h1', {}, 'Scan anything.', h('br'), h('span', {}, 'Share in seconds.')),
          h('p', {}, 'Crystal clear scans, searchable PDFs and instant text, all processed privately on your device.'),
          h('div', { class: 'row gap wrap' },
            btn('Start scanning', 'camera', () => go('camera', { mode: 'single' }), 'primary lg'),
            btn('Import', 'image', async () => importImages(await pickFiles()), 'glass lg'))),
        h('div', { class: 'hero-art', html: heroArt() })),
      h('section', { class: 'tools' }, tools.map((t) =>
        h('button', { class: `tool tool-${t.id}`, onClick: t.run, type: 'button' },
          h('div', { class: 'tool-ic' }, iconEl(t.icon, 24)),
          h('div', {}, h('div', { class: 'tool-label' }, t.label), h('div', { class: 'tool-desc' }, t.desc))))),
      h('section', { class: 'library' },
        h('div', { class: 'section-head' },
          h('div', {}, h('h2', {}, 'My Documents'), countEl),
          h('div', { class: 'row gap-s' },
            h('label', { class: 'search' }, iconEl('search', 18), searchInput),
            iconBtn('select', 'Select documents', () => { selecting = !selecting; selected.clear(); draw(); }))),
        selBar,
        list)),
    h('button', { class: 'fab', onClick: () => go('camera', { mode: 'single' }), 'aria-label': 'Scan', type: 'button' }, iconEl('camera', 28)),
    h('div', { class: 'drop-hint' }, iconEl('download', 40), h('div', {}, 'Drop images to scan them')));

  root.append(view);

  // drag and drop import for desktop
  const onDrag = (e) => { e.preventDefault(); view.classList.add('dragging'); };
  const onLeave = (e) => { if (!e.relatedTarget) view.classList.remove('dragging'); };
  const onDrop = (e) => { e.preventDefault(); view.classList.remove('dragging'); importImages([...e.dataTransfer.files]); };
  window.addEventListener('dragover', onDrag); window.addEventListener('dragleave', onLeave); window.addEventListener('drop', onDrop);

  async function refresh() { docs = await db.listDocs(); draw(); }

  function drawSelBar() {
    selBar.innerHTML = '';
    selBar.classList.toggle('show', selecting);
    if (!selecting) return;
    selBar.append(
      h('span', {}, `${selected.size} selected`),
      h('div', { class: 'row gap-s' },
        btn('Merge', 'merge', async () => {
          if (selected.size < 2) return toast('Select two or more documents to merge');
          const chosen = docs.filter((d) => selected.has(d.id)).reverse();
          const b = busy('Merging documents'); const m = await mergeDocuments(chosen); b.done();
          selecting = false; toast('Documents merged'); go('doc', { id: m.id });
        }, 'ghost sm'),
        btn('Delete', 'trash', async () => {
          if (!selected.size) return;
          if (!(await confirmDialog('Delete documents', `Delete ${selected.size} document(s)? This cannot be undone.`, 'Delete', true))) return;
          for (const d of docs.filter((x) => selected.has(x.id))) await db.deleteDoc(d);
          selecting = false; selected.clear(); refresh();
        }, 'ghost sm danger-text'),
        btn('Done', null, () => { selecting = false; draw(); }, 'primary sm')));
  }

  function draw() {
    drawSelBar();
    const shown = docs.filter((d) => !query || d.name.toLowerCase().includes(query));
    countEl.textContent = docs.length ? `${docs.length} document${docs.length === 1 ? '' : 's'} stored privately on this device` : '';
    list.innerHTML = '';
    if (!docs.length) {
      list.append(h('div', { class: 'empty' },
        h('div', { class: 'empty-art', html: emptyArt() }),
        h('h3', {}, 'Your first scan is one tap away'),
        h('p', {}, 'Point your camera at a document, receipt, whiteboard or ID card. Codexus Scan finds the edges and makes it look perfect.'),
        btn('Scan now', 'camera', () => go('camera', { mode: 'single' }), 'primary')));
      return;
    }
    if (!shown.length) { list.append(h('div', { class: 'empty small' }, h('p', {}, 'No documents match your search.'))); return; }
    for (const d of shown) {
      const isSel = selected.has(d.id);
      const card = h('div', { class: `doc-card ${isSel ? 'selected' : ''}`, tabindex: 0 },
        h('div', { class: 'doc-thumb' }, d.thumb ? h('img', { src: d.thumb, alt: '' }) : iconEl('pdf', 40),
          h('span', { class: 'badge' }, `${d.pageIds.length} ${d.pageIds.length === 1 ? 'page' : 'pages'}`),
          selecting ? h('span', { class: 'check' }, iconEl('check', 16)) : null),
        h('div', { class: 'doc-meta' },
          h('div', { class: 'doc-name', title: d.name }, d.name),
          h('div', { class: 'row between' }, h('span', { class: 'muted' }, formatDate(d.updated)),
            selecting ? null : h('button', { class: 'mini', type: 'button', 'aria-label': 'More', onClick: (e) => { e.stopPropagation(); docMenu(d); } }, iconEl('more', 18)))));
      card.addEventListener('click', () => {
        if (selecting) { isSel ? selected.delete(d.id) : selected.add(d.id); draw(); } else go('doc', { id: d.id });
      });
      list.append(card);
    }
  }

  function docMenu(d) {
    const close = sheet(d.name, h('div', { class: 'menu' },
      btn('Open', 'pdf', () => { close(); go('doc', { id: d.id }); }, 'menu-item'),
      btn('Duplicate', 'copy', async () => { close(); await duplicateDocument(d); toast('Document duplicated'); refresh(); }, 'menu-item'),
      btn('Delete', 'trash', async () => {
        close();
        if (await confirmDialog('Delete document', `Delete "${d.name}"? This cannot be undone.`, 'Delete', true)) { await db.deleteDoc(d); refresh(); }
      }, 'menu-item danger-text')));
  }

  refresh();
  return () => { window.removeEventListener('dragover', onDrag); window.removeEventListener('dragleave', onLeave); window.removeEventListener('drop', onDrop); };
}

function heroArt() {
  return `<svg viewBox="0 0 260 220" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="hg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#01FFFF"/><stop offset="1" stop-color="#3b6cff"/></linearGradient></defs>
    <g transform="rotate(-8 130 110)"><rect x="62" y="22" width="132" height="176" rx="10" fill="#fff" opacity=".96"/>
    <rect x="80" y="44" width="70" height="9" rx="4.5" fill="#020181"/><rect x="80" y="64" width="96" height="6" rx="3" fill="#c9cdf0"/>
    <rect x="80" y="78" width="88" height="6" rx="3" fill="#c9cdf0"/><rect x="80" y="92" width="92" height="6" rx="3" fill="#c9cdf0"/>
    <rect x="80" y="114" width="96" height="40" rx="6" fill="#e6fbff"/><rect x="88" y="124" width="50" height="6" rx="3" fill="#00a7c4"/>
    <rect x="88" y="138" width="72" height="5" rx="2.5" fill="#9fdcea"/><rect x="80" y="166" width="40" height="6" rx="3" fill="#c9cdf0"/>
    <rect x="140" y="164" width="36" height="12" rx="6" fill="#020181"/></g>
    <path d="M40 30v-14h14M220 30v-14h-14M40 190v14h14M220 190v14h-14" stroke="url(#hg)" stroke-width="5" fill="none" stroke-linecap="round"/>
    <rect class="scanline" x="34" y="100" width="192" height="4" rx="2" fill="url(#hg)"/>
  </svg>`;
}

function emptyArt() {
  return `<svg viewBox="0 0 160 120" xmlns="http://www.w3.org/2000/svg"><rect x="44" y="14" width="72" height="94" rx="8" fill="var(--surface-2)" stroke="var(--line)" stroke-width="2"/>
  <rect x="56" y="30" width="40" height="6" rx="3" fill="var(--navy-soft)"/><rect x="56" y="44" width="48" height="4" rx="2" fill="var(--line)"/><rect x="56" y="54" width="44" height="4" rx="2" fill="var(--line)"/>
  <rect x="56" y="64" width="46" height="4" rx="2" fill="var(--line)"/><path d="M30 26v-10h10M130 26v-10h-10M30 96v10h10M130 96v10h-10" stroke="var(--accent)" stroke-width="3.5" fill="none" stroke-linecap="round"/></svg>`;
}
