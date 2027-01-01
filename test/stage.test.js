import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placesOf, stageOf } from '../public/stage.js';

const upright = { width: 2160, height: 3840 };

test('without a target resolution the stage is the window: as large as it is, and not made larger or smaller', () => {
  assert.deepEqual(stageOf(null, { width: 1280, height: 720 }), { width: 1280, height: 720, scale: 1 });
  assert.deepEqual(stageOf(null, { width: 2160, height: 3840 }), { width: 2160, height: 3840, scale: 1 });
});

test('with a target resolution the stage has that many pixels, whatever the window', () => {
  for (const window of [{ width: 2160, height: 3840 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    const { width, height } = stageOf(upright, window);
    assert.deepEqual({ width, height }, upright);
  }
});

test('the stage is shown as large as fits the window whole: as it is on a screen of that resolution, smaller in a smaller window, larger in a larger one', () => {
  assert.equal(stageOf(upright, { width: 2160, height: 3840 }).scale, 1);
  // The same screen with everything drawn twice as large by its computer: the window is half as many pixels each way.
  assert.equal(stageOf(upright, { width: 1080, height: 1920 }).scale, 0.5);
  assert.equal(stageOf(upright, { width: 4320, height: 7680 }).scale, 2);
  // A window of another shape: the stage is as high as a wide window, and as wide as a narrow one.
  assert.equal(stageOf(upright, { width: 1920, height: 1080 }).scale, 1080 / 3840);
  assert.equal(stageOf(upright, { width: 1080, height: 3840 }).scale, 0.5);
  assert.equal(stageOf({ width: 3840, height: 2160 }, { width: 1280, height: 1000 }).scale, 1280 / 3840);
});

// ---- The places of the pictures on the stage ----

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('one picture has the whole of the stage; two that are side by side and take all of it have each its share, one under the other or beside each other; a picture is in the middle of its place', () => {
  assert.deepEqual(placesOf(null), [{ left: 0, top: 0, width: 1, height: 1, position: 0.5 }]);
  assert.deepEqual(placesOf({ along: 'down', fit: 'stretched', shares: [0.5, 0.5] }), [{ left: 0, top: 0, width: 1, height: 0.5, position: 0.5 }, { left: 0, top: 0.5, width: 1, height: 0.5, position: 0.5 }]);
  // (Cropped, a picture loses as much on its one side as on its other: it is cut around its middle.)
  assert.deepEqual(placesOf({ along: 'across', fit: 'cropped', shares: [0.64, 0.36] }), [{ left: 0, top: 0, width: 0.64, height: 1, position: 0.5 }, { left: 0.64, top: 0, width: 0.36, height: 1, position: 0.5 }]);
});

// Where a picture starts on the stage, along the way the two are put: its place starts there, or the picture is further
// along in its place, by as much of what the place has more than the picture as `position` says.
const startOf = ({ start, length, position }, share) => start + (length - share) * position;
const down = ({ top, height, position }) => ({ start: top, length: height, position });
const across = ({ left, width, position }) => ({ start: left, length: width, position });

test('two whole pictures that do not take all of the stage have what is left of it dark in three parts of one size: before the first, between the two, and after the second', () => {
  // One of 0.4 of the stage over one of 0.3: 0.3 is left, which is 0.1 three times. The first is from 0.1 to 0.5, the second from 0.6 to 0.9.
  const [over, under] = placesOf({ along: 'down', fit: 'whole', shares: [0.4, 0.3] });
  assert.ok(near(startOf(down(over), 0.4), 0.1) && near(startOf(down(under), 0.3), 0.6));
  assert.deepEqual([over.left, over.width, under.left, under.width], [0, 1, 0, 1]);
  // Beside each other: two of a quarter each, and a sixth of the stage dark three times.
  const [left, right] = placesOf({ along: 'across', fit: 'whole', shares: [0.25, 0.25] });
  assert.ok(near(startOf(across(left), 0.25), 1 / 6) && near(startOf(across(right), 0.25), 1 / 6 + 0.25 + 1 / 6));
  assert.ok(near(1 - (startOf(across(right), 0.25) + 0.25), 1 / 6));
});

test('the places of two whole pictures are all of the stage, and meet in the middle of the dark between the two: a picture that moves in its place does not reach into the other', () => {
  for (const shares of [[0.4, 0.3], [0.5625, 0.375], [0.5, 0.5], [0.1, 0.2]]) {
    const [first, second] = placesOf({ along: 'across', fit: 'whole', shares });
    const said = JSON.stringify(shares);
    assert.ok(near(first.left, 0) && near(first.width, second.left) && near(second.left + second.width, 1), said);
    // The first picture ends before its place does, by half of the dark between the two; and the second starts as much after its place does.
    const between = startOf(across(second), shares[1]) - (startOf(across(first), shares[0]) + shares[0]);
    assert.ok(near(first.width - (startOf(across(first), shares[0]) + shares[0]), between / 2), said);
    assert.ok(near(startOf(across(second), shares[1]) - second.left, between / 2), said);
  }
});
