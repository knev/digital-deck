// The controls of the pictures: the picture before, pause, the next picture. They are on
// the page of a deck, over its pictures, and under its Settings, for the screens that
// show the deck: the same three buttons, made here for both.
import { el } from '/ui.js';

// What a button shows: lines drawn in a square of 24. (How they are drawn is in the
// style sheet. One of `kind` shows only while its button is pressed, or only while it is not.)
const drawn = (path, kind = null) => `<svg${kind === null ? '' : ` class="${kind}"`} viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

// The three buttons, each by its name, and `all` of them in their order. `keys` says
// whether each tells the key that does the same: the keys are of the page of a deck.
// What a press does is for the page to say.
export function pictureControls({ keys = false } = {}) {
  const button = (label, key, innerHTML) => {
    const made = el('button', { type: 'button', title: keys ? `${label} (${key})` : label, innerHTML });
    made.setAttribute('aria-label', label);
    return made;
  };
  const previous = button('Previous picture', '←', drawn('M15 5l-7 7 7 7'));
  // Pressed while the pictures are held: it then shows what a press does, which is to let them go on.
  const pause = button('Pause', 'space', drawn('M8 5v14M16 5v14', 'when-off') + drawn('M7 5l12 7-12 7z', 'when-on'));
  pause.setAttribute('aria-pressed', 'false');
  const next = button('Next picture', '→', drawn('M9 5l7 7-7 7'));
  return { previous, pause, next, all: [previous, pause, next] };
}
