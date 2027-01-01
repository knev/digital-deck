import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTROLS, openPlaying } from '../src/playing.js';
import { ValidationError } from '../src/validation.js';

// A deck that is played with a clock of its own (it starts at 1000 and goes on as it is
// told to), chance that is always 0 where none is given, and a list of what came on screen.
// `sizes` are the sizes of the pictures that are known, each by its file.
function player({ kept = null, random = () => 0, remember = undefined, sizes = {} } = {}) {
  const clock = { at: 1000 };
  const onScreen = [];
  const playing = openPlaying({ kept, now: () => clock.at, random, remember, onScreen: (file) => onScreen.push(file), sizeOf: (file) => sizes[file] });
  return { playing, clock, onScreen, wait(seconds) { clock.at += seconds * 1000; playing.tick(); return playing.state().picture; } };
}
// What is set of a deck: its pictures in their own order, ten seconds each, one by one, but for `set`.
const how = (set = {}) => ({ shuffle: false, secondsPerPicture: 10, sideBySide: false, targetResolution: null, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, ...set });
const inOrder = { pictures: ['a', 'b', 'c', 'd'], how: how() };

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
  playing.take({ ...inOrder, how: how({ shuffle: true }) });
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
  playing.take({ pictures: ['a', 'b'], how: how({ shuffle: true }) });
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
  playing.take({ ...inOrder, how: how({ shuffle: true }) });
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
  playing.take({ ...inOrder, how: how({ secondsPerPicture: 5 }) });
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
  assert.deepEqual(playing.keep(), { times: {}, round: [], pairs: [] });
  playing.take(inOrder);
  playing.tick();
  playing.press('next');
  playing.press('next');
  playing.press('previous');
  assert.deepEqual(playing.keep(), { times: { a: 1, b: 1, c: 1 }, round: ['a', 'b', 'c'], pairs: [] });
  // Of a picture that is no longer of the deck, nothing is kept.
  playing.take({ ...inOrder, pictures: ['a', 'c', 'd'] });
  assert.deepEqual(playing.keep(), { times: { a: 1, c: 1 }, round: ['a', 'c'], pairs: [] });
});

test('a deck that is played again with what was kept goes on where it was: the picture that was on screen last, the round, and the counts', () => {
  const chance = [0.9, 0.9, 0.9];
  const first = player({ random: () => chance.shift() ?? 0 });
  first.playing.take({ ...inOrder, how: how({ shuffle: true }) });
  first.playing.tick();
  first.playing.press('next');
  const kept = first.playing.keep();
  const [one, two] = kept.round;

  const again = player({ kept });
  again.playing.take({ ...inOrder, how: how({ shuffle: true }) });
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
  playing.take({ pictures: ['a', 'b', 'c', 'd', 'e'], how: how() });
  playing.tick();
  for (let times = 0; times < 4; times += 1) playing.press('next');
  assert.deepEqual([playing.press('previous').picture, playing.press('previous').picture], ['d', 'c']);
  // Before those three, it is the order again that says what was before.
  assert.equal(playing.press('previous').picture, 'b');
});

// ---- Two pictures side by side ----

// Photos that lie (l…) and that stand (s…), by what their files are called; and a screen that stands upright.
const LYING = { width: 4032, height: 3024 };
const STANDING = { width: 3024, height: 4032 };
const sizesOf = (files) => Object.fromEntries(files.map((file) => [file, file.startsWith('l') ? LYING : STANDING]));
const UPRIGHT = { width: 2160, height: 3840 };
// A deck that is set to put two pictures side by side, with nothing else set but for `set`.
const sideBySide = (pictures, set = {}) => ({ pictures, how: how({ sideBySide: true, targetResolution: UPRIGHT, ...set }) });
// What is on screen: the picture, and the one beside it where there is one.
const both = (playing) => { const { picture, pair } = playing.state(); return pair === null ? [picture] : [picture, pair.picture]; };
const round4 = (share) => Math.round(share * 10000) / 10000;

test('a deck shows its pictures one by one until it is set to put two side by side, and has a target resolution to put them on', () => {
  const pictures = ['l1', 'l2', 'l3'];
  for (const set of [{ sideBySide: false }, { targetResolution: null }]) {
    const { playing } = player({ sizes: sizesOf(pictures) });
    playing.take(sideBySide(pictures, set));
    playing.tick();
    assert.deepEqual([playing.state().picture, playing.state().pair], ['l1', null], JSON.stringify(set));
  }
  // (A deck that is given nothing of it, as before there were two side by side, shows one.)
  const { playing } = player({ sizes: sizesOf(pictures) });
  playing.take({ pictures, how: how() });
  playing.tick();
  assert.equal(playing.state().pair, null);
});

