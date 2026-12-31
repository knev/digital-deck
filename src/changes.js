// What is changed of a deck is counted: a setting, a picture that is excluded, taken in
// again or deleted. What there is to play of the deck (see listing.js) is looked up anew
// when the count is not the one it was looked up at. So a picture that is excluded under
// Settings goes from the screens when they ask next, a second later at the most, and a
// setting that is changed reaches them as fast, while the folders, which take time to
// look through, are not looked through at every asking.

// `start` is what the count starts at: the time, where nothing else is said.
export function openChanges({ start = Date.now() } = {}) {
  let count = start;
  return {
    // Something of the deck was changed.
    mark() {
      count += 1;
    },
    count: () => count,
  };
}
