// What a deck has to play, looked up no more often than it has to be. The screens of a
// deck ask what is on screen every second, and the folders are not gone through for
// each: what was found is told again for a minute, unless something of the deck was
// changed meanwhile (a setting, a picture excluded, taken in again or deleted), which is
// looked up at once. A picture that was put into a folder is found within the minute.
import { ValidationError } from './validation.js';

// `settings` are those of the deck (see deck-settings.js: `playable` says what there is
// to play), and `changes` counts what was changed of it (see changes.js). `now` tells the
// time, in milliseconds, and `everyMs` is how long what was found is told again. `onLook`
// is told what was found, each time it was looked up.
export function openListing({ settings, changes, now = Date.now, everyMs = 60_000, onLook = () => {} }) {
  // What was found last, with when and at which count of the changes; and the look that
  // is going on, which everybody who asks meanwhile waits for.
  let found = null;
  let looking = null;

  // The pictures there are to play, each also by its file, and how they are shown. A
  // deck that has nothing to show for a reason a person can put right (a folder that is
  // not there) is told with that reason, as its `problem`.
  async function look() {
    const count = changes.count();
    let value;
    try {
      const { pictures, ...how } = await settings.playable();
      value = { pictures, byFile: new Map(pictures.map((picture) => [picture.file, picture])), how, problem: null };
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      value = { pictures: [], byFile: new Map(), how: null, problem: error.message };
    }
    found = { value, count, at: now() };
    onLook(value);
    return value;
  }

  return {
    async current() {
      if (found !== null && found.count === changes.count() && now() - found.at < everyMs) return found.value;
      looking ??= look().finally(() => { looking = null; });
      return looking;
    },
  };
}