test('a picture that leaves the screen dark is given the picture that comes next, where the two fit: they are on screen together, for the time of one picture, and it is said how they are put', () => {
  const pictures = ['l1', 'l2', 'l3', 'l4'];
  const { playing, wait } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  const { picture, pair, left } = playing.state();
  assert.deepEqual([picture, pair.picture, left], ['l1', 'l2', 10000]);
  // One over the other, whole: each 1620 of the 3840.
  assert.deepEqual([pair.along, pair.fit, pair.shares.map(round4)], ['down', 'whole', [0.4219, 0.4219]]);
  assert.deepEqual(Object.keys(pair).sort(), ['along', 'fit', 'picture', 'shares']);
  wait(9.9);
  assert.deepEqual(both(playing), ['l1', 'l2']);
  wait(0.1);
  assert.deepEqual(both(playing), ['l3', 'l4']);
});

test('how the two are put follows what the deck may do, as it is set at the time: stretched, or cropped, within the maximums', () => {
  const pictures = ['l1', 'l2'];
  const { playing } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures, { fillScreen: true, fillScreenMaxPercent: 16 }));
  playing.tick();
  assert.deepEqual([playing.state().pair.fit, playing.state().pair.shares], ['stretched', [0.5, 0.5]]);
  playing.take(sideBySide(pictures, { fillScreen: true, fillScreenMaxPercent: 10, crop: true, cropMaxPercent: 20 }));
  assert.equal(playing.state().pair.fit, 'cropped');
  playing.take(sideBySide(pictures));
  assert.equal(playing.state().pair.fit, 'whole');
});

test('in their own order only the picture that comes next is tried: one that does not fit beside it leaves the picture by itself, whatever comes after', () => {
  const pictures = ['l1', 's1', 'l2', 'l3', 's2'];
  const { playing, wait } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  // After l1 comes s1, which is too long beside it (the deck may not crop): l1 is by itself, though l2 would fit.
  assert.deepEqual(both(playing), ['l1']);
  // s1 leaves the screen dark too: l2 is too long beside it.
  wait(10);
  assert.deepEqual(both(playing), ['s1']);
  wait(10);
  assert.deepEqual(both(playing), ['l2', 'l3']);
  // The last of the round has none still to come: it is by itself. Then the round is over.
  wait(10);
  assert.deepEqual(both(playing), ['s2']);
  wait(10);
  assert.deepEqual(both(playing), ['l1']);
});

test('shuffled, the second picture is looked for among all that are still to come in the round: the first that fits without anything cut away, before one that fits with what the deck may crop', () => {
  // (Chance that is always 0 puts the pictures in the order l1, s1, l2, s2, l3: the first given comes last.)
  const pictures = ['l3', 'l1', 's1', 'l2', 's2'];
  const { playing, wait } = player({ sizes: sizesOf(pictures) });
  // The deck may crop up to 20 of a hundred: one that stands beside one that lies is 14.7 too long, which is within it.
  playing.take(sideBySide(pictures, { shuffle: true, crop: true, cropMaxPercent: 20 }));
  playing.tick();
  // s1 comes before l2, and would fit with both cropped: l2 fits as it is, and is the one.
  assert.deepEqual(both(playing), ['l1', 'l2']);
  assert.equal(playing.state().pair.fit, 'cropped');
  // s1 is next: none fits beside it as it is, so the first that fits cropped is the one, which is s2... which is too long (two that stand); then l3.
  wait(10);
  assert.deepEqual(both(playing), ['s1', 'l3']);
  assert.deepEqual([playing.state().pair.fit, playing.state().pair.shares.map(round4)], ['cropped', [0.64, 0.36]]);
  // s2 is left: nothing is still to come in the round.
  wait(10);
  assert.deepEqual(both(playing), ['s2']);
});

test('a picture that fills the screen by itself, as the deck may crop or stretch it, is shown by itself: it is not given a second', () => {
  const pictures = ['s1', 'l1', 'l2'];
  const { playing, wait } = player({ sizes: sizesOf(pictures) });
  // One that stands is 25 of a hundred from the shape of the screen: the deck may crop that much.
  playing.take(sideBySide(pictures, { crop: true, cropMaxPercent: 25 }));
  playing.tick();
  assert.deepEqual(both(playing), ['s1']);
  wait(10);
  assert.deepEqual(both(playing), ['l1', 'l2']);
});

