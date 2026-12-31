import { h, $, icon, MOODS, moodArt, dayKey, toast, card, longDate, briefDate, sleep, calm } from './ui.js';
import * as V from './vault.js';
import * as store from './store.js';
import * as cover from './cover.js';
import { Book } from './book.js';
import { renderPage, prints } from './pages.js';
import { Editor, fixRow, clean, plainText } from './editor.js';
import { Corrector } from './words.js';
import { promptFor } from './prompts.js';
import { pack, unpack, merge } from './backup.js';
import { native } from './native.js';
import { GUESSABLE } from './pads.js';
import { look, review, take } from './oldvoices.js';
import { record, canRecord, hush, isPlaying, length, strip } from './voice.js';

const DEFAULTS = { cover: 'letters', paper: 'lined', hand: 'book', light: 'light', lockAfter: 60, autocorrect: true, name: '', backedUp: '', copy: false };
const IDLE = 5 * 60;

const app = {
  vault: null, master: null, settings: { ...DEFAULTS }, tries: { wrong: 0, until: 0 },
  entries: new Map(), mine: { words: [] }, query: '', month: new Date(), finger: '',
  weekStart: (() => { try { const l = new Intl.Locale(navigator.language); return ((l.getWeekInfo?.() ?? l.weekInfo).firstDay) % 7; } catch { return 1; } })(),
  book: null, writing: null, corrector: null, mediaURLs: new Map(), canRecord: canRecord(), native: !!native,
};

/* ---- Settings and look ---- */

function dress() {
  const { cover: c, paper, hand, light } = app.settings;
  const dark = light === 'dark' || (light === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  Object.assign(document.documentElement.dataset, { cover: c, paper, hand, light: dark ? 'dark' : 'light' });
  const desk = getComputedStyle(document.documentElement).getPropertyValue('--desk').trim();
  document.querySelector('meta[name=theme-color]').content = desk;
  native?.look(desk, !dark && c !== 'letters');
}

app.set = (change) => {
  Object.assign(app.settings, change);
  dress();
  store.setMeta('settings', app.settings).catch(cannotSave);
};
app.setTries = (t) => { app.tries = t; return store.setMeta('tries', t); };
app.saveVault = async (vault) => { await store.setMeta('vault', vault); app.vault = vault; changed(); };

const cannotSave = () => toast('This device is out of space, so that wasn’t saved.', null, 9000);

/* ---- Entries ---- */

let sorted = null;
app.list = () => (sorted ||= [...app.entries.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.created - b.created)));

/** Fill in what is worked out from an entry's own content. */
function study(e) {
  e.text = plainText(e.html);
  const first = e.text.split('\n').find((l) => l.trim())?.trim() || '';
  e.title = first.length > 90 ? `${first.slice(0, 90)}…` : first || (e.voices.length ? e.voices[0].name || `A voice note, ${length(e.voices[0].secs)}` : e.photos.length ? (e.photos.length > 1 ? `${e.photos.length} photos` : 'A photo') : 'A day without words');
  e.tags = [...new Set([...e.text.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase()))];
  e.find = [e.text, ...e.voices.map((v) => v.name || '')].join('\n').toLowerCase();
  sorted = null;
  return e;
}

const bare = ({ id, date, created, updated, mood, html, photos, voices }) => ({ id, date, created, updated, mood, html, photos, voices });
const MOOD_IDS = new Set(MOODS.map((m) => m.id));

/** Entries read from storage or a backup are shaped here, so odd data cannot reach the page. */
function shape(raw, id) {
  return study({
    id, date: /^\d{4}-\d\d-\d\d$/.test(raw.date) ? raw.date : dayKey(), created: +raw.created || Date.now(), updated: +raw.updated || 0,
    mood: MOOD_IDS.has(raw.mood) ? raw.mood : null, html: clean(String(raw.html || '')),
    photos: (Array.isArray(raw.photos) ? raw.photos : []).map((p) => ({ id: String(p.id), w: +p.w || 4, h: +p.h || 3 })),
    voices: (Array.isArray(raw.voices) ? raw.voices : []).map((v) => ({
      id: String(v.id), secs: +v.secs || 1, type: /^audio\/[\w.-]+$/.test(v.type) ? v.type : 'audio/webm',
      peaks: (Array.isArray(v.peaks) ? v.peaks : []).slice(0, 100).map((n) => Math.max(6, Math.min(100, +n || 6))),
      ...(v.name ? { name: String(v.name).slice(0, 80) } : {}), ...(+v.at ? { at: +v.at, timed: v.timed !== false } : {}),
    })),
  });
}

async function saveEntry(e) {
  const record = await V.sealJSON(app.master, e.id, bare(e));
  await store.write(['entries'], ({ entries }) => entries.put(record));
  changed();
}

async function forget(...ids) {
  await store.write(['entries'], ({ entries }) => ids.forEach((id) => entries.delete(id)));
  changed();
}

async function saveMine() {
  const record = await V.sealJSON(app.master, 'mine', app.mine);
  await store.setMeta('mine', record);
}

app.streak = () => {
  const days = new Set(app.list().map((e) => e.date));
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  for (; days.has(dayKey(d)); d.setDate(d.getDate() - 1)) n++;
  return n;
};

