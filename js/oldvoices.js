// Bringing in voice notes recorded before the diary: finding their real date, and asking before adding.
import { h, card, dayKey, fromKey, clock } from './ui.js';
import { length, peaks } from './voice.js';

/* ---- When was it recorded? (no DOM, tested on its own) ---- */

const valid = (y, m, d, hh = 12, mm = 0, ss = 0) => {
  const t = new Date(y, m - 1, d, hh, mm, ss);
  const real = t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d && hh < 24 && mm < 60 && ss < 60;
  return real && y >= 2000 && t.getTime() < Date.now() + 864e5 ? t.getTime() : null;
};

/** Recorders and chat apps usually write the date into the name. Returns { at, timed } or null. */
export function dateInName(name) {
  const tries = [
    /(?<!\d)(20\d\d)[-_. ]?(\d\d)[-_. ]?(\d\d)(?:(?:[-_. T]|at)+(\d\d)[-_.:h ]?(\d\d)(?:[-_.:m ]?(\d\d))?)?(?!\d)/, // 20240512_193022, 2024-05-12 19.30
    /(?<!\d)(20\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?!\d)/, // 20240512193022
    /(?<!\d)(\d\d)(\d\d)(\d\d)[-_](\d\d)(\d\d)(\d\d)(?!\d)/, // 240512_193022
  ];
  for (const r of tries) {
    const m = name.match(r)?.slice(1).map((x) => (x == null ? undefined : Number(x)));
    if (!m) continue;
    if (m[0] < 100) m[0] += 2000;
    const at = valid(...m);
    if (at) return { at, timed: m[3] != null };
    const day = valid(m[0], m[1], m[2]);
    if (day) return { at: day, timed: false };
  }
  const ms = Number(name.match(/(?<!\d)(1[0-9]\d{11})(?!\d)/)?.[1]);
  return ms && ms < Date.now() ? { at: ms, timed: true } : null;
}

/** M4A and MP4 files carry the moment they were made. */
export function dateInFile(bytes) {
  const b = new Uint8Array(bytes);
  for (let i = 4; i < b.length - 16; i++) {
    if (b[i] !== 0x6d || b[i + 1] !== 0x76 || b[i + 2] !== 0x68 || b[i + 3] !== 0x64) continue; // "mvhd"
    const v = new DataView(b.buffer, b.byteOffset + i + 4);
    const secs = v.getUint8(0) === 1 ? v.getUint32(4) * 2 ** 32 + v.getUint32(8) : v.getUint32(4);
    const at = (secs - 2_082_844_800) * 1000; // counted from 1904
    return at > Date.UTC(2000, 0) && at < Date.now() + 864e5 ? at : null;
  }
  return null;
}

/** The name wins, then the file's own stamp, then when it was last changed. */
export function whenRecorded({ name, stamp, modified }) {
  const n = dateInName(name);
  const best = stamp || modified;
  if (n?.timed) return n;
  if (n) return best && dayKey(new Date(best)) === dayKey(new Date(n.at)) ? { at: best, timed: true } : n;
  return best ? { at: best, timed: true } : { at: Date.now(), timed: false };
}

export const plainName = (file) => file.replace(/\.[a-z0-9]{2,5}$/i, '').trim().slice(0, 80);

/* ---- Reading ---- */

const TYPES = { m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm', flac: 'audio/flac', amr: 'audio/amr', '3gp': 'audio/3gpp' };
export const typeOf = (name, given) => TYPES[name.split('.').pop().toLowerCase()] || (/^audio\/[\w.-]+$/.test(given) ? given : 'audio/mpeg');

/** How long it plays, or null when this device cannot play it. */
async function duration(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const a = new Audio();
    a.preload = 'metadata';
    await new Promise((ok, no) => { a.onloadedmetadata = ok; a.onerror = no; setTimeout(no, 8000); a.src = url; });
    if (a.duration === Infinity) {
      await new Promise((ok) => { a.ondurationchange = () => a.duration !== Infinity && ok(); setTimeout(ok, 3000); a.currentTime = 1e7; });
    }
    return Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

/** The shape of the sound. Very long notes get an even row instead, to spare the memory. */
async function shapeOf(bytes, secs) {
  if (secs > 1800) return peaks([]).map((_, i) => 34 + (i % 3) * 14);
  try {
    const data = (await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes.slice(0))).getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / 400));
    const loud = [];
    for (let i = 0; i < data.length; i += step) {
      let sum = 0, n = 0;
      for (let j = i; j < Math.min(data.length, i + step); j += 4) { sum += data[j] ** 2; n++; }
      loud.push(Math.sqrt(sum / n));
    }
    return peaks(loud);
  } catch { return peaks([]).map(() => 40); }
}

