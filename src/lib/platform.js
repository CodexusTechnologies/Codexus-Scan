// Saving and sharing done the right way on every platform.
//
//  Android and iOS   files are written in small pieces (large PDFs never pass through the
//                    bridge in one piece). Save keeps a copy in Documents/Codexus Scan
//                    (Files app on iOS, Documents folder on Android) and reports where.
//                    Share opens the system share sheet with every file.
//  Windows, macOS,   one save dialog for a single file, one folder choice for several files.
//  Linux             Share uses the macOS share menu, elsewhere it saves.
//  HarmonyOS         a native save dialog through the app bridge; several files become a ZIP.
//  Browser           a download (several files become one ZIP). Share uses the system share
//                    sheet and asks for one more tap when the browser requires it.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { makeZip } from './zip.js';

const FOLDER = 'Codexus Scan';
// Tests can replace the native plugins.
const native = () => (typeof window !== 'undefined' && window.__codexusNativeMock) || { Filesystem, Share, Directory };

export const isNative = () => !!(typeof window !== 'undefined' && window.__codexusNativeMock) || Capacitor.isNativePlatform();
export const isDesktop = () => !!window.codexusDesktop;
export const isHarmony = () => !!window.codexusHarmony;
export const platformName = () => {
  if (isDesktop()) return window.codexusDesktop.platform === 'darwin' ? 'macOS' : window.codexusDesktop.platform === 'win32' ? 'Windows' : 'Linux';
  if (isNative()) return Capacitor.getPlatform() === 'ios' ? 'iOS' : 'Android';
  if (isHarmony() || /HarmonyOS|OpenHarmony|ArkWeb/i.test(navigator.userAgent)) return 'HarmonyOS';
  return 'Web';
};

/** Base64 of a slice of a blob (without the data URL prefix). */
function sliceBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Writes a blob to the native file system in chunks; returns the file uri. */
async function writeNative(blob, path, directory) {
  const { Filesystem: FS } = native();
  const CHUNK = 3 * 1024 * 1024; // multiple of 3 bytes so every piece is valid base64
  let first = true;
  for (let start = 0; start < blob.size || first; start += CHUNK) {
    const data = await sliceBase64(blob.slice(start, start + CHUNK));
    if (first) await FS.writeFile({ path, data, directory, recursive: true });
    else await FS.appendFile({ path, data, directory });
    first = false;
  }
  const { uri } = await FS.getUri({ path, directory });
  return uri;
}

async function uniqueNativeName(dir, directory, filename) {
  const { Filesystem: FS } = native();
  let existing = [];
  try { existing = (await FS.readdir({ path: dir, directory })).files.map((f) => (typeof f === 'string' ? f : f.name)); } catch { existing = []; }
  return uniqueName(filename, existing);
}

export function uniqueName(filename, existing) {
  if (!existing.includes(filename)) return filename;
  const dot = filename.lastIndexOf('.');
  const base = dot > 0 ? filename.slice(0, dot) : filename, ext = dot > 0 ? filename.slice(dot) : '';
  for (let i = 2; i < 1000; i++) { const n = `${base} ${i}${ext}`; if (!existing.includes(n)) return n; }
  return `${base} ${Date.now()}${ext}`;
}

