// What was on screen last: the playing of a deck says each picture that comes on screen
// (see playing.js), and the Settings page lists the latest few, to exclude or delete one
// that was just seen. It is remembered for as long as Digital Deck runs, and no longer.

// `keep` is how many pictures are remembered.
export function openShown({ keep = 6 } = {}) {
  // The files of the pictures, the one shown last first.
  let files = [];
  return {
    keep,
    // The picture at `file` is on screen now.
    show(file) {
      files = [file, ...files.filter((each) => each !== file)].slice(0, keep);
    },
    recent: () => [...files],
  };
}
