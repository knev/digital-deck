import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTROLS, openPlaying } from '../src/playing.js';
import { ValidationError } from '../src/validation.js';

// A deck that is played with a clock of its own (it starts at 1000 and goes on as it is
// told to), chance that is always 0 where none is given, and a list of what came on screen.
function player({ kept = null, random = () => 0, remember = undefined } = {}) {
  const clock = { at: 1000 };
  const onScreen = [];
  const playing = openPlaying({ kept, now: () => clock.at, random, remember, onScreen: (file) => onScreen.push(file) });
  return { playing, clock, onScreen, wait(seconds) { clock.at += seconds * 1000; playing.tick(); return playing.state().picture; } };
}
const inOrder = { pictures: ['a', 'b', 'c', 'd'], shuffle: false, secondsPerPicture: 10 };

test('the controls of the pictures: the one before, the next, pause and play', () => {
  assert.deepEqual(CONTROLS, ['previous', 'next', 'pause', 'play']);
});

test('until a deck is given, nothing is on screen, and the pictures are not held', () => {
  const { playing } = player();
  playing.tick();
  assert.deepEqual([playing.state().picture, playing.state().paused, playing.state().left], [null, false, null]);
});

test('a deck that is given has its first picture on screen when a screen asks, and each picture after it once its time is up', () => {
  const { playing, clock, wait } = player();
  playing.take(inOrder);
  // (Nothing comes on screen before a screen asks.)
  assert.equal(playing.state().picture, null);
  playing.tick();
  assert.deepEqual([playing.state().picture, playing.state().left], ['a', 10000]);
  assert.equal(wait(9.9), 'a');
  assert.equal(playing.state().left, 100);
  assert.equal(wait(0.1), 'b');
  assert.equal(playing.state().left, 10000);
  assert.deepEqual([wait(10), wait(10), wait(10)], ['c', 'd', 'a']);
  // However long nobody asked, one picture goes by.
  clock.at += 3600 * 1000;
  playing.tick();
  assert.equal(playing.state().picture, 'b');
});

test('every picture that comes on screen is said, once', () => {
  const { playing, onScreen, wait } = player();
  playing.take(inOrder);
  playing.tick();
  wait(10);
  playing.tick();
  playing.press('previous');
  assert.deepEqual(onScreen, ['a', 'b', 'a']);
});

test('pause holds the picture that is on screen, and play lets the pictures go on: the picture has its time again', () => {
  const { playing, wait } = player();
  playing.take(inOrder);
  playing.tick();
  wait(6);
  assert.deepEqual([playing.press('pause').paused, playing.state().left], [true, null]);
  assert.equal(wait(600), 'a');
  assert.equal(playing.press('play').paused, false);
  assert.equal(playing.state().left, 10000);
  assert.deepEqual([wait(9), wait(1)], ['a', 'b']);
});

test('next puts the picture that comes after on screen at once, also while the pictures are held, and that one has its whole time', () => {
  const { playing, wait } = player();
  playing.take(inOrder);
  playing.tick();
  wait(7);
  assert.deepEqual([playing.press('next').picture, playing.state().left], ['b', 10000]);
  assert.deepEqual([wait(9), wait(1)], ['b', 'c']);
  playing.press('pause');
  assert.equal(playing.press('next').picture, 'd');
  assert.equal(wait(100), 'd');
});

test('previous goes back to what was on screen before, and next comes forward again through the same pictures before a new one comes', () => {
  const { playing } = player();
  playing.take({ ...inOrder, shuffle: true });
  playing.tick();
  const round = [playing.state().picture, playing.press('next').picture, playing.press('next').picture];
  assert.equal(new Set(round).size, 3);
  assert.deepEqual([playing.press('previous').picture, playing.press('previous').picture], [round[1], round[0]]);
  // Shuffled, there is nothing before the first picture that was on screen: it stays.
  assert.equal(playing.press('previous').picture, round[0]);
  assert.deepEqual([playing.press('next').picture, playing.press('next').picture], [round[1], round[2]]);
  // And then the picture that has not been on screen yet.
  const last = playing.press('next').picture;
  assert.equal(round.includes(last), false);
});

test('going back does not stop at the round: what was on screen before the round that is on is gone back to as well', () => {
  const { playing } = player();
  playing.take({ pictures: ['a', 'b'], shuffle: true, secondsPerPicture: 10 });
  playing.tick();
  const seen = [playing.state().picture, playing.press('next').picture, playing.press('next').picture, playing.press('next').picture];
  assert.deepEqual([playing.press('previous').picture, playing.press('previous').picture, playing.press('previous').picture], [seen[2], seen[1], seen[0]]);
});

