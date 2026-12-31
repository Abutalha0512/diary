// What each page of the open book shows.
import { h, icon, MOODS, moodArt, moodWord, dayKey, fromKey, weekday, longDate, shortDate, monthName, clock } from './ui.js';
import { promptFor } from './prompts.js';
import { swatches, WEAK } from './cover.js';
import { KINDS, GUESSABLE } from './pads.js';
import { length } from './voice.js';

export function renderPage(app, page) {
  const n = app.book.pages.indexOf(page) + 1;
  return { today, contents, entry, blank, settings, keeping }[page.type](app, page, n);
}

const two = (n) => String(n).padStart(2, '0');
const folio = (app, n) => h('footer.folio', `${two(n)} / ${two(app.book.pages.length)}`);
const leader = () => h('i.leader', { ariaHidden: 'true' });

/* ---- Today ---- */

function today(app, page, n) {
  const key = dayKey();
  const now = app.list().filter((e) => e.date === key);
  const past = app.list().filter((e) => e.date.slice(5) === key.slice(5) && e.date < key).at(-1);
  const run = app.streak();
  return h('article.sheet.today',
    h('header.head', h('div.when', h('h2', weekday(key)), h('p', longDate(key)))),
    h('div.scroll',
      now.length
        ? h('section', h('h3', 'Written today'), h('ul.toc', now.map((e) => row(app, e, false))))
        : h('section', h('h3', 'How is today?'), h('div.moods', MOODS.map((m) =>
          h('button', { type: 'button', onclick: () => app.write(null, { mood: m.id }) }, moodArt(m.id), h('span', m.word))))),
      app.canRecord ? h('button.plain.say', { type: 'button', onclick: () => app.speak() }, icon('mic'), 'Record a voice note') : null,
      calendar(app),
      h('section.lines',
        run > 1 ? h('p', `${run} days in a row.`) : null,
        past ? h('button.quiet', { type: 'button', onclick: () => app.goTo(past.id) },
          h('span', `On this day in ${past.date.slice(0, 4)}: `, h('em', past.title))) : null,
        now.length || past ? null : h('p.prompt', promptFor(key)))),
    folio(app, n));
}

function calendar(app) {
  const box = h('section.calendar');
  const byDay = new Map();
  for (const e of app.list()) if (!byDay.get(e.date)?.mood) byDay.set(e.date, e);
  const draw = () => {
    const first = new Date(app.month.getFullYear(), app.month.getMonth(), 1);
    const start = app.weekStart;
    const lead = (first.getDay() - start + 7) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const todayKey = dayKey();
    const move = (d) => { app.month = new Date(first.getFullYear(), first.getMonth() + d, 1); draw(); };
    const names = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + start + i)); // 1 Jan 2023 was a Sunday
    const narrow = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
    box.replaceChildren(
      h('div.calhead', h('h3', monthName(first)),
        h('button.round', { type: 'button', ariaLabel: 'Month before', onclick: () => move(-1) }, icon('back')),
        h('button.round', { type: 'button', ariaLabel: 'Month after', disabled: dayKey(first).slice(0, 7) >= todayKey.slice(0, 7), onclick: () => move(1) }, icon('next'))),
      h('div.grid', names.map((d) => h('span.dow', narrow.format(d))),
        [...Array(lead)].map(() => h('span')),
        [...Array(days)].map((_, i) => {
          const key = dayKey(new Date(first.getFullYear(), first.getMonth(), i + 1));
          const e = byDay.get(key);
          const cls = [key === todayKey ? 'now' : '', e ? 'has' : ''].filter(Boolean).join(' ');
          return h('button.day', {
            type: 'button', disabled: key > todayKey, className: `day ${cls}`,
            ariaLabel: `${longDate(key)}${e ? `, ${e.mood ? moodWord(e.mood) : 'written'}` : ''}`,
            onclick: () => (e ? app.goTo(e.id) : app.write(null, { date: key })),
          }, h('span', String(i + 1)), e?.mood ? moodArt(e.mood) : e ? h('i.dotted') : null);
        })));
  };
  draw();
  return box;
}

/* ---- Contents ---- */

function row(app, e, dated = true, words = '') {
  const page = app.book.indexOf(e.id) + 1;
  const said = e.voices.length && e.text ? h('span.said', icon('mic'), length(e.voices.reduce((n, v) => n + v.secs, 0))) : null;
  return h('li', h('button', { type: 'button', onclick: () => app.goTo(e.id) },
    h('span.line', e.mood ? moodArt(e.mood) : h('i.nomood'), h('span.name', e.title), leader(), h('span.num', String(page))),
    h('span.sub', dated ? shortDate(e.date) : clock(new Date(e.created)), said, words ? snippet(e, words) : null)));
}

