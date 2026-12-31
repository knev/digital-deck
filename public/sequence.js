// The order the pictures of a deck are shown in: one round after the other, each round
// holding every picture once. It runs in the page, and is tested by itself.

// A short mark of a picture, made of what it is called: the same each time, and hardly
// ever that of another picture. It is what a round is remembered by where the names
// themselves would be much to keep: some thousands of pictures, at each picture shown.
export function markOf(called) {
  // (FNV-1a, in 32 bits.)
  let mark = 0x811c9dc5;
  for (let at = 0; at < called.length; at += 1) {
    mark ^= called.charCodeAt(at);
    mark = Math.imul(mark, 0x01000193);
  }
  return (mark >>> 0).toString(36);
}

// `pictures` are the pictures in the order of their folders and names; `shuffle` says
// whether each round has an order of chance instead. `after` is the picture that is
// showing now, which the sequence goes on from. It may have gone from the pictures (it
// was excluded, or deleted): `were` are the pictures as they were before, in which it had
// its place, so that what came after it comes now. `shown` are the pictures that were
// shown in the round that is on: shuffled, the round is gone on with, and they do not
// come again until the others have. `random` gives the chance: a number from 0 up to 1.
export function openSequence({ pictures, shuffle, after = null, were = [], shown = [], random = Math.random }) {
  // The pictures in an order of chance, each order as likely as any other.
  function mixed(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  const showing = pictures.includes(after);
  // The round that is on, and the place in it of the picture that shows: none before the
  // first.
  let round = pictures;
  let at = showing ? round.indexOf(after) : -1;
  // Shuffled, the round opens with what was shown in it, as far as those are pictures
  // still, the picture that is showing last: they have had their turn. The others come
  // after, in an order of chance.
  if (shuffle) {
    const are = new Set(pictures);
    const had = [...new Set(shown)].filter((each) => each !== after && are.has(each));
    if (showing) had.push(after);
    const turnHad = new Set(had);
    round = [...had, ...mixed(pictures.filter((each) => !turnHad.has(each)))];
    at = had.length - 1;
  }
  // In their own order, a picture that has gone is followed by the one that came after
  // it: the sequence goes on from the nearest before it that is still there (from before
  // the first, when there is none).
  if (!showing && !shuffle) {
    let before = were.indexOf(after) - 1;
    while (before >= 0 && !pictures.includes(were[before])) before -= 1;
    if (before >= 0) at = pictures.indexOf(were[before]);
  }

  // How far the round has come: the place of the last picture in it that was shown.
  // (Going back to a picture does not make the ones after it not shown.)
  let reached = at;

  // The round after the one that has ended. Shuffled, it does not open with the picture
  // that ended the last one, which would then be shown twice running: that picture
  // changes places with the one that would end the new round.
  function nextRound() {
    if (!shuffle) return round;
    const next = mixed(pictures);
    const last = next.length - 1;
    if (last > 0 && next[0] === round[last]) [next[0], next[last]] = [next[last], next[0]];
    return next;
  }

  return {
    // The picture that comes now; null when there are none.
    next() {
      if (pictures.length === 0) return null;
      at += 1;
      if (at === round.length) {
        round = nextRound();
        at = 0;
        reached = 0;
      }
      reached = Math.max(reached, at);
      return round[at];
    },
    // The picture before the one that shows; before the first of a round comes its last.
    previous() {
      if (pictures.length === 0) return null;
      at = at > 0 ? at - 1 : round.length - 1;
      return round[at];
    },
    // The pictures that were shown in the round that is on, the one shown last at the
    // end: what another sequence, of pictures that have changed or in a page that was
    // loaded anew, is given to go on with the round.
    shown: () => round.slice(0, reached + 1),
  };
}
