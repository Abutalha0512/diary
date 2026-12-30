import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Corrector, tidyPunctuation, startsSentence } from '../js/words.js';

const list = readFileSync(new URL('../data/words.txt', import.meta.url), 'utf8');
const c = new Corrector(list);
const english = 'today we went to the park and it was'.split(' ');
const fix = (w, o = {}) => c.correct(w, { before: english, ...o });

test('fixes everyday slips', () => {
  const cases = {
    teh: 'the', becuase: 'because', tommorow: 'tomorrow', freind: 'friend', dont: 'don’t', im: 'I’m', i: 'I',
    alot: 'a lot', definately: 'definitely', beatiful: 'beautiful', wonderfull: 'wonderful', helllo: 'hello',
    brekfast: 'breakfast', exellent: 'excellent', tuesday: 'Tuesday', comfortble: 'comfortable', chocolte: 'chocolate',
    recieve: 'receive', evenign: 'evening', sunsett: 'sunset', gardne: 'garden',
  };
  for (const [typed, want] of Object.entries(cases)) assert.equal(fix(typed), want, typed);
});

test('leaves good words, names, numbers and links alone', () => {
  for (const w of ['colour', 'color', 'selfie', 'biryani', 'its', 'were', 'well', 'form', 'Priya', 'NASA', 'McDonald', '3pm', 'a.b@c.de', 'don’t', 'mum’s', 'café', 'আজ', 'ill', 'id', 'may']) {
    assert.equal(fix(w), null, w);
  }
});

test('capitalises the start of a sentence', () => {
  assert.equal(fix('today', { start: true }), 'Today');
  assert.equal(fix('teh', { start: true }), 'The');
  assert.equal(startsSentence(''), true);
  assert.equal(startsSentence('It rained. '), true);
  assert.equal(startsSentence('He said, “'), false);
  assert.equal(startsSentence('It rained '), false);
});

test('stays out of the way of other languages', () => {
  const before = 'ami aaj khub bhalo achi tumi kemon'.split(' ');
  for (const w of ['bari', 'jabo', 'kintu', 'amar']) assert.equal(c.correct(w, { before }), null, w);
});

test('remembers words it was told to keep, and words used twice', () => {
  const mine = new Corrector(list);
  assert.equal(mine.correct('gardne', { before: english }), 'garden');
  mine.learn('gardne');
  assert.equal(mine.correct('gardne', { before: english }), null);
  mine.absorb('Tomo came over. I like Tomoko and tomoko likes me.');
  assert.equal(mine.knows('Tomoko'), true);
  assert.equal(mine.knows('Tomo'), false);
});

test('never suggests a rude word', () => {
  for (const w of ['fucj', 'shjt', 'bitcb']) assert.ok(!c.suggest(w).some((s) => /fuck|shit|bitch/.test(s)));
});

test('book punctuation', () => {
  assert.deepEqual(tidyPunctuation('She said ', '"'), { drop: 0, put: '“' });
  assert.deepEqual(tidyPunctuation('hello', '"'), { drop: 0, put: '”' });
  assert.deepEqual(tidyPunctuation('don', "'"), { drop: 0, put: '’' });
  assert.deepEqual(tidyPunctuation('wait-', '-'), { drop: 1, put: '—' });
  assert.deepEqual(tidyPunctuation('so..', '.'), { drop: 2, put: '…' });
  assert.equal(tidyPunctuation('so.', '.'), null);
});

test('is quick enough to run between keystrokes', () => {
  const t = performance.now();
  for (let i = 0; i < 20; i++) c.candidates('comfortble');
  assert.ok((performance.now() - t) / 20 < 40);
});
