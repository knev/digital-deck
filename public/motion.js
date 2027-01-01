// The Ken Burns effect: a picture that is shown does not stand still. It is shown a
// little larger than it is shown standing still, and is slowly moved, as a film does with
// a still picture: from one end of its way to the other, and then back, for as long as
// it shows. How much larger, and how fast across and how fast up and down, is set, and
// so is whether it is on at all. It runs in the page, and is tested by itself.

// One way of the two a picture moves in: `far` is how far it goes that way, in pixels,
// and `pixelsPerSecond` the speed set for that way. It goes from one end to the other,
// half of the way on each side of the middle, starting at the end that `startsLow` says:
// so far from the middle, and so many seconds one way. Null when it does not move that
// way: there is no speed, or nowhere to go (less than a pixel is nowhere).
function way(far, pixelsPerSecond, startsLow) {
  if (pixelsPerSecond === 0 || far < 1) return null;
  const from = (startsLow ? -1 : 1) * far / 2;
  return { from, to: -from, seconds: far / pixelsPerSecond };
}

// How a picture moves while it shows: how much larger it is shown (`zoom`: 1.15 for 15 of
// a hundred), and how it moves `across` and `down`, each by itself. Null when it stands
// still: it is then shown as the deck puts a picture on the screen, and no larger.
//
// `on` says whether the effect is switched on: switched off, every picture stands still,
// whatever else is set. `fill` says how the picture is put on the screen (see fit.js):
// whole, as large as fits the window, or (`fill`) as large as the window, what does not
// fit being cut away, or the picture being stretched to the window's shape: the window
// shows as much of the picture as it has room for, either way. `zoomPercent` is how much larger than that the picture is: the zoom is
// of the picture, whatever its shape, so no more of what was in view is out of view than
// the zoom says. `horizontalPixelsPerSecond` and `verticalPixelsPerSecond`
// are the two speeds, and `window` and `picture` the sizes of the two.
//
// Each way, the picture goes as far as the zoom makes what the window shows of it larger
// that way: with a zoom of 4, by 4 of a hundred of that width across, and of that height
// up and down. Where it fills the window, that is exactly what the zoom puts outside: it
// is moved behind the window, and no edge of it comes into view. (So it is both ways
// with `fill`: what was cut away is not moved into view either.) Where it does not (a
// photo that is shown whole is less wide than a wide window), it is moved between the
// dark at its sides. `random` gives the
// chance (a number from 0 up to 1): at which end it starts, across and down.
export function motion({ on, fill, zoomPercent, horizontalPixelsPerSecond, verticalPixelsPerSecond, window: box, picture }, random = Math.random) {
  if (!on) return null;
  const zoom = 1 + zoomPercent / 100;
  const fit = (fill ? Math.max : Math.min)(box.width / picture.width, box.height / picture.height);
  // What the window shows of the picture, each way: all of it, or as much as the window takes.
  const wide = Math.min(picture.width * fit, box.width);
  const high = Math.min(picture.height * fit, box.height);
  const across = way((zoom - 1) * wide, horizontalPixelsPerSecond, random() < 0.5);
  const down = way((zoom - 1) * high, verticalPixelsPerSecond, random() < 0.5);
  return across === null && down === null ? null : { zoom, across, down };
}
