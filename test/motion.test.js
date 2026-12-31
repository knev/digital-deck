import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motion } from '../public/motion.js';

// Chance as it is told: the numbers given, one after the other.
const chance = (...numbers) => () => numbers.shift();
// A picture of the shape of a window of 1920 by 1080, with a zoom of 15 of a hundred, moving at 10 pixels a second across and 5 up and down.
const filling = { zoomPercent: 15, horizontalPixelsPerSecond: 10, verticalPixelsPerSecond: 5, window: { width: 1920, height: 1080 }, picture: { width: 3840, height: 2160 } };
// A photo in that window, 4 by 3: whole, it is as high as the window and 1440 wide, with the window dark at its sides.
const photo = { ...filling, picture: { width: 4000, height: 3000 } };
// An upright picture in that window: whole, it is as high as the window and 607.5 wide.
const upright = { ...filling, picture: { width: 1080, height: 1920 } };
const near = (a, b) => Math.abs(a - b) < 1e-6;
// How large a picture is shown, in pixels: `scale` times as large as it is whole.
function shown({ window, picture }, scale) {
  const whole = Math.min(window.width / picture.width, window.height / picture.height);
  return { width: picture.width * whole * scale, height: picture.height * whole * scale };
}

test('a picture with no speed, across or up and down, stands still and is shown whole', () => {
  assert.equal(motion({ ...filling, horizontalPixelsPerSecond: 0, verticalPixelsPerSecond: 0 }), null);
  assert.equal(motion({ ...photo, horizontalPixelsPerSecond: 0, verticalPixelsPerSecond: 0 }), null);
});

test('a picture of the shape of the window that moves is shown larger than whole by the zoom that is set', () => {
  assert.ok(near(motion(filling).scale, 1.15));
  assert.ok(near(motion({ ...filling, zoomPercent: 30 }).scale, 1.3));
  assert.ok(near(motion({ ...filling, zoomPercent: 2.5 }).scale, 1.025));
});

test('across it goes from one end of the room it has to the other, at the speed that is set for that; up and down likewise, at its own', () => {
  // 15 of a hundred larger than a window of 1920 by 1080: 288 across and 162 down are outside, half on each side.
  const { across, down } = motion(filling, chance(0.1, 0.1));
  assert.ok(near(across.from, -144) && near(across.to, 144) && near(down.from, -81) && near(down.to, 81));
  assert.ok(near(across.seconds, 288 / 10) && near(down.seconds, 162 / 5));
  // Twice the speed across is half the time across, and nothing to the time up and down.
  const faster = motion({ ...filling, horizontalPixelsPerSecond: 20 });
  assert.ok(near(faster.across.seconds, 288 / 20) && near(faster.down.seconds, 162 / 5));
});

test('at which end it starts, across and down, is chance', () => {
  const starts = (...numbers) => { const { across, down } = motion(filling, chance(...numbers)); return [across.from, across.to, down.from, down.to].map(Math.round); };
  assert.deepEqual(starts(0.9, 0.1), [144, -144, -81, 81]);
  assert.deepEqual(starts(0.1, 0.9), [-144, 144, 81, -81]);
});

test('a larger zoom is more room to move in', () => {
  const { across, down } = motion({ ...filling, zoomPercent: 30 }, chance(0.1, 0.1));
  assert.ok(near(across.from, -288) && near(down.from, -162));
});

test('a photo, which is less wide than a wide window, moves across all the same when it is given a speed for that: it is shown as wide as the window and more, by the zoom', () => {
  const { scale, across, down } = motion(photo, chance(0.1, 0.1));
  // 15 of a hundred wider than the window: 2208 wide, and so 1656 high.
  const { width, height } = shown(photo, scale);
  assert.ok(near(width, 2208) && near(height, 1656));
  assert.ok(near(across.from, -144) && near(across.to, 144) && near(across.seconds, 288 / 10));
  // Up and down it has what is outside the window of that height: 576.
  assert.ok(near(down.from, -288) && near(down.to, 288) && near(down.seconds, 576 / 5));
});

