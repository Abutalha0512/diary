// The three ways to put in a secret. Each pad calls onsecret(value) when one is complete.
import { h, icon, buzz } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
export const KINDS = [
  { id: 'pattern', name: 'Pattern', ask: 'Draw your pattern', make: 'Draw a pattern', again: 'Draw it once more', rule: 'Join at least 4 dots' },
  { id: 'pin', name: 'PIN', ask: 'Enter your PIN', make: 'Choose a 6-digit PIN', again: 'Enter it once more', rule: '' },
  { id: 'password', name: 'Password', ask: 'Enter your password', make: 'Choose a password', again: 'Type it once more', rule: 'Use at least 8 characters' },
];
/** Said wherever a sealed file leaves the app, unless the lock is a password. */
export const GUESSABLE = 'If someone else gets hold of that file, a PIN or pattern can be guessed with a computer. A long password can’t.';
export const kindOf = (id) => KINDS.find((k) => k.id === id);

/** @returns {{ el: HTMLElement, wrong(): void, clear(): void, busy(on: boolean): void, focus(): void }} */
export function pad(kind, options) {
  return { pattern: patternPad, pin: pinPad, password: passwordPad }[kind](options);
}

function shake(el) {
  el.classList.add('wrong');
  buzz(60);
  setTimeout(() => el.classList.remove('wrong'), 550);
}

function patternPad({ onsecret, onshort }) {
  const at = (i) => [50 + (i % 3) * 100, 50 + Math.floor(i / 3) * 100];
  const line = document.createElementNS(NS, 'polyline');
  const canvas = document.createElementNS(NS, 'svg');
  canvas.setAttribute('viewBox', '0 0 300 300');
  canvas.append(line);
  const dots = [...Array(9)].map((_, i) => h('i.dot', { style: `--x:${i % 3};--y:${Math.floor(i / 3)}` }));
  const el = h('div.pad.pattern', { tabIndex: 0, role: 'group', ariaLabel: 'Pattern. With a keyboard, press 1 to 9 for the dots, then Enter.' }, canvas, dots);
  let path = [], drawing = false, busy = false, timer = 0;

  const draw = (tip) => {
    line.setAttribute('points', [...path.map((i) => at(i).join()), ...(tip ? [tip.join()] : [])].join(' '));
    dots.forEach((d, i) => d.classList.toggle('on', path.includes(i)));
  };
  const add = (i) => {
    if (path.includes(i)) return;
    if (path.length) {
      // Passing straight over a dot picks it up, as on a phone.
      const last = path[path.length - 1], [a, b] = [at(last), at(i)];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const m = dots.findIndex((_, k) => at(k)[0] === mid[0] && at(k)[1] === mid[1]);
      if (m >= 0 && !path.includes(m)) path.push(m);
    }
    path.push(i);
    buzz(8);
  };
  const clear = () => { clearTimeout(timer); path = []; draw(); };
  const finish = () => {
    drawing = false;
    draw();
    if (!path.length) return;
    if (path.length < 4) { onshort?.(); shake(el); timer = setTimeout(clear, 500); return; }
    onsecret(path.join(''));
  };
  const where = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 300, ((e.clientY - r.top) / r.height) * 300];
  };
  const hit = (p) => dots.findIndex((_, i) => Math.hypot(at(i)[0] - p[0], at(i)[1] - p[1]) < 34);

  el.addEventListener('pointerdown', (e) => {
    if (busy) return;
    e.preventDefault();
    clear();
    drawing = true;
    try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const p = where(e), i = hit(p);
    if (i >= 0) add(i);
    draw(path.length ? p : null);
  });
  el.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    for (const step of e.getCoalescedEvents?.() ?? [e]) { const i = hit(where(step)); if (i >= 0) add(i); }
    draw(path.length ? where(e) : null);
  });
  el.addEventListener('pointerup', () => drawing && finish());
  el.addEventListener('pointercancel', () => { drawing = false; clear(); });
  el.addEventListener('keydown', (e) => {
    if (busy) return;
    if (/^[1-9]$/.test(e.key)) { add(e.key - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); finish(); }
    else if (e.key === 'Backspace' || e.key === 'Escape') clear();
  });

  return {
    el, clear, focus: () => el.focus({ preventScroll: true }),
    wrong: () => { shake(el); timer = setTimeout(clear, 550); },
    busy: (on) => { busy = on; el.classList.toggle('busy', on); },
  };
}

function pinPad({ onsecret }) {
  const SIZE = 6;
  let digits = '', busy = false;
  const beads = [...Array(SIZE)].map(() => h('i'));
  const row = h('div.beads', { ariaHidden: 'true' }, beads);
  const count = h('span.sr', { role: 'status' });
  const show = () => {
    beads.forEach((b, i) => b.classList.toggle('on', i < digits.length));
    count.textContent = digits.length ? `${digits.length} of ${SIZE} digits` : '';
  };
  const press = (d) => {
    if (busy || digits.length === SIZE) return;
    digits += d;
    buzz(8);
    show();
    if (digits.length === SIZE) setTimeout(() => onsecret(digits), 120);
  };
  const back = () => { if (!busy) { digits = digits.slice(0, -1); show(); } };
  const key = (d) => h('button.key', { type: 'button', onclick: () => press(d) }, d);
  const el = h('div.pad.pin', { tabIndex: -1, role: 'group', ariaLabel: 'PIN' }, row, count,
    h('div.keys', '123456789'.split('').map(key), h('span'), key('0'),
      h('button.key.soft', { type: 'button', ariaLabel: 'Delete last digit', onclick: back }, icon('erase'))));
  el.addEventListener('keydown', (e) => {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') back();
  });
  const clear = () => { digits = ''; show(); };
  return {
    el, clear, focus: () => el.focus({ preventScroll: true }),
    wrong: () => { shake(el); setTimeout(clear, 400); },
    busy: (on) => { busy = on; el.classList.toggle('busy', on); },
  };
}

function passwordPad({ onsecret, onshort, fresh, label = 'Password', go = 'Open' }) {
  const input = h('input', {
    type: 'password', id: 'password', autocomplete: fresh ? 'new-password' : 'current-password',
    autocapitalize: 'off', spellcheck: false, 'aria-label': label, placeholder: label, enterkeyhint: 'go',
  });
  const eye = h('button.eye', {
    type: 'button', ariaLabel: 'Show password', ariaPressed: 'false',
    onclick: () => { const on = input.type === 'password'; input.type = on ? 'text' : 'password'; eye.ariaPressed = String(on); },
  }, icon('eye'));
  const button = h('button.solid', { type: 'submit' }, go);
  const el = h('form.pad.password', {
    onsubmit: (e) => {
      e.preventDefault();
      if (button.disabled || !input.value) return;
      if (fresh && input.value.length < 8) { onshort?.(); shake(el); return; }
      onsecret(input.value);
    },
  }, h('div.field', input, eye), button);
  return {
    el, clear: () => { input.value = ''; }, focus: () => input.focus({ preventScroll: true }),
    wrong: () => { shake(el); input.select(); },
    busy: (on) => { button.disabled = on; el.classList.toggle('busy', on); },
  };
}
