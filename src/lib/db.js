// Local, private storage for documents and pages (IndexedDB). Nothing leaves the device.
const DB_NAME = 'codexus-scan';
const DB_VERSION = 1;
let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('pages')) {
        const s = db.createObjectStore('pages', { keyPath: 'id' });
        s.createIndex('docId', 'docId');
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
  });
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

export async function listDocs() {
  const db = await open();
  const docs = await req2p(db.transaction('docs').objectStore('docs').getAll());
  return docs.sort((a, b) => b.updated - a.updated);
}
export async function getDoc(id) {
  const db = await open();
  return req2p(db.transaction('docs').objectStore('docs').get(id));
}
export const putDoc = (doc) => tx('docs', 'readwrite', (s) => s.put(doc));

export async function getPage(id) {
  const db = await open();
  return req2p(db.transaction('pages').objectStore('pages').get(id));
}
export async function getPages(doc) {
  const pages = await Promise.all(doc.pageIds.map(getPage));
  return pages.filter(Boolean);
}
export const putPage = (page) => tx('pages', 'readwrite', (s) => s.put(page));
export const deletePage = (id) => tx('pages', 'readwrite', (s) => s.delete(id));

export async function deleteDoc(doc) {
  for (const id of doc.pageIds) await deletePage(id);
  await tx('docs', 'readwrite', (s) => s.delete(doc.id));
}

export async function kvGet(key, fallback) {
  const db = await open();
  const v = await req2p(db.transaction('kv').objectStore('kv').get(key));
  return v === undefined ? fallback : v;
}
export const kvSet = (key, value) => tx('kv', 'readwrite', (s) => s.put(value, key));

export function newDocName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `Scan ${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}
