import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillsAlone, pairOf, partnerOf, stageForTwo } from '../src/pairing.js';

// A screen of 2160 by 3840, which stands upright; photos of 4 by 3 that lie, and of 3 by 4 that stand.
const upright = { width: 2160, height: 3840 };
const lying = { width: 4032, height: 3024 };
const standing = { width: 3024, height: 4032 };
// What is set of a deck: nothing, but for `set`.
const how = (set = {}) => ({ fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, ...set });
const near = (a, b) => Math.abs(a - b) < 1e-9;
// A pair as it is told, with its shares to four places.
const told = (pair) => (pair === null ? null : { ...pair, shares: pair.shares.map((share) => Math.round(share * 10000) / 10000) });

test('two pictures that lie, on a screen that stands: one over the other, each as wide as the screen. They fit, and leave some of the screen dark: they are whole, the dark over and under the two', () => {
  // Each is 2160 by 1620: 3240 of the 3840 together, and 600 left, which is 15.625 of a hundred.
  assert.deepEqual(told(pairOf(how(), upright, lying, lying)), { along: 'down', fit: 'whole', shares: [0.4219, 0.4219], overflow: false });
});

test('a pair that fits is stretched to the screen where the deck may fill the screen and what is left dark is within its maximum: both by as much', () => {
  assert.deepEqual(told(pairOf(how({ fillScreen: true, fillScreenMaxPercent: 16 }), upright, lying, lying)), { along: 'down', fit: 'stretched', shares: [0.5, 0.5], overflow: false });
  assert.deepEqual(told(pairOf(how({ fillScreen: true }), upright, lying, lying)), { along: 'down', fit: 'stretched', shares: [0.5, 0.5], overflow: false });
  assert.equal(pairOf(how({ fillScreen: true, fillScreenMaxPercent: 15 }), upright, lying, lying).fit, 'whole');
});

test('where it may not be stretched, a pair that fits is cropped to the screen where the deck may crop and what is left dark is within that maximum; filling the screen comes first', () => {
  assert.deepEqual(told(pairOf(how({ crop: true, cropMaxPercent: 16 }), upright, lying, lying)), { along: 'down', fit: 'cropped', shares: [0.5, 0.5], overflow: false });
  assert.equal(pairOf(how({ crop: true, cropMaxPercent: 15 }), upright, lying, lying).fit, 'whole');
  assert.equal(pairOf(how({ fillScreen: true, fillScreenMaxPercent: 15, crop: true, cropMaxPercent: 16 }), upright, lying, lying).fit, 'cropped');
  assert.equal(pairOf(how({ fillScreen: true, fillScreenMaxPercent: 16, crop: true, cropMaxPercent: 16 }), upright, lying, lying).fit, 'stretched');
});

test('two pictures that are too long together are a pair only where the deck may crop and what is too much is within its maximum: both lose as much of themselves, and neither is made smaller', () => {
  // One that stands (2160 by 2880) over one that lies (2160 by 1620): 4500, which is 660 too much, 14.67 of a hundred.
  assert.deepEqual(told(pairOf(how({ crop: true, cropMaxPercent: 15 }), upright, standing, lying)), { along: 'down', fit: 'cropped', shares: [0.64, 0.36], overflow: true });
  assert.deepEqual(told(pairOf(how({ crop: true }), upright, standing, lying)), { along: 'down', fit: 'cropped', shares: [0.64, 0.36], overflow: true });
  assert.equal(pairOf(how({ crop: true, cropMaxPercent: 14 }), upright, standing, lying), null);
  assert.equal(pairOf(how(), upright, standing, lying), null);
  // (Filling the screen is for what is dark: there is nothing dark to fill.)
  assert.equal(pairOf(how({ fillScreen: true }), upright, standing, lying), null);
  // Two that stand: 5760, a third too much.
  assert.equal(pairOf(how({ crop: true, cropMaxPercent: 33 }), upright, standing, standing), null);
  assert.deepEqual(told(pairOf(how({ crop: true, cropMaxPercent: 34 }), upright, standing, standing)), { along: 'down', fit: 'cropped', shares: [0.5, 0.5], overflow: true });
});