test('a picture that is shown beside another has had its turn in the round: it is counted, it is marked in the map with the other, and it does not come again until the round is over', () => {
  const pictures = ['l1', 'l2', 'l3'];
  const { playing, wait, onScreen } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  assert.deepEqual(playing.map(), [
    { file: 'l1', times: 1, shown: true, now: true },
    { file: 'l2', times: 1, shown: true, now: true },
    { file: 'l3', times: 0, shown: false, now: false },
  ]);
  assert.deepEqual(playing.keep(), { times: { l1: 1, l2: 1 }, round: ['l1', 'l2'], pairs: [['l1', 'l2']] });
  // Both are said to be on screen, the first of the two last: it is the latest.
  assert.deepEqual(onScreen, ['l2', 'l1']);
  // l3 has none still to come: by itself. Then the next round: l1 and l2 again.
  wait(10);
  assert.deepEqual(both(playing), ['l3']);
  wait(10);
  assert.deepEqual(both(playing), ['l1', 'l2']);
  assert.deepEqual(playing.keep().times, { l1: 2, l2: 2, l3: 1 });
});

test('going back comes to the two that were on screen together, and forward again through what was on screen: nothing is counted for it', () => {
  const pictures = ['l1', 'l2', 'l3', 'l4', 's1'];
  const { playing } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  playing.press('next');
  playing.press('next');
  assert.deepEqual(both(playing), ['s1']);
  playing.press('previous');
  assert.deepEqual(both(playing), ['l3', 'l4']);
  playing.press('previous');
  assert.deepEqual(both(playing), ['l1', 'l2']);
  playing.press('next');
  assert.deepEqual(both(playing), ['l3', 'l4']);
  assert.deepEqual(playing.keep().times, { l1: 1, l2: 1, l3: 1, l4: 1, s1: 1 });
});

test('when one of the two that are on screen is taken out of the deck, the other stays, by itself, for the time it still has; when both are, the next comes', () => {
  const pictures = ['l1', 'l2', 'l3', 'l4'];
  const { playing, wait } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  wait(4);
  const before = playing.state().moves;
  playing.take(sideBySide(['l1', 'l3', 'l4']));
  assert.deepEqual([both(playing), playing.state().left], [['l1'], 6000]);
  assert.ok(playing.state().moves > before);
  assert.deepEqual(playing.map().map((each) => [each.file, each.now]), [['l1', true], ['l3', false], ['l4', false]]);
  // The first of two: the second stays.
  wait(6);
  assert.deepEqual(both(playing), ['l3', 'l4']);
  playing.take(sideBySide(['l1', 'l4']));
  assert.deepEqual(both(playing), ['l4']);
  // Both: the order brings the next.
  const { playing: other } = player({ sizes: sizesOf(pictures) });
  other.take(sideBySide(pictures));
  other.tick();
  other.take(sideBySide(['l3', 'l4']));
  assert.deepEqual(both(other), ['l3', 'l4']);
});

test('two that are on screen together and are no pair any more, as the deck is set now, are not on screen together: the first stays, for the time it still has', () => {
  const pictures = ['l1', 'l2', 'l3'];
  const { playing, wait, onScreen } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  wait(3);
  const before = playing.state().moves;
  playing.take(sideBySide(pictures, { sideBySide: false }));
  assert.deepEqual([both(playing), playing.state().left], [['l1'], 7000]);
  assert.ok(playing.state().moves > before);
  assert.deepEqual(playing.map().map((each) => each.now), [true, false, false]);
  // (l2 has had its turn all the same.)
  assert.deepEqual(playing.keep().round, ['l1', 'l2']);
  assert.deepEqual(onScreen, ['l2', 'l1', 'l1']);
  // Set to it again while they are still on: they are together again.
  playing.take(sideBySide(pictures));
  assert.deepEqual(both(playing), ['l1', 'l2']);
});

test('a picture whose size is not known, or not yet, is shown by itself, and is no second picture', () => {
  const pictures = ['raw', 'l1', 'later', 'l2'];
  const { playing, wait } = player({ sizes: { ...sizesOf(['l1', 'l2']), raw: null } });
  playing.take(sideBySide(pictures, { shuffle: true }));
  // (Chance that is always 0: l1, later, l2, raw.)
  playing.tick();
  assert.deepEqual(both(playing), ['l1', 'l2']);
  wait(10);
  assert.deepEqual(both(playing), ['later']);
  wait(10);
  assert.deepEqual(both(playing), ['raw']);
});

test('in their own order, when the two that are on screen are taken out of the deck one after the other, the pictures go on with the one that comes after them', () => {
  const pictures = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6'];
  for (const [first, second] of [['l4', 'l3'], ['l3', 'l4']]) {
    const { playing, wait } = player({ sizes: sizesOf(pictures) });
    playing.take(sideBySide(pictures));
    playing.tick();
    wait(10);
    assert.deepEqual(both(playing), ['l3', 'l4']);
    playing.take(sideBySide(pictures.filter((file) => file !== first)));
    assert.deepEqual(both(playing), [second], `${first} first`);
    playing.take(sideBySide(pictures.filter((file) => file !== first && file !== second)));
    assert.deepEqual(both(playing), ['l5', 'l6'], `${first} first`);
  }
});