function snippet(e, words) {
  const at = e.text.toLowerCase().indexOf(words);
  if (at < 0) return null;
  const from = Math.max(0, at - 12);
  return h('span.bit', from ? '…' : '', e.text.slice(from, at).replace(/\n/g, ' '), h('mark', e.text.slice(at, at + words.length)), e.text.slice(at + words.length, at + words.length + 40).replace(/\n/g, ' '), '…');
}

function contents(app, page, n) {
  const list = h('div.scroll');
  const input = h('input', {
    type: 'search', id: 'search', placeholder: 'Search', 'aria-label': 'Search your diary', value: app.query, autocomplete: 'off',
    oninput: () => { app.query = input.value; draw(); },
  });
  const tags = new Map();
  for (const e of app.list()) for (const t of e.tags) tags.set(t, (tags.get(t) || 0) + 1);
  const top = [...tags].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const draw = () => {
    const words = app.query.trim().toLowerCase();
    const found = app.list().filter((e) => !words || (words[0] === '#' ? e.tags.some((t) => `#${t}`.startsWith(words)) : e.find.includes(words) || longDate(e.date).toLowerCase().includes(words))).reverse();
    const months = new Map();
    for (const e of found) { const m = e.date.slice(0, 7); months.set(m, [...(months.get(m) || []), e]); }
    const chips = top.length ? h('div.tags.noturn', top.map(([t]) => h('button', {
      type: 'button', ariaPressed: String(words === `#${t}`), onclick: () => { input.value = app.query = words === `#${t}` ? '' : `#${t}`; draw(); },
    }, `#${t}`))) : null;
    list.replaceChildren(...[chips,
      ...[...months].map(([m, es]) => h('section', h('h3', monthName(fromKey(`${m}-01`))), h('ul.toc', es.map((e) => row(app, e, true, words[0] === '#' ? '' : words))))),
      found.length ? null : h('p.none', words ? 'Nothing matches that.' : 'Your pages will be listed here once you write one.'),
      found.length || words ? null : h('button.plain.say', { type: 'button', onclick: () => app.oldVoices(app.native) }, icon('mic'), 'Add older voice notes'),
    ].filter(Boolean));
  };
  draw();
  return h('article.sheet.contents', h('header.head', h('h2', 'Contents'), h('label.search', icon('search'), input)), list, folio(app, n));
}

/* ---- An entry ---- */

function entry(app, page, n) {
  const e = app.entries.get(page.key);
  const body = h('div.body');
  body.innerHTML = e.html; // cleaned when it was opened
  return h('article.sheet.entry', { 'data-id': e.id },
    h('div.scroll', { onclick: (ev) => app.touchPage(ev, e.id) },
      h('header.head',
        h('div.when', h('h2', weekday(e.date)), h('p', dayKey(new Date(e.created)) === e.date ? `${longDate(e.date)}, ${clock(new Date(e.created))}` : longDate(e.date))),
        e.mood ? h('span.feel', { role: 'img', ariaLabel: moodWord(e.mood) }, moodArt(e.mood)) : null),
      app.voices(e), body, prints(app, e)),
    folio(app, n));
}

export function prints(app, e, onremove) {
  return h('div.prints', e.photos.map((p, i) => {
    const img = h('img', { alt: `Photo ${i + 1}`, width: p.w, height: p.h, decoding: 'async' });
    app.mediaURL(p.id).then((url) => { if (url) img.src = url; else img.alt = 'This photo could not be opened'; });
    return h('figure', { style: `--tilt:${[-1.6, 1.2, -0.7, 1.9][i % 4]}deg` },
      h('button.print', { type: 'button', ariaLabel: `Open photo ${i + 1}`, onclick: (ev) => { ev.stopPropagation(); app.viewPhoto(p); } }, img),
      onremove ? h('button.remove', { type: 'button', ariaLabel: `Remove photo ${i + 1}`, onclick: () => onremove(p.id) }, icon('close')) : null);
  }));
}

function blank(app, page, n) {
  return h('article.sheet.empty',
    h('div.scroll', h('button.start', { type: 'button', onclick: () => app.write() }, page.first ? [h('span', promptFor(dayKey())), h('small', 'Tap to write')] : null),
      page.first && app.canRecord ? h('button.plain.say', { type: 'button', onclick: () => app.speak() }, icon('mic'), 'Or say it') : null),
    folio(app, n));
}

/* ---- Settings, inside the back cover ---- */

const choice = (label, options, value, pick) => h('div.set', h('span', label),
  h('div.seg', { role: 'group', ariaLabel: label }, options.map(([id, name]) => h('button', {
    type: 'button', ariaPressed: String(id === value),
    onclick: (e) => { e.currentTarget.parentNode.childNodes.forEach((b) => { b.ariaPressed = String(b === e.currentTarget); }); pick(id); },
  }, name))));

const toggle = (label, on, flip) => {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: async () => { const now = await flip(box.checked); if (now != null) box.checked = now; } });
  return h('label.set', h('span', label), box);
};

