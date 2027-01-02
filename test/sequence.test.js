import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openSequence } from '../src/sequence.js';

const take = (sequence, count) => Array.from({ length: count }, () => sequence.next());

test('without shuffling the pictures come in their order, round after round', () => {
  assert.deepEqual(take(openSequence({ pictures: ['a', 'b', 'c'], shuffle: false }), 7), ['a', 'b', 'c', 'a', 'b', 'c', 'a']);
});

test('a sequence only goes on: going back to a picture is not its to do (see playing.js, which remembers what was on screen)', () => {
  // (What is still to come can be told, and one of those taken out of its turn, which is then told with the one it came beside: that is going on too.)
  assert.deepEqual(Object.keys(openSequence({ pictures: ['a', 'b', 'c'], shuffle: false })).sort(), ['ahead', 'next', 'pairs', 'rename', 'shown', 'take']);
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
  assert.deepEqual([sequence.next(), sequence.shown()], [null, []]);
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

test('the pictures still to come in the round that is on are told, in the order they would come; one of them can come now, out of its turn, and has then had its turn in that round', () => {
  const sequence = openSequence({ pictures: ['a', 'b', 'c', 'd', 'e'], shuffle: false });
  assert.deepEqual(sequence.ahead(), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(sequence.next(), 'a');
  assert.deepEqual(sequence.ahead(), ['b', 'c', 'd', 'e']);
  sequence.take('d');
  assert.deepEqual(sequence.shown(), ['a', 'd']);
  assert.deepEqual(sequence.ahead(), ['b', 'c', 'e']);
  assert.deepEqual([sequence.next(), sequence.next(), sequence.next()], ['b', 'c', 'e']);
  // The round has ended: nothing is still to come in it. The next one has every picture again, in their own order.
  assert.deepEqual(sequence.ahead(), []);
  assert.deepEqual([sequence.next(), sequence.next(), sequence.next(), sequence.next(), sequence.next()], ['a', 'b', 'c', 'd', 'e']);
});

test('a picture that is not among those still to come does not come out of its turn: it is on screen, it has had its turn, or it is no picture of the deck', () => {
  const sequence = openSequence({ pictures: ['a', 'b', 'c'], shuffle: false });
  sequence.next();
  sequence.next();
  for (const file of ['a', 'b', 'z']) assert.throws(() => sequence.take(file), new RegExp(`${file} is not among the pictures still to come`), file);
  assert.deepEqual(sequence.shown(), ['a', 'b']);
});

test('shuffled, a picture that came out of its turn does not come again in that round: every picture still comes once', () => {
  // (Chance that is always 0 puts a, b, c, d, e in the order b, c, d, e, a.)
  const sequence = openSequence({ pictures: ['a', 'b', 'c', 'd', 'e'], shuffle: true, random: () => 0 });
  assert.equal(sequence.next(), 'b');
  assert.deepEqual(sequence.ahead(), ['c', 'd', 'e', 'a']);
  sequence.take('e');
  assert.deepEqual([sequence.next(), sequence.next(), sequence.next()], ['c', 'd', 'a']);
  assert.deepEqual(sequence.shown(), ['b', 'e', 'c', 'd', 'a']);
  // What is given to the pictures is not the order itself.
  sequence.ahead().push('z');
  assert.deepEqual(sequence.ahead(), []);
});

// ---- The pictures of a round that were on screen together ----

test('a picture that came out of its turn came beside the one that was showing: the two are told together, for the round that is on', () => {
  const sequence = openSequence({ pictures: ['a', 'b', 'c', 'd', 'e'], shuffle: false });
  assert.deepEqual(sequence.pairs(), []);
  sequence.next();
  sequence.take('b');
  sequence.next();
  sequence.next();
  sequence.take('e');
  assert.deepEqual(sequence.pairs(), [['a', 'b'], ['d', 'e']]);
  assert.deepEqual(sequence.shown(), ['a', 'b', 'c', 'd', 'e']);
  // A new round has none yet. (And what is told is not the sequence's own list.)
  sequence.pairs().push(['x', 'y']);
  sequence.next();
  assert.deepEqual(sequence.pairs(), []);
});

test('a sequence that goes on with a round is given the pairs of it, and keeps those that are still two pictures, one right after the other', () => {
  const given = { pictures: ['a', 'b', 'c', 'd', 'e', 'f'], shuffle: true, after: 'd', shown: ['a', 'b', 'c', 'd'], pairs: [['a', 'b'], ['c', 'd']], random: () => 0 };
  assert.deepEqual(openSequence(given).pairs(), [['a', 'b'], ['c', 'd']]);
  // One of two is no picture any more: the other was on screen by itself, as far as the round knows.
  assert.deepEqual(openSequence({ ...given, pictures: ['a', 'c', 'd', 'e', 'f'] }).pairs(), [['c', 'd']]);
  assert.deepEqual(openSequence({ ...given, pictures: ['a', 'b', 'c', 'e', 'f'], after: 'c' }).pairs(), [['a', 'b']]);
  // In their own order as well.
  assert.deepEqual(openSequence({ ...given, shuffle: false }).pairs(), [['a', 'b'], ['c', 'd']]);
  // Two that are not one right after the other in what was shown are no pair of the round.
  assert.deepEqual(openSequence({ ...given, pairs: [['a', 'c']] }).pairs(), []);
});

test('shuffled, a new round opens with neither of the two pictures that ended the last one together', () => {
  for (let times = 0; times < 200; times += 1) {
    const sequence = openSequence({ pictures: ['a', 'b', 'c', 'd'], shuffle: true });
    sequence.next();
    sequence.next();
    const third = sequence.next();
    const fourth = sequence.ahead()[0];
    sequence.take(fourth);
    const opens = sequence.next();
    assert.ok(opens !== third && opens !== fourth, `${third} and ${fourth} ended the round, ${opens} opened the next`);
  }
});