async function zipIfMany(files, zipName) {
  if (files.length <= 1) return files;
  return [{ blob: await makeZip(files), filename: zipName }];
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/**
 * Saves files. Returns { ok, where, cancelled } where `where` is a human description.
 * files: [{ blob, filename }], zipName used when several files must be bundled.
 */
export async function saveFiles(files, { zipName = 'Codexus Scan.zip' } = {}) {
  if (!files.length) return { ok: false };
  if (isDesktop()) {
    const payload = await Promise.all(files.map(async (f) => ({ name: f.filename, bytes: new Uint8Array(await f.blob.arrayBuffer()) })));
    const res = await window.codexusDesktop.saveFiles(payload);
    if (!res) return { ok: false, cancelled: true };
    return { ok: true, where: res };
  }
  if (isNative()) {
    const { Filesystem: FS, Directory: D } = native();
    try { if (FS.requestPermissions) await FS.requestPermissions(); } catch { /* not needed on newer systems */ }
    try {
      const saved = [];
      for (const f of files) {
        const name = await uniqueNativeName(FOLDER, D.Documents, f.filename);
        await writeNative(f.blob, `${FOLDER}/${name}`, D.Documents);
        saved.push(name);
      }
      const where = Capacitor.getPlatform() === 'ios' ? `Files, On My iPhone, Codexus Scan` : `Documents, ${FOLDER}`;
      return { ok: true, where, names: saved };
    } catch (e) {
      // Some devices do not allow writing to Documents: let the person pick a place instead.
      console.warn('Documents not writable, using the share sheet', e);
      const shared = await shareFiles(files, { zipName });
      return { ok: shared.ok, where: shared.ok ? 'the place you chose' : null, cancelled: !shared.ok };
    }
  }
  if (isHarmony()) {
    const [f] = await zipIfMany(files, zipName);
    const data = await sliceBase64(f.blob);
    const res = window.codexusHarmony.saveFile(f.filename, data);
    if (res === 'error') return { ok: false };
    return { ok: true, where: 'the folder you choose' };
  }
  const list = await zipIfMany(files, zipName);
  for (const f of list) download(f.blob, f.filename);
  return { ok: true, where: 'your Downloads folder' };
}

/**
 * Shares files with the system share sheet. Returns { ok, needsTap } where needsTap means
 * the browser requires a fresh tap: call shareFiles again from a click handler.
 */
export async function shareFiles(files, { zipName = 'Codexus Scan.zip' } = {}) {
  if (!files.length) return { ok: false };
  if (isNative()) {
    const { Filesystem: FS, Share: SH, Directory: D } = native();
    const uris = [];
    for (const f of files) uris.push(await writeNative(f.blob, `share/${f.filename}`, D.Cache));
    try {
      await SH.share({ title: files.length === 1 ? files[0].filename : `${files.length} files`, files: uris, dialogTitle: 'Share with' });
      return { ok: true };
    } catch (e) {
      if (/cancel/i.test(String(e && e.message))) return { ok: false, cancelled: true };
      throw e;
    } finally {
      // Clean the share cache later (the receiving app may still be reading).
      setTimeout(() => { for (const f of files) FS.deleteFile({ path: `share/${f.filename}`, directory: D.Cache }).catch(() => {}); }, 120000);
    }
  }
  if (isDesktop()) {
    if (window.codexusDesktop.platform === 'darwin' && window.codexusDesktop.shareFiles) {
      const payload = await Promise.all(files.map(async (f) => ({ name: f.filename, bytes: new Uint8Array(await f.blob.arrayBuffer()) })));
      await window.codexusDesktop.shareFiles(payload);
      return { ok: true };
    }
    const r = await saveFiles(files, { zipName });
    return { ok: r.ok, saved: true, where: r.where };
  }
  if (isHarmony()) {
    const r = await saveFiles(files, { zipName });
    return { ok: r.ok, saved: true, where: r.where };
  }
  const fileObjs = files.map((f) => new File([f.blob], f.filename, { type: f.blob.type || 'application/octet-stream' }));
  if (navigator.canShare && navigator.canShare({ files: fileObjs })) {
    try {
      await navigator.share({ files: fileObjs, title: files[0].filename });
      return { ok: true };
    } catch (e) {
      if (e && e.name === 'AbortError') return { ok: false, cancelled: true };
      if (e && e.name === 'NotAllowedError') return { ok: false, needsTap: true };
    }
  }
  // No share sheet in this browser: save instead.
  const r = await saveFiles(files, { zipName });
  return { ok: r.ok, saved: true, where: r.where };
}

// Single file helpers kept for simple callers.
export const saveFile = (blob, filename) => saveFiles([{ blob, filename }]);
export const shareFile = (blob, filename) => shareFiles([{ blob, filename }]);

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
    document.execCommand('copy'); t.remove(); return true;
  }
}

export function openExternal(url) {
  if (isDesktop()) return window.codexusDesktop.openExternal(url);
  window.open(url, '_blank', 'noopener');
}