test('in their own order, before the first picture that was on screen is the one before it in the order', () => {
  const { playing } = player();
  playing.take(inOrder);
  playing.tick();
  assert.deepEqual([playing.press('previous').picture, playing.press('previous').picture], ['d', 'c']);
  // Forward again it is the same way, and then on in the order.
  assert.deepEqual([playing.press('next').picture, playing.press('next').picture, playing.press('next').picture], ['d', 'a', 'b']);
});

test('a picture that is gone back to stays for its time, and then the pictures go on from there', () => {
  const { playing, wait } = player();
  playing.take(inOrder);
  playing.tick();
  wait(10);
  wait(10);
  assert.equal(playing.press('previous').picture, 'b');
  assert.deepEqual([wait(9), wait(1), wait(10)], ['b', 'c', 'd']);
});

test('how often each picture came up is counted: when the order brings it, not when it is gone back to', () => {
  const { playing, wait } = player();
  playing.take(inOrder);
  playing.tick();
  wait(10);
  playing.press('previous');
  playing.press('next');
  playing.press('next');
  const times = Object.fromEntries(playing.map().map(({ file, times: count }) => [file, count]));
  assert.deepEqual(times, { a: 1, b: 1, c: 1, d: 0 });
});

test('the map of a deck is its pictures in their order, each with how often it came up, whether it was shown in the round that is on, and whether it is on screen now', () => {
  const chance = [0.9, 0.9, 0.9];
  const { playing } = player({ random: () => chance.shift() ?? 0 });
  playing.take({ ...inOrder, shuffle: true });
  assert.deepEqual(playing.map(), inOrder.pictures.map((file) => ({ file, times: 0, shown: false, now: false })));
  playing.tick();
  const first = playing.state().picture;
  const second = playing.press('next').picture;
  assert.deepEqual(playing.map(), inOrder.pictures.map((file) => ({ file, times: [first, second].includes(file) ? 1 : 0, shown: [first, second].includes(file), now: file === second })));
  // Gone back, the picture that is on screen is another, and what was shown in the round is as it was.
  playing.press('previous');
  assert.deepEqual(playing.map().filter((each) => each.now).map((each) => each.file), [first]);
  assert.equal(playing.map().filter((each) => each.shown).length, 2);
  // When the round has ended, the one that comes has shown its first picture alone.
  playing.press('next');
  playing.press('next');
  playing.press('next');
  playing.press('next');
  assert.equal(playing.map().filter((each) => each.shown).length, 1);
  assert.deepEqual(playing.map().map((each) => each.times).sort(), [1, 1, 1, 2]);
});

test('when the picture that is on screen is taken out of the deck, the one that came after it comes at once', () => {
  const { playing, onScreen } = player();
  playing.take(inOrder);
  playing.tick();
  playing.press('next');
  playing.take({ ...inOrder, pictures: ['a', 'c', 'd'] });
  assert.equal(playing.state().picture, 'c');
  // It is said to be on screen then, not only when a screen asks next: the deck may have been changed with no screen open.
  assert.deepEqual(onScreen, ['a', 'b', 'c']);
  // One that is not on screen goes without a change of what is.
  const before = playing.state().moves;
  playing.take({ ...inOrder, pictures: ['a', 'c'] });
  assert.deepEqual([playing.state().picture, playing.state().moves], ['c', before]);
  // What has gone is not gone back to.
  assert.equal(playing.press('previous').picture, 'a');
});

test('a deck that is given again as it is changes nothing: the picture stays, and so does its time', () => {
  const { playing, wait } = player();
  playing.take(inOrder);
  playing.tick();
  wait(4);
  const before = playing.state();
  playing.take({ ...inOrder, pictures: [...inOrder.pictures] });
  assert.deepEqual(playing.state(), before);
});

test('the time per picture that is given counts from then on, for the picture that is on screen too', () => {
  const { playing, wait } = player();
  playing.take(inOrder);
  playing.tick();
  wait(4);
  playing.take({ ...inOrder, secondsPerPicture: 5 });
  assert.equal(playing.state().left, 1000);
  assert.equal(wait(1), 'b');
});

