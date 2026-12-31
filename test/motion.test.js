import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motion } from '../public/motion.js';

// Chance as it is told: the numbers given, one after the other.
const chance = (...numbers) => () => numbers.shift();
// A picture of the shape of a window of 1920 by 1080, with a zoom of 15 of a hundred, moving at 10 pixels a second across and 5 up and down.
const filling = { on: true, fill: false, zoomPercent: 15, horizontalPixelsPerSecond: 10, verticalPixelsPerSecond: 5, window: { width: 1920, height: 1080 }, picture: { width: 3840, height: 2160 } };
// A photo in that window, 4 by 3: whole, it is as high as the window and 1440 wide, with the window dark at its sides.
const photo = { ...filling, picture: { width: 4000, height: 3000 } };
// An upright picture in that window: whole, it is as high as the window and 607.5 wide.
const upright = { ...filling, picture: { width: 1080, height: 1920 } };
const near = (a, b) => Math.abs(a - b) < 1e-6;
// How large the window shows a picture whole, in pixels.
function whole({ window, picture }) {
  const fit = Math.min(window.width / picture.width, window.height / picture.height);
  return { width: picture.width * fit, height: picture.height * fit };
}

test('a picture with no speed, across or up and down, stands still and is shown whole', () => {
  assert.equal(motion({ ...filling, horizontalPixelsPerSecond: 0, verticalPixelsPerSecond: 0 }), null);
  assert.equal(motion({ ...photo, horizontalPixelsPerSecond: 0, verticalPixelsPerSecond: 0 }), null);
});

test('with the effect switched off, a picture stands still and is shown whole, whatever its zoom and its speeds', () => {
  for (const sizes of [filling, photo, upright]) assert.equal(motion({ ...sizes, on: false }), null);
});

test('a picture that moves is shown larger than whole, by as much as is set, whatever its shape and its speeds', () => {
  assert.equal(motion(filling).zoom, 1.15);
  assert.equal(motion({ ...filling, zoomPercent: 30 }).zoom, 1.3);
  assert.equal(motion({ ...filling, zoomPercent: 2.5 }).zoom, 1.025);
  for (const sizes of [photo, upright, { ...photo, verticalPixelsPerSecond: 0 }, { ...upright, horizontalPixelsPerSecond: 0 }]) assert.equal(motion(sizes).zoom, 1.15);
});

