import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { files, stamped, version } from '../tools/stamp.mjs';

const root = new URL('../', import.meta.url);

test('every file the app uses is kept for offline use', () => {
  for (const dir of ['js', 'css', 'fonts', 'art', 'icons', 'data']) {
    for (const f of readdirSync(new URL(dir, root))) if (f !== 'LICENSE.txt') assert.ok(files.includes(`${dir}/${f}`), `${dir}/${f} is missing from sw.js`);
  }
});

test('sw.js is stamped (run `npm run stamp`)', () => assert.equal(stamped, version()));
