// How the pictures of a deck go on: whether the picture that shows is held, and how many
// steps the screens were told to take, forward and back. It is said with the controls of
// the pictures: pause, on the page of the deck and under its Settings, and the picture
// before and the next one, under its Settings. Every screen that shows the deck follows
// it: a page of the deck asks for it every second. It is remembered for as long as
// Digital Deck runs, and no longer.
import { invalid } from './validation.js';

// The controls there are.
export const CONTROLS = ['previous', 'next', 'pause', 'play'];

export function openPlaying() {
  let paused = false;
  // One more for every "next", one less for every "previous": a screen takes the steps
  // between the count it knew and the count that is said.
  let steps = 0;
  // How often a control was pressed: what was said later has the higher count.
  let presses = 0;
  const state = () => ({ paused, steps, presses });
  return {
    state,
    // Presses `control`, and gives how the pictures go on from then.
    press(control) {
      if (!CONTROLS.includes(control)) invalid('The controls of the pictures are previous, next, pause or play');
      if (control === 'pause') paused = true;
      if (control === 'play') paused = false;
      if (control === 'next') steps += 1;
      if (control === 'previous') steps -= 1;
      presses += 1;
      return state();
    },
  };
}
