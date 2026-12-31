import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motion } from '../public/motion.js';

// Chance as it is told: the numbers given, one after the other.
const chance = (...numbers) => () => numbers.shift();
// A picture that fills a window of 1920 by 1080, shown 15 of a hundred larger, moving at 10 pixels a second across and 5 up and down.
const filling = { zoomPercent: 15, horizontalPixelsPerSecond: 10, verticalPixelsPerSecond: 5, window: { width: 1920, height: 1080 }, picture: { width: 3840, height: 2160 } };
// An upright picture in that window: as high as the window, 607.5 wide, with the window dark at its sides.
const upright = { ...filling, picture: { width: 1080, height: 1920 } };
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('a picture with no speed, across or up and down, stands still and is shown whole', () => {
  assert.equal(motion({ ...filling, horizontalPixelsPerSecond: 0, verticalPixelsPerSecond: 0 }), null);
});

test('a picture that moves is shown larger than it fits the window, by as much as is set', () => {
  assert.equal(motion(filling).zoom, 1.15);
  assert.equal(motion({ ...filling, zoomPercent: 30 }).zoom, 1.3);
  assert.equal(motion({ ...filling, zoomPercent: 2.5 }).zoom, 1.025);
});

test('across it goes from one end of the room it has to the other, at the speed that is set for that; up and down likewise, at its own', () => {
  // 15 of a hundred larger than a window of 1920 by 1080: 288 across and 162 down are outside, half on each side.
  const { across, down } = motion(filling, chance(0.1, 0.1));
  assert.deepEqual([across.from, across.to, down.from, down.to], [-144, 144, -81, 81]);
  assert.ok(near(across.seconds, 288 / 10) && near(down.seconds, 162 / 5));
  // Twice the speed across is half the time across, and nothing to the time up and down.
  const faster = motion({ ...filling, horizontalPixelsPerSecond: 20 });
  assert.ok(near(faster.across.seconds, 288 / 20) && near(faster.down.seconds, 162 / 5));
});

test('at which end it starts, across and down, is chance', () => {
  const starts = (...numbers) => { const { across, down } = motion(filling, chance(...numbers)); return [across.from, across.to, down.from, down.to]; };
  assert.deepEqual(starts(0.9, 0.1), [144, -144, -81, 81]);
  assert.deepEqual(starts(0.1, 0.9), [-144, 144, 81, -81]);
});

test('with a speed one way only, it moves that way only, and stays in the middle the other way', () => {
  const sideways = motion({ ...filling, verticalPixelsPerSecond: 0 });
  assert.deepEqual([Math.abs(sideways.across.from), sideways.down], [144, null]);
  const upAndDown = motion({ ...filling, horizontalPixelsPerSecond: 0 });
  assert.deepEqual([upAndDown.across, Math.abs(upAndDown.down.from)], [null, 81]);
});

test('a larger zoom is more room to move in', () => {
  const { across, down } = motion({ ...filling, zoomPercent: 30 }, chance(0.1, 0.1));
  assert.deepEqual([across.from, across.to, down.from, down.to], [-288, 288, -162, 162]);
});

test('a picture moves only where some of it is outside the window: an upright one in a wide window goes up or down, not across the dark at its sides', () => {
  // Larger by 15 of a hundred it is 698.625 wide, which the window still holds, and 1242 high: 162 are outside.
  const { zoom, across, down } = motion(upright, chance(0.1, 0.9));
  assert.deepEqual([zoom, across, down.from, down.to], [1.15, null, 81, -81]);
  assert.ok(near(down.seconds, 162 / 5));
});

test('a picture that has nowhere to move, or no speed for where it could, stands still and is shown whole', () => {
  // No larger than the window: nothing of it is outside.
  assert.equal(motion({ ...filling, zoomPercent: 0 }), null);
  // An upright picture could go up and down, and is given a speed across only.
  assert.equal(motion({ ...upright, verticalPixelsPerSecond: 0 }), null);
});

