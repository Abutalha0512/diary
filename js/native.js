// What the Android app adds to the page. In a browser `native` is null and the web's own ways are used.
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

export const native = app && {
  fingerReady: () => app.fingerReady(),
  /** Locks a secret behind the sensor / asks the sensor to give it back. */
  fingerSeal: (secret) => ask((id) => app.fingerSeal(id, secret)),
  fingerOpen: (sealed) => ask((id) => app.fingerOpen(id, sealed)),
  /** Status bar colours, and what shows behind the page while it loads. */
  look: (desk, darkIcons) => app.look(desk, darkIcons),
  awake: (on) => app.awake(on),
  /** Recordings on this phone, as [{ name, type, modified, size, secs, call, read() }]. find looks for them, pick lets the owner choose. */
  findVoices: async () => files(await ask((id) => app.findVoices(id))),
  pickVoices: async () => files(await ask((id) => app.pickVoices(id))),
  /** Saves a file under Downloads/Diary in pieces, so its size never matters. A file of the same name is replaced. */
  async save(name, blob) {
    const PIECE = 512 * 1024; // the backup is plain ASCII, so bytes and characters line up
    if (!app.fileStart()) throw new Error('storage');
    for (let at = 0; at < blob.size; at += PIECE) {
      if (!app.filePart(await blob.slice(at, at + PIECE).text())) throw new Error('storage');
    }
    if (!app.fileEnd(name)) throw new Error('storage');
  },
};