test('a deck without pictures has nothing on screen; when it is given some, the first comes', () => {
  const { playing } = player();
  playing.take(inOrder);
  playing.tick();
  playing.take({ ...inOrder, pictures: [] });
  playing.tick();
  assert.deepEqual([playing.state().picture, playing.map()], [null, []]);
  assert.equal(playing.press('next').picture, null);
  playing.take({ ...inOrder, pictures: ['x'] });
  playing.tick();
  assert.equal(playing.state().picture, 'x');
});

test('every change of what is on screen, or of whether it is held, has a higher count than the one before: what was said later is told from what was said before', () => {
  const { playing, wait } = player();
  playing.take(inOrder);
  const counts = [playing.state().moves];
  playing.tick();
  counts.push(playing.state().moves);
  wait(10);
  counts.push(playing.state().moves);
  for (const control of ['pause', 'next', 'previous', 'play']) counts.push(playing.press(control).moves);
  for (const [at, count] of counts.entries()) if (at > 0) assert.ok(count > counts[at - 1], `${counts}`);
  // A deck that is played anew starts higher than one that was played before it: at the time it is.
  assert.equal(counts[0], 1000);
});

test('what is no control is not pressed, and which there are is said', () => {
  const { playing } = player();
  playing.take(inOrder);
  playing.tick();
  const before = playing.state();
  for (const control of ['stop', 'Pause', '', 7, null, undefined, ['next']]) {
    assert.throws(() => playing.press(control), (error) => error instanceof ValidationError && /previous, next, pause or play/.test(error.message), String(control));
  }
  assert.deepEqual(playing.state(), before);
});

test('what is kept of a deck is how often each of its pictures came up, and what was shown in the round that is on, in the order it was', () => {
  const { playing } = player();
  assert.deepEqual(playing.keep(), { times: {}, round: [] });
  playing.take(inOrder);
  playing.tick();
  playing.press('next');
  playing.press('next');
  playing.press('previous');
  assert.deepEqual(playing.keep(), { times: { a: 1, b: 1, c: 1 }, round: ['a', 'b', 'c'] });
  // Of a picture that is no longer of the deck, nothing is kept.
  playing.take({ ...inOrder, pictures: ['a', 'c', 'd'] });
  assert.deepEqual(playing.keep(), { times: { a: 1, c: 1 }, round: ['a', 'c'] });
});

test('a deck that is played again with what was kept goes on where it was: the picture that was on screen last, the round, and the counts', () => {
  const chance = [0.9, 0.9, 0.9];
  const first = player({ random: () => chance.shift() ?? 0 });
  first.playing.take({ ...inOrder, shuffle: true });
  first.playing.tick();
  first.playing.press('next');
  const kept = first.playing.keep();
  const [one, two] = kept.round;

  const again = player({ kept });
  again.playing.take({ ...inOrder, shuffle: true });
  again.playing.tick();
  // The picture that was on screen is on screen, for its time, and is not counted again.
  assert.deepEqual([again.playing.state().picture, again.playing.state().left], [two, 10000]);
  assert.deepEqual(again.playing.keep(), kept);
  // The two that were shown do not come again before the other two have; and it goes back to what was on screen before.
  const rest = [again.playing.press('next').picture, again.playing.press('next').picture];
  assert.deepEqual([...rest, one, two].sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual([again.playing.press('previous').picture, again.playing.press('previous').picture, again.playing.press('previous').picture], [rest[0], two, one]);
});

test('that something to keep has changed is said, each time a picture comes up or the deck is another', () => {
  let told = 0;
  const playing = openPlaying({ now: () => 1000, random: () => 0, toKeep: () => { told += 1; } });
  playing.take(inOrder);
  playing.tick();
  const first = told;
  assert.ok(first >= 1);
  playing.press('next');
  assert.equal(told, first + 1);
  // Holding a picture, and going back to one, is nothing to keep.
  playing.press('pause');
  playing.press('previous');
  assert.equal(told, first + 1);
});

test('no more is remembered of what was on screen than is said: what is older is not gone back to', () => {
  const { playing } = player({ remember: 3 });
  playing.take({ pictures: ['a', 'b', 'c', 'd', 'e'], shuffle: false, secondsPerPicture: 10 });
  playing.tick();
  for (let times = 0; times < 4; times += 1) playing.press('next');
  assert.deepEqual([playing.press('previous').picture, playing.press('previous').picture], ['d', 'c']);
  // Before those three, it is the order again that says what was before.
  assert.equal(playing.press('previous').picture, 'b');
});
