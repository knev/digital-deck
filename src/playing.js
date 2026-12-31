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
import { openSequence } from './sequence.js';
import { invalid } from './validation.js';

// The controls there are.
export const CONTROLS = ['previous', 'next', 'pause', 'play'];

// `kept` is what was kept of the deck when it was played before (see `keep`); null when
// nothing was. `now` tells the time, in milliseconds, and `random` gives the chance for
// the order (a number from 0 up to 1). `remember` is how many pictures that were on
// screen are remembered, to go back to. `onScreen` is told each picture that comes on
// screen, and `toKeep` that what there is to keep is another now.
export function openPlaying({ kept = null, now = Date.now, random = Math.random, remember = 500, onScreen = () => {}, toKeep = () => {} } = {}) {
  // The deck as it was given last: its pictures in their order (each as the file it is),
  // whether they are shuffled, and how long each is on screen. And the order made of it;
  // none until a deck is given.
  let pictures = [];
  let shuffle = true;
  let secondsPerPicture = 10;
  let sequence = null;
  // What was shown in the round that is on, until there is a sequence to say so; and the
  // picture that the order brought last, which the order goes on from.
  const roundKept = kept === null ? [] : [...kept.round];
  let head = roundKept.at(-1) ?? null;
  // How often each picture came up.
  const times = new Map(kept === null ? [] : Object.entries(kept.times));
  // What was on screen, in the order it was; and which of that is on screen now (none
  // while it is empty). Going back is going down this list, and going on from there is
  // coming up it again, before the order brings another picture.
  let history = [...roundKept];
  let at = history.length - 1;
  // When the picture that is on screen came there, or was let go again.
  let since = now();
  let paused = false;
  // Counts every change of what is on screen and of whether it is held, and every press:
  // what is said later has the higher count. It starts at the time, so that a deck that is
  // played anew starts higher than it ended before.
  let moves = now();
  // The picture that was said to be on screen last.
  let told = null;

  const on = () => (at >= 0 && at < history.length ? history[at] : null);

  // The order brings its next picture, which is counted and comes on screen.
  function comeUp() {
    head = sequence.next();
    times.set(head, (times.get(head) ?? 0) + 1);
    history.push(head);
    if (history.length > remember) history.shift();
    at = history.length - 1;
    toKeep();
  }

  // The picture after the one that is on screen: what was on screen after it, where it
  // was gone back to; otherwise what the order brings. Says whether there is one.
  function forward() {
    if (pictures.length === 0) return false;
    if (at < history.length - 1) at += 1;
    else comeUp();
    since = now();
    return true;
  }

  // The picture that was on screen before the one that is. Before the first that is
  // remembered, in their own order, is the picture before it in the order; shuffled,
  // there is none. Says whether there is one.
  function back() {
    if (at > 0) at -= 1;
    else if (at === 0 && !shuffle) {
      const before = pictures[(pictures.indexOf(history[0]) - 1 + pictures.length) % pictures.length];
      history.unshift(before);
      if (history.length > remember) history.pop();
    } else return false;
    since = now();
    return true;
  }

  // Says the picture that is on screen, where it is another than was said last.
  function tell() {
    if (on() === told) return;
    told = on();
    if (told !== null) onScreen(told);
  }

  // How the deck is played now: the picture on screen (none while there is none),
  // whether it is held, how long it still has (in milliseconds; not said while it is held
  // or there is none), and the count of the changes.
  const state = () => ({
    picture: on(),
    paused,
    left: paused || on() === null ? null : Math.max(0, since + secondsPerPicture * 1000 - now()),
    moves,
  });

  return {
    state,

    // The deck as it is now: its pictures in their order, whether they are shuffled, and
    // the time each is on screen. Given again as it was, nothing changes. Given with
    // other pictures or another order, the round that is on is gone on with; a picture
    // that is on screen and is not of the deck any more gives way at once, to the one
    // that was on screen after it, or to the one the order brings.
    take({ pictures: files, shuffle: mixed, secondsPerPicture: seconds }) {
      secondsPerPicture = seconds;
      if (sequence !== null && mixed === shuffle && files.length === pictures.length && files.every((file, place) => file === pictures[place])) return;
      const are = new Set(files);
      const was = on();
      // What was on screen and is not of the deck any more is not gone back to.
      const still = history.map((file, place) => ({ file, place })).filter(({ file }) => are.has(file));
      const here = still.findIndex(({ place }) => place >= at);
      history = still.map(({ file }) => file);
      at = was === null ? -1 : here === -1 ? history.length : here;
      sequence = openSequence({ pictures: files, shuffle: mixed, after: head, were: pictures, shown: sequence === null ? roundKept : sequence.shown(), random });
      pictures = [...files];
      shuffle = mixed;
      for (const file of [...times.keys()]) if (!are.has(file)) times.delete(file);
      // (Nothing of what was on screen is left to show: the order brings the next.)
      if (at === history.length) {
        if (pictures.length > 0) comeUp();
        else at = -1;
      }
      if (on() !== was) {
        since = now();
        moves += 1;
        tell();
      }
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
    // was shown in the round that is on, and whether it is on screen now.
    map() {
      const shown = new Set(sequence === null ? [] : sequence.shown());
      return pictures.map((file) => ({ file, times: times.get(file) ?? 0, shown: shown.has(file), now: file === on() }));
    },

    // What is worth keeping of the deck when Digital Deck stops: how often each picture
    // came up, and what was shown in the round that is on, in the order it was.
    keep: () => ({ times: Object.fromEntries(times), round: sequence === null ? [...roundKept] : sequence.shown() }),
  };
}
