// A deck being played: which of its pictures is on screen now. There is one playing of a
// deck, here on the server, and every screen that shows the deck follows it: a page of
// the deck asks every second what is on screen, and shows that. So the screens of a deck
// show the same picture, the Settings page knows which, and what a control says (pause,
// the picture before, the next one), wherever it is pressed, is so for all of them.
//
// The order the pictures come in is a sequence (see sequence.js): round after round, each
// picture once in a round. What was on screen is remembered, to go back to. And how often
// each picture came up is counted. What of this is worth keeping when Digital Deck stops
// (the counts, and what was shown in the round that is on) is told to who opened the
// playing, to be kept, and is given back when the deck is played again.
//
// A deck that is set to it has two pictures on screen side by side, where the one that
// comes leaves the screen dark and another fits beside it (see pairing.js). The two are
// one step: they come and go together, for the time of one picture. The second is one of
// those still to come in the round, and has had its turn in the round with that.
import { openSequence } from './sequence.js';
import { fillsAlone, pairOf, partnerOf, stageForTwo } from './pairing.js';
import { invalid } from './validation.js';

// The controls there are.
export const CONTROLS = ['previous', 'next', 'pause', 'play'];

// `kept` is what was kept of the deck when it was played before (see `keep`: how often
// its pictures came up, what was shown in the round, and which of those together); null
// when nothing was. `now` tells the time, in milliseconds, and `random` gives the chance for
// the order (a number from 0 up to 1). `remember` is how many pictures that were on
// screen are remembered, to go back to. `onScreen` is told each picture that comes on
// screen, and `toKeep` that what there is to keep is another now. `sizeOf` gives the size
// of a picture by its file, as far as it is known (see sizes.js): what two pictures are
// put side by side by.
export function openPlaying({ kept = null, now = Date.now, random = Math.random, remember = 500, onScreen = () => {}, toKeep = () => {}, sizeOf = () => undefined } = {}) {
  // The deck as it was given last: its pictures in their order (each as the file it is),
  // whether they are shuffled, and how long each is on screen. And the order made of it;
  // none until a deck is given.
  let pictures = [];
  let shuffle = true;
  let secondsPerPicture = 10;
  let sequence = null;
  // Where two pictures are put side by side: the stage they are put on (see pairing.js),
  // and what is set of the deck, which says what it may do with them. Null where the
  // deck shows its pictures one by one.
  let pairing = null;
  // What was shown in the round that is on, until there is a sequence to say so; and the
  // picture that the order brought last, which the order goes on from.
  let roundKept = kept === null ? [] : [...kept.round];
  // (Those of them that were on screen together; none where that was not kept, as before
  // there were two side by side.)
  let pairsKept = (kept?.pairs ?? []).map((pair) => [...pair]);
  let head = roundKept.at(-1) ?? null;
  // How often each picture came up.
  const times = new Map(kept === null ? [] : Object.entries(kept.times));
  // What was on screen, step by step, in the order it was: each step one picture, or two
  // that were side by side. And which of the steps is on screen now (none while there
  // are none). Going back is going down this list, and going on from there is coming up
  // it again, before the order brings another picture.
  const secondsKept = new Map(pairsKept);
  let history = roundKept.filter((file) => !pairsKept.some(([, second]) => second === file)).map((file) => (secondsKept.has(file) ? [file, secondsKept.get(file)] : [file]));
  let at = history.length - 1;
  // When the picture that is on screen came there, or was let go again.
  let since = now();
  let paused = false;
  // Counts every change of what is on screen and of whether it is held, and every press:
  // what is said later has the higher count. It starts at the time, so that a deck that is
  // played anew starts higher than it ended before.
  let moves = now();
  // What was said to be on screen last.
  let told = null;

  // The step that is on; null where none is.
  const on = () => (at >= 0 && at < history.length ? history[at] : null);

  // What is on screen: the pictures of the step that is on, and how two of them are put
  // side by side. Two that are no pair, as the deck is set now, are not on screen
  // together: the first of them is, by itself.
  function showing() {
    const step = on();
    if (step === null) return { files: [], pair: null };
    if (step.length === 2 && pairing !== null) {
      const [first, second] = step.map(sizeOf);
      const pair = first && second ? pairOf(pairing.how, pairing.stage, first, second) : null;
      if (pair !== null) return { files: step, pair };
    }
    return { files: step.slice(0, 1), pair: null };
  }

  // The second picture for one that the order brought: one of those still to come in the
  // round that fits beside it; none where the deck is not set to it, where the picture
  // fills the screen by itself, or where none fits. Shuffled, all that are still to come
  // are looked through; in their own order, only the one that comes next, as the order
  // is what is wanted there.
  function secondFor(first) {
    if (pairing === null) return null;
    const size = sizeOf(first);
    if (!size || fillsAlone(pairing.how, pairing.stage, size)) return null;
    // (Not a picture that was on screen just now: the round before may have ended with it.)
    const justNow = on() ?? [];
    const ahead = sequence.ahead().filter((file) => !justNow.includes(file));
    return partnerOf(pairing.how, pairing.stage, size, shuffle ? ahead : ahead.slice(0, 1), sizeOf)?.file ?? null;
  }

  // The order brings its next picture, which is counted and comes on screen; and with it
  // the second picture, where there is one, which is counted as well. Where a second
  // cannot be looked for (the sizes cannot be told), that is said once the picture that
  // came is on screen: it has had its turn, and no picture is passed over for it.
  function comeUp() {
    head = sequence.next();
    const step = [head];
    let second = null;
    let wrong = null;
    try {
      second = secondFor(head);
    } catch (error) {
      wrong = error;
    }
    if (second !== null) {
      sequence.take(second);
      step.push(second);
      // (The order goes on from the one that came last.)
      head = second;
    }
    for (const file of step) times.set(file, (times.get(file) ?? 0) + 1);
    history.push(step);
    if (history.length > remember) history.shift();
    at = history.length - 1;
    toKeep();
    if (wrong !== null) throw wrong;
  }

  // The picture after the one that is on screen: what was on screen after it, where it
  // was gone back to; otherwise what the order brings. Says whether there is one.
  function forward() {
    if (pictures.length === 0) return false;
    try {
      if (at < history.length - 1) at += 1;
      else comeUp();
    } finally {
      since = now();
    }
    return true;
  }

  // The picture that was on screen before the one that is. Before the first that is
  // remembered, in their own order, is the picture before it in the order; shuffled,
  // there is none. Says whether there is one.
  function back() {
    if (at > 0) at -= 1;
    else if (at === 0 && !shuffle) {
      const before = pictures[(pictures.indexOf(history[0][0]) - 1 + pictures.length) % pictures.length];
      history.unshift([before]);
      if (history.length > remember) history.pop();
    } else return false;
    since = now();
    return true;
  }

  // Says what is on screen, where it is another than was said last: of two, the second
  // first, so that the first of them is the one said last.
  function tell() {
    const { files } = showing();
    if (JSON.stringify(files) === told) return;
    told = JSON.stringify(files);
    for (const file of [...files].reverse()) onScreen(file);
  }

  // How the deck is played now: the picture on screen (none while there is none), and
  // the one beside it, where two are on screen, with how the two are put (see
  // pairing.js); whether it is held, how long it still has (in milliseconds; not said
  // while it is held or there is none), and the count of the changes.
  function state() {
    const { files, pair } = showing();
    return {
      picture: files[0] ?? null,
      pair: pair === null ? null : { picture: files[1], along: pair.along, fit: pair.fit, shares: pair.shares },
      paused,
      left: paused || on() === null ? null : Math.max(0, since + secondsPerPicture * 1000 - now()),
      moves,
    };
  }

  return {
    state,

    // The deck as it is now: its pictures in their order (`pictures`), and what is set
    // of it, as it is (`how`: the settings of the deck). Of that it is read here whether
    // the pictures are shuffled and the time each is on screen; whether two are put side
    // by side, on which stage and with what the deck may do to them, is read where two
    // are put (pairing.js, and public/fit.js). Given again
    // as it was, nothing changes. Given with other pictures or another order, the round
    // that is on is gone on with; a picture that is on screen and is not of the deck any
    // more gives way at once, to the one that was on screen after it, or to the one the
    // order brings. Of two that are on screen, the one that is still of the deck stays.
    take({ pictures: files, how }) {
      const { shuffle: mixed, secondsPerPicture: seconds } = how;
      secondsPerPicture = seconds;
      const before = showing().files;
      const stage = stageForTwo(how);
      pairing = stage === null ? null : { stage, how };
      const asItWas = sequence !== null && mixed === shuffle && files.length === pictures.length && files.every((file, place) => file === pictures[place]);
      if (!asItWas) {
        const are = new Set(files);
        const was = on();
        // What was on screen and is not of the deck any more is not gone back to: a step
        // keeps those of its pictures that are, and goes when none is.
        const still = history.map((step, place) => ({ step: step.filter((file) => are.has(file)), place })).filter(({ step }) => step.length > 0);
        const here = still.findIndex(({ place }) => place >= at);
        history = still.map(({ step }) => step);
        at = was === null ? -1 : here === -1 ? history.length : here;
        sequence = openSequence({ pictures: files, shuffle: mixed, after: head, were: pictures, shown: sequence === null ? roundKept : sequence.shown(), pairs: sequence === null ? pairsKept : sequence.pairs(), random });
        // (The order goes on from where it is now: the picture it went on from may be one
        // that has left the deck, which the next deck that is given would not know.)
        head = sequence.shown().at(-1) ?? null;
        pictures = [...files];
        shuffle = mixed;
        for (const file of [...times.keys()]) if (!are.has(file)) times.delete(file);
        // (Nothing of what was on screen is left to show: the order brings the next.)
        if (at === history.length) {
          if (pictures.length > 0) comeUp();
          else at = -1;
        }
      }
      // A picture that was not on screen is on screen now: it has its time. (One that
      // stays, as the other of two has left the deck, or as the two are not together any
      // more, has the time it had.)
      const after = showing().files;
      if (after.length === 0 || !before.includes(after[0])) since = now();
      if (JSON.stringify(after) !== JSON.stringify(before)) {
        moves += 1;
        tell();
      }
      if (!asItWas) toKeep();
    },

    // The picture at `file` is at `as` now, and is the picture it was: it stays on screen,
    // and has come up as often, and had its turn in the round, as it had. (What is given
    // of the deck next has it by that name.)
    rename(file, as) {
      const renamed = (each) => (each === file ? as : each);
      roundKept = roundKept.map(renamed);
      pairsKept = pairsKept.map((pair) => pair.map(renamed));
      head = renamed(head);
      if (times.has(file)) {
        times.set(as, times.get(file));
        times.delete(file);
      }
      history = history.map((step) => step.map(renamed));
      pictures = pictures.map(renamed);
      sequence?.rename(file, as);
      // (It was said to be on screen already, by the name it had.)
      if (told !== null) told = JSON.stringify(JSON.parse(told).map(renamed));
      moves += 1;
      toKeep();
    },

    // A screen asks: the first picture comes on screen where none is, and the next one
    // when the time of the one that is there is up, unless it is held. However long
    // nobody asked, one picture goes by.
    tick() {
      const due = on() === null || (!paused && now() - since >= secondsPerPicture * 1000);
      if (due && forward()) moves += 1;
      tell();
    },

    // Presses `control`, and gives how the deck is played from then.
    press(control) {
      if (!CONTROLS.includes(control)) invalid('The controls of the pictures are previous, next, pause or play');
      if (control === 'pause') paused = true;
      if (control === 'play') {
        // (The picture that was held has its time again.)
        paused = false;
        since = now();
      }
      if (control === 'next') forward();
      if (control === 'previous') back();
      moves += 1;
      tell();
      return state();
    },

    // The pictures of the deck in their order, each with how often it came up, whether it
    // was shown in the round that is on, and whether it is on screen now: two are, where
    // two are side by side.
    map() {
      const shown = new Set(sequence === null ? [] : sequence.shown());
      const now = new Set(showing().files);
      return pictures.map((file) => ({ file, times: times.get(file) ?? 0, shown: shown.has(file), now: now.has(file) }));
    },

    // What is worth keeping of the deck when Digital Deck stops: how often each picture
    // came up, what was shown in the round that is on, in the order it was, and which of
    // those were on screen together.
    keep: () => ({ times: Object.fromEntries(times), round: sequence === null ? [...roundKept] : sequence.shown(), pairs: sequence === null ? pairsKept.map((pair) => [...pair]) : sequence.pairs() }),
  };
}
