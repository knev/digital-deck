import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motion } from '../public/motion.js';

// Chance as it is told: the numbers given, one after the other.
const chance = (...numbers) => () => numbers.shift();
// What a transform says: how much larger the picture is, and how far it is shifted, in parts of a hundred of the window.
const read = (transform) => /^scale\(([\d.]+)\) translate\((-?[\d.]+)%, (-?[\d.]+)%\)$/.exec(transform).slice(1).map(Number);
const WHOLE = 'scale(1) translate(0%, 0%)';
// A picture that fills a window of 1920 by 1080, moving at 10 pixels a second.
const filling = { pixelsPerSecond: 10, window: { width: 1920, height: 1080 }, picture: { width: 3840, height: 2160 } };

test('a picture with no speed stands still', () => {
  assert.equal(motion({ ...filling, pixelsPerSecond: 0 }), null);
});

test('a picture comes nearer while it is shown, or goes away: at one end it is whole, at the other a little larger and shifted', () => {
  const nearer = motion(filling, chance(0.1, 0.1, 0.1));
  assert.equal(nearer.from, WHOLE);
  assert.deepEqual(read(nearer.to), [1.1, -3, -3]);
  const away = motion(filling, chance(0.9, 0.9, 0.9));
  assert.equal(away.to, WHOLE);
  assert.deepEqual(read(away.from), [1.1, 3, 3]);
});

test('to which side it shifts, and whether up or down, is chance too', () => {
  assert.deepEqual(read(motion(filling, chance(0.1, 0.9, 0.1)).to), [1.1, 3, -3]);
  assert.deepEqual(read(motion(filling, chance(0.1, 0.1, 0.9)).to), [1.1, -3, 3]);
});

test('however chance has it, no edge of a picture that fills the window comes into the window', () => {
  for (let times = 0; times < 200; times += 1) {
    const { from, to } = motion(filling);
    assert.equal([from, to].filter((end) => end === WHOLE).length, 1);
    const [scale, sideways, upwards] = read(from === WHOLE ? to : from);
    assert.ok(scale > 1);
    for (const shift of [sideways, upwards]) assert.ok(Math.abs(shift) / 100 * scale <= (scale - 1) / 2, `${scale} ${shift}`);
  }
});

test('one way takes as long as the corner of the picture, which moves most, needs at the speed that is set', () => {
  // The corner goes 0.1 of half the picture's size and 1.1 times 3 of a hundred of the window's, each way: 159.36 across and 89.64 down, 182.84 in all.
  const travel = Math.hypot(0.1 * 960 + 1.1 * 0.03 * 1920, 0.1 * 540 + 1.1 * 0.03 * 1080);
  assert.ok(Math.abs(travel - 182.84) < 0.01);
  assert.ok(Math.abs(motion(filling).seconds - travel / 10) < 1e-9);
  // Twice as fast, half as long.
  assert.ok(Math.abs(motion({ ...filling, pixelsPerSecond: 20 }).seconds - travel / 20) < 1e-9);
});

test('a picture that does not fill the window is as large as fits it whole: its corner is nearer the middle, and goes a shorter way', () => {
  // An upright picture in a wide window is as high as the window, and 607.5 wide.
  const upright = motion({ ...filling, picture: { width: 1080, height: 1920 } });
  const travel = Math.hypot(0.1 * 303.75 + 1.1 * 0.03 * 1920, 0.1 * 540 + 1.1 * 0.03 * 1080);
  assert.ok(Math.abs(upright.seconds - travel / 10) < 1e-9);
  assert.ok(upright.seconds < motion(filling).seconds);
});
