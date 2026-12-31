import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openShown } from '../src/shown.js';

test('nothing was shown until a screen says so', () => {
  assert.deepEqual(openShown().recent(), []);
});

test('the pictures shown last are kept, the latest first', () => {
  const shown = openShown();
  for (const file of ['/pictures/a.jpg', '/pictures/b.jpg', '/pictures/c.jpg']) shown.show(file);
  assert.deepEqual(shown.recent(), ['/pictures/c.jpg', '/pictures/b.jpg', '/pictures/a.jpg']);
});

test('a picture that is shown again is the latest, and is there once', () => {
  const shown = openShown();
  for (const file of ['/pictures/a.jpg', '/pictures/b.jpg', '/pictures/a.jpg']) shown.show(file);
  assert.deepEqual(shown.recent(), ['/pictures/a.jpg', '/pictures/b.jpg']);
});

test('no more than a few are kept: the one shown longest ago goes', () => {
  const shown = openShown({ keep: 3 });
  for (const file of ['a', 'b', 'c', 'd']) shown.show(file);
  assert.deepEqual(shown.recent(), ['d', 'c', 'b']);
  assert.equal(openShown().keep, 6);
});

test('what is given of the pictures shown is not the list itself', () => {
  const shown = openShown();
  shown.show('a');
  shown.recent().push('b');
  assert.deepEqual(shown.recent(), ['a']);
});
