// The decks: one Digital Deck shows several, each at an address of its own (/personal,
// /work), with its own settings and its own memory of what its screens showed. They are
// kept in the one settings file, each under its name:
//
//   { "decks": { "personal": { "pictureDirs": ["~/Pictures/**"], "pin": "4711" }, "work": {} }, "secret": "…" }
//
// A deck can have a PIN (see pins.js). It then opens only with its key, which the right
// PIN gives; and its pictures are shown by that deck alone, as a PIN would be worth
// nothing if another deck could be given the same folder.
import { sep } from 'node:path';
import { SETTING_NAMES, openDeckSettings } from './deck-settings.js';
import { isPin, keyFor, newSecret, openRefusals, sameKey } from './pins.js';
import { openSettingsFile } from './settings-file.js';
import { openChanges } from './changes.js';
import { openPlaying } from './playing.js';
import { openShown } from './shown.js';
import { invalid } from './validation.js';

// A PIN that was given is not the PIN of the deck. (The server answers it with "401".)
export class WrongPin extends Error {}

// A name is part of the deck's address, so it is kept to what an address takes as it is.
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
const NAME_IS = 'small letters, digits and dashes, 32 at most, starting with a letter or a digit';
// Names that are addresses of the app itself.
const TAKEN = ['api'];

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Whether two folders have a picture in common: they are the same folder, or one is in
// the other and that one is meant with the folders in it.
const share = (a, b) => a.directory === b.directory
  || (b.withFoldersIn && a.directory.startsWith(b.directory + sep))
  || (a.withFoldersIn && b.directory.startsWith(a.directory + sep));

