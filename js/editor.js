// Writing on the page: formatting, autocorrect and the small typing courtesies.
import { h, buzz } from './ui.js';
import { tidyPunctuation, startsSentence } from './words.js';

const KEEP = new Set(['P', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'BR']);
const BLOCKS = 'p, h3, li, blockquote';

/** Rebuild markup from an allowlist. Used on everything loaded, pasted or restored. */
export function clean(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = document.createElement('div');
  const copy = (from, to) => {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) { to.append(n.data); continue; }
      if (n.nodeType !== 1 || ['SCRIPT', 'STYLE', 'TEMPLATE'].includes(n.tagName)) continue;
      const tag = n.tagName === 'DIV' ? 'P' : /^H\d$/.test(n.tagName) ? 'H3' : n.tagName;
      if (!KEEP.has(tag)) { copy(n, to); continue; }
      const e = document.createElement(tag);
      if (tag === 'UL' && n.classList.contains('ticks')) e.className = 'ticks';
      if (tag === 'LI' && n.hasAttribute('data-done')) e.setAttribute('data-done', '');
      copy(n, e);
      to.append(e);
    }
  };
  copy(doc.body, out);
  return out.innerHTML;
}

export function plainText(html) {
  const doc = new DOMParser().parseFromString(html.replace(/<(\/p|\/h3|\/li|\/blockquote|br)>/g, '\n<$1>'), 'text/html');
  return doc.body.textContent.replace(/\n{2,}/g, '\n').trim();
}

const run = (cmd, value = null) => document.execCommand(cmd, false, value);

