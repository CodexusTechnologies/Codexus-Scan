// Small interface helpers: element builder, toasts, sheets, dialogs and progress overlay.
import { icon } from './icons.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const iconEl = (name, size, cls) => {
  const s = document.createElement('span');
  s.className = 'ic-wrap';
  s.innerHTML = icon(name, size, cls);
  return s;
};

export function btn(label, iconName, onClick, cls = '') {
  return h('button', { class: `btn ${cls}`, onClick, type: 'button' }, iconName ? iconEl(iconName, 20) : null, label ? h('span', {}, label) : null);
}

export function iconBtn(iconName, title, onClick, cls = '') {
  return h('button', { class: `icon-btn ${cls}`, title, 'aria-label': title, onClick, type: 'button' }, iconEl(iconName, 22));
}

let toastTimer;
export function toast(msg, kind = '') {
  let t = document.querySelector('.toast');
  if (!t) { t = h('div', { class: 'toast' }); document.body.append(t); }
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/** Bottom sheet on phones, centered dialog on large screens. Returns a close function. */
export function sheet(title, content, { onClose, wide = false } = {}) {
  const overlay = h('div', { class: 'overlay' });
  const panel = h('div', { class: `sheet ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grip' }), h('h3', {}, title), iconBtn('close', 'Close', () => close())),
    h('div', { class: 'sheet-body' }, content));
  overlay.append(panel);
  const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); onClose && onClose(); };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  return close;
}

export function confirmDialog(title, message, okLabel = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); close(); } };
    const body = h('div', { class: 'dialog-body' }, h('p', {}, message),
      h('div', { class: 'row end gap' }, btn('Cancel', null, () => finish(false), 'ghost'), btn(okLabel, null, () => finish(true), danger ? 'danger' : 'primary')));
    const close = sheet(title, body, { onClose: () => { if (!done) { done = true; resolve(false); } } });
  });
}

export function promptDialog(title, value = '', { placeholder = '', okLabel = 'Save', type = 'text' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'input', value, placeholder, type });
    const finish = (v) => { if (!done) { done = true; resolve(v); close(); } };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(input.value.trim()); });
    const body = h('div', { class: 'dialog-body' }, input,
      h('div', { class: 'row end gap' }, btn('Cancel', null, () => finish(null), 'ghost'), btn(okLabel, null, () => finish(input.value.trim()), 'primary')));
    const close = sheet(title, body, { onClose: () => { if (!done) { done = true; resolve(null); } } });
    setTimeout(() => { input.focus(); input.select(); }, 250);
  });
}

export function busy(message = 'Working') {
  const bar = h('div', { class: 'busy-bar' }, h('i'));
  const label = h('div', { class: 'busy-label' }, message);
  const el = h('div', { class: 'busy' }, h('div', { class: 'busy-card' }, h('div', { class: 'spinner' }), label, bar));
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  return {
    update(msg, progress) {
      if (msg) label.textContent = msg;
      if (progress != null) bar.firstChild.style.width = Math.round(progress * 100) + '%';
    },
    done() { el.classList.remove('show'); setTimeout(() => el.remove(), 200); }
  };
}

export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

export function formatDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return 'Today ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export function pickFiles({ accept = 'image/*', multiple = true } = {}) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}
