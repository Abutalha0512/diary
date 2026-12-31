// The book as an object: covers that swing, leaves that turn.
// It knows nothing about what is on a page; `render(page)` hands it a filled element.
import { h, calm } from './ui.js';

const EASE = 'cubic-bezier(.42,.06,.24,1)';
const TURN = 900; // how long one leaf takes, in ms
/* With one page in view, a leaf only shows between the page and the spine, so that is all it travels, at an even pace there. */
const AWAY = 'cubic-bezier(.32,.1,.66,.92)', BACK = 'cubic-bezier(.34,.08,.45,1)', SINGLE = 660;
const FLYING = 3; // leaves left in the air when someone taps quickly

/* A leaf on its way over: 0 lies on the right, 1 on the left. It bows and darkens most when it stands upright,
   and both come and go without a corner, so nothing jerks. `up` keeps a stack of leaves in order. */
const upright = (q) => Math.sin(Math.PI * q) ** 2;
const path = (a, b, draw) => Array.from({ length: 17 }, (_, i) => draw(a + ((b - a) * i) / 16));
const bend = (up) => (q) => ({ transform: `translateZ(1px) rotateY(${(-180 * q).toFixed(3)}deg) translateZ(${up}px) skewY(${(-3.5 * upright(q)).toFixed(4)}deg)` });
const lift = (d) => (d * d) / (d + 0.1); // a page gives a little before it leaves the paper
const shade = (q) => ({ opacity: upright(q).toFixed(4) });

export class Book {
  /** @param {{ el, left, right, block, render(page): HTMLElement, onturn(): void }} o */
  constructor(o) {
    Object.assign(this, o);
    this.pages = [];
    this.at = 0;
    this.turning = null;
    this.passed = []; // leaves still landing after the next one has lifted
    this.wideQuery = matchMedia('(min-width: 900px) and (min-height: 540px)');
    this.wideQuery.addEventListener('change', () => this.pages.length && this.show(this.at));
    this.#drag();
  }

  get wide() { return this.wideQuery.matches; }
  get step() { return this.wide ? 2 : 1; }
  get open() { return this.el.classList.contains('open'); }
  #snap(i) { return this.wide ? i - (i % 2) : i; }

  /** Pages in view now. */
  visible() { return this.pages.slice(this.at, this.at + this.step); }
  /** Pages in view once whatever is in the air has landed. */
  coming() { return this.pages.slice(this.heading, this.heading + this.step); }

  setPages(pages) { this.pages = pages; }
  indexOf(key) { return this.pages.findIndex((p) => p.key === key); }