function bind() {
  const list = app.list().map((e) => ({ type: 'entry', key: e.id }));
  const pages = [{ type: 'today', key: 'today' }, { type: 'contents', key: 'contents' }, ...list, { type: 'blank', key: 'new', first: true }];
  if (pages.length % 2) pages.push({ type: 'blank', key: 'spare' });
  pages.push({ type: 'settings', key: 'settings' }, { type: 'keeping', key: 'keeping' });
  app.book.setPages(app.book.wide ? pages : pages.filter((p) => p.key !== 'spare'));
}

/** Rebuild the pages and stay where we were, or go to `key`. */
function rebind(key = app.book.visible()[0]?.key) {
  bind();
  const i = app.book.indexOf(key);
  app.book.show(i < 0 ? 0 : i);
}

app.goTo = async (key) => { await app.finishWriting(); return app.book.go(app.book.indexOf(key)); };

/* ---- Photos and voice notes: both are sealed files in the `photos` store ---- */

app.mediaURL = async (id, type = 'image/jpeg') => {
  if (app.mediaURLs.has(id)) return app.mediaURLs.get(id);
  const { master } = app;
  const url = (async () => {
    try {
      const record = await store.get('photos', id);
      const bytes = await V.open(master, record);
      return app.master ? URL.createObjectURL(new Blob([bytes], { type })) : null;
    } catch { return null; }
  })();
  app.mediaURLs.set(id, url);
  return url;
};

async function keepMedia(bytes) {
  const id = V.newId();
  const sealed = await V.seal(app.master, id, bytes);
  await store.write(['photos'], ({ photos }) => photos.put(sealed));
  return id;
}

const usedMedia = () => new Set(app.list().flatMap((e) => [...e.photos, ...e.voices].map((m) => m.id)));

app.voices = (e, change) => h('div.voices', e.voices.map((v) => strip(v, () => app.mediaURL(v.id, v.type), change && {
  onremove: (id) => { e.voices = e.voices.filter((x) => x.id !== id); change(true); },
  onname: (name) => { if (name) v.name = name; else delete v.name; change(false); },
})));

app.viewPhoto = async (p) => {
  const url = await app.mediaURL(p.id);
  if (!url) return;
  card((close) => h('button.full', { type: 'button', ariaLabel: 'Close photo', onclick: () => close() }, h('img', { src: url, alt: '' })));
  document.querySelector('dialog.card:last-of-type').classList.add('photo');
};

/** Shrinks a picture and leaves its hidden details (place, camera) behind. */
async function readPhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.84));
  return { w: c.width, h: c.height, bytes: await blob.arrayBuffer() };
}

/** Opens the file picker. The app is out of sight meanwhile, which should not lock it. */
function pick(accept, multiple = false) {
  return new Promise((resolve) => {
    app.graceUntil = Date.now() + 3 * 60_000;
    const input = h('input', { type: 'file', accept, multiple });
    input.addEventListener('change', () => { app.graceUntil = Date.now() + 2000; resolve([...input.files]); });
    input.addEventListener('cancel', () => { app.graceUntil = 0; resolve([]); });
    input.click();
  });
}

/* ---- Writing ---- */

const live = (id) => app.book.el.querySelector(`.slot .entry[data-id="${id}"]`);

/** Open a page for writing: an entry's id, or null for a new one. */
app.write = async (id = null, { date = dayKey(), mood = null, caret = null, typing = true } = {}) => {
  if (app.opening) return; // a second tap while the page is still on its way
  app.opening = true;
  try {
    await app.finishWriting();
    const e = await reach(id, { date, mood });
    if (e) begin(e, caret);
    if (app.writing && typing) native?.keyboard();
  } finally { app.opening = false; }
};

/** Turns to an entry's page, making a new one when there is no id. Null when the book was turned elsewhere meanwhile. */
async function reach(id, { date, mood }) {
  let e = app.entries.get(id);
  if (!e) {
    const now = Date.now();
    e = study({ id: V.newId(), date, created: now, updated: now, mood, html: '', photos: [], voices: [], fresh: true });
    app.entries.set(e.id, e);
    sorted = null;
    const { book } = app;
    const here = book.visible()[0]?.key;
    bind();
    const i = book.indexOf(e.id);
    if (i >= book.at && i < book.at + book.step) book.show(i); // it fills the blank page already in view
    else {
      book.at = Math.max(0, book.indexOf(here));
      if (book.wide) book.at -= book.at % 2;
    }
  }
  if (!live(e.id)) {
    const turning = app.book.go(app.book.indexOf(e.id));
    live(e.id)?.querySelector('.body').focus();
    await turning;
    if (!app.master) return null;
    app.book.finish();
    if (!live(e.id)) {
      if (e.fresh) { app.entries.delete(e.id); sorted = null; rebind(); }
      return null;
    }
  }
  return e;
}

/** Notes where the book is; the function it returns lets the book slide from there to its new place instead of jumping. */
function glide() {
  const { el } = app.book;
  const was = el.getBoundingClientRect().top;
  return () => {
    const by = was - el.getBoundingClientRect().top;
    if (!calm() && Math.abs(by) > 1) el.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], { duration: 320, easing: 'cubic-bezier(.25,.6,.2,1)' });
  };
}

/** A new page that starts with talking instead of typing. */
app.speak = async () => { await app.write(null, { typing: false }); await startVoice(); };

