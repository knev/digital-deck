// What was on screen last: the playing of a deck says each picture that comes on screen
// (see playing.js), and the Settings page lists the latest few, to exclude or delete one
// that was just seen. It is remembered for as long as Digital Deck runs, and no longer.

// `keep` is how many pictures are listed, and `remember` how many are remembered. That
// is many more: a picture that has left the deck since (it was deleted, or excluded) is
// not listed and does not count as one of the few, so the few are found further back.
export function openShown({ keep = 6, remember = 500 } = {}) {
  // The files of the pictures, the one shown last first.
  let files = [];
  return {
    // The picture at `file` is on screen now.
    show(file) {
      files = [file, ...files.filter((each) => each !== file)].slice(0, remember);
    },
    // The picture at `file` is at `as` now: it is the one that was shown.
    rename(file, as) {
      files = files.map((each) => (each === file ? as : each));
    },
    // All that is remembered, the one shown last first.
    recent: () => [...files],
    // The few to list: the latest of the pictures shown that are still to be listed, the
    // latest first. `asListed` is asked about the files, a few at a time and no more of
    // them than it takes: for each it gives what is listed of it, or null when it is not
    // to be listed any more. Such a one is passed over; it is remembered all the same,
    // and is listed where it was when it is to be listed again (excluded, then included).
    async latest(asListed) {
      // (As they are now: a picture that comes on screen meanwhile is in the list the next time.)
      const now = [...files];
      const found = [];
      for (let from = 0; from < now.length && found.length < keep; from += keep) {
        found.push(...(await asListed(now.slice(from, from + keep))).filter((each) => each !== null));
      }
      return found.slice(0, keep);
    },
  };
}
