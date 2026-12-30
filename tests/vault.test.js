import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../js/vault.js';
import { toB64 } from '../js/bytes.js';

const FAST = 1000;

test('opens with the right secret only', async () => {
  const { master, vault } = await V.createVault();
  const locked = await V.setLock(vault, master, 'pin', '204816', FAST);
  const page = await V.sealJSON(master, 'p1', { html: 'Dear diary' });
  assert.equal(await V.openLock(locked, '204817'), null);
  const key = await V.openLock(locked, '204816');
  assert.deepEqual(await V.openJSON(key, page), { html: 'Dear diary' });
});

test('the stored record gives nothing away', async () => {
  const { master, vault } = await V.createVault();
  const locked = await V.setLock(vault, master, 'password', 'correct horse', FAST);
  const raw = toB64(await crypto.subtle.exportKey('raw', master));
  assert.ok(!JSON.stringify(locked).includes(raw));
  assert.ok(!JSON.stringify(locked).includes('correct horse'));
});

test('a new lock keeps old pages readable and retires the old secret', async () => {
  const { master, vault } = await V.createVault();
  const one = await V.setLock(vault, master, 'pin', '111222', FAST);
  const page = await V.sealJSON(master, 'p1', { a: 1 });
  const two = await V.setLock(one, await V.openLock(one, '111222'), 'pattern', '0125', FAST);
  assert.equal(await V.openLock(two, '111222'), null);
  assert.deepEqual(await V.openJSON(await V.openLock(two, '0125'), page), { a: 1 });
});

test('recovery code opens it, however it is typed', async () => {
  const { master, vault } = await V.createVault();
  const { code, vault: saved } = await V.setRecovery(vault, master, FAST);
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.ok(await V.openRecovery(saved, code.toLowerCase().replaceAll('-', ' ')));
  assert.equal(await V.openRecovery(saved, code.slice(0, -1) + (code.endsWith('0') ? '1' : '0')), null);
});

test('a sealed page cannot pass for another', async () => {
  const { master } = await V.createVault();
  const page = await V.sealJSON(master, 'p1', { a: 1 });
  await assert.rejects(V.openJSON(master, { ...page, id: 'p2' }));
});

test('wrong tries slow down', () => {
  assert.deepEqual([4, 5, 6, 7, 30].map(V.waitAfter), [0, 30_000, 60_000, 120_000, 900_000]);
});
