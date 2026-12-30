// A backup is the sealed records as they are, plus the wrapped keys. Nothing in it is readable without the lock.
import { toB64, fromB64 } from './bytes.js';
import { open, openJSON, seal, sealJSON } from './vault.js';
import * as store from './store.js';

const out = (r) => ({ id: r.id, iv: toB64(r.iv), data: toB64(r.data) });
const back = (r) => {
  if (!/^[\w-]{1,64}$/.test(r.id)) throw new Error('bad id');
  return { id: r.id, iv: fromB64(r.iv), data: fromB64(r.data).buffer };
};

/** used: ids of the photos and voice notes to take along, or null for all. */
export async function pack(vault, used) {
  const [entries, photos, mine] = await Promise.all([store.all('entries'), store.names('photos'), store.get('meta', 'mine')]);
  const { finger, ...ways } = vault.ways; // a fingerprint only means something on its own device
  const head = JSON.stringify({ app: 'diary', v: 1, vault: { ...vault, ways }, mine: mine ? out(mine) : null });
  // Built in pieces, one photo or voice note at a time, so a big diary never has to fit in memory at once.
  const parts = [head.slice(0, -1), ',"entries":['];
  entries.forEach((r, i) => parts.push(i ? ',' : '', JSON.stringify(out(r))));
  parts.push('],"photos":[');
  let first = true;
  for (const id of photos) {
    const r = !used || used.has(id) ? await store.get('photos', id) : null;
    if (!r) continue;
    parts.push(new Blob([first ? '' : ',', JSON.stringify(out(r))]));
    first = false;
  }
  parts.push(']}');
  return new Blob(parts, { type: 'application/json' });
}

export function unpack(text) {
  const d = JSON.parse(text);
  if (d.app !== 'diary' || d.v !== 1 || !d.vault?.id || !/^(pattern|pin|password)$/.test(d.vault.ways?.lock?.kind)) throw new Error('not a diary backup');
  return { vault: d.vault, mine: d.mine ? back(d.mine) : null, entries: d.entries.map(back), photos: d.photos.map(back) };
}

/** Bring in pages that are missing here or newer in the backup. Returns how many. */
export async function merge(copy, theirs, ours, have) {
  const photos = new Map(copy.photos.map((r) => [r.id, r]));
  const add = { entries: [], photos: [] };
  for (const r of copy.entries) {
    const e = await openJSON(theirs, r);
    if (have.has(r.id) && have.get(r.id).updated >= e.updated) continue;
    add.entries.push(await sealJSON(ours, r.id, e));
    for (const p of [...(e.photos || []), ...(e.voices || [])]) {
      const rec = photos.get(p.id);
      if (rec) add.photos.push(await seal(ours, p.id, await open(theirs, rec)));
    }
  }
  if (add.entries.length) {
    await store.write(['entries', 'photos'], (s) => {
      add.entries.forEach((r) => s.entries.put(r));
      add.photos.forEach((r) => s.photos.put(r));
    });
  }
  return add.entries.length;
}
