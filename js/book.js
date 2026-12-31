// The book as an object: covers that swing, leaves that turn.
// It knows nothing about what is on a page; `render(page)` hands it a filled element.
import { h, calm } from './ui.js';

const EASE = 'cubic-bezier(.42,.06,.24,1)';

export class Book {
  /** @param {{ el, left, right, block, render(page): HTMLElement, onturn(): void }} o */
  constructor(o) {
    Object.assign(this, o);
    this.pages = [];
    this.at = 0;
    this.turning = null;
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
    this.el.style.setProperty('--read', part.toFixed(3));
  }

  can(dir) {
    const to = this.at + dir * this.step;
    return this.open && to >= 0 && to < this.pages.length;
  }

  /** Turn to page i. Far away, a few leaves go over together. */
  async go(i) {
    const to = this.#snap(Math.max(0, Math.min(i, this.pages.length - 1)));
    if (this.turning) this.finish();
    if (to === this.at) return;
    if (calm() || !this.open) { this.show(to); return; }
    const far = Math.min(3, Math.floor(Math.abs(to - this.at) / this.step)) - 1;
    const turn = this.#begin(to);
    const extras = this.#riffle(far, to > this.at);
    turn.play();
    await turn.done;
    await Promise.all(extras.map((x) => x.getAnimations()[0]?.finished.catch(() => {})));
    extras.forEach((x) => x.remove());
    this.#rest();
  }

