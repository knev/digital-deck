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

test('one picture has the whole of the stage; two that are side by side have each its share of it, one under the other or beside each other', () => {
  assert.deepEqual(placesOf(null), [{ left: 0, top: 0, width: 1, height: 1 }]);
  assert.deepEqual(placesOf({ along: 'down', shares: [0.5, 0.5] }), [{ left: 0, top: 0, width: 1, height: 0.5 }, { left: 0, top: 0.5, width: 1, height: 0.5 }]);
  assert.deepEqual(placesOf({ along: 'across', shares: [0.64, 0.36] }), [{ left: 0, top: 0, width: 0.64, height: 1 }, { left: 0.64, top: 0, width: 0.36, height: 1 }]);
});

test('two that do not take all of the stage have each half of what is left of it: each is in the middle of its part, with as much dark on its one side as on its other', () => {
  // One of 0.4 of the stage over one of 0.3: 0.3 is left, 0.15 for each. The parts are 0.55 and 0.45 of the stage.
  const [over, under] = placesOf({ along: 'down', shares: [0.4, 0.3] });
  assert.ok(near(over.top, 0) && near(over.height, 0.55) && near(under.top, 0.55) && near(under.height, 0.45));
  assert.deepEqual([over.left, over.width, under.left, under.width], [0, 1, 0, 1]);
  // (A picture is in the middle of its place: the dark is 0.075, the picture, 0.15 between the two, the picture, 0.075.)
  // Beside each other: two of a quarter each have half of the stage each.
  const [left, right] = placesOf({ along: 'across', shares: [0.25, 0.25] });
  assert.ok(near(left.left, 0) && near(left.width, 0.5) && near(right.left, 0.5) && near(right.width, 0.5));
  // The parts are all of the stage, whatever the pictures take of it.
  for (const shares of [[0.4, 0.3], [0.5625, 0.375], [0.5, 0.5], [0.1, 0.2]]) {
    const [first, second] = placesOf({ along: 'across', shares });
    assert.ok(near(first.left, 0) && near(first.width, second.left) && near(second.left + second.width, 1), JSON.stringify(shares));
  }
});
