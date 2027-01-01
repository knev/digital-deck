import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apartPercent, fitOf } from '../public/fit.js';

// A screen of 2160 by 3840, which stands upright; and pictures: photos of 3 by 4 and of 2 by 3
// that stand upright, a photo of 4 by 3 that lies, and a picture of the shape of the screen.
const upright = { width: 2160, height: 3840 };
const photo = { width: 3024, height: 4032 };
const slim = { width: 2000, height: 3000 };
const lying = { width: 4032, height: 3024 };
const same = { width: 1080, height: 1920 };
// What is set of a deck: nothing, but for `set`.
const how = (set = {}) => ({ fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, ...set });
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('how far apart the shapes of a picture and of the stage are: how much of the stage the picture leaves dark when it is shown whole, of a hundred, both sides together', () => {
  // The photo is 2160 by 2880 whole: 960 of the 3840 are dark, 480 over it and 480 under it.
  assert.ok(near(apartPercent(upright, photo), 25));
  assert.ok(near(apartPercent(upright, slim), 15.625));
  // The photo that lies is 2160 by 1620: 2220 of the 3840 are dark.
  assert.ok(near(apartPercent(upright, lying), 57.8125));
  assert.equal(apartPercent(upright, same), 0);
});

test('that is also how much of the picture is cut away when it is made as large as the stage in its own shape; and it is the same whichever of the two is the wider', () => {
  // As high as the stage, the photo is 2880 wide, of which the stage shows 2160: 720 of 2880 are cut away.
  assert.ok(near(apartPercent(upright, photo), 100 * 720 / 2880));
  assert.ok(near(apartPercent({ width: 3840, height: 2160 }, lying), 25));
  assert.ok(near(apartPercent({ width: 3840, height: 2160 }, photo), 57.8125));
});

test('a picture is shown whole until the deck may fill the screen or crop, whatever maximums are written', () => {
  for (const picture of [photo, slim, lying, same]) {
    assert.equal(fitOf(how(), upright, picture), 'whole');
    assert.equal(fitOf(how({ fillScreenMaxPercent: 100, cropMaxPercent: 100 }), upright, picture), 'whole');
  }
});

test('a deck that may fill the screen stretches a picture to the stage: every picture where it has no maximum, and otherwise those that leave no more of the stage dark than the maximum says', () => {
  for (const picture of [photo, slim, lying, same]) assert.equal(fitOf(how({ fillScreen: true }), upright, picture), 'stretched');
  assert.equal(fitOf(how({ fillScreen: true, fillScreenMaxPercent: 16 }), upright, slim), 'stretched');
  assert.equal(fitOf(how({ fillScreen: true, fillScreenMaxPercent: 15 }), upright, slim), 'whole');
  // As much as the maximum is not more than it.
  assert.equal(fitOf(how({ fillScreen: true, fillScreenMaxPercent: 25 }), upright, photo), 'stretched');
  assert.equal(fitOf(how({ fillScreen: true, fillScreenMaxPercent: 24.9 }), upright, photo), 'whole');
  assert.equal(fitOf(how({ fillScreen: true, fillScreenMaxPercent: 57 }), upright, lying), 'whole');
  // A maximum of nothing: only what leaves nothing dark, which is as it is either way.
  assert.equal(fitOf(how({ fillScreen: true, fillScreenMaxPercent: 0 }), upright, slim), 'whole');
});

test('a deck that may crop makes a picture as large as the stage in its own shape: every picture where it has no maximum, and otherwise those of which no more is cut away than the maximum says', () => {
  for (const picture of [photo, slim, lying]) assert.equal(fitOf(how({ crop: true }), upright, picture), 'cropped');
  assert.equal(fitOf(how({ crop: true, cropMaxPercent: 25 }), upright, photo), 'cropped');
  assert.equal(fitOf(how({ crop: true, cropMaxPercent: 24.9 }), upright, photo), 'whole');
  assert.equal(fitOf(how({ crop: true, cropMaxPercent: 30 }), upright, lying), 'whole');
  assert.equal(fitOf(how({ crop: true, cropMaxPercent: 60 }), upright, lying), 'cropped');
});

test('a deck that may do both fills the screen where that is within its maximum, crops where only that is within its own, and shows the picture whole where neither is', () => {
  const both = how({ fillScreen: true, fillScreenMaxPercent: 16, crop: true, cropMaxPercent: 30 });
  assert.equal(fitOf(both, upright, slim), 'stretched');
  assert.equal(fitOf(both, upright, photo), 'cropped');
  assert.equal(fitOf(both, upright, lying), 'whole');
  // Filling the screen comes first: with no maximum to it, nothing is left to crop.
  for (const picture of [photo, slim, lying]) assert.equal(fitOf(how({ fillScreen: true, crop: true, cropMaxPercent: 30 }), upright, picture), 'stretched');
  // A maximum of what is not switched on counts for nothing.
  assert.equal(fitOf(how({ fillScreenMaxPercent: 50, crop: true, cropMaxPercent: 30 }), upright, slim), 'cropped');
});
