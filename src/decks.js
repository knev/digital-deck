// The decks: one Digital Deck shows several, each at an address of its own (/personal,
// /work), with its own settings and its own memory of what its screens showed. They are
// kept in the one settings file, each under its name:
//
//   { "decks": { "personal": { "pictureDirs": ["~/Pictures/**"] }, "work": {} } }
import { SETTING_NAMES, openDeckSettings } from './deck-settings.js';
import { openSettingsFile } from './settings-file.js';
import { openShown } from './shown.js';
import { invalid } from './validation.js';

// A name is part of the deck's address, so it is kept to what an address takes as it is.
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
const NAME_IS = 'small letters, digits and dashes, 32 at most, starting with a letter or a digit';
// Names that are addresses of the app itself.
const TAKEN = ['api'];

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// `path` is the settings file. `baseDir`, `homeDir` and `env` are what a written folder is
// resolved with, and `converters` is what converts the pictures that a browser cannot
// show: the same for every deck.
export function openDecks({ path, baseDir, homeDir, env, converters }) {
  const file = openSettingsFile(path);

  // What the file holds of the decks: the settings of each, by its name. A file that is
  // not as it has to be is an error, said with what is wrong: it is not made do with.
  function written() {
    const { decks = {}, ...others } = file.values();
    // Until there were several decks, the settings of the one deck were at the top of the file.
    const ofOneDeck = SETTING_NAMES.filter((name) => Object.hasOwn(others, name));
    if (ofOneDeck.length > 0) {
      throw new Error(`${file.where} has the settings of one deck at its top (${ofOneDeck.join(', ')}), as it was before there were several decks. `
        + 'Put them under "decks", by the name of the deck: { "decks": { "personal": { … } } }');
    }
    if (!isPlain(decks)) throw new Error(`${file.where} does not hold decks under "decks": { "decks": { "personal": { … } } }`);
    for (const [name, settings] of Object.entries(decks)) {
      if (!NAME.test(name) || TAKEN.includes(name)) throw new Error(`${file.where} has, under "decks", ${JSON.stringify(name)}, which cannot be the name of a deck: ${NAME_IS}`);
      if (!isPlain(settings)) throw new Error(`${file.where} does not hold settings for the deck ${name}`);
    }
    return decks;
  }

  // Where the settings of one deck are kept, as deck-settings.js works with it.
  const settingsOf = (name) => ({
    where: `The deck ${name} in the settings file ${path}`,
    value: (key) => written()[name]?.[key],
    change(values) {
      const decks = written();
      if (!Object.hasOwn(decks, name)) throw new Error(`There is no deck called ${name} any more`);
      file.change({ decks: { ...decks, [name]: { ...decks[name], ...values } } });
    },
  });

  // What there is of a deck while Digital Deck runs, by its name.
  const open = new Map();

  // The deck called `name`: its settings, and what its screens showed last. Null when
  // there is none of that name.
  function get(name) {
    if (!Object.hasOwn(written(), name)) {
      open.delete(name);
      return null;
    }
    if (!open.has(name)) {
      open.set(name, { name, settings: openDeckSettings({ settings: settingsOf(name), baseDir, homeDir, env, converters }), shown: openShown() });
    }
    return open.get(name);
  }

  function add(name) {
    const decks = written();
    if (typeof name !== 'string' || !NAME.test(name)) invalid(`The name of a deck is part of its address: ${NAME_IS}`);
    if (TAKEN.includes(name)) invalid(`${name} cannot be the name of a deck: it is an address of Digital Deck itself`);
    if (Object.hasOwn(decks, name)) invalid(`There is a deck called ${name} already`);
    file.change({ decks: { ...decks, [name]: {} } });
  }

  // Takes a deck away: its settings, and what was remembered of it. Its pictures and
  // their folders are not touched.
  function remove(name) {
    const { [name]: gone, ...others } = written();
    if (gone === undefined) invalid(`There is no deck called ${name}`);
    file.change({ decks: others });
    open.delete(name);
  }

  return {
    names: () => Object.keys(written()),
    get,
    add,
    remove,
    // Looks over the file and the settings of every deck; an error when something in it cannot be.
    check() {
      for (const name of Object.keys(written())) get(name).settings.values();
    },
  };
}
