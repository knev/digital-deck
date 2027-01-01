import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPin, openRefusals, samePin } from '../src/pins.js';

test('a PIN is 4 to 12 digits, written as text', () => {
  for (const pin of ['4711', '0000', '123456789012']) assert.equal(isPin(pin), true, pin);
  for (const pin of ['471', '1234567890123', '47 11', '47a1', '', ' 4711', 4711, null, undefined]) assert.equal(isPin(pin), false, String(pin));
});

test('a PIN that is given is the PIN of a deck when it is the same text, and nothing else is', () => {
  assert.equal(samePin('4711', '4711'), true);
  for (const given of ['4712', '471', '47110', '', ' 4711', 4711, null, undefined, ['4711']]) assert.equal(samePin(given, '4711'), false, String(given));
});

test('a wrong PIN is answered after a while, and one after the other: all of them cannot be tried in a moment', async () => {
  const refusals = openRefusals({ delayMs: 60 });
  const started = Date.now();
  const waited = [];
  await Promise.all([1, 2, 3].map(async () => {
    await refusals.wait();
    waited.push(Date.now() - started);
  }));
  assert.ok(waited[0] >= 55 && waited[1] >= 115 && waited[2] >= 175, JSON.stringify(waited));
});
