import { h, $, icon, MOODS, moodArt, dayKey, toast, card, confirmCard, longDate, briefDate, sleep, calm } from './ui.js';
import * as V from './vault.js';
import * as store from './store.js';
import * as cover from './cover.js';
import { Book } from './book.js';
import { renderPage, prints } from './pages.js';
import { Editor, fixRow, clean, plainText } from './editor.js';
import { Corrector } from './words.js';
import { promptFor } from './prompts.js';
import { pack, unpack, merge } from './backup.js';

const DEFAULTS = { cover: 'letters', paper: 'lined', hand: 'book', light: 'light', lockAfter: 60, autocorrect: true, name: '', backedUp: '' };
const IDLE = 5 * 60;

const app = {
  vault: null, master: null, settings: { ...DEFAULTS }, tries: { wrong: 0, until: 0 },
  entries: new Map(), mine: { words: [] }, query: '', month: new Date(), canFinger: false,
  weekStart: (() => { try { const l = new Intl.Locale(navigator.language); return ((l.getWeekInfo?.() ?? l.weekInfo).firstDay) % 7; } catch { return 1; } })(),
  book: null, writing: null, corrector: null, photoURLs: new Map(),
};

/* ---- Settings and look ---- */

function dress() {
  const { cover: c, paper, hand, light } = app.settings;
  const dark = light === 'dark' || (light === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  Object.assign(document.documentElement.dataset, { cover: c, paper, hand, light: dark ? 'dark' : 'light' });
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--desk').trim();
}

app.set = (change) => {
  Object.assign(app.settings, change);
  dress();
  store.setMeta('settings', app.settings).catch(cannotSave);
};
app.setTries = (t) => { app.tries = t; return store.setMeta('tries', t); };
app.saveVault = async (vault) => { await store.setMeta('vault', vault); app.vault = vault; };

const cannotSave = () => toast('This device is out of space, so that wasn’t saved.', null, 9000);

/* ---- Entries ---- */

let sorted = null;
app.list = () => (sorted ||= [...app.entries.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.created - b.created)));

/** Fill in what is worked out from an entry's own content. */
function study(e) {
  e.text = plainText(e.html);
  const first = e.text.split('\n').find((l) => l.trim())?.trim() || '';
  e.title = first.length > 90 ? `${first.slice(0, 90)}…` : first || (e.photos.length ? (e.photos.length > 1 ? `${e.photos.length} photos` : 'A photo') : 'A day without words');
  e.tags = [...new Set([...e.text.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase()))];
  sorted = null;
  return e;
}

const bare = ({ id, date, created, updated, mood, html, photos }) => ({ id, date, created, updated, mood, html, photos });
const MOOD_IDS = new Set(MOODS.map((m) => m.id));

/** Entries read from storage or a backup are shaped here, so odd data cannot reach the page. */
function shape(raw, id) {
  return study({
    id, date: /^\d{4}-\d\d-\d\d$/.test(raw.date) ? raw.date : dayKey(), created: +raw.created || Date.now(), updated: +raw.updated || 0,
    mood: MOOD_IDS.has(raw.mood) ? raw.mood : null, html: clean(String(raw.html || '')),
    photos: (Array.isArray(raw.photos) ? raw.photos : []).map((p) => ({ id: String(p.id), w: +p.w || 4, h: +p.h || 3 })),
  });
}

async function saveEntry(e) {
  const record = await V.sealJSON(app.master, e.id, bare(e));
  await store.write(['entries'], ({ entries }) => entries.put(record));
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

/* ---- Photos ---- */

app.photoURL = async (id) => {
  if (app.photoURLs.has(id)) return app.photoURLs.get(id);
  const { master } = app;
  const url = (async () => {
    try {
      const record = await store.get('photos', id);
      const bytes = await V.open(master, record);
      return app.master ? URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) : null;
    } catch { return null; }
  })();
  app.photoURLs.set(id, url);
  return url;
};

