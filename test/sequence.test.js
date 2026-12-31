import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markOf, openSequence } from '../public/sequence.js';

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

test('when the picture that is showing has gone from the pictures, the one that came after it comes', () => {
  // c was showing, and is of the deck no more: d comes, which came after it, and then the rest in their order.
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'd', 'e'], shuffle: false, after: 'c', were: ['a', 'b', 'c', 'd', 'e'] }), 4), ['d', 'e', 'a', 'b']);
  // The first has gone: the one after it is the first now.
  assert.deepEqual(take(openSequence({ pictures: ['b', 'c'], shuffle: false, after: 'a', were: ['a', 'b', 'c'] }), 2), ['b', 'c']);
  // The last has gone: the round starts anew.
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b'], shuffle: false, after: 'c', were: ['a', 'b', 'c'] }), 2), ['a', 'b']);
  // It and the one before it have gone together.
  assert.deepEqual(take(openSequence({ pictures: ['a', 'd'], shuffle: false, after: 'c', were: ['a', 'b', 'c', 'd'] }), 2), ['d', 'a']);
  // It and the one after it have gone together.
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'e'], shuffle: false, after: 'c', were: ['a', 'b', 'c', 'd', 'e'] }), 2), ['e', 'a']);
});

test('a picture that has gone, and was not of the pictures before either, is followed by the first', () => {
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b'], shuffle: false, after: 'x', were: ['a', 'b', 'c'] }), 2), ['a', 'b']);
});

test('shuffled, a round of all the pictures comes after one that has gone', () => {
  const sequence = openSequence({ pictures: ['a', 'b', 'd', 'e'], shuffle: true, after: 'c', were: ['a', 'b', 'c', 'd', 'e'] });
  assert.deepEqual(take(sequence, 4).sort(), ['a', 'b', 'd', 'e']);
});

// ---- The round that is on is gone on with: what was shown in it does not come again until the rest has ----

const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

test('shuffled, the pictures that were shown in the round that is on do not come again until all the others have', () => {
  for (let times = 0; times < 50; times += 1) {
    const sequence = openSequence({ pictures: letters, shuffle: true, shown: ['b', 'd', 'g'] });
    // The five that were not shown come first, in an order of chance.
    assert.deepEqual(take(sequence, 5).sort(), ['a', 'c', 'e', 'f', 'h']);
    // Then a round of all of them.
    assert.deepEqual(take(sequence, 8).sort(), letters);
  }
});

test('shuffled, it goes on after the picture that is showing, which was shown too', () => {
  for (let times = 0; times < 50; times += 1) {
    const sequence = openSequence({ pictures: letters, shuffle: true, after: 'd', shown: ['b', 'd', 'g'] });
    assert.deepEqual(take(sequence, 5).sort(), ['a', 'c', 'e', 'f', 'h']);
    // The picture that is showing counts as shown also where it is not said to be.
    const other = openSequence({ pictures: letters, shuffle: true, after: 'd', shown: ['b', 'g'] });
    assert.deepEqual(take(other, 5).sort(), ['a', 'c', 'e', 'f', 'h']);
  }
});

test('a sequence says which pictures were shown in the round that is on, the picture that shows last', () => {
  const sequence = openSequence({ pictures: letters, shuffle: true });
  assert.deepEqual(sequence.shown(), []);
  const first = take(sequence, 3);
  assert.deepEqual(sequence.shown(), first);
  // Going back does not make a picture not shown.
  sequence.previous();
  assert.deepEqual(sequence.shown().sort(), [...first].sort());
  // With the round that was on when it was opened.
  const on = openSequence({ pictures: letters, shuffle: true, after: 'd', shown: ['b', 'g'] });
  assert.deepEqual(on.shown(), ['b', 'g', 'd']);
  const next = on.next();
  assert.deepEqual(on.shown(), ['b', 'g', 'd', next]);
});

test('when a round has ended, what was shown is what the new round has shown', () => {
  const sequence = openSequence({ pictures: ['a', 'b', 'c'], shuffle: true });
  take(sequence, 3);
  assert.equal(sequence.shown().length, 3);
  const first = sequence.next();
  assert.deepEqual(sequence.shown(), [first]);
});

test('what was shown and is not a picture any more is forgotten, and a picture that was not there before has its turn in the round that is on', () => {
  for (let times = 0; times < 50; times += 1) {
    // b and d were shown; d has gone since, and x has come.
    const sequence = openSequence({ pictures: ['a', 'b', 'c', 'x'], shuffle: true, shown: ['b', 'd'] });
    assert.deepEqual(sequence.shown(), ['b']);
    assert.deepEqual(take(sequence, 3).sort(), ['a', 'c', 'x']);
  }
});

test('when all the pictures were shown, a new round comes, which does not open with the picture shown last', () => {
  for (let times = 0; times < 50; times += 1) {
    const sequence = openSequence({ pictures: ['a', 'b', 'c'], shuffle: true, after: 'c', shown: ['a', 'b', 'c'] });
    const round = take(sequence, 3);
    assert.deepEqual([...round].sort(), ['a', 'b', 'c']);
    assert.notEqual(round[0], 'c');
  }
});

test('in their own order the pictures come as they are, whatever was shown: the order says what comes', () => {
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: false, shown: ['a', 'b'] }), 3), ['a', 'b', 'c']);
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: false, after: 'b', shown: ['a', 'b'] }), 2), ['c', 'a']);
});

test('a picture is remembered by a short mark of its own, the same each time it is made', () => {
  const marks = letters.map((letter) => markOf(`/personal/api/picture?folder=0&path=${letter}.jpg`));
  assert.equal(new Set(marks).size, letters.length);
  for (const mark of marks) assert.match(mark, /^[0-9a-z]{1,7}$/);
  assert.equal(markOf('/personal/api/picture?folder=0&path=a.jpg'), marks[0]);
  // Of some thousands of pictures, hardly two have the same mark.
  const many = new Set(Array.from({ length: 20000 }, (_, at) => markOf(`/personal/api/picture?folder=1&path=2024/IMG_${at}.HEIC`)));
  assert.ok(many.size >= 19998, String(many.size));
});
