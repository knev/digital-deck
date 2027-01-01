// Two pictures side by side: a picture that leaves the screen dark where it does not
// reach is given a second one there, where the deck is set to (Display, under Settings:
// Side-by-side) and one fits. The screen is the space of the deck's target resolution:
// the deck is played once, for all its screens (see playing.js), so it is here, on the
// server, that a second picture is found, by the sizes of the pictures (see sizes.js).
//
// What a deck may do with one picture it may do with two, within the same maximums
// (see public/fit.js, which says the same of one picture, for the page).
import { SAME_SHAPE, apartPercent, fitOf, within } from '../public/fit.js';

// The stage that two pictures are put on, as is set for the deck (`how`: its settings,
// as they are): the space of its target resolution, where the deck is set to put two
// side by side. Null where it is not, or has no target resolution: its pictures are
// shown one by one.
export const stageForTwo = (how) => (how.sideBySide && how.targetResolution !== null ? how.targetResolution : null);

// Whether `picture` is shown by itself because it fills `stage` by itself: it has the
// shape of the stage, or the deck may stretch or crop it to the stage (`how`). A second
// picture is for one that leaves the stage dark.
export const fillsAlone = (how, stage, picture) => fitOf(how, stage, picture) !== 'whole' || apartPercent(stage, picture) < SAME_SHAPE;

// How `first` and `second` (each a width and a height) are put on `stage` together, as
// is set for the deck (`how`); null where they are no pair.
//
// The second is put where the first leaves the stage dark: under it (`along`: 'down')
// where the first is as wide as the stage, beside it ('across') where it is as high.
// Both are as wide, or as high, as the stage then, and each is as long the other way as
// its shape makes it. What is told of a pair is how each picture is put in its place
// (`fit`), and the `shares` of the stage's length that the two places are.
//
// - Together they are no longer than the stage: they fit, and what is left is dark. The
//   deck may stretch them to the stage ('stretched': both by as much), where it may fill
//   the screen and what is left is within that maximum; or crop them to it ('cropped':
//   both are made larger, and lose as much of their sides), where it may crop and what
//   is left is within that maximum. Otherwise they are 'whole': their shares are less
//   than the whole of the stage, and what is left is dark in three parts of one size,
//   before the first, between the two and after the second (see public/stage.js).
// - Together they are longer than the stage (`overflow`): they are a pair only where the
//   deck may crop and what is too much is within its maximum. Both lose as much of their
//   length then. A picture is never made smaller to make room for a second.
export function pairOf(how, stage, first, second) {
  // (The first has the shape of the stage: it leaves nothing dark.)
  if (apartPercent(stage, first) < SAME_SHAPE) return null;
  const along = first.width / first.height > stage.width / stage.height ? 'down' : 'across';
  // How long the stage is the way the two are put, and how long each picture is that way
  // when it is as wide (or as high) as the stage the other way.
  const room = along === 'down' ? stage.height : stage.width;
  const lengthOf = (picture) => (along === 'down' ? stage.width * picture.height / picture.width : stage.height * picture.width / picture.height);
  const lengths = [lengthOf(first), lengthOf(second)];
  const both = lengths[0] + lengths[1];
  const ofBoth = lengths.map((length) => length / both);
  if (both <= room + 1e-9) {
    const left = 100 * (room - both) / room;
    if (how.fillScreen && within(left, how.fillScreenMaxPercent)) return { along, fit: 'stretched', shares: ofBoth, overflow: false };
    if (how.crop && within(left, how.cropMaxPercent)) return { along, fit: 'cropped', shares: ofBoth, overflow: false };
    return { along, fit: 'whole', shares: lengths.map((length) => length / room), overflow: false };
  }
  const tooMuch = 100 * (both - room) / both;
  return how.crop && within(tooMuch, how.cropMaxPercent) ? { along, fit: 'cropped', shares: ofBoth, overflow: true } : null;
}

// The second picture for `first` (its size), of `files`, which are the pictures still to
// come, in the order they would: the first of them that fits beside it with nothing cut
// away for the two being too long; where none does, the first that fits with what the
// deck may crop. Told as its file and the pair the two are; null where there is none.
// `sizeOf` gives the size of a picture by its file: one whose size is not known (null),
// or not yet (undefined), is no second picture.
export function partnerOf(how, stage, first, files, sizeOf) {
  let cropped = null;
  for (const file of files) {
    const size = sizeOf(file);
    const pair = size ? pairOf(how, stage, first, size) : null;
    if (pair !== null && !pair.overflow) return { file, pair };
    if (pair !== null && cropped === null) cropped = { file, pair };
  }
  return cropped;
}
