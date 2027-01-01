// The stage: the space that the pictures of a deck are put in, on the page of the deck.
// It is the window of the browser, until the deck has a target resolution (Display, under
// Settings): so many pixels wide and high. Then it has that many pixels, whatever the
// window, and is shown as large as fits the window whole: as it is on a screen of that
// resolution, smaller in a smaller window, larger in a larger one, with the window dark
// where its shape is another. So a deck looks the same on every screen: what is cut
// away of a picture, how far it moves. It runs in the page, and is tested by itself.

// `target` is the target resolution of the deck ({ width, height }); null where it has
// none. `window` is the size of the window. Gives the size of the stage, in pixels of its
// own, and how much larger or smaller than that it is shown (`scale`: 0.5 for half).
export function stageOf(target, window) {
  if (target === null) return { width: window.width, height: window.height, scale: 1 };
  return { width: target.width, height: target.height, scale: Math.min(window.width / target.width, window.height / target.height) };
}

// The places of the pictures on the stage, each as the parts of the stage that it is: how
// far from the left and from the top it starts, and how wide and how high it is (1 is
// all of the stage). One picture has the whole of the stage. Two that are side by side
// (`pair`, as the server says it: see src/pairing.js) have each its share of the stage's
// length, one under the other (`along`: 'down') or beside each other ('across'). Where
// the two do not take all of it, each has half of what is left as well: a picture is in
// the middle of its place, so it has as much dark on its one side as on its other, and
// the dark is not all at the two ends of the stage.
export function placesOf(pair) {
  if (pair === null) return [{ left: 0, top: 0, width: 1, height: 1 }];
  const [first, second] = pair.shares;
  const left = 1 - first - second;
  const parts = [first + left / 2, second + left / 2];
  const starts = [0, parts[0]];
  return parts.map((part, place) => (pair.along === 'down'
    ? { left: 0, top: starts[place], width: 1, height: part }
    : { left: starts[place], top: 0, width: part, height: 1 }));
}
