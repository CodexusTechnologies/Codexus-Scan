import { h, btn, sheet, toast, confirmDialog } from '../lib/ui.js';
import { settings, saveSettings } from '../lib/services.js';
import { FILTERS } from '../lib/imaging.js';
import { PAGE_SIZES, QUALITY } from '../lib/pdf.js';
import { OCR_LANGUAGES } from '../lib/ocr.js';
import { platformName, openExternal } from '../lib/platform.js';
import * as db from '../lib/db.js';
import { go } from '../router.js';
import markUrl from '../assets/codexus-mark.png';

export const APP_VERSION = __APP_VERSION__;

export function openSettings() {
  const sel = (label, key, options) => {
    const s = h('select', { class: 'input' }, options.map(([v, n]) => h('option', { value: v, selected: settings[key] === v }, n)));
    s.addEventListener('change', () => { settings[key] = s.value; saveSettings(); });
    return h('label', { class: 'field' }, h('span', {}, label), s);
  };
  const tog = (label, key, desc) => {
    const i = h('input', { type: 'checkbox', checked: settings[key] });
    i.addEventListener('change', () => { settings[key] = i.checked; saveSettings(); });
    return h('label', { class: 'switch-row' }, h('div', {}, h('div', {}, label), h('div', { class: 'muted small' }, desc)), h('span', { class: 'switch' }, i, h('i')));
  };
  sheet('Settings', h('div', { class: 'settings' },
    h('h4', {}, 'Scanning'),
    sel('Default filter', 'defaultFilter', FILTERS.map((f) => [f.id, f.name])),
    tog('Auto capture', 'autoCapture', 'Takes the photo when the document is steady'),
    h('h4', {}, 'Export'),
    h('div', { class: 'grid-2' },
      sel('PDF page size', 'pageSize', Object.entries(PAGE_SIZES).map(([k, v]) => [k, v.name])),
      sel('PDF quality', 'quality', Object.entries(QUALITY).map(([k, v]) => [k, v.name]))),
    tog('Searchable PDF', 'searchablePdf', 'Adds recognized text inside every exported PDF'),
    sel('Text recognition language', 'ocrLang', OCR_LANGUAGES.map((l) => [l.id, l.name])),
    h('h4', {}, 'Appearance'),
    sel('Theme', 'theme', [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']]),
    h('h4', {}, 'Privacy'),
    h('p', { class: 'muted small' }, 'Every scan, page and recognized word stays on this device. Codexus Scan has no account, no tracking and no cloud upload.'),
    btn('Erase all documents', 'trash', async () => {
      if (!(await confirmDialog('Erase everything', 'Delete every document stored by Codexus Scan on this device?', 'Erase', true))) return;
      for (const d of await db.listDocs()) await db.deleteDoc(d);
      toast('All documents erased'); go('home', {}, { replace: true });
    }, 'ghost danger-text'),
    h('div', { class: 'about' },
      h('img', { src: markUrl, alt: '' }),
      h('div', {}, h('b', {}, 'Codexus Scan ' + APP_VERSION), h('div', { class: 'muted small' }, `Running on ${platformName()}. Made by Codexus Technologies.`)),
      btn('Website', null, () => openExternal('https://github.com/CodexusTechnologies/Codexus-Scan'), 'ghost sm'))), { wide: true });
}
