import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillOf, roundSaid, squareSaid, timesWritten } from '../public/round.js';

const picture = (file, times = 0, shown = false, now = false) => ({ file, times, shown, now });

test('what is written in the square of a picture is how often the picture came up; from a thousand on, in thousands, as a square has room for three figures', () => {
  assert.deepEqual([0, 1, 42, 999].map(timesWritten), ['0', '1', '42', '999']);
  assert.deepEqual([1000, 1999, 2000, 12345].map(timesWritten), ['1k', '1k', '2k', '12k']);
});

test('what is said of a picture, where the pointer rests on its square: the file it is, how often it came up, and where it stands in the round', () => {
  assert.equal(squareSaid(picture('/pictures/a.jpg')), '/pictures/a.jpg\nhas not come up yet');
  assert.equal(squareSaid(picture('/pictures/a.jpg', 1, true)), '/pictures/a.jpg\ncame up once, shown in this round');
  assert.equal(squareSaid(picture('/pictures/a.jpg', 1234, true, true)), '/pictures/a.jpg\ncame up 1234 times, shown in this round, on screen now');
  // A picture can have come up in rounds before, and not yet in the one that is on; or be on screen because it was gone back to.
  assert.equal(squareSaid(picture('/pictures/a.jpg', 3)), '/pictures/a.jpg\ncame up 3 times, not yet in this round');
  assert.equal(squareSaid(picture('/pictures/a.jpg', 3, false, true)), '/pictures/a.jpg\ncame up 3 times, not yet in this round, on screen now');
});

test('what is said over the map: how many pictures the deck has, and how many of them were shown in the round that is on', () => {
  assert.equal(roundSaid([picture('a', 1, true), picture('b'), picture('c', 2, true, true)]), '3 pictures, 2 shown in this round.');
  assert.equal(roundSaid([picture('a', 1, true)]), '1 picture, 1 shown in this round.');
  assert.equal(roundSaid([picture('a')]), '1 picture, none shown in this round yet.');
  // A deck without pictures has no map, and nothing is said over it.
  assert.equal(roundSaid([]), '');
});

test('the square of the picture that is on screen fills as the time of the picture runs out: from as much of it as has run, to all of it, in the time that is left', () => {
  assert.deepEqual(fillOf({ left: 30000, of: 30000 }), { from: 0, to: 1, ms: 30000 });
  assert.deepEqual(fillOf({ left: 7500, of: 30000 }), { from: 0.75, to: 1, ms: 7500 });
  // Its time is up, and no screen has asked for the next picture: it is full, and stays so.
  assert.deepEqual(fillOf({ left: 0, of: 30000 }), { from: 1, to: 1, ms: 0 });
});

test('where no time runs, the square does not fill: no picture is on screen, or the pictures are held', () => {
  assert.equal(fillOf(null), null);
  assert.equal(fillOf(null, { still: true }), null);
});

test('for a person who asked their computer for less movement, the square is as full as the time has run, and stays so until the map is asked for again', () => {
  assert.deepEqual(fillOf({ left: 7500, of: 30000 }, { still: true }), { from: 0.75, to: 0.75, ms: 0 });
  assert.deepEqual(fillOf({ left: 30000, of: 30000 }, { still: true }), { from: 0, to: 0, ms: 0 });
});