function begin(e, caret) {
  const sheet = live(e.id);
  if (!sheet || app.writing) return;
  const settle = glide();
  const body = sheet.querySelector('.body');
  body.dataset.prompt = e.date === dayKey() ? promptFor(e.date) : 'What happened that day?';
  const w = { e, sheet, body, timer: 0, dirty: false, saving: null };
  app.writing = w;
  app.book.el.classList.add('writing');

  w.editor = new Editor(body, {
    corrector: () => (app.settings.autocorrect ? app.corrector : null),
    onchange: () => { mark(); empties(); tools(); },
    onfix: (info) => { $('fix').replaceChildren(...[fixRow(info, { undo: () => w.editor.undoFix() })].filter(Boolean)); },
    onlearn: (word) => { app.corrector?.learn(word); app.mine.words = [...new Set([...app.mine.words, word.toLowerCase()])]; saveMine().catch(cannotSave); },
  });
  const empties = () => body.classList.toggle('bare', !body.textContent && !body.querySelector('li, h3, blockquote'));
  const mark = () => {
    w.dirty = true;
    status('');
    clearTimeout(w.timer);
    w.timer = setTimeout(saveNow, 600);
  };
  w.mark = mark;

  // The heading turns into its own controls.
  const when = h('input', {
    type: 'date', id: 'when', value: e.date, max: dayKey(), 'aria-label': 'Date',
    onchange: () => { if (when.value && when.value <= dayKey()) { e.date = when.value; label.textContent = briefDate(e.date); sorted = null; mark(); } },
  });
  const label = h('span', briefDate(e.date));
  const moods = h('div.moods.small', { role: 'group', ariaLabel: 'How the day was' }, MOODS.map((m) => h('button', {
    type: 'button', ariaPressed: String(e.mood === m.id), ariaLabel: m.word, title: m.word,
    onpointerdown: (ev) => ev.preventDefault(),
    onclick: (ev) => {
      e.mood = e.mood === m.id ? null : m.id;
      ev.currentTarget.parentNode.childNodes.forEach((b, i) => { b.ariaPressed = String(MOODS[i].id === e.mood); });
      mark();
    },
  }, moodArt(m.id))));
  sheet.querySelector('.head').replaceChildren(
    h('label.date', label, icon('pen'), when), moods,
    h('button.round', { type: 'button', ariaLabel: 'Delete this page', onclick: () => app.remove(e.id) }, icon('trash')));
  w.showPhotos = () => sheet.querySelector('.prints').replaceWith(prints(app, e, (pid) => { e.photos = e.photos.filter((p) => p.id !== pid); w.showPhotos(); mark(); }));
  w.showPhotos();
  w.showVoices = () => sheet.querySelector('.voices').replaceWith(app.voices(e, (redraw) => { if (redraw) w.showVoices(); mark(); }));
  w.showVoices();

  bar();
  const from = caret && (caret.startContainer.nodeType === 1 ? caret.startContainer : caret.startContainer.parentElement);
  if (from?.closest('.body :is(p, h3, li, blockquote)')) { body.focus({ preventScroll: true }); const s = getSelection(); s.removeAllRanges(); s.addRange(caret); } else w.editor.focusEnd();
  empties();
  if (e.mood && e.fresh) mark();
  settle();
}

const status = (text) => { const f = app.writing?.sheet.querySelector('.folio'); if (f) f.dataset.status = text; };

function saveNow() {
  const w = app.writing;
  if (!w || !w.dirty || !app.master) return w?.saving;
  clearTimeout(w.timer);
  w.dirty = false;
  const { e } = w;
  e.html = w.editor.html();
  study(e);
  e.updated = Date.now();
  if (isEmpty(e) && e.fresh) return null;
  delete e.fresh;
  w.saving = saveEntry(e).then(() => status('Saved'), () => { w.dirty = true; status('Not saved'); cannotSave(); });
  return w.saving;
}

const isEmpty = (e) => !e.text && !e.photos.length && !e.voices.length && !e.mood;

app.finishWriting = async () => {
  const w = app.writing;
  if (!w) return;
  await stopVoice();
  await saveNow();
  await w.saving;
  if (app.writing !== w) return;
  app.writing = null;
  w.editor.stop();
  const settle = glide();
  w.body.blur();
  app.book.el.classList.remove('writing');
  $('fix').replaceChildren();
  const { e } = w;
  let key = e.id;
  if (isEmpty(e)) {
    app.entries.delete(e.id);
    sorted = null;
    key = null;
    if (!e.fresh) await forget(e.id).catch(cannotSave);
  } else if (e.text) app.corrector?.absorb(e.text);
  if (app.master) { const at = app.book.at; bind(); app.book.show(key ? app.book.indexOf(key) : Math.min(at, app.book.indexOf('new'))); }
  settle();
};

app.touchPage = (ev, id) => {
  if (app.writing || !getSelection().isCollapsed || ev.target.closest('button')) return;
  const e = app.entries.get(id);
  const li = ev.target.closest('.ticks > li');
  if (li && ev.clientX < li.getBoundingClientRect().left) {
    li.toggleAttribute('data-done');
    e.html = clean(li.closest('.body').innerHTML);
    e.updated = Date.now();
    saveEntry(study(e)).catch(cannotSave);
    return;
  }
  const { clientX: x, clientY: y } = ev;
  let caret = null;
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    if (p) { caret = document.createRange(); caret.setStart(p.offsetNode, p.offset); }
  } else caret = document.caretRangeFromPoint?.(x, y);
  if (caret && !ev.currentTarget.querySelector('.body').contains(caret.startContainer)) caret = null;
  app.write(id, { caret });
};

