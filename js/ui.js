// Small helpers for building and moving things on screen.

/** h('p.note', { onclick }, 'text', child) */
export function h(spec, props, ...kids) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  if (props && (typeof props === 'string' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && !['list', 'form', 'type'].includes(k)) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return node;
}

export const $ = (id) => document.getElementById(id);
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const buzz = (ms) => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function svg(inner, box = 24, cls = 'icon') {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="${cls}" viewBox="0 0 ${box} ${box}" aria-hidden="true">${inner}</svg>`;
  return t.content.firstChild;
}

const LINES = {
  back: '<path d="M14.500 5.500 8 12l6.500 6.500"/>',
  next: '<path d="M9.500 5.500 16 12l-6.500 6.500"/>',
  pen: '<path d="M4 20l1-4.500L16.500 4a2.100 2.100 0 0 1 3 3L8 18.500zM14.500 6l3 3"/>',
  lock: '<rect x="5.500" y="11" width="13" height="9" rx="2"/><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>',
  finger: '<path d="M6 17c1-2 1.200-3.500 1.200-5a4.800 4.800 0 0 1 9.600 0c0 2-.1 3.500-.5 5M9.700 19.500c.9-2.200 1.200-4.700 1.200-7.500a1.100 1.100 0 0 1 2.200 0c0 3-.3 5.700-1.100 8.200M4.200 13.500A7.800 7.800 0 0 1 17 6M19.200 9.500c.5 1.200.6 2.800.5 4.500M15.500 20c.3-.8.5-1.500.6-2.300"/>',
  mic: '<rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3M9 21h6"/>',
  play: '<path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/>',
  pause: '<path d="M8.500 6v12M15.500 6v12" stroke-width="3.600"/>',
  photo: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.500"/><path d="M4.500 17l4.500-4 3 2.500 3.500-4 4 4.500"/>',
  list: '<path d="M9.500 7H20M9.500 12H20M9.500 17H20"/><path d="M5 7h.01M5 12h.01M5 17h.01" stroke-width="2.600"/>',
  check: '<rect x="4" y="5" width="14" height="14" rx="3"/><path d="M8 11.500l3 3L20.500 5"/>',
  trash: '<path d="M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7M10.500 10.500v5.500M13.500 10.500v5.500"/>',
  search: '<circle cx="11" cy="11" r="5.500"/><path d="M15.200 15.200 20 20"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  erase: '<path d="M9 6h11v12H9l-5-6zM12.500 9.500l4.500 5M17 9.500l-4.500 5"/>',
  eye: '<path d="M3 12c2.500-4 5.500-6 9-6s6.500 2 9 6c-2.500 4-5.500 6-9 6s-6.500-2-9-6z"/><circle cx="12" cy="12" r="2.600"/>',
};
export const icon = (name) => svg(LINES[name]);

const CLOUD = 'M12 33a7.500 7.500 0 0 1-.6-15 10.500 10.500 0 0 1 20-2.300A8.700 8.700 0 0 1 34.500 33z';
const SUN = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><g class="rays">${[0, 45, 90, 135, 180, 225, 270, 315]
  .map((a) => `<rect x="-1.500" y="-17.500" width="3" height="6.500" rx="1.500" transform="rotate(${a})"/>`).join('')}</g><circle class="sun" r="8.500"/></g>`;

export const MOODS = [
  { id: 'sunny', word: 'Great', art: SUN(24, 24, 1.12) },
  { id: 'fair', word: 'Good', art: `${SUN(31, 17, 0.78)}<path class="cloud" transform="translate(-2 6)" d="${CLOUD}"/>` },
  { id: 'cloudy', word: 'So-so', art: `<path class="cloud far" transform="translate(12 -2) scale(.8)" d="${CLOUD}"/><path class="cloud" transform="translate(-1 6)" d="${CLOUD}"/>` },
  { id: 'rainy', word: 'Low', art: `<path class="cloud" transform="translate(1 -3)" d="${CLOUD}"/><g class="drops"><path d="M15 35l-2 6"/><path d="M24 35l-2 6"/><path d="M33 35l-2 6"/></g>` },
  { id: 'stormy', word: 'Rough', art: `<path class="cloud dark" transform="translate(1 -3)" d="${CLOUD}"/><path class="bolt" d="M25 27l-7 9.500h5.500L21 45l9-11.500h-5.500L28 27z"/>` },
];
const MOOD = new Map(MOODS.map((m) => [m.id, m]));
export const moodWord = (id) => MOOD.get(id)?.word;
export const moodArt = (id) => svg(MOOD.get(id).art, 48, `mood ${id}`);

/** A short message at the foot of the screen, with an optional way back. */
export function toast(text, action, ms = action ? 7000 : 3500) {
  const box = $('toasts');
  const note = h('div.toast', text);
  const leave = () => { note.classList.add('gone'); setTimeout(() => note.remove(), 250); };
  if (action) note.append(h('button', { type: 'button', onclick: () => { action.run(); leave(); } }, action.label));
  box.replaceChildren(note);
  setTimeout(leave, ms);
}

/** A paper card on top of everything. fill(close) returns its contents; resolves with what close() was given. */
export function card(fill, { onclose } = {}) {
  return new Promise((resolve) => {
    const d = h('dialog.card');
    let out;
    const close = (value) => { out = value; d.close(); };
    d.append(...[fill(close)].flat().filter(Boolean));
    d.addEventListener('close', () => { setTimeout(() => d.remove(), 200); onclose?.(); resolve(out); }); // it fades out first
    d.addEventListener('click', (e) => { if (e.target === d) close(); });
    document.body.append(d);
    d.showModal();
  });
}

/* Dates are plain 'YYYY-MM-DD' strings in local time throughout. */
const two = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const fromKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const fmt = (o) => { const f = new Intl.DateTimeFormat(undefined, o); return (key) => f.format(typeof key === 'string' ? fromKey(key) : key); };
export const weekday = fmt({ weekday: 'long' });
export const longDate = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
const thisYear = fmt({ day: 'numeric', month: 'short' }), otherYear = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
export const briefDate = (key) => (key.slice(0, 4) === dayKey().slice(0, 4) ? thisYear : otherYear)(key);
export const shortDate = fmt({ weekday: 'short', day: 'numeric' });
export const monthName = fmt({ month: 'long', year: 'numeric' });
export const clock = fmt({ hour: 'numeric', minute: '2-digit' });
