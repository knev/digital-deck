import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageOf } from '../public/stage.js';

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
