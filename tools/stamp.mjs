// Writes a fingerprint of every cached file into sw.js, so devices pick up a new version exactly when something changed.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
export const files = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => (m[1] === './' ? 'index.html' : m[1]));

export function version() {
  const h = createHash('sha256').update(sw.replace(/const VERSION = '.*?';/, ''));
  for (const f of files) h.update(f).update(readFileSync(new URL(f, root)));
  return h.digest('hex').slice(0, 10);
}
export const stamped = sw.match(/const VERSION = '(.*?)';/)[1];

if (process.argv[1] === new URL(import.meta.url).pathname) {
  writeFileSync(new URL('sw.js', root), sw.replace(/const VERSION = '.*?';/, `const VERSION = '${version()}';`));
  console.log(version());
}