  #put(slot, page) {
    slot.replaceChildren(...(page ? [this.render(page)] : []));
  }

  /** Lay the book open at a page without turning anything. */
  show(i) {
    this.finish();
    this.at = this.#snap(Math.max(0, Math.min(i, this.pages.length - 1)));
    if (this.wide) {
      this.#put(this.left, this.pages[this.at]);
      this.#put(this.right, this.pages[this.at + 1]);
    } else {
      this.left.replaceChildren();
      this.#put(this.right, this.pages[this.at]);
    }
    this.#thickness();
    this.onturn();
  }

  #thickness() {
    const part = this.pages.length > this.step ? this.at / (this.pages.length - this.step) : 0;
    this.block.querySelectorAll('.edge').forEach((e) => e.style.setProperty('--read', part.toFixed(3))); // on the book itself it would restyle every word
  }

  can(dir) {
    const to = this.heading + dir * this.step;
    return this.open && to >= 0 && to < this.pages.length;
  }

  /** Where the book will be once whatever is in the air has landed. */
  get heading() { return this.turning ? this.turning.heading : this.at; }

  /** Turn to page i. Far away, a few leaves go over together. */
  async go(i) {
    const to = this.#snap(Math.max(0, Math.min(i, this.pages.length - 1)));
    const t = this.turning;
    if (t && !calm() && t.pages === this.pages) {
      if (to === t.heading) return t.done;
      if (to === t.from || to === t.to) { t.glide(to === t.to); this.onturn(); return t.done; } // changed their mind: the same leaf comes back
      if (t.heading === t.to && (to > t.to) === t.forward) this.#pass(t); else this.finish();
    } else this.finish();
    if (to === this.at) return;
    if (calm() || !this.open) { this.show(to); return; }
    const turn = this.#begin(to, Math.min(3, Math.floor(Math.abs(to - this.at) / this.step)));
    turn.play();
    this.onturn(); // the page number and the tabs answer the tap at once
    await turn.done;
  }

  /** The next leaf lifts while this one is still landing. */
  #pass(t) {
    this.turning = null;
    this.at = t.to;
    this.passed.push(t);
    while (this.passed.length > FLYING) this.passed.shift().drop();
    t.settle();
  }

  /** Lie flat again once nothing is in the air. */
  #rest() {
    if (!this.turning && !this.busy && !this.block.querySelector('.leaf')) this.el.classList.remove('moving');
  }

  turn(dir) { return this.can(dir) ? this.go(this.heading + dir * this.step) : null; }

  #leaf(front, back) {
    return h('div.leaf', { ariaHidden: 'true', inert: true },
      h('div.side.front', front, h('i.shade')), h('div.side.back', back, h('i.shade')));
  }

  /** How far a leaf goes: right over, or, with one page in view, to where it is seen edge-on and disappears into the spine. */
  #reach() {
    return this.wide ? 1 : 0.5;
  }

  /** Moves a leaf from one place on its way (0 to 1) to another. */
  #swing(leaf, from, to, { duration = TURN, delay = 0, easing = EASE, up = 0 } = {}) {
    const o = { duration, delay, easing, fill: 'both' };
    return [
      leaf.animate(path(from, to, bend(up)), o),
      ...[...leaf.querySelectorAll('.shade')].map((s) => s.animate(path(from, to, shade), o)),
    ];
  }

  /** Blank leaves that follow the cover as it opens. */
  #riffle(count) {
    const reach = this.#reach();
    const how = this.wide ? { duration: 760, delay: 415 } : { duration: SINGLE, delay: 350, easing: AWAY };
    return Array.from({ length: count }, (_, k) => {
      const leaf = this.#leaf(h('div.sheet.blank'), h('div.sheet.blank'));
      leaf.style.zIndex = 4 - k;
      this.block.append(leaf);
      return { leaf, landed: this.#swing(leaf, 0, reach, { ...how, delay: how.delay + k * 85 })[0].finished.catch(() => {}) };
    });
  }

  /** Set the stage for turning from here to `to` with `count` leaves; returns controls for it.
      The first leaf takes away what is on show, the last one brings what comes next. */
  #begin(to, count = 1, dragged = false) {
    const forward = to > this.at;
    const { left, right, wide, pages } = this;
    const reach = this.#reach();
    const whole = wide ? TURN : SINGLE;
    const easing = dragged ? 'linear' : wide ? EASE : forward ? AWAY : BACK;
    const from = this.at;
    const scroll = [...this.el.querySelectorAll('.slot .scroll')].map((s) => s.scrollTop);
    const blank = () => h('div.sheet.blank');
    const draw = (i) => (pages[i] ? this.render(pages[i]) : blank());
    const take = (slot) => { const n = [...slot.childNodes]; return n.length ? n : [blank()]; };
    const sides = Array.from({ length: count }, () => [null, null]);
    const [first, last] = [sides[0], sides.at(-1)];

    if (wide && forward) {
      first[0] = take(right);
      last[1] = draw(to);
      this.#put(right, pages[to + 1]);
    } else if (wide) {
      first[1] = take(left);
      last[0] = draw(to + 1);
      this.#put(left, pages[to]);
    } else if (forward) {
      first[0] = take(right);
      this.#put(right, pages[to]);
    } else last[0] = draw(to);
    const leaves = sides.map(([a, b]) => this.#leaf(a || blank(), b || blank()));
    leaves.forEach((l) => { l.style.zIndex = 5; });
    this.el.classList.add('moving');
    this.block.append(...leaves);
    const kept = scroll.at(forward ? -1 : 0);
    if (kept) leaves[0].querySelectorAll(forward ? '.front .scroll' : wide ? '.back .scroll' : 'none').forEach((s) => { s.scrollTop = kept; });

    const side = (p) => (forward ? p : 1 - p) * reach;
    const up = (k) => 0.25 * (forward ? count - 1 - k : k);
    const send = (k, a, b, how) => ({ a, b, anims: this.#swing(leaves[k], side(a), side(b), { up: up(k), ...how }) });
    let flights = leaves.map((_, k) => send(k, 0, 1, { duration: whole, delay: k * 75, easing }));
    const each = (fn) => flights.forEach((f) => f.anims.forEach(fn));
    each((x) => x.pause());
    let settle;
    const done = new Promise((r) => { settle = r; });
    const drop = () => leaves.forEach((l) => l.remove());
    const end = (landed) => {
      if (this.turning !== turn) return;
      this.turning = null;
      this.at = landed ? to : from;
      if (landed) {
        // The turned leaf becomes the page it landed on.
        if (wide && forward) this.#adopt(left, leaves.at(-1), '.back');
        else if (!forward) this.#adopt(right, leaves.at(-1), '.front');
      } else {
        if (wide) { this.#put(left, pages[from]); this.#put(right, pages[from + 1]); } else this.#put(right, pages[from]);
        this.el.querySelectorAll('.slot .scroll').forEach((s, i) => { if (scroll[i]) s.scrollTop = scroll[i]; });
      }
      drop();
      this.passed.splice(0).forEach((t) => t.drop());
      this.#rest();
      this.#thickness();
      this.onturn();
      settle();
    };
    const land = (there) => { turn.heading = there ? to : from; flights.at(-1).anims[0].onfinish = () => end(there); };
    const turn = {
      done, forward, end, settle, drop, from, to, pages, heading: to,
      /** Puts the edge of the leaf where the finger is: `d` is how far that has moved, in page widths. Returns how far over the leaf is. */
      seek: (d) => {
        const flat = forward ? 1 - lift(d) : wide ? lift(d) - 1 : 1 - lift(Math.max(0, 1 - d));
        const q = Math.acos(Math.max(-1, Math.min(1, flat))) / Math.PI / reach;
        const p = Math.max(0, Math.min(1, forward ? q : 1 - q));
        each((x) => { x.currentTime = p * whole; });
        return p;
      },
      play: () => { each((x) => x.play()); land(true); },
      /** Carries on from wherever the leaf is, at the pace it already has (in turns per ms; a finger tells its own), and slows down to land. */
      glide: (there, finger = null) => {
        const goal = there ? 1 : 0;
        const old = flights;
        flights = old.map(({ a, b, anims }, k) => {
          const x = anims[0], place = () => a + (b - a) * (x.effect.getComputedTiming().progress ?? 0);
          const p = place();
          let speed = finger;
          if (speed === null) { x.currentTime -= 8; speed = (p - place()) / 8; x.currentTime += 8; }
          if (goal < p) speed = -speed; // from here on: towards the goal
          const far = Math.max(0.01, Math.abs(goal - p));
          let duration = 260 + 420 * far;
          if (speed * duration > 3 * far) duration = Math.max(180, (3 * far) / speed);
          const pace = Math.max(-1, Math.min(3, (speed * duration) / far)); // below 0 it swings on a little before it comes back
          return send(k, p, goal, { duration, easing: `cubic-bezier(.3,${(0.3 * pace).toFixed(3)},.3,1)` });
        });
        old.forEach((f) => f.anims.forEach((x) => { x.onfinish = null; x.cancel(); }));
        land(there);
      },
    };
    this.turning = turn;
    return turn;
  }

  #adopt(slot, leaf, side) {
    slot.replaceChildren(...[...leaf.querySelector(side).childNodes].filter((n) => !n.classList?.contains('shade')));
  }

  /** Drop whatever is mid-air into place at once. */
  finish() {
    this.turning?.end(true);
    this.passed.length = 0;
    this.block.querySelectorAll('.leaf').forEach((l) => l.remove());
    this.#rest();
  }

  /* A finger can pull a leaf across and let go. */
  #drag() {
    let start = null, turn = null, width = 1, slack = 0;
    let d = 0, p = 0, last = 0, pull = 0, speed = 0; // where the finger and the leaf are, and how fast each goes
    this.block.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || !e.isPrimary || !this.open || this.turning || this.el.classList.contains('writing')) return;
      if (e.target.closest('input, select, .noturn')) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      width = this.block.clientWidth;
    });
    this.block.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!turn) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
        if (Math.abs(dx) < 12) return;
        const dir = dx < 0 ? 1 : -1;
        if (!this.can(dir)) { start = null; return; }
        if (calm() || this.turning) { start = null; if (!this.turning) this.turn(dir); return; }
        turn = this.#begin(this.#snap(this.at + dir * this.step), 1, true);
        this.block.setPointerCapture(e.pointerId);
        slack = dx; // the leaf starts from under the finger, not with a hop
        d = p = pull = speed = 0;
        last = e.timeStamp;
      }
      const to = Math.max(0, (turn.forward ? slack - dx : dx - slack) / width);
      const over = turn.seek(to), ms = e.timeStamp - last;
      if (ms > 0) {
        pull = pull * 0.4 + ((to - d) / ms) * 0.6;
        speed = speed * 0.4 + ((over - p) / ms) * 0.6;
      }
      [d, p, last] = [to, over, e.timeStamp];
    });
    const release = (e) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (!turn) return;
      if (e.timeStamp - last > 90) pull = speed = 0; // held still before letting go
      turn.glide(e.type !== 'pointercancel' && (pull > 0.0006 || (d >= 0.3 && pull > -0.0006)), speed);
      turn = null;
    };
    this.block.addEventListener('pointerup', release);
    this.block.addEventListener('pointercancel', release);
  }

  /** Swing the cover open onto the page that was laid under it with show(), with a flutter of leaves behind it. */
  async unseal() {
    this.busy = !calm();
    if (this.busy) this.el.classList.add('moving', 'opening');
    this.el.classList.replace('closed', 'open');
    if (!this.busy) return;
    const extras = this.#riffle(3);
    await Promise.all([...extras.map((x) => x.landed), new Promise((r) => setTimeout(r, 1150))]);
    extras.forEach((x) => x.leaf.remove());
    this.el.classList.remove('opening');
    this.busy = false;
    this.#rest();
  }

  /** Shut the book and clear every page out of it. */
  seal() {
    const { turning } = this;
    this.turning = null;
    turning?.settle(); // whoever was waiting for the page can carry on
    this.passed.length = 0;
    this.block.querySelectorAll('.leaf').forEach((l) => l.remove());
    this.busy = this.open && !calm();
    this.el.classList.remove('opening', 'writing', 'open');
    this.el.classList.toggle('moving', this.busy);
    this.el.classList.add('closed');
    if (this.busy) setTimeout(() => { this.busy = false; this.#rest(); }, 1200);
    this.left.replaceChildren();
    const was = this.busy && document.visibilityState === 'visible' ? [...this.right.children] : [];
    this.right.replaceChildren(h('div.sheet.blank'), ...was);
    for (const page of was) { // the writing fades as the cover comes down, and is gone before it lands
      page.inert = true;
      page.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
      setTimeout(() => page.remove(), 180);
    }
    this.pages = [];
    this.at = 0;
  }
}
