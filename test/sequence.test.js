import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openSequence } from '../public/sequence.js';

const take = (sequence, count) => Array.from({ length: count }, () => sequence.next());

test('without shuffling the pictures come in their order, round after round', () => {
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: false }), 7), ['a', 'b', 'c', 'a', 'b', 'c', 'a']);
});

test('previous goes back a picture, and from the first of a round to its last', () => {
  const sequence = openSequence({ pictures: ['a', 'b', 'c'], shuffle: false });
  assert.deepEqual([sequence.next(), sequence.next(), sequence.previous(), sequence.previous(), sequence.next()], ['a', 'b', 'a', 'c', 'a']);
});

test('shuffled, every round shows each picture once', () => {
  const pictures = ['a', 'b', 'c', 'd', 'e'];
  const sequence = openSequence({ pictures, shuffle: true });
  for (let round = 0; round < 20; round += 1) assert.deepEqual(take(sequence, 5).sort(), pictures);
});

test('shuffled, the order is that of the chance it is given', () => {
  // Always the lowest number there is: each picture in turn changes places with the first.
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c', 'd'], shuffle: true, random: () => 0 }), 4), ['b', 'c', 'd', 'a']);
  // Always nearly 1: every picture stays where it is.
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c', 'd'], shuffle: true, random: () => 0.999 }), 4), ['a', 'b', 'c', 'd']);
});

test('shuffled, a round never opens with the picture that ended the one before', () => {
  for (const pictures of [['a', 'b'], ['a', 'b', 'c']]) {
    const shown = take(openSequence({ pictures, shuffle: true }), 300);
    assert.equal(shown.findIndex((picture, at) => at > 0 && picture === shown[at - 1]), -1);
  }
  // Where chance would have it so: the first round stays as it is (a, b), the second is turned around (b, a).
  const chances = [0.999, 0];
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b'], shuffle: true, random: () => chances.shift() }), 4), ['a', 'b', 'a', 'b']);
});

test('a single picture is shown again and again', () => {
  for (const shuffle of [false, true]) assert.deepEqual(take(openSequence({ pictures: ['a'], shuffle }), 3), ['a', 'a', 'a']);
});

test('it goes on after the picture that is showing', () => {
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: false, after: 'b' }), 3), ['c', 'a', 'b']);
  // Shuffled, the picture that is showing has had its turn in this round.
  for (let times = 0; times < 20; times += 1) {
    assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: true, after: 'b' }), 2).sort(), ['a', 'c']);
  }
});

test('it starts at the beginning when the picture that is showing is not among the pictures', () => {
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: false, after: 'gone' }), 2), ['a', 'b']);
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: true, after: 'gone' }), 3).sort(), ['a', 'b', 'c']);
});

test('there is nothing to show without pictures', () => {
  const sequence = openSequence({ pictures: [], shuffle: true });
  assert.deepEqual([sequence.next(), sequence.previous()], [null, null]);
});