/** A phone with a scanner always shows this: the switch, or what is missing for it. */
function fingerprint(app) {
  const on = !!app.vault.ways.finger;
  if (on || app.finger === 'ready' || app.finger === 'weak') {
    return [toggle('Fingerprint', on, (now) => app.toggleFinger(now)), app.finger === 'weak' ? h('p.small.why', WEAK) : null];
  }
  const why = {
    none: 'Your phone has no finger saved yet.',
    busy: 'The scanner isn’t answering. Restart your phone, then look here again.',
    closed: 'This phone doesn’t let other apps use its scanner.',
  }[app.finger];
  return why ? [h('div.set', h('span', 'Fingerprint'), app.finger === 'none' ? h('button.plain', { type: 'button', onclick: () => app.setUpFinger() }, 'Add a finger') : null), h('p.small.why', why)] : null;
}

function settings(app) {
  const s = app.settings;
  const kind = app.vault.ways.lock.kind;
  const lock = h('div.set', h('span', KINDS.find((k) => k.id === kind).name), h('button.plain', { type: 'button', onclick: () => app.changeLock() }, 'Change lock'));
  return h('article.sheet.settings',
    h('header.head', h('h2', 'Settings')),
    h('div.scroll',
      h('section', h('h3', 'Lock'), lock,
        fingerprint(app),
        choice('Lock when away', [[0, 'At once'], [60, '1 min'], [300, '5 min']], s.lockAfter, (lockAfter) => app.set({ lockAfter })),
        h('div.set', h('span', 'Recovery code'), h('button.plain', { type: 'button', onclick: () => app.newRecovery() }, 'Get a new one'))),
      h('section', h('h3', 'Writing'),
        toggle('Autocorrect', s.autocorrect, (autocorrect) => { app.set({ autocorrect }); }),
        choice('Letters', [['book', 'Book'], ['hand', 'Hand'], ['clean', 'Clean']], s.hand, (hand) => app.set({ hand })),
        choice('Paper', [['lined', 'Lined'], ['dotted', 'Dotted'], ['plain', 'Plain']], s.paper, (paper) => app.set({ paper }))),
      h('section', h('h3', 'Look'),
        h('div.set', h('span', 'Cover'), swatches(app)),
        choice('Light', [['light', 'Day'], ['dark', 'Night'], ['auto', 'Auto']], s.light, (light) => app.set({ light })))));
}

function keeping(app) {
  const s = app.settings;
  const n = app.entries.size;
  const name = h('input', { id: 'owner', value: s.name, maxLength: 24, placeholder: 'Your name', 'aria-label': 'Name on the cover', autocomplete: 'off', onchange: () => app.set({ name: name.value.trim() }) });
  return h('article.sheet.settings',
    h('header.head', h('h2', 'Safekeeping')),
    h('div.scroll',
      h('section', h('h3', 'Backup'),
        h('p.small', 'Your diary lives only on this device. Save a backup now and then: the file is encrypted, and opens with the lock you use today.'),
        h('div.set', h('span', n === 1 ? '1 page' : `${n} pages`), h('button.solid', { type: 'button', onclick: () => app.backup() }, 'Save a backup')),
        h('p.small', { id: 'lastbackup' }, s.backedUp ? `Last saved ${longDate(s.backedUp)}.` : 'No backup saved yet.'),
        h('div.set', h('span', 'Bring pages back'), h('button.plain', { type: 'button', onclick: () => app.restoreInto() }, 'Restore a backup'))),
      h('section', h('h3', 'Older voice notes'),
        h('p.small', 'Bring in recordings you already have. Each one goes on the page for its date, with its name.'),
        h('div.row.wrap', app.native ? h('button.plain', { type: 'button', onclick: () => app.oldVoices(true) }, 'Look for them') : null,
          h('button.plain', { type: 'button', onclick: () => app.oldVoices() }, 'Choose files'))),
      h('section', h('h3', 'If you delete the app'),
        h('p.small', app.native
          ? 'Android can keep your diary for next time: tick the box it shows you. Some phones skip that question, so keep a copy outside the app too.'
          : 'Your pages can go with it, and clearing this browser’s data deletes them. Save a backup first.'),
        app.native ? toggle('Keep a copy in Downloads', s.copy, (on) => app.toggleCopy(on)) : null,
        app.native ? h('p.small', `Encrypted, and refreshed whenever you leave the diary.${app.vault.ways.lock.kind === 'password' ? '' : ` ${GUESSABLE}`}`) : null),
      h('section', h('h3', 'Cover'), h('div.set', h('span', 'Name on the cover'), h('div.field', name))),
      h('section', h('h3', 'Start over'),
        h('div.set', h('span', 'Delete every page'), h('button.plain.danger', { type: 'button', onclick: () => app.erase() }, 'Erase diary')))));
}
