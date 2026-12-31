// The Ken Burns effect: a picture that is shown does not stand still. It is slowly drawn
// nearer or let go, and shifted a little meanwhile, as a film does with a still picture;
// then back the same way, and so on for as long as it shows. How fast is set, in pixels
// a second. It runs in the page, and is tested by itself.

// How much larger a picture is at its nearest than when it is whole, and how far it is
// shifted then, in parts of a hundred of the window. The shift is less than what the
// picture is larger by on each side, so that no edge of a picture that fills the window
// comes into the window.
const NEAR = 1.1;
const SHIFT = 3;

const WHOLE = 'scale(1) translate(0%, 0%)';

// How a picture moves while it shows: where it starts and where it turns back, as two
// transforms, and the seconds one way takes. Null when it stands still.
//
// `pixelsPerSecond` is the speed of the corner of the picture, which is what moves most.
// `window` and `picture` are the sizes of the two: the picture is shown as large as fits
// the window whole, so how far its corner goes depends on both. `random` gives the
// chance (a number from 0 up to 1): whether the picture comes nearer or goes away first,
// and to which side it is shifted.
export function motion({ pixelsPerSecond, window: box, picture }, random = Math.random) {
  if (pixelsPerSecond === 0) return null;
  const nearer = random() < 0.5;
  const sideways = random() < 0.5 ? -SHIFT : SHIFT;
  const upwards = random() < 0.5 ? -SHIFT : SHIFT;
  const near = `scale(${NEAR}) translate(${sideways}%, ${upwards}%)`;
  // How far the corner goes, one way: from the middle it is half the picture away, which
  // grows; and the whole picture is shifted, by a part of the window that grows with it.
  const fit = Math.min(box.width / picture.width, box.height / picture.height);
  const across = (NEAR - 1) * (picture.width * fit) / 2 + NEAR * (SHIFT / 100) * box.width;
  const down = (NEAR - 1) * (picture.height * fit) / 2 + NEAR * (SHIFT / 100) * box.height;
  const ends = nearer ? { from: WHOLE, to: near } : { from: near, to: WHOLE };
  return { ...ends, seconds: Math.hypot(across, down) / pixelsPerSecond };
}
