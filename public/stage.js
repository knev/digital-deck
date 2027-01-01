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
// all of the stage); and where the picture is in its place, along the way two are put
// (`position`: 0.5 is in the middle of it). One picture has the whole of the stage. Two
// that are side by side (`pair`, as the server says it: see src/pairing.js) have each
// its share of the stage's length, one under the other (`along`: 'down') or beside each
// other ('across').
//
// Two whole pictures that do not take all of the stage have what is left of it dark in
// three parts of one size: before the first, between the two, and after the second. The
// two places are all of the stage, and meet in the middle of the dark between the two:
// so a picture that moves in its place (the Ken Burns effect) does not reach into the
// other. A picture is then not in the middle of its place: it has twice as much dark at
// the end of the stage as towards the other picture, and is two thirds along what its
// place has more than it, or one third.
export function placesOf(pair) {
  if (pair === null) return [{ left: 0, top: 0, width: 1, height: 1, position: 0.5 }];
  const [first, second] = pair.shares;
  const left = 1 - first - second;
  const parts = [first + left / 2, second + left / 2];
  const starts = [0, parts[0]];
  const positions = pair.fit === 'whole' ? [2 / 3, 1 / 3] : [0.5, 0.5];
  return parts.map((part, place) => (pair.along === 'down'
    ? { left: 0, top: starts[place], width: 1, height: part, position: positions[place] }
    : { left: starts[place], top: 0, width: part, height: 1, position: positions[place] }));
}
