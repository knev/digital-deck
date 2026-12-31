// The Ken Burns effect: a picture that is shown does not stand still. It is shown larger
// than it fits the window, so that some of it is outside, and is slowly moved across the
// window, as a film does with a still picture: from one end to the other, and then back,
// for as long as it shows. How much larger, and how fast across and how fast up and down,
// is set. It runs in the page, and is tested by itself.

// One way of the two a picture moves in: `outside` is what of the picture is outside the
// window that way, which is the room it has, and `mostOutside` what a picture that fills
// the window would have; `pixelsPerSecond` is the speed set for that way. It goes from
// one end of the room to the other, starting at the end that `startsLow` says: so far
// from the middle, in pixels, and so many seconds one way.
//
// Null when it does not move that way: there is no speed, or not room enough. A picture
// that is only just wider than the window, once it is larger, has a few pixels outside:
// to and fro across those would be shaking. Half the room of a picture that fills the
// window is room enough, when it is a pixel at the least.
function way(outside, mostOutside, pixelsPerSecond, startsLow) {
  if (pixelsPerSecond === 0 || outside < 1 || outside < mostOutside / 2) return null;
  const from = (startsLow ? -1 : 1) * outside / 2;
  return { from, to: -from, seconds: outside / pixelsPerSecond };
}

// How a picture moves while it shows: how much larger it is shown (`zoom`: 1.15 for 15 of
// a hundred), and how it moves `across` and `down`, each by itself. Null when it stands
// still: it is then shown whole, as large as fits the window.
//
// `zoomPercent` is how much larger than it fits the window the picture is shown, and
// `horizontalPixelsPerSecond` and `verticalPixelsPerSecond` the two speeds. `window` and
// `picture` are the sizes of the two: what is outside the window, once the picture is
// larger, depends on both. An upright picture in a wide window has nothing outside at its
// sides, which are dark: it does not move across. Neither does one that has only a little
// outside there. `random` gives the chance (a number from 0 up to 1): at which end it
// starts, across and down.
export function motion({ zoomPercent, horizontalPixelsPerSecond, verticalPixelsPerSecond, window: box, picture }, random = Math.random) {
  const zoom = 1 + zoomPercent / 100;
  const fit = Math.min(box.width / picture.width, box.height / picture.height);
  const across = way(Math.max(0, zoom * picture.width * fit - box.width), (zoom - 1) * box.width, horizontalPixelsPerSecond, random() < 0.5);
  const down = way(Math.max(0, zoom * picture.height * fit - box.height), (zoom - 1) * box.height, verticalPixelsPerSecond, random() < 0.5);
  return across === null && down === null ? null : { zoom, across, down };
}