// `path` is the settings file. `baseDir`, `homeDir` and `env` are what a written folder is
// resolved with, and `converters` is what converts the pictures that a browser cannot
// show: the same for every deck. A wrong PIN is answered after `refusalMs`. `browseFrom` is
// the folder that looking for a picture folder starts in: the home folder, until it is named.
export function openDecks({ path, baseDir, homeDir, env, converters, refusalMs = 1000, browseFrom = homeDir }) {
  const file = openSettingsFile(path);
  const refusals = openRefusals({ delayMs: refusalMs });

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
      if (settings.pin !== undefined) {
        if (!isPin(settings.pin)) throw new Error(`${file.where} has a pin for the deck ${name} that cannot be one: a PIN is 4 to 12 digits, written in quotes`);
        // (The keys are made with it. It is written when a PIN is set on a deck's Settings page.)
        if (typeof others.secret !== 'string' || others.secret === '') throw new Error(`${file.where} has a pin for the deck ${name}, and no "secret" to make keys with: write one beside "decks", any long text of your own`);
      }
    }
    return decks;
  }

  // The PIN of a deck; null when it has none.
  const pinOf = (name) => written()[name]?.pin ?? null;
  // The key that opens a deck with a PIN.
  const keyOf = (name) => keyFor(file.value('secret'), name, pinOf(name));

  // The pictures of a deck with a PIN are shown by that deck alone. So a deck may not have
  // `folders` (each where it is, and whether the folders in it are meant too) when another
  // deck shows a picture of them, and one of the two has a PIN. `withPin` says whether the
  // deck that is to have them has one.
  function alone(name, folders, withPin) {
    for (const other of Object.keys(written())) {
      const othersPin = pinOf(other) !== null;
      if (other === name || (!withPin && !othersPin)) continue;
      const theirs = get(other).settings.places();
      const shared = folders.find((folder) => theirs.some((their) => share(folder, their)));
      if (!shared) continue;
      if (othersPin) invalid(`The folder ${shared.directory} has pictures that the deck ${other} shows, which has a PIN: the pictures of a deck with a PIN are shown by that deck alone`);
      invalid(`The folder ${shared.directory} has pictures that the deck ${other} shows too. A deck with a PIN shows its pictures alone: take them out of ${other} first`);
    }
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

  // The deck called `name`: its settings, what its screens showed last, how often it was
  // changed, and what its controls say. Null when there is none of that name.
  function get(name) {
    if (!Object.hasOwn(written(), name)) {
      open.delete(name);
      return null;
    }
    if (!open.has(name)) {
      const foldersAllowed = (folders) => alone(name, folders, pinOf(name) !== null);
      // What is changed of the deck is counted, for the pages that show it. A picture
      // that is excluded, included again or deleted is so in its folder, for every deck
      // that shows it: each of them counts that.
      const changes = openChanges();
      const picturesChanged = () => { for (const each of open.values()) each.changes.mark(); };
      // What its controls say (pause, the picture before, the next) is for its screens alone.
      open.set(name, { name, settings: openDeckSettings({ settings: settingsOf(name), baseDir, homeDir, env, converters, foldersAllowed, changed: changes.mark, picturesChanged, browseFrom }), shown: openShown(), changes, playing: openPlaying() });
    }
    return open.get(name);
  }

  // Whether what was given opens the deck: anything does while it has no PIN, with one
  // only its key.
  const opens = (name, given) => pinOf(name) === null || sameKey(given, keyOf(name));

  // The key of a deck, for its PIN. A wrong PIN waits its turn, and is refused.
  async function unlock(name, pin) {
    const right = pinOf(name);
    if (right === null) invalid(`The deck ${name} has no PIN`);
    if (sameKey(pin, right)) return keyOf(name);
    await refusals.wait();
    throw new WrongPin('That is not the PIN');
  }

  // Puts a PIN in front of a deck, or another one in the place of the one it has, and
  // gives the key that opens the deck from now on.
  function setPin(name, pin) {
    const decks = written();
    if (!isPin(pin)) invalid('A PIN is 4 to 12 digits');
    alone(name, get(name).settings.places(), true);
    file.change({ decks: { ...decks, [name]: { ...decks[name], pin } }, secret: file.value('secret') ?? newSecret() });
    return keyOf(name);
  }

  function removePin(name) {
    const decks = written();
    if (pinOf(name) === null) invalid(`The deck ${name} has no PIN`);
    const { pin, ...others } = decks[name];
    file.change({ decks: { ...decks, [name]: others } });
  }

  // A name that a deck is to have has to be one a deck can have, and one that none has.
  function free(name) {
    if (typeof name !== 'string' || !NAME.test(name)) invalid(`The name of a deck is part of its address: ${NAME_IS}`);
    if (TAKEN.includes(name)) invalid(`${name} cannot be the name of a deck: it is an address of Digital Deck itself`);
    if (Object.hasOwn(written(), name)) invalid(`There is a deck called ${name} already`);
  }

  function add(name) {
    free(name);
    file.change({ decks: { ...written(), [name]: {} } });
  }

  // Gives a deck another name, and with it another address. All that was set of it stays,
  // in the place it had among the decks, and what its screens showed is kept. A deck with
  // a PIN is renamed only with its PIN; the name being part of its key, the windows that
  // were open on it are asked for the PIN again, at the new address.
  async function rename(name, newName, pin) {
    if (!Object.hasOwn(written(), name)) invalid(`There is no deck called ${name}`);
    free(newName);
    if (pinOf(name) !== null) await unlock(name, pin);
    file.change({ decks: Object.fromEntries(Object.entries(written()).map(([each, settings]) => [each === name ? newName : each, settings])) });
    const shown = open.get(name)?.shown;
    open.delete(name);
    if (shown) get(newName).shown = shown;
  }

  // Takes a deck away: its settings, and what was remembered of it. Its pictures and
  // their folders are not touched. A deck with a PIN is taken away only with its PIN.
  async function remove(name, pin) {
    if (!Object.hasOwn(written(), name)) invalid(`There is no deck called ${name}`);
    if (pinOf(name) !== null) await unlock(name, pin);
    const { [name]: gone, ...others } = written();
    file.change({ decks: others });
    open.delete(name);
  }

  return {
    names: () => Object.keys(written()),
    get,
    add,
    rename,
    remove,
    // Whether a deck has a PIN.
    locked: (name) => pinOf(name) !== null,
    opens,
    unlock,
    setPin,
    removePin,
    // Looks over the file and the settings of every deck; an error when something in it cannot be.
    check() {
      for (const name of Object.keys(written())) get(name).settings.values();
    },
  };
}