test('pictures of different shapes have each the share of the screen that its shape takes', () => {
  // One of 4 by 3 (1620 high) over one of 16 by 9 (1215 high): 2835 of the 3840.
  const wide = { width: 3840, height: 2160 };
  assert.deepEqual(told(pairOf(how(), upright, lying, wide)), { along: 'down', fit: 'whole', shares: [0.4219, 0.3164], overflow: false });
  const stretched = pairOf(how({ fillScreen: true }), upright, lying, wide);
  assert.ok(near(stretched.shares[0], 1620 / 2835) && near(stretched.shares[1], 1215 / 2835));
});

test('the second picture is put where the first leaves the screen dark: under it where it is as wide as the screen, beside it where it is as high', () => {
  const lyingScreen = { width: 3840, height: 2160 };
  assert.deepEqual(told(pairOf(how(), lyingScreen, standing, standing)), { along: 'across', fit: 'whole', shares: [0.4219, 0.4219], overflow: false });
  // A narrow picture on the screen that stands: it is as high as the screen, and the second is beside it.
  const narrow = { width: 1000, height: 4000 };
  assert.equal(pairOf(how(), upright, narrow, narrow).along, 'across');
  // A picture of the shape of the screen leaves nothing dark: there is no place for a second.
  assert.equal(pairOf(how({ fillScreen: true, crop: true }), upright, { width: 1080, height: 1920 }, lying), null);
});

test('a picture that fills the screen by itself, as the deck may stretch or crop it, is shown by itself: a second picture is for one that leaves the screen dark', () => {
  assert.equal(fillsAlone(how(), upright, standing), false);
  assert.equal(fillsAlone(how({ crop: true, cropMaxPercent: 24 }), upright, standing), false);
  assert.equal(fillsAlone(how({ crop: true, cropMaxPercent: 25 }), upright, standing), true);
  assert.equal(fillsAlone(how({ fillScreen: true, fillScreenMaxPercent: 30 }), upright, standing), true);
  assert.equal(fillsAlone(how({ fillScreen: true, fillScreenMaxPercent: 30, crop: true, cropMaxPercent: 30 }), upright, lying), false);
  // One of the shape of the screen fills it as it is.
  assert.equal(fillsAlone(how(), upright, { width: 1080, height: 1920 }), true);
});

// The sizes of some pictures, by their files.
const sizes = { s1: standing, s2: standing, l1: lying, l2: lying, raw: null };
const sizeOf = (file) => sizes[file];

test('the second picture is the first of those still to come that fits beside the first without anything cut away; where none does, the first that fits with what the deck may crop', () => {
  const cropping = how({ crop: true, cropMaxPercent: 30 });
  // For one that lies: another that lies fits as it is; one that stands wants both cropped.
  assert.deepEqual(told(partnerOf(cropping, upright, lying, ['s1', 'l1', 'l2'], sizeOf).pair), { along: 'down', fit: 'cropped', shares: [0.5, 0.5], overflow: false });
  assert.equal(partnerOf(cropping, upright, lying, ['s1', 'l1', 'l2'], sizeOf).file, 'l1');
  assert.equal(partnerOf(cropping, upright, lying, ['s1', 's2'], sizeOf).file, 's1');
  assert.equal(partnerOf(cropping, upright, lying, ['s1', 's2'], sizeOf).pair.overflow, true);
  // Where the deck may not crop, one that stands is no second picture for it.
  assert.equal(partnerOf(how(), upright, lying, ['s1', 's2'], sizeOf), null);
  assert.equal(partnerOf(how(), upright, lying, ['s1', 'l2'], sizeOf).file, 'l2');
  assert.equal(partnerOf(cropping, upright, lying, [], sizeOf), null);
});

test('a picture whose size is not known, or not yet, is no second picture', () => {
  assert.equal(partnerOf(how(), upright, lying, ['raw', 'not read yet', 'l1'], sizeOf).file, 'l1');
  assert.equal(partnerOf(how(), upright, lying, ['raw', 'not read yet'], sizeOf), null);
});

test('the stage that two pictures are put on is the space of the target resolution of a deck that is set to put two side by side; a deck that is not, or has no target resolution, has none', () => {
  assert.deepEqual(stageForTwo(how({ sideBySide: true, targetResolution: upright })), upright);
  assert.equal(stageForTwo(how({ sideBySide: false, targetResolution: upright })), null);
  assert.equal(stageForTwo(how({ sideBySide: true, targetResolution: null })), null);
});
