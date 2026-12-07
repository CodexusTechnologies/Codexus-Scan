import { h, iconEl, btn, toast, busy, sheet } from '../lib/ui.js';
import { buildPDF, buildLongImage, PAGE_SIZES, QUALITY } from '../lib/pdf.js';
import { saveFiles, shareFiles } from '../lib/platform.js';
import { renderPage, toBlob } from '../lib/imaging.js';
import { recognize } from '../lib/ocr.js';
import { settings, safeName, saveSettings } from '../lib/services.js';
import * as db from '../lib/db.js';

const FORMATS = [
  { id: 'pdf', name: 'PDF', icon: 'pdf' },
  { id: 'jpg', name: 'JPG', icon: 'image' },
  { id: 'png', name: 'PNG', icon: 'image' },
  { id: 'long', name: 'Long image', icon: 'layers' },
  { id: 'txt', name: 'Text', icon: 'text' }
];

export function openExport(doc, pages) {
  let format = 'pdf';
  const state = { size: settings.pageSize, quality: settings.quality, searchable: settings.searchablePdf, watermark: '', password: '' };

  const name = h('input', { class: 'input', value: safeName(doc.name) });
  const fmtRow = h('div', { class: 'chips' });
  const pdfOpts = h('div', { class: 'export-opts' });

  function drawFormats() {
    fmtRow.innerHTML = '';
    for (const f of FORMATS) {
      fmtRow.append(h('button', { class: `chip ${f.id === format ? 'active' : ''}`, type: 'button', onClick: () => { format = f.id; drawFormats(); drawOpts(); } }, iconEl(f.icon, 18), f.name));
    }
  }

  function select(label, obj, key) {
    const s = h('select', { class: 'input' }, Object.entries(obj).map(([id, v]) => h('option', { value: id, selected: state[key] === id }, v.name)));
    s.addEventListener('change', () => { state[key] = s.value; });
    return h('label', { class: 'field' }, h('span', {}, label), s);
  }
  function toggle(label, key, desc) {
    const i = h('input', { type: 'checkbox', checked: state[key] });
    i.addEventListener('change', () => { state[key] = i.checked; });
    return h('label', { class: 'switch-row' }, h('div', {}, h('div', {}, label), desc ? h('div', { class: 'muted small' }, desc) : null), h('span', { class: 'switch' }, i, h('i')));
  }
  function text(label, key, placeholder, type = 'text') {
    const i = h('input', { class: 'input', placeholder, type, value: state[key] });
    i.addEventListener('input', () => { state[key] = i.value; });
    return h('label', { class: 'field' }, h('span', {}, label), i);
  }

  function drawOpts() {
    pdfOpts.innerHTML = '';
    if (format === 'pdf') {
      pdfOpts.append(
        h('div', { class: 'grid-2' }, select('Page size', PAGE_SIZES, 'size'), select('Quality', QUALITY, 'quality')),
        toggle('Searchable PDF', 'searchable', 'Adds a hidden text layer so you can search and copy text'),
        h('div', { class: 'grid-2' }, text('Watermark', 'watermark', 'Optional, e.g. CONFIDENTIAL'), text('Password', 'password', 'Optional', 'password')));
    } else if (format === 'jpg' || format === 'png') {
      pdfOpts.append(h('p', { class: 'muted small' }, pages.length > 1 ? `Each of the ${pages.length} pages is saved as its own image.` : 'Saves the page as a high resolution image.'));
    } else if (format === 'long') {
      pdfOpts.append(h('p', { class: 'muted small' }, 'Stitches every page into one tall image, perfect for chat apps.'));
    } else {
      pdfOpts.append(h('p', { class: 'muted small' }, 'Exports the recognized text of every page as a plain text file.'));
    }
  }

  async function produce() {
    const base = safeName(name.value);
    const b = busy('Preparing your file');
    try {
      if (format === 'pdf') {
        if (state.searchable) {
          for (let i = 0; i < pages.length; i++) {
            if (!pages[i].ocr) {
              b.update(`Reading text on page ${i + 1}`, i / pages.length);
              try { pages[i].ocr = { ...(await recognize(pages[i].image, settings.ocrLang)), lang: settings.ocrLang }; await db.putPage(pages[i]); } catch (e) { console.warn(e); }
            }
          }
        }
        b.update('Building PDF', 0.95);
        Object.assign(settings, { pageSize: state.size, quality: state.quality, searchablePdf: state.searchable }); saveSettings();
        const blob = await buildPDF(pages.map((p) => ({ image: p.image, ocr: p.ocr, width: p.width, height: p.height })),
          { ...state, title: doc.name });
        return [{ blob, filename: base + '.pdf' }];
      }
      if (format === 'jpg' || format === 'png') {
        const out = [];
        for (let i = 0; i < pages.length; i++) {
          let blob = pages[i].image;
          if (format === 'png') {
            // PNG is rendered fresh from the original photo so it is truly lossless.
            b.update(`Rendering page ${i + 1} of ${pages.length}`, i / pages.length);
            blob = await toBlob(await renderPage(pages[i]), 'image/png');
          }
          out.push({ blob, filename: pages.length > 1 ? `${base} page ${i + 1}.${format}` : `${base}.${format}` });
        }
        return out;
      }
      if (format === 'long') return [{ blob: await buildLongImage(pages.map((p) => p.image)), filename: base + ' long.jpg' }];
      const parts = [];
      for (let i = 0; i < pages.length; i++) {
        if (!pages[i].ocr) {
          b.update(`Reading text on page ${i + 1}`, i / pages.length);
          pages[i].ocr = { ...(await recognize(pages[i].image, settings.ocrLang)), lang: settings.ocrLang }; await db.putPage(pages[i]);
        }
        parts.push(pages[i].ocr.text);
      }
      return [{ blob: new Blob([parts.join('\n\n')], { type: 'text/plain' }), filename: base + '.txt' }];
    } finally { b.done(); }
  }

  const zipNameFor = () => `${safeName(name.value)} ${format.toUpperCase()}.zip`;

  async function doSave() {
    try {
      const files = await produce();
      const r = await saveFiles(files, { zipName: zipNameFor() });
      if (r.cancelled) return;
      if (!r.ok) { toast('Could not save the file'); return; }
      const what = files.length > 1 ? `${files.length} files` : files[0].filename;
      toast(`Saved ${what}${r.where ? ' to ' + r.where : ''}`, 'ok');
      close();
    } catch (e) { console.error(e); toast('Export failed: ' + (e && e.message ? e.message : 'unknown error')); }
  }

  async function doShare() {
    try {
      const files = await produce();
      const r = await shareFiles(files, { zipName: zipNameFor() });
      if (r.needsTap) {
        // The browser needs a fresh tap after preparing the file.
        const done = sheet('Your file is ready', h('div', { class: 'dialog-body' },
          h('p', {}, files.length > 1 ? `${files.length} files are ready to share.` : `${files[0].filename} is ready to share.`),
          h('div', { class: 'row end gap' },
            btn('Save instead', 'download', async () => { done(); await saveFiles(files, { zipName: zipNameFor() }); }, 'ghost'),
            btn('Share now', 'share', async () => { done(); await shareFiles(files, { zipName: zipNameFor() }); }, 'primary'))));
        return;
      }
      if (r.saved && r.ok) toast(`Saved${r.where ? ' to ' + r.where : ''}`, 'ok');
    } catch (e) { console.error(e); toast('Sharing failed: ' + (e && e.message ? e.message : 'unknown error')); }
  }

  drawFormats(); drawOpts();
  const close = sheet('Export', h('div', { class: 'export' },
    h('label', { class: 'field' }, h('span', {}, 'File name'), name),
    fmtRow, pdfOpts,
    h('div', { class: 'row gap end' }, btn('Share', 'share', doShare, 'ghost'), btn('Save', 'download', doSave, 'primary'))), { wide: true });
}