app.remove = async (id) => {
  const e = app.entries.get(id);
  const w = app.writing;
  if (w) {
    await stopVoice();
    clearTimeout(w.timer);
    e.html = w.editor.html();
    study(e);
    await w.saving;
    w.editor.stop();
    app.writing = null;
    app.book.el.classList.remove('writing');
    $('fix').replaceChildren();
  }
  const at = app.book.at;
  app.entries.delete(id);
  sorted = null;
  try { await forget(id); } catch { app.entries.set(id, e); rebind(id); toast('That page couldn’t be removed.'); return; }
  bind();
  app.book.show(at);
  if (isEmpty(e)) return;
  toast('Page torn out', {
    label: 'Undo',
    run: async () => {
      if (!app.master) return;
      await app.finishWriting();
      delete e.fresh;
      app.entries.set(id, study(e));
      saveEntry(e).catch(cannotSave);
      rebind(id);
    },
  });
};

async function addPhotos() {
  const w = app.writing;
  const files = await pick('image/*', true);
  if (!files.length || app.writing !== w) return;
  let failed = 0;
  for (const f of files.slice(0, 12)) {
    try {
      const { w: pw, h: ph, bytes } = await readPhoto(f);
      w.e.photos.push({ id: await keepMedia(bytes), w: pw, h: ph });
      w.showPhotos();
      w.mark();
    } catch { failed++; }
  }
  w.sheet.querySelector('.prints')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'end' });
  if (failed) toast(failed === 1 ? 'One photo couldn’t be read.' : `${failed} photos couldn’t be read.`);
}

async function startVoice() {
  const w = app.writing;
  if (!w || w.rec) return;
  hush();
  w.rec = {};
  app.graceUntil = Date.now() + 60_000; // the permission question may take us out of view
  try {
    w.rec = await record({ ontick: showSound, onfull: () => { stopVoice(); toast('That’s an hour, so the note was kept and stopped.'); },
      oncut: () => { stopVoice(); toast('The microphone stopped, so the note was kept up to there.', null, 6000); } });
  } catch (e) {
    w.rec = null;
    toast(e.name === 'NotAllowedError' ? 'The diary needs your permission to use the microphone.' : e.name === 'NotFoundError' ? 'No microphone found.' : 'Recording couldn’t start.', null, 5000);
    return;
  } finally { app.graceUntil = 0; }
  if (app.writing !== w) { w.rec.end(); return; }
  w.body.blur();
  bar();
}

/** Ends the recording and puts it on the page, or offers it back after throwing it away. */
function stopVoice(keep = true) {
  const w = app.writing;
  if (!w?.rec?.end) return null;
  return (w.ending ||= (async () => {
    const { blob, ...note } = await w.rec.end();
    const at = Date.now() - note.secs * 1000;
    const add = async () => {
      const voice = { id: await keepMedia(await blob.arrayBuffer()), at, timed: true, ...note };
      if (app.writing !== w) { // the page was closed before "Undo"
        await app.finishWriting();
        const { e } = w;
        delete e.fresh;
        e.voices.push(voice);
        e.updated = Date.now();
        app.entries.set(e.id, study(e));
        await saveEntry(e);
        rebind(e.id);
        return;
      }
      w.e.voices.push(voice);
      w.showVoices();
      w.mark();
      w.sheet.querySelector('.voices')?.lastChild.scrollIntoView({ block: 'nearest' });
    };
    try {
      if (keep && blob.size) await add();
      else if (keep) toast('The microphone gave no sound, so there is nothing to keep.', null, 6000);
      else if (note.secs > 2) toast('Recording thrown away', { label: 'Undo', run: () => add().catch(cannotSave) });
    } catch { cannotSave(); }
    w.rec = w.ending = null;
    if (app.writing === w) bar();
  })());
}

/** Voice notes from before the diary. find: let the Android app look for them; otherwise the owner picks files. */
app.oldVoices = async (find = false) => {
  let files;
  try {
    app.graceUntil = Date.now() + 3 * 60_000;
    if (native) files = await (find ? native.findVoices() : native.pickVoices());
    else files = (await pick('audio/*,.opus,.m4a,.ogg,.amr', true)).map((f) => ({ name: f.name, type: f.type, modified: f.lastModified, size: f.size, read: async () => f }));
  } catch (e) {
    if (e.name === 'denied') toast('Without permission to see audio, you can still choose the files yourself.', { label: 'Choose', run: () => app.oldVoices() });
    else toast('Those files couldn’t be read.');
    return;
  } finally { app.graceUntil = Date.now() + 2000; }
  if (!app.master) return;
  if (!files.length) {
    if (find) toast('No recordings found in the usual places.', { label: 'Choose files', run: () => app.oldVoices() });
    return;
  }
  if (files.length > 3) toast(`Reading ${files.length} voice notes…`, null, 60_000);
  const here = new Set(app.list().flatMap((e) => e.voices.map((v) => `${v.name}|${Math.round(v.secs)}`)));
  const found = await look(files, (i) => here.has(`${i.title}|${Math.round(i.secs)}`));
  $('toasts').replaceChildren();
  const chosen = app.master && (await review(found));
  if (chosen?.length) await addOld(chosen);
};

