// What is changed of a deck is counted. The pages that show the deck ask for the count
// every few seconds, which costs nothing to answer, and ask what there is to show when it
// is not the count they knew. So a picture that is excluded or deleted under Settings
// goes from the screens within seconds, and a setting that is changed reaches them as
// fast: the folders, which take time to look through, are looked through only then.

// `start` is what the count starts at: the time, so that it is not a count that a page
// knew before Digital Deck was started anew.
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