app.viewPhoto = async (p) => {
  const url = await app.photoURL(p.id);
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
app.write = async (id = null, { date = dayKey(), mood = null, caret = null } = {}) => {
  await app.finishWriting();
  let e = app.entries.get(id);
  if (!e) {
    const now = Date.now();
    e = study({ id: V.newId(), date, created: now, updated: now, mood, html: '', photos: [], fresh: true });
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
  }
  begin(e, caret);
};

function begin(e, caret) {
  const sheet = live(e.id);
  if (!sheet || app.writing) return;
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

  bar();
  if (caret) { body.focus({ preventScroll: true }); const s = getSelection(); s.removeAllRanges(); s.addRange(caret); } else w.editor.focusEnd();
  empties();
  if (e.mood && e.fresh) mark();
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
  if (isEmpty(e)) return null;
  delete e.fresh;
  w.saving = saveEntry(e).then(() => status('Saved'), () => { w.dirty = true; status('Not saved'); cannotSave(); });
  return w.saving;
}

const isEmpty = (e) => !e.text && !e.photos.length && !e.mood;

app.finishWriting = async () => {
  const w = app.writing;
  if (!w) return;
  await saveNow();
  await w.saving;
  if (app.writing !== w) return;
  app.writing = null;
  w.editor.stop();
  w.body.blur();
  app.book.el.classList.remove('writing');
  $('fix').replaceChildren();
  const { e } = w;
  let key = e.id;
  if (isEmpty(e)) {
    app.entries.delete(e.id);
    sorted = null;
    key = null;
    if (!e.fresh) await store.write(['entries'], ({ entries }) => entries.delete(e.id));
  } else if (e.text) app.corrector?.absorb(e.text);
  if (app.master) { const at = app.book.at; bind(); app.book.show(key ? app.book.indexOf(key) : Math.min(at, app.book.indexOf('new'))); }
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
  await store.write(['entries'], ({ entries }) => entries.delete(id));
  bind();
  app.book.show(at);
  if (isEmpty(e)) return;
  toast('Page torn out', {
    label: 'Undo',
    run: async () => { if (!app.master) return; app.entries.set(id, study(e)); await saveEntry(e); rebind(id); },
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
      const id = V.newId();
      const record = await V.seal(app.master, id, bytes);
      await store.write(['photos'], ({ photos }) => photos.put(record));
      w.e.photos.push({ id, w: pw, h: ph });
      w.showPhotos();
      w.mark();
    } catch { failed++; }
  }
  w.sheet.querySelector('.prints')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'end' });
  if (failed) toast(failed === 1 ? 'One photo couldn’t be read.' : `${failed} photos couldn’t be read.`);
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
  if (app.writing) {
    el.replaceChildren(h('div.tools',
      TOOLS.map(([id, name, face]) => h('button', { type: 'button', 'data-tool': id, ariaLabel: name, title: name, ariaPressed: 'false', onpointerdown: hold, onclick: () => app.writing?.editor.format(id) }, face())),
      h('button', { type: 'button', ariaLabel: 'Add photos', title: 'Add photos', onclick: addPhotos }, icon('photo')),
      h('button.solid', { type: 'button', onclick: () => app.finishWriting() }, 'Done')));
    tools();
    return;
  }
  const { book } = app;
  const a = book.at + 1, b = Math.min(book.at + book.step, book.pages.length);
  el.replaceChildren(h('div.turns',
    h('button.nav', { type: 'button', ariaLabel: 'Previous page', disabled: !book.can(-1), onclick: () => book.turn(-1) }, book.wide ? '← Previous' : '← Prev'),
    h('span.where', book.wide ? `Pages ${a}–${b} of ${book.pages.length}` : `${a} of ${book.pages.length}`),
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
  const seen = new Set(app.book.visible().map((p) => (p.key === 'keeping' ? 'settings' : p.key)));
  $('tabs').replaceChildren(...TABS.map(([key, name]) => h('button', { type: 'button', ariaCurrent: seen.has(key) ? 'page' : 'false', onclick: () => app.goTo(key) }, name)),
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
  sorted = null;
  app.mine = mine ? await V.openJSON(master, mine).catch(() => ({ words: [] })) : { words: [] };
  app.canFinger = await V.fingerprintAvailable();
  app.query = '';
  app.month = new Date();
  app.lastTouch = Date.now();
  app.hiddenAt = 0;
  bind();
  if (!calm()) await sleep(380);
  $('plate').inert = true;
  const opening = app.book.unseal(0);
  bar();
  tabs();
  await opening;
  if (lost) toast(`${lost} ${lost === 1 ? 'page' : 'pages'} couldn’t be read.`);
  readyWords();
  if (!lost) sweep();
};

/** The word list is only needed for writing, so it loads after the book is open. */
let wordList = null;
async function readyWords() {
  try {
    wordList ||= await (await fetch(new URL('../data/words.txt', import.meta.url))).text();
  } catch { return; }
  if (!app.master) return;
  app.corrector = new Corrector(wordList);
  app.mine.words.forEach((w) => app.corrector.learn(w));
  app.list().forEach((e) => app.corrector.absorb(e.text));
}

/** Photos whose page is gone are thrown away. */
async function sweep() {
  const used = new Set(app.list().flatMap((e) => e.photos.map((p) => p.id)));
  const kept = (await store.all('photos')).map((p) => p.id).filter((id) => !used.has(id));
  if (kept.length && !app.writing) await store.write(['photos'], ({ photos }) => kept.forEach((id) => photos.delete(id)));
}

app.lock = async () => {
  if (!app.master) return;
  if (app.writing) { await saveNow(); await app.writing?.saving; app.writing?.editor.stop(); }
  for (const u of app.photoURLs.values()) u.then((url) => url && URL.revokeObjectURL(url));
  app.photoURLs.clear();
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
};

const touched = () => { app.lastTouch = Date.now(); };
for (const t of ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove']) addEventListener(t, touched, { passive: true, capture: true });

let awayTimer = 0;
document.addEventListener('visibilitychange', () => {
  if (!app.master) return;
  const wait = app.settings.lockAfter * 1000;
  const grace = Math.max(0, (app.graceUntil || 0) - Date.now());
  if (document.visibilityState === 'hidden') {
    document.documentElement.classList.add('veiled'); // nothing to read in the app switcher
    saveNow();
    app.hiddenAt = Date.now();
    clearTimeout(awayTimer);
    if (Math.max(wait, grace)) awayTimer = setTimeout(app.lock, Math.max(wait, grace)); else app.lock();
  } else {
    clearTimeout(awayTimer);
    if (app.hiddenAt && !grace && Date.now() - app.hiddenAt >= wait) app.lock();
    app.hiddenAt = 0;
    document.documentElement.classList.remove('veiled');
  }
});
addEventListener('pagehide', () => { saveNow(); });
setInterval(() => {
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
    const used = new Set(app.list().flatMap((e) => e.photos.map((p) => p.id)));
    const blob = await pack(app.vault, used);
    const url = URL.createObjectURL(blob);
    h('a', { href: url, download: `diary-${dayKey()}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    app.set({ backedUp: dayKey() });
    const note = $('lastbackup');
    if (note) note.textContent = `Last saved ${longDate(dayKey())}.`;
  } catch { toast('The backup couldn’t be made.'); }
};

app.restoreInto = async () => {
  const [file] = await pick('.json,application/json');
  if (!file) return;
  let copy;
  try { copy = unpack(await file.text()); } catch { toast('That file isn’t a diary backup.'); return; }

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
    rebind('contents');
    toast(n ? `${n} ${n === 1 ? 'page' : 'pages'} brought back` : 'Nothing new in that backup');
  } catch { toast('That backup couldn’t be read.'); }
};

app.erase = async () => {
  if (!(await confirmCard('Erase the whole diary?', 'Every page, photo and setting on this device is deleted. Only a backup can bring them back.', 'Continue', true))) return;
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

// Keep the page above the on-screen keyboard where the browser doesn't do it for us.
visualViewport?.addEventListener('resize', () => {
  if (visualViewport.scale > 1.01) return; // zooming in, not typing
  document.documentElement.style.setProperty('--vh', app.writing ? `${Math.round(visualViewport.height)}px` : '');
  if (app.writing) scrollTo(0, 0);
});

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', dress);

async function start() {
  await store.openStore();
  const [settings, vault, tries] = await Promise.all(['settings', 'vault', 'tries'].map((k) => store.get('meta', k)));
  Object.assign(app.settings, settings);
  app.vault = vault ?? null;
  app.tries = tries ?? app.tries;
  dress();
  app.book = new Book({
    el: $('book'), block: $('block'), left: $('left'), right: $('right'),
    render: (page) => renderPage(app, page), onturn: () => { bar(); tabs(); },
  });
  app.book.wideQuery.addEventListener('change', () => { if (app.master && !app.writing) rebind(); });
  app.book.seal();
  if (app.vault) cover.locked(app, { greet: true }); else cover.welcome(app);
  document.documentElement.classList.add('ready');
  try { await navigator.serviceWorker?.register('sw.js'); } catch { /* not allowed here: it just won't open offline */ }
}
start();
