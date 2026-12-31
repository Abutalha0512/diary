// What the Android app adds to the page. In a browser `native` is null and the web's own ways are used.
import { toB64, fromB64 } from './bytes.js';

const app = globalThis.DiaryApp ?? null;

const waiting = new Map();
let next = 1;
/** The app answers through here. */
globalThis.diaryAnswer = (id, ok, value) => {
  const w = waiting.get(id);
  waiting.delete(id);
  if (ok) w?.resolve(value); else w?.reject(Object.assign(new Error(value), { name: value }));
};
const ask = (run) => new Promise((resolve, reject) => {
  const id = next++;
  waiting.set(id, { resolve, reject });
  run(id);
});

const files = (json) => JSON.parse(json).map(({ url, ...f }) => ({
  ...f, secs: f.secs || null, read: async () => { const r = await fetch(url); if (!r.ok) throw new Error('read'); return r.blob(); },
}));

/* Records hold raw bytes, which JSON does not have. */
const toText = (value) => JSON.stringify(value, (_, v) => (v instanceof ArrayBuffer ? { $buffer: toB64(v) } : ArrayBuffer.isView(v) ? { $bytes: toB64(v) } : v));
const fromText = (text) => JSON.parse(text, (_, v) => (v?.$buffer != null ? fromB64(v.$buffer).buffer : v?.$bytes != null ? fromB64(v.$bytes) : v));
const read = async (path) => {
  const r = await fetch(`/kept/${path}`);
  if (!r.ok) throw new Error('storage');
  return r.text();
};
const PIECE = 512 * 1024; // the most to hand over in one go

export const native = app && {
  /** The app's own database, in place of IndexedDB. changes: [store] clears, [store, name] deletes, [store, name, value] puts. */
  kept: {
    async write(changes) {
      if (!app.keepStart()) throw new Error('storage');
      let ok = true;
      try {
        for (const [store, name, value] of changes) {
          if (value === undefined) { ok &&= app.keepDelete(store, name ?? null); continue; }
          const text = toText(value);
          for (let at = 0; at < text.length; at += PIECE) app.keepPart(text.slice(at, at + PIECE));
          ok &&= app.keepPut(store, name);
        }
      } catch { ok = false; }
      if (!app.keepEnd(ok)) throw new Error('storage');
    },
    async get(store, name) { const t = await read(`${store}/one/${encodeURIComponent(name)}`); return t ? fromText(t) : undefined; },
    async all(store) { return (await read(store)).split('\n').filter(Boolean).map(fromText); },
    async names(store) { return JSON.parse(await read(`${store}/names`)); },
  },
  /** 'ready', 'weak', 'none', 'busy', 'closed' or '': see Finger.java. */
  fingerState: () => app.fingerState(),
  /** Goes to the phone's own page for saving a finger. Returns the state afterwards. */
  fingerSetUp: () => ask((id) => app.fingerSetUp(id)),
  /** Locks a secret behind the sensor / asks the sensor to give it back. */
  fingerSeal: (secret) => ask((id) => app.fingerSeal(id, secret)),
  fingerOpen: (sealed) => ask((id) => app.fingerOpen(id, sealed)),
  /** Status bar colours, and what shows behind the page while it loads. */
  look: (desk, darkIcons) => app.look(desk, darkIcons),
  awake: (on) => app.awake(on),
  /** Brings up the keyboard: a web view only does so by itself when the writing is tapped. */
  keyboard: () => app.keyboard(),
  /** Recordings on this phone, as [{ name, type, modified, size, secs, call, read() }]. find looks for them, pick lets the owner choose. */
  findVoices: async () => files(await ask((id) => app.findVoices(id))),
  pickVoices: async () => files(await ask((id) => app.pickVoices(id))),
  /** Saves name.json under Downloads/Diary in pieces, so its size never matters. An earlier one of that name is replaced. Returns its final name. */
  async save(name, blob) {
    if (!app.fileStart()) throw new Error('storage');
    for (let at = 0; at < blob.size; at += PIECE) {
      if (!app.filePart(await blob.slice(at, at + PIECE).text())) throw new Error('storage'); // plain ASCII, so any cut is a clean one
    }
    const saved = app.fileEnd(name);
    if (!saved) throw new Error('storage');
    return saved;
  },
};