/** files: [{ name, type, modified, size, secs?, read() → Blob }] */
export async function look(files, had) {
  const out = [];
  for (const f of files) {
    const item = { ...f, title: plainName(f.name), type: typeOf(f.name, f.type) };
    if (item.secs == null) {
      const blob = new Blob([await f.read()], { type: item.type });
      item.secs = await duration(blob);
      if (item.type === 'audio/mp4') {
        const part = 400_000; // the stamp sits near the start or the end
        item.stamp = dateInFile(await blob.slice(0, part).arrayBuffer()) ?? dateInFile(await blob.slice(-part).arrayBuffer());
      }
    } else if (/amr|3gpp/.test(item.type) && !new Audio().canPlayType(item.type)) item.secs = null;
    Object.assign(item, whenRecorded({ name: f.name, stamp: item.stamp, modified: f.modified }));
    item.had = had(item);
    out.push(item);
  }
  return out.sort((a, b) => !a.secs - !b.secs || b.at - a.at); // what can't be played goes last
}

export async function take(item) {
  const bytes = await new Blob([await item.read()]).arrayBuffer();
  const secs = item.secs;
  return { bytes, note: { secs, type: item.type, name: item.title, at: item.at, timed: item.timed, peaks: await shapeOf(bytes, secs) } };
}

/** Shows what was found and asks. Resolves to the chosen ones, with any dates put right. */
export function review(items) {
  const usable = items.filter((i) => i.secs && !i.had);
  return card((close) => {
    const go = h('button.solid', { type: 'button', onclick: () => close(items.filter((i) => i.on)) });
    const all = h('input', { type: 'checkbox', id: 'allvoices', onchange: () => { usable.forEach((i) => { i.on = all.checked; i.box.checked = i.on; }); count(); } });
    const count = () => {
      const n = usable.filter((i) => i.on).length;
      go.textContent = n ? `Add ${n}` : 'Add';
      go.disabled = !n;
      all.checked = n > 0 && n === usable.length;
      all.indeterminate = n > 0 && n < usable.length;
    };
    const rows = items.map((i, k) => {
      const can = i.secs && !i.had;
      i.on = !!can && !i.call;
      i.box = h('input', { type: 'checkbox', id: `voice${k}`, checked: i.on, disabled: !can, onchange: () => { i.on = i.box.checked; count(); } });
      const when = h('input', {
        type: 'date', value: dayKey(new Date(i.at)), max: dayKey(), disabled: !can, 'aria-label': `Date of ${i.title}`,
        onchange: () => {
          if (!when.value || when.value > dayKey()) return;
          const t = new Date(i.at), d = fromKey(when.value);
          i.at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), t.getHours(), t.getMinutes(), t.getSeconds()).getTime();
        },
      });
      const about = i.had ? 'Already in your diary' : !i.secs ? 'This phone can’t play this kind of file here' : `${length(i.secs)}${i.timed ? `, ${clock(new Date(i.at))}` : ''}`;
      return h('li', i.box, h('label', { htmlFor: `voice${k}` }, h('b', i.title), h('span', about)), can ? when : null);
    });
    count();
    return [
      h('h2', items.length === 1 ? 'Add this voice note?' : 'Add these voice notes?'),
      h('p.small', 'Each one goes on the page for its date. Change a date if it’s wrong. The originals stay where they are.'),
      usable.length > 1 ? h('label.all', all, h('span', 'All of them')) : null,
      h('ul.found', rows),
      h('div.row.end', h('button.plain', { type: 'button', onclick: () => close(null) }, 'Cancel'), go),
    ].filter(Boolean);
  });
}
