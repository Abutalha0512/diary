// What is printed on the front: first setup, the lock, and the way back in when it is forgotten.
import { h, $, icon, card, toast, calm, sleep, buzz } from './ui.js';
import { KINDS, kindOf, pad } from './pads.js';
import * as V from './vault.js';
import * as store from './store.js';

export const COVERS = [
  { id: 'letters', name: 'Notebook' },
  { id: 'bluebell', name: 'Bluebell' }, { id: 'blossom', name: 'Blossom' }, { id: 'meadow', name: 'Meadow' },
  { id: 'butter', name: 'Butter' }, { id: 'lilac', name: 'Lilac' },
];

const padlock = () => {
  const t = document.createElement('template');
  t.innerHTML = '<svg class="padlock" viewBox="0 0 40 44" aria-hidden="true"><path class="shackle" d="M12 21v-7a8 8 0 0 1 16 0v7"/><rect x="7" y="20" width="26" height="20" rx="5"/><path class="hole" d="M20 27.500a2.400 2.400 0 0 1 1.300 4.400l.7 3.600h-4l.7-3.600a2.400 2.400 0 0 1 1.300-4.400z"/></svg>';
  return t.content.firstChild;
};

const title = (app) => h('h1', app.settings.name ? h('small', `${app.settings.name}’s`) : null, 'Diary');

function plate(...kids) {
  const p = $('plate');
  p.replaceChildren(...kids.flat(Infinity).filter(Boolean));
  p.scrollTop = 0;
  if (!calm()) p.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
}

export const swatches = (app) => h('div.swatches', { role: 'radiogroup', ariaLabel: 'Cover' }, COVERS.map((c) =>
  h(`button.swatch.${c.id}`, {
    type: 'button', role: 'radio', ariaLabel: c.name, title: c.name, ariaChecked: String(app.settings.cover === c.id),
    onclick: (e) => {
      app.set({ cover: c.id });
      e.currentTarget.parentNode.childNodes.forEach((n) => { n.ariaChecked = String(n === e.currentTarget); });
    },
  })));

/** Pick a kind of lock, make a secret, make it again. Calls done(kind, secret). */
export function lockMaker(done, first = 'pattern') {
  const box = h('div.maker');
  let kind = first;
  const show = (earlier = null) => {
    const k = kindOf(kind);
    const note = h('p.note', { role: 'status' }, earlier ? '' : k.rule);
    const p = pad(kind, {
      fresh: true, go: earlier ? 'Set password' : 'Next',
      onshort: () => { note.textContent = k.rule; },
      onsecret: async (secret) => {
        if (!earlier) return show(secret);
        if (secret === earlier) { p.busy(true); note.textContent = 'One moment…'; return done(kind, secret); }
        p.wrong();
        note.textContent = 'Those two don’t match. Start again.';
        await sleep(900);
        show();
      },
    });
    box.replaceChildren(
      h('div.seg', { role: 'group', ariaLabel: 'Kind of lock' }, KINDS.map((o) => h('button', {
        type: 'button', ariaPressed: String(o.id === kind), onclick: () => { kind = o.id; show(); },
      }, o.name))),
      h('p.ask', earlier ? k.again : k.make), p.el, note);
    if (box.isConnected) p.focus();
  };
  show();
  return box;
}

export function recoveryCard(code, close) {
  return [
    h('p.ask', 'Your recovery code'),
    h('p.small', 'The only way in if you forget your lock. Keep it somewhere that isn’t this device.'),
    h('p.code', code.split('-').map((g) => h('span', g))),
    h('div.row', h('button.plain', {
      type: 'button',
      onclick: async (e) => {
        const b = e.currentTarget;
        try { await navigator.clipboard.writeText(code); b.textContent = 'Copied'; } catch { b.textContent = 'Copy it by hand'; }
      },
    }, 'Copy'), h('button.solid', { type: 'button', onclick: close }, 'I’ve saved it')),
  ];
}

/* ---- First time ---- */

export function welcome(app) {
  plate(
    title(app),
    h('p.lead', 'A private book. Everything in it is encrypted and stays on this device.'),
    store.lasting ? null : h('p.warn', 'This browser isn’t letting the diary save. Anything you write here is lost when the tab closes.'),
    swatches(app),
    h('button.solid.big', { type: 'button', onclick: () => makeLock(app) }, 'Choose a lock'),
    h('button.link', { type: 'button', onclick: () => app.restoreInto() }, 'Restore a backup'),
  );
}

function makeLock(app) {
  plate(lockMaker(async (kind, secret) => {
    const { master, vault } = await V.createVault();
    const locked = await V.setLock(vault, master, kind, secret);
    const { vault: full, code } = await V.setRecovery(locked, master);
    await app.saveVault(full);
    app.master = master;
    navigator.storage?.persist?.().catch(() => {});
    app.finger = await V.fingerprintState();
    if (['ready', 'weak', 'none'].includes(app.finger)) offerFinger(app, code);
    else showCode(app, code);
  }));
}

export const WEAK = 'Android rates this phone’s scanner less secure than most. Anyone who can add a finger or face to this phone could open the diary.';

function offerFinger(app, code) {
  const next = () => showCode(app, code);
  const missing = app.finger === 'none';
  plate(
    h('div.emblem', icon('finger')),
    h('p.ask', 'Open it with your fingerprint?'),
    h('p.small', missing ? 'Your phone has no finger saved yet. Add one in its settings, then come back here.' : 'Uses this device’s own fingerprint or face unlock.'),
    app.finger === 'weak' ? h('p.small', WEAK) : null,
    h('button.solid.big', {
      type: 'button',
      onclick: async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        if (!missing) { await app.addFinger(); next(); } else if (await app.saveFinger()) offerFinger(app, code); else button.disabled = false;
      },
    }, missing ? 'Add a finger' : 'Turn on fingerprint'),
    h('button.link', { type: 'button', onclick: next }, 'Not now'),
  );
}