async function addOld(items) {
  await app.finishWriting();
  let added = 0, last = null;
  for (const item of items.sort((a, b) => a.at - b.at)) {
    if (!app.master) return;
    if (items.length > 1) toast(`Adding ${added + 1} of ${items.length}…`, null, 60_000);
    try {
      touched();
      const { bytes, note } = await take(item);
      const id = await keepMedia(bytes);
      const date = dayKey(new Date(item.at));
      let e = app.list().find((x) => x.date === date);
      if (!e) {
        e = study({ id: V.newId(), date, created: item.at, updated: 0, mood: null, html: '', photos: [], voices: [] });
        app.entries.set(e.id, e);
      }
      const voice = { id, ...note };
      e.voices.push(voice);
      e.updated = Date.now();
      try { await saveEntry(study(e)); } catch (err) {
        e.voices = e.voices.filter((v) => v !== voice);
        if (isEmpty(study(e))) app.entries.delete(e.id);
        sorted = null;
        throw err;
      }
      added++;
      last = e.id;
    } catch { /* counted below */ }
  }
  if (!app.master) return;
  const lost = items.length - added;
  rebind(added === 1 ? last : 'contents');
  toast(`${added} voice ${added === 1 ? 'note' : 'notes'} added${lost ? `, ${lost} couldn’t be read` : ''}`, null, 5000);
}

/** Asked once, when the diary is new on a phone. */
async function firstQuestions() {
  if (!native || (await store.get('meta', 'asked')) || !app.master) return;
  await store.setMeta('asked', true);
  const copy = app.settings.copy || (await card((close) => [
    h('h2', 'If you delete the app'),
    h('p', 'Android can keep your diary for next time: tick the box it shows you. Some phones skip that question, so the diary can also keep one encrypted copy in Downloads. It opens with your lock.'),
    app.vault.ways.lock.kind === 'password' ? null : h('p.small', GUESSABLE),
    h('div.stack', h('button.solid', { type: 'button', onclick: () => close(true) }, 'Keep a copy in Downloads'),
      h('button.link', { type: 'button', onclick: () => close() }, 'Not now')),
  ]));
  if (!app.master) return;
  const yes = await card((close) => [
    h('h2', 'Older voice notes?'),
    h('p', 'If you have recordings on this phone, the diary can look for them and put each one on its own date. You choose which to add.'),
    h('div.stack', h('button.solid', { type: 'button', onclick: () => close('find') }, 'Look for them'),
      h('button.plain', { type: 'button', onclick: () => close('pick') }, 'Choose files myself'),
      h('button.link', { type: 'button', onclick: () => close() }, 'Not now')),
  ]);
  // Both questions first, then the work: nothing pops up later over a page being written.
  if (copy && app.master && !app.settings.copy) await app.toggleCopy(true);
  if (yes && app.master) app.oldVoices(yes === 'find');
  else if (copy && app.master && !app.writing && !app.book.turning) rebind(); // the switch in Settings shows it
}

function showSound(secs, loud) {
  const row = $('bar').querySelector('.recorder');
  if (!row) return;
  row.querySelector('.time').textContent = length(secs);
  const now = loud.slice(-32);
  row.querySelectorAll('.bars i').forEach((b, i) => b.style.setProperty('--h', `${Math.max(6, Math.min(100, (now[i - 32 + now.length] ?? 0) * 420))}%`));
}

/* ---- The strip under the book, and the tabs above it ---- */

const hold = (e) => e.preventDefault();
const TOOLS = [
  ['bold', 'Bold', () => h('b', 'B')], ['italic', 'Italic', () => h('em', 'I')], ['heading', 'Heading', () => h('b.big', 'T')],
  ['list', 'List', () => icon('list')], ['ticks', 'Checklist', () => icon('check')],
];

function bar() {
  const el = $('bar');
  if (!app.book.open) { el.replaceChildren(); return; }
  if (app.writing?.rec) {
    el.replaceChildren(h('div.tools.recorder',
      h('button.discard', { type: 'button', ariaLabel: 'Throw this recording away', title: 'Discard', onclick: () => stopVoice(false) }, icon('trash')),
      h('i.live'), h('span.time', { role: 'timer', ariaLabel: 'Recording' }, '0:00'),
      h('span.bars', { ariaHidden: 'true' }, [...Array(32)].map(() => h('i', { style: '--h:6%' }))),
      h('button.solid', { type: 'button', onclick: () => stopVoice() }, 'Keep')));
    return;
  }
  if (app.writing) {
    el.replaceChildren(h('div.tools',
      TOOLS.map(([id, name, face]) => h('button', { type: 'button', 'data-tool': id, ariaLabel: name, title: name, ariaPressed: 'false', onpointerdown: hold, onclick: () => app.writing?.editor.format(id) }, face())),
      h('button', { type: 'button', ariaLabel: 'Add photos', title: 'Add photos', onclick: addPhotos }, icon('photo')),
      app.canRecord ? h('button', { type: 'button', ariaLabel: 'Record a voice note', title: 'Record a voice note', onclick: startVoice }, icon('mic')) : null,
      h('button.solid', { type: 'button', onclick: () => app.finishWriting() }, 'Done')));
    tools();
    return;
  }
  const { book } = app;
  const a = book.heading + 1, b = Math.min(book.heading + book.step, book.pages.length);
  const where = book.wide ? `Pages ${a}–${b} of ${book.pages.length}` : `${a} of ${book.pages.length}`;
  const now = el.querySelector(book.wide ? '.turns.wide' : '.turns:not(.wide)');
  if (now) { // already there: only what changed, so it doesn't rise again after every page
    const [prev, text, next] = now.children;
    prev.disabled = !book.can(-1);
    text.textContent = where;
    next.disabled = !book.can(1);
    return;
  }
  el.replaceChildren(h(book.wide ? 'div.turns.wide' : 'div.turns',
    h('button.nav', { type: 'button', ariaLabel: 'Previous page', disabled: !book.can(-1), onclick: () => book.turn(-1) }, book.wide ? '← Previous' : '← Prev'),
    h('span.where', where),
    h('button.nav', { type: 'button', ariaLabel: 'Next page', disabled: !book.can(1), onclick: () => book.turn(1) }, 'Next →'),
    h('button.nav.write', { type: 'button', onclick: () => app.write() }, icon('pen'), 'Write')));
}

