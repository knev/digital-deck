// The order the pictures of a deck are shown in: one round after the other, each round
// holding every picture once. It runs in the page, and is tested by itself.

// `pictures` are the pictures in the order of their folders and names; `shuffle` says
// whether each round has an order of chance instead. `after` is the picture that is
// showing now, which the sequence goes on from. It may have gone from the pictures (it
// was excluded, or deleted): `were` are the pictures as they were before, in which it had
// its place, so that what came after it comes now. `random` gives the chance: a number
// from 0 up to 1.
export function openSequence({ pictures, shuffle, after = null, were = [], random = Math.random }) {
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
  // first. Shuffled, the picture that is showing has had its turn: it opens the round.
  let round = pictures;
  if (shuffle) round = showing ? [after, ...mixed(pictures.filter((each) => each !== after))] : mixed(pictures);
  let at = showing ? round.indexOf(after) : -1;
  // In their own order, a picture that has gone is followed by the one that came after
  // it: the sequence goes on from the nearest before it that is still there (from before
  // the first, when there is none).
  if (!showing && !shuffle) {
    let before = were.indexOf(after) - 1;
    while (before >= 0 && !pictures.includes(were[before])) before -= 1;
    if (before >= 0) at = pictures.indexOf(were[before]);
  }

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
      }
      return round[at];
    },
    // The picture before the one that shows; before the first of a round comes its last.
    previous() {
      if (pictures.length === 0) return null;
      at = at > 0 ? at - 1 : round.length - 1;
      return round[at];
    },
  };
}