const showCode = (app, code) => {
  app.graceUntil = Date.now() + 10 * 60_000; // time to go and put the code somewhere safe
  plate(recoveryCard(code, () => app.enter()));
};

/* ---- Every other time ---- */

export function locked(app, { greet = false } = {}) {
  const { vault } = app;
  const k = kindOf(vault.ways.lock.kind);
  const ask = h('p.ask', { role: 'status' }, k.ask);
  const lock = padlock();
  let timer = 0;

  const say = (text) => { ask.textContent = text; };
  const wait = () => {
    app.tries.until = Math.min(app.tries.until, Date.now() + V.LONGEST_WAIT); // the phone's clock may have been put back
    const left = app.tries.until - Date.now();
    clearTimeout(timer);
    p.busy(left > 0);
    if (left <= 0) { say(k.ask); return; }
    const s = Math.ceil(left / 1000);
    say(`Too many tries. Wait ${s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`}.`);
    timer = setTimeout(wait, 500);
  };
  const enter = async (master) => {
    app.master = master;
    await app.setTries({ wrong: 0, until: 0 });
    lock.classList.add('undone');
    buzz(15);
    await app.enter();
  };
  const p = pad(k.id, {
    label: 'Password', onshort: () => say('Join at least 4 dots'),
    onsecret: async (secret) => {
      p.busy(true);
      lock.classList.add('working');
      const master = await V.openLock(vault, secret);
      lock.classList.remove('working');
      if (master) return enter(master);
      const wrong = app.tries.wrong + 1;
      await app.setTries({ wrong, until: Date.now() + V.waitAfter(wrong) });
      p.busy(false);
      p.wrong();
      say(`That’s not it. Try again.`);
      if (V.waitAfter(wrong)) setTimeout(wait, 700);
    },
  });
  const byFinger = async (quiet) => {
    try {
      await enter(await V.openFingerprint(vault));
    } catch (e) {
      if (e.name === 'gone') { // fingers were added or removed on this phone, or the app was reinstalled
        await app.saveVault(V.dropFingerprint(vault));
        locked(app);
        toast('Fingerprint needs turning on again in Settings.', null, 6000);
        return;
      }
      if (!quiet) say(e.name === 'NotAllowedError' ? `Fingerprint cancelled. ${k.ask}.` : `Fingerprint didn’t work here. ${k.ask}.`);
    }
  };

  plate(
    title(app), lock, ask, p.el,
    vault.ways.finger ? h('button.link.finger', { type: 'button', onclick: () => byFinger(false) }, icon('finger'), 'Use fingerprint') : null,
    vault.ways.recovery ? h('button.link', { type: 'button', onclick: () => forgot(app) }, `Forgot your ${k.id === 'pin' ? 'PIN' : k.id}?`) : null,
  );
  wait();
  if (matchMedia('(hover: hover)').matches) p.focus();
  app.askFinger = vault.ways.finger ? () => byFinger(true) : null;
  if (greet && document.visibilityState === 'visible') { const ask = app.askFinger; app.askFinger = null; ask?.(); }
}

function forgot(app) {
  const note = h('p.note', { role: 'status' });
  const input = h('input', { id: 'recovery', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': 'Recovery code', placeholder: 'XXXX-XXXX-XXXX-…' });
  const go = h('button.solid', { type: 'submit' }, 'Continue');
  plate(
    h('p.ask', 'Enter your recovery code'),
    h('form.pad.password', {
      onsubmit: async (e) => {
        e.preventDefault();
        go.disabled = true;
        const master = await V.openRecovery(app.vault, input.value);
        go.disabled = false;
        if (!master) { note.textContent = 'That code doesn’t open this diary.'; return; }
        plate(h('p.lead', 'That’s the one. Now choose a new lock.'), lockMaker(async (kind, secret) => {
          await app.saveVault(await V.setLock(app.vault, master, kind, secret));
          await app.setTries({ wrong: 0, until: 0 });
          app.master = master;
          app.enter();
        }, app.vault.ways.lock.kind));
      },
    }, h('div.field', input), go),
    note,
    h('button.link', { type: 'button', onclick: () => locked(app) }, 'Back'),
  );
  input.focus();
}

/** Ask for the current lock before anything that could shut the owner out. Resolves to a master key, or undefined. */
export function askLock(vault, text) {
  const k = kindOf(vault.ways.lock.kind);
  return card((close) => {
    const note = h('p.note', { role: 'status' });
    let wrong = 0;
    const p = pad(k.id, {
      go: 'Continue', onshort: () => { note.textContent = k.rule; },
      onsecret: async (secret) => {
        p.busy(true);
        const master = await V.openLock(vault, secret);
        if (master) return close(master);
        note.textContent = 'That’s not it. Try again.';
        p.wrong();
        await sleep(V.waitAfter(++wrong + 2));
        p.busy(false);
      },
    });
    setTimeout(() => p.focus());
    return [h('h2', text), h('p.ask', k.ask), p.el, note, h('button.link', { type: 'button', onclick: () => close() }, 'Cancel')];
  });
}

export function changeLock(app, kind) {
  return card((close) => [
    h('h2', 'New lock'),
    lockMaker(async (k, secret) => {
      await app.saveVault(await V.setLock(app.vault, app.master, k, secret));
      close(true);
      toast('Lock changed');
    }, kind),
    h('button.link', { type: 'button', onclick: () => close() }, 'Cancel'),
  ]);
}
