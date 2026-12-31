import test from 'node:test';
import assert from 'node:assert/strict';
import { dateInFile, dateInName, plainName, typeOf, whenRecorded } from '../js/oldvoices.js';

const local = (...a) => new Date(a[0], a[1] - 1, ...a.slice(2)).getTime();

test('finds the date recorders put in file names', () => {
  const cases = {
    'Recording_20240512_193022.m4a': [2024, 5, 12, 19, 30, 22],
    'Voice 240512_193022.m4a': [2024, 5, 12, 19, 30, 22],
    '2023-11-02 08.15.09.mp3': [2023, 11, 2, 8, 15, 9],
    'New Recording 2022-01-31 at 07-05.wav': [2022, 1, 31, 7, 5, 0],
    '20210704183000.aac': [2021, 7, 4, 18, 30, 0],
  };
  for (const [name, want] of Object.entries(cases)) assert.deepEqual(dateInName(name), { at: local(...want), timed: true }, name);
  assert.deepEqual(dateInName('PTT-20240512-WA0007.opus'), { at: local(2024, 5, 12, 12), timed: false });
  assert.deepEqual(dateInName('1715542222000.m4a'), { at: 1715542222000, timed: true });
});

test('is not fooled by other numbers', () => {
  for (const n of ['Voice 012.m4a', 'My song 1999.mp3', 'take 20241399.wav', 'New recording 4.m4a', '01712345678.amr']) assert.equal(dateInName(n), null, n);
});

test('name first, then the file’s stamp, then last change', () => {
  const stamp = local(2024, 5, 12, 21, 4), modified = local(2026, 1, 1, 9);
  assert.equal(whenRecorded({ name: 'Recording_20230101_080000.m4a', stamp, modified }).at, local(2023, 1, 1, 8));
  assert.deepEqual(whenRecorded({ name: 'Dinner.m4a', stamp, modified }), { at: stamp, timed: true });
  assert.deepEqual(whenRecorded({ name: 'Dinner.mp3', modified }), { at: modified, timed: true });
  assert.deepEqual(whenRecorded({ name: 'PTT-20240512-WA0007.opus', modified: stamp }), { at: stamp, timed: true });
  assert.equal(whenRecorded({ name: 'PTT-20240512-WA0007.opus', modified }).timed, false);
});

test('reads the stamp inside an M4A file', () => {
  const at = Date.UTC(2024, 4, 12, 13, 30, 22);
  const b = new Uint8Array(200);
  b.set([0x6d, 0x76, 0x68, 0x64], 60);
  new DataView(b.buffer).setUint32(68, at / 1000 + 2_082_844_800);
  assert.equal(dateInFile(b.buffer), at);
  assert.equal(dateInFile(new Uint8Array(200).buffer), null);
});

test('names and types', () => {
  assert.equal(plainName('Talk with nani.m4a'), 'Talk with nani');
  assert.equal(typeOf('PTT-1.opus', ''), 'audio/ogg');
  assert.equal(typeOf('odd', 'text/html'), 'audio/mpeg');
});