test('when the first of the two that are on screen is taken out of the deck, the second stays for the time it still has, as the first does when the second is', () => {
  const pictures = ['l1', 'l2', 'l3', 'l4'];
  const { playing, wait } = player({ sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  wait(4);
  playing.take(sideBySide(['l2', 'l3', 'l4']));
  assert.deepEqual([both(playing), playing.state().left], [['l2'], 6000]);
  // Its time is up when it would have been: the next come then.
  wait(6);
  assert.deepEqual(both(playing), ['l3', 'l4']);
});

test('when the sizes cannot be told while a second picture is looked for, that is said, and the picture that came is on screen all the same: no picture is passed over for it', () => {
  const pictures = ['l1', 'l2', 'l3'];
  const clock = { at: 1000 };
  let failing = true;
  const sizeOf = (file) => { if (failing) throw new Error('the sizes cannot be told'); return LYING; };
  const playing = openPlaying({ now: () => clock.at, random: () => 0, sizeOf });
  playing.take(sideBySide(pictures));
  assert.throws(() => playing.tick(), /the sizes cannot be told/);
  // l1 came, and is on screen, counted once; asked again, nothing goes wrong and nothing has moved on.
  failing = false;
  playing.tick();
  assert.equal(playing.state().picture, 'l1');
  assert.deepEqual(playing.map().map(({ file, times, now }) => [file, times, now]), [['l1', 1, true], ['l2', 0, false], ['l3', 0, false]]);
});

test('what is kept of a deck says which pictures of the round were on screen together: played again with it, the two that were on screen are on screen together, and going back comes to those before them as they were', () => {
  const pictures = ['l1', 'l2', 'l3', 'l4', 's1'];
  const first = player({ sizes: sizesOf(pictures) });
  first.playing.take(sideBySide(pictures));
  first.playing.tick();
  first.wait(10);
  assert.deepEqual(both(first.playing), ['l3', 'l4']);
  const kept = first.playing.keep();
  assert.deepEqual(kept, { times: { l1: 1, l2: 1, l3: 1, l4: 1 }, round: ['l1', 'l2', 'l3', 'l4'], pairs: [['l1', 'l2'], ['l3', 'l4']] });
  // Digital Deck is started anew.
  const again = player({ kept, sizes: sizesOf(pictures) });
  again.playing.take(sideBySide(pictures));
  again.playing.tick();
  assert.deepEqual(both(again.playing), ['l3', 'l4']);
  assert.deepEqual(again.playing.keep(), kept);
  again.playing.press('previous');
  assert.deepEqual(both(again.playing), ['l1', 'l2']);
  again.playing.press('next');
  again.playing.press('next');
  assert.deepEqual(both(again.playing), ['s1']);
  // (Nothing was counted twice for it.)
  assert.deepEqual(again.playing.keep().times, { l1: 1, l2: 1, l3: 1, l4: 1, s1: 1 });
});

test('what is kept without the pictures that were on screen together, as it was kept before there were two side by side, is played again one by one', () => {
  const pictures = ['l1', 'l2', 'l3'];
  const { playing } = player({ kept: { times: { l1: 1, l2: 1 }, round: ['l1', 'l2'] }, sizes: sizesOf(pictures) });
  playing.take(sideBySide(pictures));
  playing.tick();
  assert.deepEqual(both(playing), ['l2']);
  assert.deepEqual(playing.keep(), { times: { l1: 1, l2: 1 }, round: ['l1', 'l2'], pairs: [] });
});

test('shuffled, a picture is not on screen in two steps running: the second picture for the one that opens a round is neither of those that ended the last', () => {
  // Chance as it is told, one number after the other: the first round comes as a, b, c, d (l1 to l4), the second as a, c, b, d.
  const numbers = [0.9, 0.9, 0.9, 0.9, 0.5, 0.9];
  const pictures = ['l1', 'l2', 'l3', 'l4'];
  const { playing, wait } = player({ sizes: sizesOf(pictures), random: () => numbers.shift() ?? 0.9 });
  playing.take(sideBySide(pictures, { shuffle: true }));
  playing.tick();
  assert.deepEqual(both(playing), ['l1', 'l2']);
  wait(10);
  assert.deepEqual(both(playing), ['l3', 'l4']);
  // The next round opens with l1. The first that is still to come is l3, which was on screen just now: the second is l2.
  wait(10);
  assert.deepEqual(both(playing), ['l1', 'l2']);
  wait(10);
  assert.deepEqual(both(playing), ['l3', 'l4']);
});