  /** Lie flat again once nothing is in the air. */
  #rest() {
    if (!this.turning && !this.busy && !this.block.querySelector('.leaf')) this.el.classList.remove('moving');
  }

  turn(dir) { return this.can(dir) ? this.go(this.at + dir * this.step) : null; }

  #leaf(front, back) {
    return h('div.leaf', { ariaHidden: 'true', inert: true },
      h('div.side.front', front, h('i.shade')), h('div.side.back', back, h('i.shade')));
  }

  #swing(leaf, forward, duration, delay = 0, easing = EASE) {
    const f = [
      { transform: 'translateZ(1px) rotateY(0deg) skewY(0deg)' },
      { transform: 'translateZ(1px) rotateY(-90deg) skewY(-3.5deg)' },
      { transform: 'translateZ(1px) rotateY(-180deg) skewY(0deg)' },
    ];
    const o = { duration, delay, easing, fill: 'both' };
    const shade = [{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }];
    return [
      leaf.animate(forward ? f : f.reverse(), o),
      ...[...leaf.querySelectorAll('.shade')].map((s) => s.animate(shade, o)),
    ];
  }

  /** Blank leaves that go over just after the real one. */
  #riffle(count, forward) {
    const leaves = [];
    for (let k = 1; k <= count; k++) {
      const leaf = this.#leaf(h('div.sheet.blank'), h('div.sheet.blank'));
      leaf.style.zIndex = forward ? 5 - k : 5 + k;
      this.block.append(leaf);
      this.#swing(leaf, forward, 760, k * 85);
      leaves.push(leaf);
    }
    return leaves;
  }

  /** Set the stage for one leaf to turn from here to `to`; returns controls for it. */
  #begin(to, easing = EASE) {
    const forward = to > this.at;
    const { left, right, wide, pages } = this;
    const from = this.at;
    const scroll = [...this.el.querySelectorAll('.slot .scroll')].map((s) => s.scrollTop);
    const blank = () => h('div.sheet.blank');
    const draw = (i) => (pages[i] ? this.render(pages[i]) : blank());
    const lift = (slot) => { const n = [...slot.childNodes]; return n.length ? n : [blank()]; };
    let leaf;

    if (wide && forward) {
      leaf = this.#leaf(lift(right), draw(to));
      this.#put(right, pages[to + 1]);
    } else if (wide) {
      leaf = this.#leaf(draw(to + 1), lift(left));
      this.#put(left, pages[to]);
    } else if (forward) {
      leaf = this.#leaf(lift(right), blank());
      this.#put(right, pages[to]);
    } else {
      leaf = this.#leaf(draw(to), blank());
    }
    leaf.style.zIndex = 5;
    this.el.classList.add('moving');
    this.block.append(leaf);
    leaf.querySelectorAll('.scroll').forEach((s) => { if (scroll.length) s.scrollTop = scroll.at(forward ? -1 : 0); });

    const anims = this.#swing(leaf, forward, 900, 0, easing);
    anims.forEach((a) => a.pause());
    let settle;
    const done = new Promise((r) => { settle = r; });
    const end = (landed) => {
      if (this.turning !== turn) return;
      this.turning = null;
      this.at = landed ? to : from;
      if (landed) {
        // The turned leaf becomes the page it landed on.
        if (wide && forward) this.#adopt(left, leaf, '.back');
        else if (wide) this.#adopt(right, leaf, '.front');
        else if (!forward) this.#adopt(right, leaf, '.front');
      } else {
        const keep = scroll;
        if (wide) { this.#put(left, pages[from]); this.#put(right, pages[from + 1]); } else this.#put(right, pages[from]);
        this.el.querySelectorAll('.slot .scroll').forEach((s, i) => { s.scrollTop = keep[i] || 0; });
      }
      leaf.remove();
      this.#rest();
      this.#thickness();
      this.onturn();
      settle();
    };
    const turn = {
      done, forward, end, settle,
      seek: (p) => anims.forEach((a) => { a.currentTime = Math.max(0, Math.min(1, p)) * 900; }),
      play: (back = false) => {
        anims.forEach((a) => { a.playbackRate = back ? -1.4 : 1; a.play(); });
        anims[0].onfinish = () => end(!back);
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
    this.block.querySelectorAll('.leaf').forEach((l) => l.remove());
    this.#rest();
  }

  /* A finger can pull a leaf across and let go. */
  #drag() {
    let start = null, turn = null, width = 1, p = 0, last = 0, speed = 0;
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
        if (calm()) { start = null; this.turn(dir); return; }
        turn = this.#begin(this.#snap(this.at + dir * this.step), 'linear');
        this.block.setPointerCapture(e.pointerId);
        last = e.timeStamp;
      }
      const now = Math.max(0, (turn.forward ? -dx : dx) / (width * 0.95));
      speed = (now - p) / Math.max(1, e.timeStamp - last);
      last = e.timeStamp;
      p = now;
      turn.seek(p);
    });
    const release = (e) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (!turn) return;
      turn.play(e.type === 'pointercancel' || (p < 0.32 && speed < 0.0006));
      turn = null;
      p = 0;
    };
    this.block.addEventListener('pointerup', release);
    this.block.addEventListener('pointercancel', release);
  }

  /** Swing the cover open onto page i, with a flutter of leaves behind it. */
  async unseal(i = 0) {
    this.show(i);
    this.busy = !calm();
    if (this.busy) this.el.classList.add('moving', 'opening');
    this.el.classList.replace('closed', 'open');
    if (!this.busy) return;
    const extras = this.#riffle(3, true);
    extras.forEach((leaf) => leaf.getAnimations({ subtree: true }).forEach((a) => a.effect.updateTiming({ delay: a.effect.getTiming().delay + 330 })));
    await Promise.all([
      ...extras.flatMap((leaf) => leaf.getAnimations().map((a) => a.finished.catch(() => {}))),
      new Promise((r) => setTimeout(r, 1150)),
    ]);
    extras.forEach((x) => x.remove());
    this.el.classList.remove('opening');
    this.busy = false;
    this.#rest();
  }

  /** Shut the book and clear every page out of it. */
  seal() {
    const { turning } = this;
    this.turning = null;
    turning?.settle(); // whoever was waiting for the page can carry on
    this.block.querySelectorAll('.leaf').forEach((l) => l.remove());
    this.busy = this.open && !calm();
    this.el.classList.remove('opening', 'writing', 'open');
    this.el.classList.toggle('moving', this.busy);
    this.el.classList.add('closed');
    if (this.busy) setTimeout(() => { this.busy = false; this.#rest(); }, 1200);
    this.left.replaceChildren();
    this.right.replaceChildren(h('div.sheet.blank'));
    this.pages = [];
    this.at = 0;
  }
}