test('each way a picture goes as far as the zoom makes it larger that way, at the speed that is set for that way', () => {
  // 15 of a hundred larger than a window of 1920 by 1080 that it fills: 288 wider and 162 higher, half on each side.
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

test('with a speed one way only, it moves that way only, and stays in the middle the other way', () => {
  const sideways = motion({ ...filling, verticalPixelsPerSecond: 0 });
  assert.ok(near(Math.abs(sideways.across.from), 144));
  assert.equal(sideways.down, null);
  const upAndDown = motion({ ...filling, horizontalPixelsPerSecond: 0 });
  assert.equal(upAndDown.across, null);
  assert.ok(near(Math.abs(upAndDown.down.from), 81));
});

test('a larger zoom is further to go', () => {
  const { across, down } = motion({ ...filling, zoomPercent: 30 }, chance(0.1, 0.1));
  assert.ok(near(across.from, -288) && near(down.from, -162));
});

test('a photo, which is less wide than a wide window, goes across all the same: between the dark at its sides, as far as the zoom makes it wider', () => {
  // With a zoom of 4, as high as the window and 4 of a hundred more: 1497.6 wide, where it is 1440 whole.
  const { zoom, across, down } = motion({ ...photo, zoomPercent: 4, horizontalPixelsPerSecond: 6, verticalPixelsPerSecond: 6 }, chance(0.1, 0.1));
  assert.equal(zoom, 1.04);
  assert.ok(near(across.from, -28.8) && near(across.to, 28.8) && near(across.seconds, 57.6 / 6));
  assert.ok(near(down.from, -21.6) && near(down.to, 21.6) && near(down.seconds, 43.2 / 6));
  // All of its width is in view all the way: at its ends it is still inside the window.
  assert.ok(1497.6 / 2 + 28.8 <= 1920 / 2);
});

test('an upright picture in a wide window goes across as well, as far as the zoom makes it wider', () => {
  // Whole, it is 607.5 wide: 15 of a hundred of that is 91.125.
  const { across, down } = motion(upright, chance(0.1, 0.9));
  assert.ok(near(across.from, -45.5625) && near(across.to, 45.5625) && near(across.seconds, 91.125 / 10));
  assert.ok(near(down.from, 81) && near(down.to, -81));
});

test('a way in which a picture is only just larger than the window is gone as far as any other: there is no to and fro across a few pixels', () => {
  // A picture of 3 by 2 is 1620 wide whole; larger by 20 of a hundred it is 1944 wide, 24 more than the window. It goes 324 all the same.
  const { across } = motion({ ...filling, zoomPercent: 20, picture: { width: 3000, height: 2000 } }, chance(0.1, 0.1));
  assert.ok(near(across.from, -162) && near(across.to, 162));
});

test('a picture that has nowhere to go stands still and is shown whole: with no zoom, or one that makes it larger by less than a pixel', () => {
  assert.equal(motion({ ...filling, zoomPercent: 0 }), null);
  assert.equal(motion({ ...photo, zoomPercent: 0 }), null);
  // Larger by a hundredth of a hundredth: a fifth of a pixel across, a tenth down.
  assert.equal(motion({ ...filling, zoomPercent: 0.01 }), null);
});

// Pictures of the shapes photos have, lying and upright, square, and very wide; and windows wide and upright.
const shapes = [[4000, 3000], [3000, 4000], [3000, 2000], [2000, 3000], [3840, 2160], [2000, 2000], [6000, 1500]];
const windows = [{ width: 1920, height: 1080 }, { width: 1280, height: 800 }, { width: 800, height: 1280 }];

test('where a picture fills the window, no edge of it comes into the window', () => {
  for (const window of windows) {
    for (const [width, height] of shapes) {
      const sizes = { ...filling, window, picture: { width, height } };
      const { zoom, across, down } = motion(sizes);
      const shown = whole(sizes);
      for (const [way, size, of] of [[across, shown.width, window.width], [down, shown.height, window.height]]) {
        // (It fills the window that way when it is as wide, or as high, as the window whole.)
        if (!near(size, of)) continue;
        assert.ok(Math.abs(way.from) <= (zoom * size - of) / 2 + 1e-6 && near(way.to, -way.from));
      }
    }
  }
});

test('the zoom is of the picture: no more of a picture is out of view than the zoom says, wherever it is on its way', () => {
  for (const window of windows) {
    for (const [width, height] of shapes) {
      for (const speeds of [[6, 6], [200, 0], [0, 200]]) {
        const sizes = { ...filling, zoomPercent: 10, horizontalPixelsPerSecond: speeds[0], verticalPixelsPerSecond: speeds[1], window, picture: { width, height } };
        const { zoom, across, down } = motion(sizes);
        const shown = whole(sizes);
        for (const [way, size, of] of [[across, shown.width, window.width], [down, shown.height, window.height]]) {
          // At the end of its way, what is beyond the edge of the window on the side it went to; with a zoom of 10, never more than 10 parts in 110 of it.
          const out = Math.max(0, (zoom * size - of) / 2 + (way === null ? 0 : Math.abs(way.from)));
          assert.ok(out / (zoom * size) <= 0.1 / 1.1 + 1e-9, `${width}x${height} in ${window.width}x${window.height} at ${speeds}`);
        }
      }
    }
  }
});

// A deck that fills the screen: a picture is as large as fills the window, and what of it
// does not fit is cut away. What the window shows of it is then as large as the window.
const filled = (sizes) => ({ ...sizes, fill: true });

test('a picture that fills the window is larger by the zoom as any other, and goes each way as far as the zoom makes what the window shows of it larger', () => {
  // A photo, 4 by 3, fills a window of 1920 by 1080 at 1920 by 1440: the window shows all of its width, and 1080 of its height.
  // With a zoom of 4 that is 76.8 wider and 43.2 higher (not 57.6, which is 4 of a hundred of all its height).
  const { zoom, across, down } = motion(filled({ ...photo, zoomPercent: 4, horizontalPixelsPerSecond: 6, verticalPixelsPerSecond: 6 }), chance(0.1, 0.1));
  assert.equal(zoom, 1.04);
  assert.ok(near(across.from, -38.4) && near(across.to, 38.4) && near(across.seconds, 76.8 / 6));
  assert.ok(near(down.from, -21.6) && near(down.to, 21.6) && near(down.seconds, 43.2 / 6));
});

test('a picture that fills the window goes as one of the shape of the window does, whatever its own shape: it is moved behind the window, and nothing but the picture comes into view', () => {
  for (const window of windows) {
    for (const [width, height] of shapes) {
      const { zoom, across, down } = motion(filled({ ...filling, window, picture: { width, height } }), chance(0.1, 0.1));
      const said = `${width}x${height} in ${window.width}x${window.height}`;
      assert.equal(zoom, 1.15, said);
      // Each way it goes all that the zoom puts outside the window, and no further.
      assert.ok(near(across.from, -0.15 * window.width / 2) && near(across.to, 0.15 * window.width / 2), said);
      assert.ok(near(down.from, -0.15 * window.height / 2) && near(down.to, 0.15 * window.height / 2), said);
    }
  }
});
