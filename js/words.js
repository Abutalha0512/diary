// The autocorrect engine. No DOM in here, so it can be tested on its own.
import { TYPOS, PROPER } from './typos.js';

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const KEY = new Map();
ROWS.forEach((row, y) => [...row].forEach((c, x) => KEY.set(c, [x + y * 0.5, y])));

function near(a, b) {
  const p = KEY.get(a), q = KEY.get(b);
  return !!p && !!q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.3;
}

/** Typing distance: like edit distance, but slips that fingers really make cost less. */
export function distance(typed, word, limit) {
  const n = typed.length, m = word.length;
  if (Math.abs(n - m) > limit) return Infinity;
  let before = null, prev = new Float32Array(m + 1), row = new Float32Array(m + 1);
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + 1;
  for (let i = 1; i <= n; i++) {
    row[0] = i;
    let best = i;
    const a = typed[i - 1];
    for (let j = 1; j <= m; j++) {
      const b = word[j - 1];
      const extra = prev[j] + (a === typed[i - 2] ? 0.6 : 1);         // "helllo"
      const missed = row[j - 1] + (b === word[j - 2] || 'aeiou'.includes(b) ? 0.6 : 0.9); // "helo", "laughd"
      let c = Math.min(extra, missed, prev[j - 1] + (a === b ? 0 : near(a, b) ? 0.7 : 1));
      if (i > 1 && j > 1 && a !== b && a === word[j - 2] && typed[i - 2] === b) c = Math.min(c, before[j - 2] + 0.6);
      row[j] = c;
      if (c < best) best = c;
    }
    if (best > limit) return Infinity;
    [before, prev, row] = [prev, row, before || new Float32Array(m + 1)];
  }
  return prev[m] <= limit ? prev[m] : Infinity;
}

/** Which letters a word uses, as bits. Two words far apart here cannot be a slip apart. */
function letters(w) {
  let m = 0;
  for (let i = 0; i < w.length; i++) m |= 1 << (w.charCodeAt(i) - 97);
  return m;
}
function bits(n) {
  let c = 0;
  for (; n; n &= n - 1) c++;
  return c;
}

const straight = (s) => s.replace(/[‘’]/g, "'");
const curly = (s) => s.replace(/'/g, '’');
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export class Corrector {
  /** @param {string} list words, most common first; "!" marks ones never to suggest */
  constructor(list) {
    this.rank = new Map();
    this.byLength = [];
    let r = 0;
    for (const line of list.split('\n')) {
      if (!line) continue;
      const quiet = line[0] === '!';
      const w = quiet ? line.slice(1) : line;
      this.rank.set(w, ++r);
      if (!quiet) (this.byLength[w.length] ||= []).push({ w, m: letters(w) });
    }
    this.personal = new Set();
    this.seen = new Map();
  }

  learn(word) { this.personal.add(straight(word).toLowerCase()); }

  /** Words the writer has used twice or more are theirs, not mistakes. */
  absorb(text) {
    for (const w of straight(text).toLowerCase().match(/[\p{L}\p{M}']+/gu) || []) {
      if (!this.rank.has(w) && !TYPOS.has(w)) this.seen.set(w, (this.seen.get(w) || 0) + 1);
    }
  }

  knows(word) {
    const w = straight(word).toLowerCase();
    if (this.rank.has(w) || this.personal.has(w) || (this.seen.get(w) || 0) >= 2) return true;
    const bare = w.replace(/'(s|d|ll|ve|re|m|t)$/, '').replace(/s'$/, 's');
    return bare !== w && (this.rank.has(bare) || this.personal.has(bare) || /n$/.test(bare));
  }

  /** Close words, best first: [{ word, score, cost }] */
  candidates(word, count = 3) {
    const w = straight(word).toLowerCase();
    const limit = w.length >= 8 ? 2 : w.length >= 5 ? 1.4 : 1;
    const mask = letters(w);
    const found = [];
    for (let len = Math.max(2, w.length - 2); len <= w.length + 2; len++) {
      for (const { w: c, m } of this.byLength[len] || []) {
        if (bits(m ^ mask) > limit * 3) continue;
        const cost = distance(w, c, limit);
        if (cost === Infinity) continue;
        const score = cost + Math.log10(this.rank.get(c)) * 0.2 + (c[0] === w[0] ? 0 : 0.5);
        found.push({ word: c, cost, score });
      }
    }
    return found.sort((a, b) => a.score - b.score).slice(0, count);
  }

  /**
   * What the word just typed should become, or null to leave it alone.
   * @param {string} word
   * @param {{ start?: boolean, before?: string[] }} around start: begins a sentence. before: words leading up to it.
   */
  correct(word, { start = false, before = [] } = {}) {
    const plain = straight(word);
    if (!/^[A-Za-z]+('[A-Za-z]+)?$/.test(plain)) return null;       // numbers, links, other scripts
    const low = plain.toLowerCase();
    if (this.personal.has(low)) return start && plain === low ? this.#done(word, capital(plain)) : null;
    if (plain.length > 1 && plain !== low && plain !== capital(low)) return null; // NASA, McDonald

    const shouted = plain !== low;
    let fixed = null;

    const context = before.slice(-10);
    const known = context.filter((w) => this.knows(w)).length;
    const english = context.length < 3 ? null : known / context.length >= 0.6;
    if (english === false) return null;                              // looks like another language

    if (TYPOS.has(low)) {
      fixed = TYPOS.get(low);
    } else if (/^i'(m|ve|ll|d)$/.test(low)) {
      fixed = capital(low);
    } else if (PROPER.has(low)) {
      fixed = capital(low);
    } else if (!this.knows(low) && low.length >= 4 && !low.includes("'")) {
      if (shouted && !start) return null;                            // probably a name
      const [best, second] = this.candidates(low, 2);
      if (best) {
        const allowed = english === null || low.length < 5 ? 0.75 : low.length < 8 ? 1 : 1.7;
        const clear = !second || second.score - best.score >= 0.12;
        const common = this.rank.get(best.word) <= 20000;
        if (best.cost <= allowed && clear && common) fixed = PROPER.has(best.word) ? capital(best.word) : best.word;
      }
    }

    let out = fixed ?? plain;
    if (start || shouted) out = capital(out);
    return this.#done(word, out);
  }

  #done(typed, out) {
    return straight(typed) === out ? null : curly(out);
  }

  /** For the "did you mean" row. */
  suggest(word) {
    const plain = straight(word);
    const low = plain.toLowerCase();
    if (!/^[a-z]{4,}$/.test(low) || this.knows(low)) return [];
    const up = plain[0] !== low[0];
    return this.candidates(low, 3).map((c) => (up || PROPER.has(c.word) ? capital(c.word) : c.word));
  }
}

/** Straight quotes, dashes and dots become the ones a printed book would use. */
export function tidyPunctuation(before, typed) {
  if (typed === '"') return { drop: 0, put: /(^|[\s([{“‘—-])$/.test(before) ? '“' : '”' };
  if (typed === "'") return { drop: 0, put: /(^|[\s([{“—])$/.test(before) ? '‘' : '’' };
  if (typed === '-' && /[^-]-$/.test(before)) return { drop: 1, put: '—' };
  if (typed === '.' && /[^.]\.\.$/.test(before)) return { drop: 2, put: '…' };
  return null;
}

/** Whether the next word begins a sentence, given the text before it. */
export function startsSentence(before) {
  return /(^|[.!?…]["”’)]*\s+)["“‘(]*$/.test(before);
}
