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
