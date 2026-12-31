// What the screens showed last: the pages of the deck say which picture they show, and
// the Settings page lists the latest few, to exclude or delete one that was just seen.
// It is remembered for as long as Digital Deck runs, and no longer.

// `keep` is how many pictures are remembered.
export function openShown({ keep = 6 } = {}) {
  // The files of the pictures, the one shown last first.
  let files = [];
  return {
    keep,
    // A screen shows the picture at `file` now.
    show(file) {
      files = [file, ...files.filter((each) => each !== file)].slice(0, keep);
    },
    recent: () => [...files],
  };
}
