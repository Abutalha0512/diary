// Draws the pattern stamped on the cover. Run `node tools/art.mjs` after changing it.
import { writeFileSync } from 'node:fs';

const W = 150, H = 172;
const r = (n) => +n.toFixed(2);

/** A leaf from (0,0) pointing up, with its midrib left open as a thin gap. */
const leaf = (len, wide) =>
  `<path d="M-.5 0C${r(-wide)} ${r(-len * 0.28)} ${r(-wide * 0.95)} ${r(-len * 0.72)} -.5 ${-len}Z"/>` +
  `<path d="M.5 -1C${r(wide)} ${r(-len * 0.3)} ${r(wide * 0.95)} ${r(-len * 0.7)} .6 ${r(-len + 1.5)}Z"/>`;

const at = (x, y, turn, s, inner) => `<g transform="translate(${r(x)} ${r(y)}) rotate(${r(turn)}) scale(${s})">${inner}</g>`;

/** An open flower, petals notched at the tip. */
function daisy(petals, size) {
  let out = '';
  for (let i = 0; i < petals; i++) {
    const p = `<path d="M0 ${r(-size * 0.3)}C${r(-size * 0.42)} ${r(-size * 0.5)} ${r(-size * 0.4)} ${r(-size * 1.02)} ${r(-size * 0.1)} ${-size}Q0 ${r(-size * 0.9)} ${r(size * 0.1)} ${-size}C${r(size * 0.4)} ${r(-size * 1.02)} ${r(size * 0.42)} ${r(-size * 0.5)} 0 ${r(-size * 0.3)}Z"/>`;
    out += `<g transform="rotate(${r((360 / petals) * i)})">${p}</g>`;
  }
  return out + `<circle r="${r(size * 0.17)}"/>`;
}

/** A bluebell hanging from its stalk. */
const bell = (s) =>
  at(0, 0, 0, s, '<path d="M0 0C-5 1-7 6-7 11-7 14-9 16-10.500 17.500-7.500 18-5.500 17-4 15.500-3 18-1.500 19 0 20 1.500 19 3 18 4 15.500 5.500 17 7.500 18 10.500 17.500 9 16 7 14 7 11 7 6 5 1 0 0Z"/>');

const stroke = (d, w = 1.5) => `<path d="${d}" fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="round"/>`;

const daisySprig =
  stroke('M4 62C-3 40 3 18 0 2') +
  at(0, -14, 0, 1, daisy(8, 21)) +
  at(0.5, 24, 52, 1, leaf(27, 7)) + at(-0.5, 34, -54, 1, leaf(29, 7.5)) +
  at(0.6, 46, 58, 1, leaf(20, 5.5)) + at(1.6, 54, -58, 1, leaf(18, 5));

const bellSprig =
  stroke('M-6 60C-2 34-10 2 10-24') + stroke('M10-24C14-31 22-32 25-25', 1.3) + stroke('M1-7C8-14 17-13 19-5', 1.3) + stroke('M-3 8C-10 0-19 1-21 9', 1.3) +
  at(25, -25, -8, 0.92, bell(1)) + at(19, -5, -6, 0.86, bell(1)) + at(-21, 9, 8, 0.86, bell(1)) +
  at(-5, 40, 40, 1, leaf(34, 6)) + at(-5.6, 46, -38, 1, leaf(36, 6.5));

const bud = '<circle r="2.300"/>';
const parts = [
  [40, 58, at(0, 0, -8, 1.12, daisySprig)],
  [114, 58 + H / 2, at(0, 0, 6, 1.1, bellSprig)],
  [80, 26, bud], [86, 34, bud], [78, 36, bud],
  [5, 26 + H / 2, bud], [11, 34 + H / 2, bud], [3, 36 + H / 2, bud],
];

let body = '';
for (const [x, y, g] of parts)
  for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) {
    if (x + dx < -45 || x + dx > W + 45 || y + dy < -70 || y + dy > H + 70) continue;
    body += `<g transform="translate(${x + dx} ${r(y + dy)})">${g}</g>`;
  }

writeFileSync(new URL('../art/sprig.svg', import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>\n`);
