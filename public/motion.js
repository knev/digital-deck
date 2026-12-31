// The Ken Burns effect: a picture that is shown does not stand still. It is shown larger
// than the window, so that some of it is outside, and is slowly moved across the window,
// as a film does with a still picture: from one end to the other, and then back, for as
// long as it shows. How much larger, and how fast across and how fast up and down, is
// set. It runs in the page, and is tested by itself.

// One way of the two a picture moves in: `outside` is what of the picture is outside the
// window that way, which is the room it has; `pixelsPerSecond` the speed set for that
// way. It goes from one end of the room to the other, starting at the end that
// `startsLow` says: so far from the middle, in pixels, and so many seconds one way. Null
// when it does not move that way: there is no speed, or no room (less than a pixel is
// none).
function way(outside, pixelsPerSecond, startsLow) {
  if (pixelsPerSecond === 0 || outside < 1) return null;
  const from = (startsLow ? -1 : 1) * outside / 2;
  return { from, to: -from, seconds: outside / pixelsPerSecond };
}

// How a picture moves while it shows: how large it is shown (`scale`: so many times as
// large as it is when the window shows it whole), and how it moves `across` and `down`,
// each by itself. Null when it stands still: it is then shown whole.
//
// `horizontalPixelsPerSecond` and `verticalPixelsPerSecond` are the two speeds, and
// `zoomPercent` how much larger than the window the picture is, each way it has a speed
// for: with a speed across it is as wide as the window and that much more, whatever its
// height, so that a photo, which is less wide than a wide window when it is whole, has
// room to go across as well. A way it has no speed for does not make it larger: an
// upright picture that goes up and down only keeps the dark at its sides. `window` and
// `picture` are the sizes of the two. `random` gives the chance (a number from 0 up to
// 1): at which end it starts, across and down.
export function motion({ zoomPercent, horizontalPixelsPerSecond, verticalPixelsPerSecond, window: box, picture }, random = Math.random) {
  const zoom = 1 + zoomPercent / 100;
  // How many pixels of the window one of the picture is: when the picture is whole, and
  // when it is as wide, or as high, as the window.
  const wide = box.width / picture.width;
  const high = box.height / picture.height;
  const whole = Math.min(wide, high);
  const moving = Math.max(zoom * whole, horizontalPixelsPerSecond > 0 ? zoom * wide : 0, verticalPixelsPerSecond > 0 ? zoom * high : 0);
  const across = way(Math.max(0, picture.width * moving - box.width), horizontalPixelsPerSecond, random() < 0.5);
  const down = way(Math.max(0, picture.height * moving - box.height), verticalPixelsPerSecond, random() < 0.5);
  return across === null && down === null ? null : { scale: moving / whole, across, down };
}
