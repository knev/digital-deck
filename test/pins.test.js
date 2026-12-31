import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPin, keyFor, newSecret, openRefusals, sameKey } from '../src/pins.js';

test('a PIN is 4 to 12 digits, written as text', () => {
  for (const pin of ['4711', '0000', '123456789012']) assert.equal(isPin(pin), true, pin);
  for (const pin of ['471', '1234567890123', '47 11', '47a1', '', ' 4711', 4711, null, undefined]) assert.equal(isPin(pin), false, String(pin));
});

test('the key of a deck is made of the secret, the deck and its PIN: another of any of them is another key', () => {
  const key = keyFor('the secret', 'personal', '4711');
  assert.match(key, /^[\w-]{43}$/);
  assert.equal(keyFor('the secret', 'personal', '4711'), key);
  for (const other of [keyFor('another secret', 'personal', '4711'), keyFor('the secret', 'work', '4711'), keyFor('the secret', 'personal', '4712')]) assert.notEqual(other, key);
  // (Where one ends and the next begins is part of it.)
  assert.notEqual(keyFor('s', 'ab', '1234'), keyFor('s', 'a', 'b1234'));
});

test('a key is the same as itself, and as nothing else', () => {
  const key = keyFor('the secret', 'personal', '4711');
  assert.equal(sameKey(key, keyFor('the secret', 'personal', '4711')), true);
  for (const given of [keyFor('the secret', 'personal', '4712'), key.slice(1), `${key}x`, '', null, undefined, 7]) assert.equal(sameKey(given, key), false, String(given));
});

test('a secret is long, and another each time', () => {
  assert.match(newSecret(), /^[\w-]{43}$/);
  assert.notEqual(newSecret(), newSecret());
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
