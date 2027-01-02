// The order the pictures of a deck come in: one round after the other, each round holding
// every picture once. It only goes on: what was on screen before, to go back to, is
// remembered by who shows the pictures (see playing.js). A picture can come out of its
// turn, as the second of two that are shown side by side: it has had its turn in the
// round then, and does not come again until the round is over.

// `pictures` are the pictures in the order of their folders and names; `shuffle` says
// whether each round has an order of chance instead. `after` is the picture that is
// showing now, which the sequence goes on from. It may have gone from the pictures (it
// was excluded, or deleted): `were` are the pictures as they were before, in which it had
// its place, so that what came after it comes now. `shown` are the pictures that were
// shown in the round that is on: shuffled, the round is gone on with, and they do not
// come again until the others have. `pairs` are those of them that were on screen
// together, each as the two pictures it is. `random` gives the chance: a number from 0
// up to 1.
export function openSequence({ pictures, shuffle, after = null, were = [], shown = [], pairs = [], random = Math.random }) {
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
  let round = [...pictures];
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

  // The pictures of the round that is on that were on screen together: each the picture
  // that was showing and the one that came beside it, out of its turn. Of those that are
  // given, those that are still two pictures, one right after the other in what was
  // shown: where one of two has gone, the other was on screen by itself.
  let together = pairs.filter(([first, second]) => {
    const place = round.indexOf(first);
    return place !== -1 && place < at && round[place + 1] === second;
  }).map((pair) => [...pair]);

  // The round after the one that has ended. Shuffled, it does not open with a picture
  // that ended the last one (the last picture, or the two that were on screen together
  // last), which would then be shown twice running: that picture changes places with
  // the last of the new round that is none of those. (In a deck of so few pictures that
  // there is no other, it opens the round all the same.)
  function nextRound() {
    if (!shuffle) return [...pictures];
    const next = mixed(pictures);
    const last = round.length - 1;
    const ended = together.some(([, second]) => second === round[last]) ? [round[last - 1], round[last]] : [round[last]];
    if (ended.includes(next[0])) {
      const other = next.findLastIndex((picture) => !ended.includes(picture));
      if (other > 0) [next[0], next[other]] = [next[other], next[0]];
    }
    return next;
  }

  return {
    // The picture that comes now; null when there are none.
    next() {
      if (pictures.length === 0) return null;
      at += 1;
      if (at === round.length) {
        round = nextRound();
        together = [];
        at = 0;
      }
      return round[at];
    },
    // The pictures that are still to come in the round that is on, in the order they
    // would come.
    ahead: () => round.slice(at + 1),
    // One of those comes now, out of its turn: it has had its turn in the round.
    take(picture) {
      const place = round.indexOf(picture, at + 1);
      if (place === -1) throw new Error(`${picture} is not among the pictures still to come in the round`);
      together.push([round[at], picture]);
      round.splice(place, 1);
      at += 1;
      round.splice(at, 0, picture);
    },
    // The picture called `picture` is called `as` from now on, and keeps its place.
    rename(picture, as) {
      const renamed = (each) => (each === picture ? as : each);
      pictures = pictures.map(renamed);
      round = round.map(renamed);
      together = together.map((pair) => pair.map(renamed));
    },
    // The pictures of the round that is on that were on screen together, each as the two
    // it is: what is kept of them, and what another sequence goes on with.
    pairs: () => together.map((pair) => [...pair]),
    // The pictures that were shown in the round that is on, the one shown last at the
    // end: what another sequence, of pictures that have changed or after Digital Deck
    // was started anew, is given to go on with the round.
    shown: () => round.slice(0, at + 1),
  };
}