function tools() {
  const s = app.writing?.editor.state();
  if (s) document.querySelectorAll('[data-tool]').forEach((b) => { b.ariaPressed = String(!!s[b.dataset.tool]); });
}
document.addEventListener('selectionchange', () => app.writing && tools());

const TABS = [['today', 'Today'], ['contents', 'Contents'], ['settings', 'Settings']];
function tabs() {
  const seen = new Set(app.book.coming().map((p) => (p.key === 'keeping' ? 'settings' : p.key)));
  const here = (key) => (seen.has(key) ? 'page' : 'false');
  const old = $('tabs').children;
  if (old.length) { TABS.forEach(([key], i) => { old[i].ariaCurrent = here(key); }); return; }
  $('tabs').replaceChildren(...TABS.map(([key, name]) => h('button', { type: 'button', ariaCurrent: here(key), onclick: () => app.goTo(key) }, name)),
    h('button.latch', { type: 'button', ariaLabel: 'Lock the diary', title: 'Lock', onclick: () => app.lock() }, icon('lock')));
}

/* ---- Opening and locking ---- */

app.enter = async () => {
  const { master } = app;
  app.entries.clear();
  const [records, mine] = await Promise.all([store.all('entries'), store.get('meta', 'mine')]);
  let lost = 0;
  await Promise.all(records.map(async (r) => {
    try { app.entries.set(r.id, shape(await V.openJSON(master, r), r.id)); } catch { lost++; }
  }));
  const blank = [...app.entries.values()].filter(isEmpty).map((e) => e.id); // emptied, then the app was closed
  blank.forEach((id) => app.entries.delete(id));
  if (blank.length) forget(...blank).catch(() => {});
  sorted = null;
  app.mine = mine ? await V.openJSON(master, mine).catch(() => ({ words: [] })) : { words: [] };
  app.finger = await V.fingerprintState();
  app.query = '';
  app.month = new Date();
  app.day = dayKey();
  app.graceUntil = 0;
  app.lastTouch = Date.now();
  app.hiddenAt = 0;
  bind();
  app.book.show(0); // laid out under the cover first, so nothing holds the cover up once it moves
  if (!calm()) await sleep(380);
  $('plate').inert = true;
  const opening = app.book.unseal();
  bar();
  tabs();
  await opening;
  if (lost) toast(`${lost} ${lost === 1 ? 'page' : 'pages'} couldn’t be read.`);
  else firstQuestions();
  readyWords();
  if (!lost) sweep();
};

const idle = () => new Promise((r) => { (globalThis.requestIdleCallback ?? setTimeout)(r, { timeout: 1500 }); });

/** The word list is only needed for writing, so it loads after the book is open. */
let wordList = null;
async function readyWords() {
  try {
    wordList ||= await (await fetch(new URL('../data/words.txt', import.meta.url))).text();
  } catch { return; }
  await idle(); // it takes a moment, so not while a page is moving
  if (!app.master) return;
  app.corrector = new Corrector(wordList);
  app.mine.words.forEach((w) => app.corrector.learn(w));
  app.list().forEach((e) => app.corrector.absorb(e.text));
}

/** Photos whose page is gone are thrown away. */
async function sweep() {
  const all = await store.names('photos');
  if (!app.master) return;
  const used = usedMedia();
  const kept = all.filter((id) => !used.has(id));
  if (kept.length && !app.writing) await store.write(['photos'], ({ photos }) => kept.forEach((id) => photos.delete(id)));
}

app.lock = async () => {
  if (!app.master) return;
  hush();
  if (app.writing) { await stopVoice(); await saveNow(); await app.writing?.saving; app.writing?.editor.stop(); }
  if (!app.master) return;
  for (const u of app.mediaURLs.values()) u.then((url) => url && URL.revokeObjectURL(url));
  app.mediaURLs.clear();
  document.querySelectorAll('dialog').forEach((d) => d.close());
  Object.assign(app, { master: null, writing: null, corrector: null, mine: { words: [] }, query: '' });
  app.entries.clear();
  sorted = null;
  getSelection().removeAllRanges();
  app.book.seal();
  $('toasts').replaceChildren();
  $('fix').replaceChildren();
  $('plate').inert = false;
  bar();
  cover.locked(app);
  keepCopy();
};