export class Editor {
  /** @param {HTMLElement} el  @param {{ corrector(): Corrector|null, onchange(), onfix(info), onlearn(word) }} o */
  constructor(el, o) {
    this.el = el;
    this.o = o;
    this.fix = null;
    this.own = false;
    const on = (t, f) => el.addEventListener(t, f, { signal: this.#off.signal });
    el.contentEditable = 'true';
    el.spellcheck = true;
    el.setAttribute('autocapitalize', 'sentences');
    el.setAttribute('autocorrect', 'on');
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-multiline', 'true');
    el.setAttribute('aria-label', 'Diary page');
    run('defaultParagraphSeparator', 'p');
    if (!el.firstElementChild) el.innerHTML = '<p><br></p>';
    on('beforeinput', (e) => this.#before(e));
    on('input', (e) => this.#after(e));
    // Some keyboards hand over the word and the space after it in one go, as part of the word.
    let word = '';
    on('compositionupdate', (e) => { word = e.data.trim() || word; });
    on('compositionend', () => { const w = word; word = ''; if (w) setTimeout(() => this.el.isContentEditable && this.#ended(w), 0); });
    on('paste', (e) => {
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain').replace(/\r/g, '');
      const escaped = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
      if (text.includes('\n')) run('insertHTML', escaped.split(/\n+/).map((l) => `<p>${l || '<br>'}</p>`).join(''));
      else run('insertText', text);
    });
    on('drop', (e) => e.preventDefault());
    on('click', (e) => this.#tick(e));
    on('keydown', (e) => {
      this.keys = e.key === 'Backspace'; // a real key, not an Android keyboard, which says nothing here
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const does = { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()];
      if (does) { e.preventDefault(); this.format(does); }
    });
  }

  #off = new AbortController();

  stop() {
    clearTimeout(this.later);
    this.#off.abort();
    this.el.removeAttribute('contenteditable');
    this.el.removeAttribute('role');
    globalThis.CSS?.highlights?.delete('fixed');
  }

  html() { return clean(this.el.innerHTML); }

  focusEnd() {
    this.el.focus({ preventScroll: true });
    this.#into(this.el);
  }

  /** Puts the caret at the end of the last line in `el`, inside it: beside it, an Android keyboard types the first letter twice. */
  #into(el) {
    let at = el;
    while (at.lastElementChild?.matches(`ul, ol, ${BLOCKS}`)) at = at.lastElementChild;
    const s = getSelection();
    if (at.lastChild?.nodeName === 'BR') s.collapse(at, at.childNodes.length - 1);
    else { s.selectAllChildren(at); s.collapseToEnd(); }
  }

  /* Where the caret is, as a block and an offset into its text. */
  #caret() {
    const s = getSelection();
    if (!s.rangeCount || !s.isCollapsed || !this.el.contains(s.anchorNode)) return null;
    const from = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement;
    const block = from.closest(BLOCKS) || this.el;
    if (!this.el.contains(block)) return null;
    const r = document.createRange();
    r.setStart(block, 0);
    r.setEnd(s.anchorNode, s.anchorOffset);
    return { block, text: r.toString() };
  }

  #range(block, a, b) {
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const r = document.createRange();
    let n, seen = 0, started = false;
    while ((n = walk.nextNode())) {
      const end = seen + n.length;
      if (!started && a <= end && (a < end || a === b)) { r.setStart(n, a - seen); started = true; }
      if (started && b <= end) { r.setEnd(n, b - seen); return r; }
      seen = end;
    }
    return null;
  }

  /** Swap characters a..b of a block through the browser's own undo history. */
  #swap(block, a, b, text, caret) {
    const r = this.#range(block, a, b);
    if (!r) return false;
    const s = getSelection();
    this.own = true;
    s.removeAllRanges();
    s.addRange(r);
    run('insertText', text);
    this.own = false;
    if (caret != null) {
      const c = this.#range(block, caret, caret);
      if (c) { s.removeAllRanges(); s.addRange(c); }
    }
    return true;
  }

  #before(e) {
    if (this.own || e.isComposing) return;
    if (e.inputType === 'deleteContentBackward' && this.fix && this.keys) {
      // Backspace straight after a correction puts back what was typed.
      const at = this.#caret(), f = this.fix;
      if (at && at.block === f.block && at.text.length === f.end + f.tail) { e.preventDefault(); this.undoFix(); return; }
    }
    if (e.inputType === 'insertText' && e.data?.length === 1 && getSelection().isCollapsed) {
      const at = this.#caret();
      const t = at && tidyPunctuation(at.text, e.data);
      if (t) {
        e.preventDefault();
        const n = at.text.length;
        if (t.drop) this.#swap(at.block, n - t.drop, n, t.put);
        else { this.own = true; run('insertText', t.put); this.own = false; }
        this.o.onchange();
      }
    }
  }

  #after(e) {
    if (this.own) return;
    clearTimeout(this.later);
    if (e.inputType === 'insertParagraph') this.#freshLine();
    if (e.inputType === 'deleteContentBackward' && this.fix) {
      // On an Android keyboard this may be backspace, or two spaces becoming a full stop: that one goes on typing at once.
      const f = this.fix, at = this.#caret();
      if (f.tail && at?.block === f.block && at.text.length === f.end) this.later = setTimeout(() => { this.fix = f; this.undoFix(); }, 120);
    }
    if (!e.isComposing) {
      const typed = e.data ?? '';
      if (e.inputType === 'insertParagraph') this.#check(this.#lineAbove(), 0);
      else if (/^insert(Text|CompositionText)$/.test(e.inputType) && /[\s.,!?;:)…]$/.test(typed)) {
        if (typed === ' ' && this.#shortcut()) return;
        const at = this.#caret();
        if (at) this.#check(at, 1);
      } else { this.fix = null; this.o.onfix(null); }
    }
    this.o.onchange();
  }

  #ended(word) {
    const at = this.#caret();
    if (!at || !/[\s.,!?;:)…]$/.test(at.text) || !at.text.slice(0, -1).endsWith(word.replace(/[\s.,!?;:)…]$/, ''))) return;
    if (this.fix?.block === at.block && at.text.length === this.fix.end + this.fix.tail) return; // already looked at
    this.#check(at, 1);
    this.o.onchange();
  }

  #lineAbove() {
    const at = this.#caret();
    const block = at?.block.previousElementSibling;
    return block?.matches(BLOCKS) ? { block, text: block.textContent } : null;
  }

  /** Look at the word that just ended, `tail` characters before the end of at.text. */
  #check(at, tail) {
    this.fix = null;
    const corrector = this.o.corrector();
    if (!at || !corrector) return this.o.onfix(null);
    const upto = tail ? at.text.slice(0, -tail) : at.text;
    const word = upto.match(/[\p{L}\p{M}'’]+$/u)?.[0];
    const lead = word ? upto.slice(0, -word.length) : '';
    if (!word || /[\d@#/_.\\-]$/.test(lead.replace(/\.\s*$/, ''))) return this.o.onfix(null);
    if (tail && /[.:]/.test(at.text.slice(-1)) && /^(www|https?)$/i.test(word)) return this.o.onfix(null);
    const right = corrector.correct(word, { start: startsSentence(lead), before: lead.match(/[\p{L}\p{M}'’]+/gu) || [] });
    const from = lead.length, end = from + (right ?? word).length;
    const seen = { block: at.block, from, end, tail, typed: word };
    if (right) {
      const caret = tail ? end + tail : null;
      const back = tail ? null : getSelection().getRangeAt(0).cloneRange();
      if (!this.#swap(at.block, from, from + word.length, right, caret)) return;
      if (back) { const s = getSelection(); s.removeAllRanges(); s.addRange(back); }
      this.fix = { ...seen, right };
      this.#glow(seen);
      this.o.onfix(word.toLowerCase() === right.toLowerCase() ? null : { typed: word, right });
    } else {
      const maybe = corrector.suggest(word);
      this.o.onfix(maybe.length ? { typed: word, maybe, pick: (w) => this.#pick(seen, w) } : null);
    }
  }

  #glow({ block, from, end }) {
    if (!globalThis.CSS?.highlights) return;
    const r = this.#range(block, from, end);
    if (!r) return;
    const mark = new Highlight(r);
    CSS.highlights.set('fixed', mark);
    setTimeout(() => { if (CSS.highlights.get('fixed') === mark) CSS.highlights.delete('fixed'); }, 1400);
  }

  #pick({ block, from, typed }, word) {
    const at = this.#caret();
    const shift = word.length - typed.length;
    if (this.#range(block, from, from + typed.length)?.toString() !== typed) return;
    this.#swap(block, from, from + typed.length, word, at?.block === block ? at.text.length + shift : null);
    this.#glow({ block, from, end: from + word.length });
    this.o.onfix(null);
    this.o.onchange();
  }

  undoFix() {
    const f = this.fix;
    if (!f) return;
    this.fix = null;
    const at = this.#caret();
    const same = at?.block === f.block ? at.text.length + f.typed.length - f.right.length : null;
    this.#swap(f.block, f.from, f.end, f.typed, same);
    globalThis.CSS?.highlights?.delete('fixed');
    this.o.onlearn(f.typed);
    this.o.onfix(null);
    this.o.onchange();
  }

  /** "- " starts a list, "[] " a checklist, "# " a heading. */
  #shortcut() {
    const at = this.#caret();
    if (!at || at.block.tagName !== 'P') return false;
    const kind = { '- ': 'list', '* ': 'list', '[] ': 'ticks', '# ': 'heading' }[at.text.replace(/\u00a0/g, ' ')];
    if (!kind) return false;
    this.#swap(at.block, 0, at.text.length, '');
    this.format(kind);
    return true;
  }

  /** A new checklist line starts unticked, whatever the one above it was. */
  #freshLine() {
    const li = this.#caret()?.block;
    if (li?.tagName === 'LI' && !li.textContent) li.removeAttribute('data-done');
  }

  #tick(e) {
    const li = e.target.closest('.ticks > li');
    if (!li || e.clientX > li.getBoundingClientRect().left) return;
    li.toggleAttribute('data-done');
    buzz(8);
    this.o.onchange();
  }

  block() { return this.#caret()?.block ?? getSelection().anchorNode?.parentElement?.closest(BLOCKS) ?? null; }

  format(kind) {
    this.el.focus({ preventScroll: true });
    this.own = true;
    if (kind === 'heading') {
      run('formatBlock', this.block()?.tagName === 'H3' ? 'p' : 'h3');
    } else if (kind === 'list' || kind === 'ticks') {
      const ul = this.block()?.closest('ul');
      const ticks = kind === 'ticks';
      if (ul && ul.classList.contains('ticks') !== ticks) ul.classList.toggle('ticks', ticks);
      else {
        run('insertUnorderedList');
        // Some browsers leave the new list inside the paragraph it came from, with the caret beside it.
        const near = this.block();
        const made = near?.closest('ul') ?? near?.querySelector('ul');
        if (made) {
          made.classList.toggle('ticks', ticks);
          const r = getSelection().getRangeAt(0).cloneRange();
          const p = made.closest('p');
          if (p) p.replaceWith(made);
          if (!made.contains(r.startContainer) || r.startContainer === made) this.#into(made);
          else {
            const s = getSelection();
            s.removeAllRanges();
            s.addRange(r);
          }
        }
      }
    } else run(kind);
    this.own = false;
    this.o.onchange();
  }

  /** Which toolbar buttons should look pressed. */
  state() {
    const b = this.block(), ul = b?.closest('ul');
    const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
    return { bold: q('bold') && b?.tagName !== 'H3', italic: q('italic'), heading: b?.tagName === 'H3', list: !!ul && !ul.classList.contains('ticks'), ticks: !!ul?.classList.contains('ticks') };
  }
}

/** The row above the toolbar: what was corrected, or what might have been meant. */
export function fixRow(info, { undo }) {
  if (!info) return null;
  const hold = (e) => e.preventDefault(); // keep the keyboard up
  if (info.right) {
    return h('div.fix', h('span', h('s', info.typed), ' ', h('b', info.right)),
      h('button', { type: 'button', onpointerdown: hold, onclick: undo }, 'Undo'));
  }
  return h('div.fix', h('span', 'Did you mean'),
    info.maybe.map((w) => h('button', { type: 'button', onpointerdown: hold, onclick: () => info.pick(w) }, w)));
}