test('no edge of the picture comes into the window where the picture fills it', () => {
  for (const sizes of [filling, upright, { ...filling, picture: { width: 4000, height: 1000 } }, { ...filling, window: { width: 800, height: 1280 } }, { ...filling, zoomPercent: 60 }]) {
    for (let times = 0; times < 50; times += 1) {
      const { zoom, across, down } = motion(sizes);
      const fit = Math.min(sizes.window.width / sizes.picture.width, sizes.window.height / sizes.picture.height);
      const room = [Math.max(0, zoom * sizes.picture.width * fit - sizes.window.width), Math.max(0, zoom * sizes.picture.height * fit - sizes.window.height)];
      for (const [way, outside] of [[across, room[0]], [down, room[1]]]) {
        if (way === null) continue;
        assert.ok(Math.abs(way.from) <= outside / 2 + 1e-9 && near(way.to, -way.from));
      }
    }
  }
});

test('a way in which only a little of the picture is outside the window is not gone: it would be to and fro in no time, which is shaking', () => {
  // A picture of 3 by 2 in a wide window is as high as it and 1620 wide; larger by 20 of a hundred it is 1944 wide: 24 are outside, of the 384 that a picture as wide as the window would have.
  const { across, down } = motion({ ...filling, zoomPercent: 20, picture: { width: 3000, height: 2000 } });
  assert.equal(across, null);
  assert.ok(near(Math.abs(down.from), 0.2 * 1080 / 2));
});

test('half of what a picture that fills the window would have outside is enough to go that way', () => {
  // A window of 1000 by 1000, 20 of a hundred larger: a picture that fills it has 200 outside each way, so 100 is enough.
  const window = { width: 1000, height: 1000 };
  const at = (width) => motion({ ...filling, zoomPercent: 20, window, picture: { width, height: 1000 } }).across;
  // 917 wide is 1100.4 when larger: 100.4 outside. 916 wide is 1099.2: 99.2 outside.
  assert.ok(near(Math.abs(at(917).from), 50.2));
  assert.equal(at(916), null);
});

// A window of 1920 by 1080 and pictures of the shapes photos have: lying and upright, of 4 by 3 and of 3 by 2, square, and very wide.
const shapes = [[4000, 3000], [3000, 4000], [3000, 2000], [2000, 3000], [3840, 2160], [2000, 2000], [6000, 1500]];

test('the zoom is of the picture: no more of a picture is outside the window than the zoom says, whatever its shape and its speeds', () => {
  for (const [width, height] of shapes) {
    for (const speeds of [[6, 6], [200, 0], [0, 200]]) {
      const sizes = { ...filling, zoomPercent: 10, horizontalPixelsPerSecond: speeds[0], verticalPixelsPerSecond: speeds[1], picture: { width, height } };
      const how = motion(sizes);
      if (how === null) continue;
      // With a zoom of 10 the picture is a tenth larger than whole, and no more: 10 parts in 110 of it are outside at most.
      assert.equal(how.zoom, 1.1, `${width}x${height} at ${speeds}`);
      const whole = Math.min(1920 / width, 1080 / height);
      assert.ok(1920 / (width * whole * how.zoom) >= 1 / 1.1 - 1e-9 && 1080 / (height * whole * how.zoom) >= 1 / 1.1 - 1e-9);
    }
  }
});

test('a photo, which is less wide than a wide window, does not go across, however fast it is told to: its heads stay in view', () => {
  for (const [width, height] of [[4000, 3000], [3000, 4000], [3000, 2000], [2000, 3000]]) {
    const how = motion({ ...filling, zoomPercent: 10, horizontalPixelsPerSecond: 200, verticalPixelsPerSecond: 6, picture: { width, height } });
    assert.equal(how.across, null, `${width}x${height}`);
    // Up and down it has a tenth of the height of the window.
    assert.ok(near(Math.abs(how.down.from), 54));
  }
});

test('less than a pixel outside the window is no room: the picture stands still and is shown whole', () => {
  // Larger by a hundredth of a hundredth: a fifth of a pixel across, a tenth down.
  assert.equal(motion({ ...filling, zoomPercent: 0.01 }), null);
});