test('a picture is larger than the window only the ways it is to move: with a speed up and down only, a photo is as high as the window and more, and keeps the dark at its sides', () => {
  const { scale, across, down } = motion({ ...photo, horizontalPixelsPerSecond: 0 }, chance(0.1, 0.9));
  const { width, height } = shown(photo, scale);
  assert.ok(near(scale, 1.15) && near(height, 1242) && near(width, 1656));
  assert.equal(across, null);
  assert.ok(near(down.from, 81) && near(down.to, -81) && near(down.seconds, 162 / 5));
});

test('with a speed across only, a picture goes across only, and is in the middle up and down', () => {
  const sideways = motion({ ...filling, verticalPixelsPerSecond: 0 });
  assert.ok(near(Math.abs(sideways.across.from), 144));
  assert.equal(sideways.down, null);
  // An upright picture is as wide as the window and more for it: 2208 wide, and far higher than the window.
  const { scale, across, down } = motion({ ...upright, verticalPixelsPerSecond: 0 });
  const { width, height } = shown(upright, scale);
  assert.ok(near(width, 2208) && near(height, 2208 * 1920 / 1080));
  assert.ok(near(Math.abs(across.from), 144));
  assert.equal(down, null);
});

test('an upright picture with a speed up and down only is as high as the window and more, and goes up and down between the dark at its sides', () => {
  const { scale, across, down } = motion({ ...upright, horizontalPixelsPerSecond: 0 }, chance(0.1, 0.9));
  assert.ok(near(scale, 1.15));
  assert.equal(across, null);
  assert.ok(near(down.from, 81) && near(down.to, -81));
});

test('with no zoom a picture is as large as fills the window, and moves the way its shape takes it past the window', () => {
  // A photo of 4 by 3 that is as wide as the window is 1440 high: 360 are outside. Nothing is outside at its sides.
  const { scale, across, down } = motion({ ...photo, zoomPercent: 0 }, chance(0.1, 0.1));
  const { width, height } = shown(photo, scale);
  assert.ok(near(width, 1920) && near(height, 1440));
  assert.equal(across, null);
  assert.ok(near(down.from, -180) && near(down.to, 180));
});

test('a picture that has nowhere to move stands still and is shown whole: less than a pixel outside the window is nowhere', () => {
  // The shape of the window, and no larger: nothing of it is outside.
  assert.equal(motion({ ...filling, zoomPercent: 0 }), null);
  // Larger by a hundredth of a hundredth: a fifth of a pixel across, a tenth down.
  assert.equal(motion({ ...filling, zoomPercent: 0.01 }), null);
});

test('a picture that moves a way fills the window that way all the way: no edge of it comes into the window', () => {
  const sizes = [filling, photo, upright, { ...filling, picture: { width: 4000, height: 1000 } }, { ...photo, window: { width: 800, height: 1280 } }, { ...upright, zoomPercent: 60 }, { ...photo, verticalPixelsPerSecond: 0 }, { ...upright, horizontalPixelsPerSecond: 0 }];
  for (const each of sizes) {
    for (let times = 0; times < 50; times += 1) {
      const { scale, across, down } = motion(each);
      const { width, height } = shown(each, scale);
      for (const [way, size, of] of [[across, width, each.window.width], [down, height, each.window.height]]) {
        if (way === null) continue;
        assert.ok(size >= of, `${size} fills ${of}`);
        assert.ok(Math.abs(way.from) <= (size - of) / 2 + 1e-6 && near(way.to, -way.from));
      }
    }
  }
});

test('a picture that is given a speed a way goes that way, whatever its shape and that of the window', () => {
  for (const each of [filling, photo, upright, { ...filling, picture: { width: 4000, height: 1000 } }, { ...photo, window: { width: 800, height: 1280 } }]) {
    const { across, down } = motion(each);
    // The room is at least what the zoom is of the window: 15 of a hundred of its width, and of its height.
    assert.ok(Math.abs(across.from) * 2 >= 0.15 * each.window.width - 1e-6);
    assert.ok(Math.abs(down.from) * 2 >= 0.15 * each.window.height - 1e-6);
  }
});
