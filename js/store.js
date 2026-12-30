// IndexedDB, wrapped just enough, or the Android app's own database. Only sealed records ever reach it,
// apart from `meta`: how the book looks, and the wrapped keys.

import { native } from './native.js';

let db = null;
/** False when the browser refuses storage (some private windows): the diary then lasts only until the tab closes. */
export let lasting = true;
const memory = { meta: new Map(), entries: new Map(), photos: new Map() };

const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });

export async function openStore() {
  if (native) return;
  try {
    const req = indexedDB.open('diary', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('meta');
      req.result.createObjectStore('entries', { keyPath: 'id' });
      req.result.createObjectStore('photos', { keyPath: 'id' });
    };
    db = await done(req);
    db.onversionchange = () => db.close();
  } catch {
    lasting = false;
  }
}

/** Runs writes in one transaction: all of them land, or none. */
export function write(stores, work) {
  if (native) {
    const changes = [];
    work(Object.fromEntries(stores.map((s) => [s, {
      put: (v, k) => changes.push([s, k ?? v.id, v]), delete: (k) => changes.push([s, k]), clear: () => changes.push([s]),
    }])));
    return native.kept.write(changes);
  }
  if (!db) {
    work(Object.fromEntries(stores.map((s) => [s, {
      put: (v, k) => memory[s].set(k ?? v.id, v), delete: (k) => memory[s].delete(k), clear: () => memory[s].clear(),
    }])));
    return Promise.resolve();
  }
  return new Promise((ok, no) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => ok();
    tx.onabort = tx.onerror = () => no(tx.error);
    work(Object.fromEntries(stores.map((s) => [s, tx.objectStore(s)])));
  });
}

export const get = async (store, key) => (native ? native.kept.get(store, key) : db ? done(db.transaction(store).objectStore(store).get(key)) : memory[store].get(key));
export const all = async (store) => (native ? native.kept.all(store) : db ? done(db.transaction(store).objectStore(store).getAll()) : [...memory[store].values()]);
export const names = async (store) => (native ? native.kept.names(store) : db ? done(db.transaction(store).objectStore(store).getAllKeys()) : [...memory[store].keys()]);
export const setMeta = (key, value) => write(['meta'], ({ meta }) => meta.put(value, key));
