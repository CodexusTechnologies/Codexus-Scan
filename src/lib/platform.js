// Saving and sharing that works the right way on every platform.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { blobToDataURL } from './imaging.js';

export const isNative = () => Capacitor.isNativePlatform();
export const isDesktop = () => !!window.codexusDesktop;
export const platformName = () => {
  if (isDesktop()) return window.codexusDesktop.platform === 'darwin' ? 'macOS' : window.codexusDesktop.platform === 'win32' ? 'Windows' : 'Linux';
  if (isNative()) return Capacitor.getPlatform() === 'ios' ? 'iOS' : 'Android';
  if (isHarmony() || /HarmonyOS|OpenHarmony|ArkWeb/i.test(navigator.userAgent)) return 'HarmonyOS';
  return 'Web';
};

export const isHarmony = () => !!window.codexusHarmony;

export async function saveFile(blob, filename) {
  if (isHarmony()) {
    const dataUrl = await blobToDataURL(blob);
    window.codexusHarmony.saveFile(filename, dataUrl.split(',')[1]);
    return filename;
  }
  if (isDesktop()) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    return window.codexusDesktop.saveFile(filename, buf);
  }
  if (isNative()) {
    const dataUrl = await blobToDataURL(blob);
    const data = dataUrl.split(',')[1];
    const res = await Filesystem.writeFile({ path: filename, data, directory: Directory.Documents, recursive: true })
      .catch(() => Filesystem.writeFile({ path: filename, data, directory: Directory.Cache }));
    await Share.share({ title: filename, url: res.uri, dialogTitle: 'Save or send ' + filename });
    return res.uri;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return filename;
}

export async function shareFile(blob, filename) {
  if (isHarmony()) return saveFile(blob, filename);
  if (isNative()) {
    const dataUrl = await blobToDataURL(blob);
    const res = await Filesystem.writeFile({ path: filename, data: dataUrl.split(',')[1], directory: Directory.Cache });
    await Share.share({ title: filename, url: res.uri, dialogTitle: 'Share ' + filename });
    return true;
  }
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return true; } catch { return false; }
  }
  await saveFile(blob, filename);
  return true;
}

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
