// The Ken Burns effect: a picture that is shown does not stand still. It is shown larger
// than it fits the window, so that some of it is outside, and is slowly moved across the
// window, as a film does with a still picture: from one end to the other, and then back,
// for as long as it shows. How fast is set, in pixels a second. It runs in the page, and
// is tested by itself.

// How much larger than it fits the window a picture is shown while it moves. It stays
// that size all the way: it is moved, not drawn nearer or let go.
const ZOOM = 1.15;

// A number as a style sheet has it: to the hundredth, and never "-0".
const tidy = (number) => Math.round(number * 100) / 100 || 0;

// How a picture moves while it shows: where it starts and where it turns back, as two
// transforms, and the seconds one way takes. Null when it stands still.
//
// `pixelsPerSecond` is the speed: every part of the picture moves at it. `window` and
// `picture` are the sizes of the two. The picture is as large as fits the window whole,
// and then larger by the zoom: what is outside the window then, across and down, is the
// room it has to move in. Where nothing is outside (the sides of an upright picture in a
// wide window, which are dark) it does not move. `random` gives the chance (a number
// from 0 up to 1): at which end it starts, across and down.
export function motion({ pixelsPerSecond, window: box, picture }, random = Math.random) {
  if (pixelsPerSecond === 0) return null;
  const fit = Math.min(box.width / picture.width, box.height / picture.height);
  const across = Math.max(0, ZOOM * picture.width * fit - box.width);
  const down = Math.max(0, ZOOM * picture.height * fit - box.height);
  // It starts with one end of that room in the window, and goes until the other is.
  const x = (random() < 0.5 ? -1 : 1) * across / 2;
  const y = (random() < 0.5 ? -1 : 1) * down / 2;
  const moved = (byX, byY) => `translate(${tidy(byX)}px, ${tidy(byY)}px) scale(${ZOOM})`;
  return { from: moved(x, y), to: moved(-x, -y), seconds: Math.hypot(across, down) / pixelsPerSecond };
}