const touched = () => { app.lastTouch = Date.now(); };
for (const t of ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove']) addEventListener(t, touched, { passive: true, capture: true });

let awayTimer = 0;
document.addEventListener('visibilitychange', async () => {
  const seen = document.visibilityState === 'visible';
  if (!app.master) { if (seen) lift(); return; }
  const wait = app.settings.lockAfter * 1000;
  const grace = Math.max(0, (app.graceUntil || 0) - Date.now());
  if (!seen) {
    document.documentElement.classList.add('veiled'); // nothing to read in the app switcher
    app.hiddenAt = Date.now();
    Promise.resolve(stopVoice()).then(saveNow).then(keepCopy); // the microphone goes quiet out of view, so keep what there is
    clearTimeout(awayTimer);
    if (Math.max(wait, grace)) awayTimer = setTimeout(app.lock, Math.max(wait, grace)); else app.lock();
  } else {
    clearTimeout(awayTimer);
    const long = app.hiddenAt && !grace && Date.now() - app.hiddenAt >= wait;
    app.hiddenAt = 0;
    if (long) await app.lock();
    lift();
  }
});
/** Back in view: show the book again, and if it locked itself meanwhile, ask for the finger straight away. Only once, so cancelling is respected. */
function lift() {
  document.documentElement.classList.remove('veiled');
  if (app.master) { newDay(); newFinger(); return; }
  const ask = app.askFinger;
  app.askFinger = null;
  if (native) ask?.();
}
const resting = () => app.book.open && !app.writing && !app.book.turning && !document.querySelector('dialog[open]');
/** Left open past midnight, the book turns to the new day by itself. */
function newDay() {
  if (app.day === dayKey() || !resting()) return;
  app.day = dayKey();
  rebind();
}
/** A finger was saved or removed in the phone's settings meanwhile. */
function newFinger() {
  if (!native || app.finger === native.fingerState() || !resting()) return;
  app.finger = native.fingerState();
  rebind();
}
addEventListener('pagehide', () => { saveNow(); });
setInterval(() => {
  if (app.writing?.rec || isPlaying()) touched();
  if (app.master && document.visibilityState === 'visible') newDay();
  if (app.master && document.visibilityState === 'visible' && Date.now() - app.lastTouch > Math.max(app.settings.lockAfter, IDLE) * 1000) app.lock();
}, 10_000);

/* ---- Lock settings ---- */

app.changeLock = async () => {
  if (await cover.askLock(app.vault, 'First, the lock you use now')) { if (await cover.changeLock(app, app.vault.ways.lock.kind)) rebind(); }
};

app.addFinger = async () => {
  try {
    app.graceUntil = Date.now() + 60_000;
    await app.saveVault(await V.setFingerprint(app.vault, app.master));
    toast('Fingerprint is on');
    return true;
  } catch (e) {
    toast(e instanceof V.NoPrf ? 'This browser can’t protect the diary with a fingerprint yet. Your lock still works.' : 'Fingerprint wasn’t turned on.', null, 6000);
    return false;
  } finally { app.graceUntil = 0; }
};

/** Off to the phone's settings to save a finger. Returns whether there is one now. */
app.saveFinger = async () => {
  app.graceUntil = Date.now() + 3 * 60_000;
  try { app.finger = await native.fingerSetUp(); } finally { app.graceUntil = Date.now() + 2000; }
  if (app.finger === 'ready' || app.finger === 'weak') return true;
  toast('No finger was saved. You can add one in your phone’s Settings, under Security.', null, 7000);
  return false;
};

app.setUpFinger = async () => {
  if (!(await app.saveFinger()) || !app.master) return;
  await app.toggleFinger(true);
  rebind();
};

app.toggleFinger = async (on) => {
  if (!on) { await app.saveVault(V.dropFingerprint(app.vault)); return false; }
  if (!(await cover.askLock(app.vault, 'Turn on fingerprint'))) return false;
  return app.addFinger();
};

app.newRecovery = async () => {
  if (!(await cover.askLock(app.vault, 'Get a new recovery code'))) return;
  const { vault, code } = await V.setRecovery(app.vault, app.master);
  await app.saveVault(vault);
  await card((close) => h('div.codecard', cover.recoveryCard(code, () => close()), h('p.note', 'The old code no longer works.')));
};

/* ---- Backups ---- */

app.backup = async () => {
  try {
    const blob = await pack(app.vault, usedMedia());
    const name = `diary-${dayKey()}`;
    if (native) {
      toast(`Saved in Downloads, Diary folder: ${await native.save(name, blob)}`, null, 6000);
    } else {
      const url = URL.createObjectURL(blob);
      h('a', { href: url, download: `${name}.json` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    app.set({ backedUp: dayKey() });
    const note = $('lastbackup');
    if (note) note.textContent = `Last saved ${longDate(dayKey())}.`;
    return true;
  } catch { toast('The backup couldn’t be made.'); return false; }
};

/* In the Android app, one encrypted copy can be kept fresh in Downloads. It outlives the app. */
let copying = null, copyName = '';
function changed() {
  if (native && app.settings.copy) store.setMeta('copyDue', V.newId()).catch(() => {});
}
async function keepCopy() {
  if (!native || !app.settings.copy || copying) return copying;
  copying = (async () => {
    const due = await store.get('meta', 'copyDue');
    if (!due) return;
    copyName = await native.save('diary-copy', await pack(app.vault, app.master ? usedMedia() : null));
    if ((await store.get('meta', 'copyDue')) === due) await store.setMeta('copyDue', false); // nothing changed meanwhile
  })();
  try { await copying; return true; } catch { return false; } finally { copying = null; }
}
app.toggleCopy = async (copy) => {
  app.set({ copy });
  if (!copy) return false;
  changed();
  if (await keepCopy()) { toast(`A copy is in Downloads, Diary folder: ${copyName}`, null, 6000); return true; }
  app.set({ copy: false });
  toast('The copy couldn’t be saved.');
  return false;
};

app.restoreInto = async () => {
  const [file] = await pick('.json,application/json');
  if (!file) return;
  let copy;
  toast('Reading the backup…', null, 60_000);
  try { copy = unpack(await file.text()); } catch { toast('That file isn’t a diary backup.'); return; }
  $('toasts').replaceChildren();

  if (!app.vault) {
    // An empty device: take the backup whole, lock and all.
    try {
      await store.write(['meta', 'entries', 'photos'], ({ meta, entries, photos }) => {
        copy.entries.forEach((r) => entries.put(r));
        copy.photos.forEach((r) => photos.put(r));
        if (copy.mine) meta.put(copy.mine, 'mine');
        meta.put(copy.vault, 'vault');
      });
    } catch { cannotSave(); return; }
    app.vault = copy.vault;
    cover.locked(app);
    toast('Backup restored. Open it with the lock it had.');
    return;
  }
  const key = copy.vault.id === app.vault.id ? app.master : await cover.askLock(copy.vault, 'The lock this backup was made with');
  if (!key || !app.master) return;
  try {
    const n = await merge(copy, key, app.master, app.entries);
    const records = await store.all('entries');
    for (const r of records) app.entries.set(r.id, shape(await V.openJSON(app.master, r), r.id));
    sorted = null;
    if (n) changed();
    rebind('contents');
    toast(n ? `${n} ${n === 1 ? 'page' : 'pages'} brought back` : 'Nothing new in that backup');
  } catch { toast('That backup couldn’t be read.'); }
};

app.erase = async () => {
  const sure = await card((close) => [
    h('h2', 'Erase the whole diary?'),
    h('p', 'Every page, photo and voice note in the app is deleted. Only a backup can bring them back.'),
    h('div.stack',
      h('button.solid', { type: 'button', onclick: async (e) => { const b = e.currentTarget; if (await app.backup()) { b.textContent = 'Backup saved'; b.disabled = true; } } }, 'Save a backup first'),
      h('button.plain.danger', { type: 'button', onclick: () => close(true) }, 'Erase'),
      h('button.link', { type: 'button', onclick: () => close(false) }, 'Cancel')),
  ]);
  if (!sure) return;
  if (!(await cover.askLock(app.vault, 'Erase everything'))) return;
  await store.write(['meta', 'entries', 'photos'], (s) => Object.values(s).forEach((x) => x.clear()));
  location.reload();
};

/* ---- Start ---- */

addEventListener('keydown', (e) => {
  if (!app.master || document.querySelector('dialog[open]')) return;
  if (app.writing) { if (e.key === 'Escape' && !e.isComposing) app.finishWriting(); return; }
  if (e.target.closest?.('input, select')) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') app.book.turn(1);
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') app.book.turn(-1);
});

let tall = visualViewport?.height;
// Keep the page above the on-screen keyboard where the browser doesn't do it for us.
visualViewport?.addEventListener('resize', () => {
  if (visualViewport.scale > 1.01) return; // zooming in, not typing
  document.documentElement.style.setProperty('--vh', app.writing ? `${Math.round(visualViewport.height)}px` : '');
  const lost = tall - visualViewport.height;
  tall = visualViewport.height;
  if (!app.writing) return;
  scrollTo(0, 0);
  // The tools come up together with the keyboard.
  if (lost > 120 && !calm()) $('foot').animate([{ translate: '0 100%' }, { translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)' });
});

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', dress);

/* The Android app calls these: how much the system bars cover, and the back gesture (false: nothing left to close). */
globalThis.diaryInsets = (top, bottom) => {
  document.documentElement.style.setProperty('--sat', `${top}px`);
  document.documentElement.style.setProperty('--sab', `${bottom}px`);
};
globalThis.diaryBack = () => {
  const d = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (d) { d.close(); return true; }
  if (!app.master) return false;
  if (app.writing) { app.finishWriting(); return true; }
  if (app.book.at === 0) return false;
  app.goTo('today');
  return true;
};

async function start() {
  await store.openStore();
  const [settings, vault, tries] = await Promise.all(['settings', 'vault', 'tries'].map((k) => store.get('meta', k)));
  Object.assign(app.settings, settings);
  app.vault = vault ?? null;
  app.tries = tries ?? app.tries;
  dress();
  app.book = new Book({
    el: $('book'), block: $('block'), left: $('left'), right: $('right'),
    render: (page) => renderPage(app, page), onturn: () => { hush(); bar(); tabs(); },
  });
  app.book.wideQuery.addEventListener('change', () => { if (app.master && !app.writing) rebind(); });
  app.book.seal();
  if (app.vault) cover.locked(app, { greet: true }); else cover.welcome(app);
  document.documentElement.classList.add('ready');
  if (native) return; // the app already carries every file
  try { await navigator.serviceWorker?.register('sw.js'); } catch { /* not allowed here: it just won't open offline */ }
}
start();
