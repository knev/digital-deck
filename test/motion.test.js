import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motion } from '../public/motion.js';

// Chance as it is told: the numbers given, one after the other.
const chance = (...numbers) => () => numbers.shift();
// What a transform says: how far the picture is moved from the middle, across and down, in pixels, and how much larger it is shown.
const read = (transform) => /^translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)$/.exec(transform).slice(1).map(Number);
// A picture that fills a window of 1920 by 1080, moving at 10 pixels a second.
const filling = { pixelsPerSecond: 10, window: { width: 1920, height: 1080 }, picture: { width: 3840, height: 2160 } };
// An upright picture in that window: as high as the window, 607.5 wide, with the window dark at its sides.
const upright = { ...filling, picture: { width: 1080, height: 1920 } };

test('a picture with no speed stands still', () => {
  assert.equal(motion({ ...filling, pixelsPerSecond: 0 }), null);
});

test('a picture that moves is shown larger than it fits the window, by the same amount all the way: it is not drawn nearer or let go', () => {
  for (let times = 0; times < 50; times += 1) {
    const { from, to } = motion(filling);
    assert.deepEqual([read(from)[2], read(to)[2]], [1.15, 1.15]);
  }
});

test('it goes from one end of the room it has to the other: what of it is outside the window, across and down', () => {
  // 15 of a hundred larger than a window of 1920 by 1080: 288 across and 162 down are outside, half on each side.
  const { from, to } = motion(filling, chance(0.1, 0.1));
  assert.deepEqual([read(from), read(to)], [[-144, -81, 1.15], [144, 81, 1.15]]);
});

test('at which end it starts, across and down, is chance', () => {
  assert.deepEqual(read(motion(filling, chance(0.9, 0.1)).from).slice(0, 2), [144, -81]);
  assert.deepEqual(read(motion(filling, chance(0.1, 0.9)).from).slice(0, 2), [-144, 81]);
  assert.deepEqual(read(motion(filling, chance(0.9, 0.9)).from).slice(0, 2), [144, 81]);
});

test('one way takes as long as the picture needs for it at the speed that is set: every part of it moves at that speed', () => {
  const way = Math.hypot(288, 162);
  assert.ok(Math.abs(motion(filling).seconds - way / 10) < 1e-9);
  assert.ok(Math.abs(motion({ ...filling, pixelsPerSecond: 20 }).seconds - way / 20) < 1e-9);
  assert.ok(Math.abs(motion({ ...filling, pixelsPerSecond: 0.5 }).seconds - way / 0.5) < 1e-9);
});

test('a picture moves only where some of it is outside the window: an upright one in a wide window goes up or down, not across the dark at its sides', () => {
  // Larger by 15 of a hundred it is 698.625 wide, which the window still holds, and 1242 high: 162 are outside.
  const { from, to, seconds } = motion(upright, chance(0.1, 0.9));
  assert.deepEqual([read(from), read(to)], [[0, 81, 1.15], [0, -81, 1.15]]);
  assert.ok(Math.abs(seconds - 162 / 10) < 1e-9);
});

test('no edge of the picture comes into the window where the picture fills it', () => {
  for (const sizes of [filling, upright, { ...filling, picture: { width: 4000, height: 1000 } }, { ...filling, window: { width: 800, height: 1280 } }]) {
    for (let times = 0; times < 50; times += 1) {
      const { from, to } = motion(sizes);
      const fit = Math.min(sizes.window.width / sizes.picture.width, sizes.window.height / sizes.picture.height);
      for (const [x, y, zoom] of [read(from), read(to)]) {
        // What is outside on each side, once the picture is moved, is not less than nothing.
        assert.ok(Math.abs(x) <= Math.max(0, zoom * sizes.picture.width * fit - sizes.window.width) / 2 + 0.01, `${x} across`);
        assert.ok(Math.abs(y) <= Math.max(0, zoom * sizes.picture.height * fit - sizes.window.height) / 2 + 0.01, `${y} down`);
      }
    }
  }
});
