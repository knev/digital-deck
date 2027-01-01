// How a picture is put on the stage (the space the pictures of a deck are put in: see
// stage.js): whole, with the stage dark where the picture does not reach; stretched to
// the stage; or cropped to it. Which of the three depends on what the deck may do
// (Display, under Settings: Fill Screen and Crop, each with a maximum), and on how far
// apart the shapes of the picture and of the stage are. It runs in the page, for one
// picture, and on the server, which puts two side by side by the same measure (see
// src/pairing.js); and is tested by itself.

// How far apart the shapes of `picture` and of `stage` are (each a width and a height),
// of a hundred. It is how much of the stage the picture leaves dark when it is shown
// whole, both sides together: a photo of 3 by 4 on a screen of 2160 by 3840 is 2880
// high, and leaves 960 of the 3840 dark, which is 25. And it is as much of the picture
// as is cut away when the picture is made as large as the stage in its own shape: 2880
// wide then, of which 2160 are shown, which is 25 again.
// (So little apart that it is the same shape: what the sums leave of two that are.)
export const SAME_SHAPE = 1e-9;

export function apartPercent(stage, picture) {
  const shapes = (stage.width / stage.height) / (picture.width / picture.height);
  return 100 * (1 - Math.min(shapes, 1 / shapes));
}

// Whether so many of a hundred are within a maximum; null is no maximum. (As much as a
// maximum says is not more than it, also where the sum comes out a hair over.)
export const within = (percent, maximum) => maximum === null || percent <= maximum + 1e-9;

// How `picture` is put on `stage`, as is set for the deck (`how`):
// - 'stretched', where the deck may fill the screen (`fillScreen`): the picture is as it
//   is the way it reaches the edges of the stage, and is made wider, or higher, the other
//   way, until the dark is gone. Nothing of it is cut away.
// - 'cropped', where the deck may crop (`crop`): the picture is made larger in its own
//   shape until the dark is gone, and what of it is outside the stage then is cut away.
// - 'whole', otherwise.
// Each of the two is done only within its maximum (`fillScreenMaxPercent`,
// `cropMaxPercent`: of a hundred; null for none): a picture that leaves more of the
// stage dark is not stretched, and one that would lose more is not cropped. Filling the
// screen comes first: what may be stretched is stretched, and cropping is for the rest.
export function fitOf({ fillScreen, fillScreenMaxPercent, crop, cropMaxPercent }, stage, picture) {
  const apart = apartPercent(stage, picture);
  if (fillScreen && within(apart, fillScreenMaxPercent)) return 'stretched';
  if (crop && within(apart, cropMaxPercent)) return 'cropped';
  return 'whole';
}
