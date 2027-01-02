// The decks: one Digital Deck shows several, each at an address of its own (/personal,
// /work), with its own settings, and played by itself (see playing.js). They are kept in
// the one settings file, each under its name:
//
//   { "decks": { "personal": { "pictureDirs": ["~/Pictures/**"], "pin": "4711" }, "work": {} } }
//
// A deck can have a PIN (see pins.js). It is then locked or unlocked, and is so for
// everyone: for every page of it, on every device. Locked, it answers nothing that is
// asked of it. The right PIN unlocks it, wherever it is given: a screen that has no
// keyboard is unlocked from the Settings page on another device. It is locked again by
// who says so, by itself when the time that is set for that is up, and whenever Digital
// Deck is started: what is unlocked is remembered for as long as Digital Deck runs, and
// no longer. And the pictures of a deck with a PIN are shown by that deck alone, as a PIN
// would be worth nothing if another deck could be given the same folder.
import { readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { sep } from 'node:path';
import { SETTING_NAMES, openDeckSettings } from './deck-settings.js';
import { PLAIN_DISK, openDisk } from './disk.js';
import { openListing } from './listing.js';
import { stageForTwo } from './pairing.js';
import { isPin, openRefusals, samePin } from './pins.js';
import { openSettingsFile } from './settings-file.js';
import { openChanges } from './changes.js';
import { openPlaying } from './playing.js';
import { openShown } from './shown.js';
import { openSizes } from './sizes.js';
import { invalid } from './validation.js';

// A PIN that was given is not the PIN of the deck. (The server answers it with "401".)
export class WrongPin extends Error {}

// What is said where a name is none of a deck: the name in quotes, as what was asked for.
export const noDeckCalled = (name) => `There is no deck called "${name}"`;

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
// What a deck has shown is written down `keepEveryMs` after it changed, and when `close` is called.
// `mappedPrefix` is the folder the pictures are mapped under, where they are (see disk.js):
// the picture folders of every deck are then written, said and kept without it. `now`
// tells the time, in milliseconds: for when a deck that was unlocked locks by itself.
export function openDecks({ path, baseDir, homeDir, env, converters, refusalMs = 1000, browseFrom = homeDir, keepEveryMs = 60_000, mappedPrefix = '', now = Date.now }) {
  const file = openSettingsFile(path);
  const disk = openDisk(mappedPrefix);
  const refusals = openRefusals({ delayMs: refusalMs });
  // The sizes of the pictures, as far as they are known: what two pictures are put side
  // by side by (see sizes.js). They are of the files, and so the same for every deck.
  const sizes = openSizes({ disk });
  // When a picture was rotated last (see deck-settings.js): of the files too.
  const rotatedAt = new Map();
  // The sizes of the pictures of a deck are wanted once the deck is set to put two side
  // by side, and has a screen to put them on: each time its folders were looked through.
  const wanted = ({ pictures, how }) => {
    if (how !== null && stageForTwo(how) !== null) sizes.want(pictures.map((picture) => picture.file));
  };

  // What a deck has shown (see playing.js: how often each picture came up, and the round
  // that is on) is kept in a file of its own beside the settings file, by the name of
  // the deck: deck.settings.playing.personal.json beside deck.settings.json. It changes
  // with every picture, which the settings do not, and is not for writing by hand.
  const keptAt = (name) => `${path.replace(/\.json$/, '')}.playing.${name}.json`;
  const HOLDS = '{ "times": { "<the file of a picture>": 3 }, "round": ["<the file of a picture>"], "pairs": [["<the file of a picture>", "<the file of the one beside it>"]] }';
  // What is kept of a deck; null when nothing is. A file that cannot be it is an error:
  // it is not made do with.
  function keptOf(name) {
    const from = keptAt(name);
    if (!statSync(from, { throwIfNoEntry: false })) return null;
    const cannot = (why) => new Error(`The file ${from}, which keeps what the deck ${name} has shown, ${why}. It holds ${HOLDS}. Take the file away to have the deck start anew.`);
    let kept;
    try {
      kept = JSON.parse(readFileSync(from, 'utf8'));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw cannot(`cannot be read: ${error.message}`);
    }
    const fits = isPlain(kept) && isPlain(kept.times) && Object.values(kept.times).every((times) => Number.isInteger(times) && times > 0)
      && Array.isArray(kept.round) && kept.round.every((each) => typeof each === 'string');
    if (!fits) throw cannot('does not hold what it has to');
    // The pictures of the round that were on screen together: each two of the round, one
    // right after the other, and no picture in two of them. (A file from before there were
    // two side by side does not say them: it has none.)
    const pairs = kept.pairs ?? [];
    const arePairs = Array.isArray(pairs) && pairs.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every((each) => typeof each === 'string')
      && kept.round.indexOf(pair[0]) !== -1 && kept.round[kept.round.indexOf(pair[0]) + 1] === pair[1])
      && new Set(pairs.flat()).size === pairs.length * 2;
    if (!arePairs) throw cannot('names pictures as on screen together that were not');
    return { times: kept.times, round: kept.round, pairs };
  }
  // The decks that have something to keep which is not written down yet, each with the
  // wait until it is.
  const waiting = new Map();
  function keepNow(name) {
    clearTimeout(waiting.get(name));
    waiting.delete(name);
    if (!open.has(name)) return;
    try {
      // (Written whole: see disk.js. It is written when Digital Deck is told to stop, which
      // is when it is most likely to be ended in the middle of it.)
      PLAIN_DISK.writeWholeSync(keptAt(name), `${JSON.stringify(open.get(name).playing.keep())}\n`);
    } catch (error) {
      // (A disk that is full, a folder that is gone: the deck goes on showing its pictures.)
      console.error(`What the deck ${name} has shown could not be kept: ${error.message}`);
    }
  }
  function keepSoon(name) {
    if (waiting.has(name)) return;
    const wait = setTimeout(() => keepNow(name), keepEveryMs);
    // (Digital Deck does not stay up for it: what is not written yet is written when it stops.)
    wait.unref();
    waiting.set(name, wait);
  }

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
      }
    }
    return decks;
  }

  // The PIN of a deck; null when it has none.
  const pinOf = (name) => written()[name]?.pin ?? null;
  // The decks with a PIN that are unlocked, each with when it was unlocked. (It is not
  // written down: when Digital Deck is started, every deck with a PIN is locked.)
  const unlockedAt = new Map();
  // The time after which a deck locks by itself, in milliseconds; null when none is set.
  function lockAfterMs(name) {
    const seconds = get(name).settings.values().lockAfterSeconds;
    return seconds === null ? null : seconds * 1000;
  }
  // How long a deck still is unlocked, in milliseconds: null when it is locked, or has
  // no PIN; Infinity while no time is set for it to lock by itself.
  function unlockedFor(name) {
    if (pinOf(name) === null || !unlockedAt.has(name)) return null;
    const after = lockAfterMs(name);
    if (after === null) return Infinity;
    const left = unlockedAt.get(name) + after - now();
    if (left > 0) return left;
    // (Its time is up.)
    unlockedAt.delete(name);
    return null;
  }
  // Whether a deck is locked: it has a PIN, and is not unlocked.
  const locked = (name) => pinOf(name) !== null && unlockedFor(name) === null;
  // How a deck stands, as the pages are told: whether it has a PIN, whether it is locked,
  // and how long it is until it locks by itself (not said where it does not).
  function lockState(name) {
    const left = unlockedFor(name);
    return { hasPin: pinOf(name) !== null, locked: locked(name), left: left === null || left === Infinity ? null : left };
  }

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
      if (!Object.hasOwn(decks, name)) throw new Error(`${noDeckCalled(name)} any more`);
      file.change({ decks: { ...decks, [name]: { ...decks[name], ...values } } });
    },
  });

  // What there is of a deck while Digital Deck runs, by its name.
  const open = new Map();

  // What there is of the deck called `name`, made anew: its settings, how often it was
  // changed, what there is to play of it, its playing, and what was on screen last.
  // `shown` is what was on screen in it until now, where that is remembered (the deck had
  // another name): what comes on screen from now on is remembered with it.
  function opened(name, shown = openShown()) {
    const foldersAllowed = (folders) => alone(name, folders, pinOf(name) !== null);
    // What is changed of the deck is counted, for the pages that show it. A picture
    // that is excluded, included again, deleted or rotated is so in its folder, for every deck
    // that shows it: each of them counts that.
    const changes = openChanges();
    const picturesChanged = () => { for (const each of open.values()) each.changes.mark(); };
    // And one that was given another name is the picture it was, in each of them.
    const pictureRenamed = (file, as) => {
      for (const each of open.values()) {
        each.shown.rename(file, as);
        each.playing.rename(file, as);
      }
    };
    const settings = openDeckSettings({ settings: settingsOf(name), baseDir, homeDir, env, converters, foldersAllowed, changed: changes.mark, picturesChanged, pictureRenamed, browseFrom, disk, rotatedAt });
    // The deck is played here, for all its screens (see playing.js), with what was kept
    // of it; what comes on screen is remembered for its Settings page, and what there
    // is to play is looked up no more often than it has to be (see listing.js).
    const playing = openPlaying({ kept: keptOf(name), onScreen: shown.show, toKeep: () => keepSoon(name), sizeOf: sizes.of });
    return { name, settings, shown, changes, playing, listing: openListing({ settings, changes, onLook: wanted }) };
  }

  // The deck called `name`. Null when there is none of that name.
  function get(name) {
    if (!Object.hasOwn(written(), name)) {
      open.delete(name);
      return null;
    }
    if (!open.has(name)) open.set(name, opened(name));
    return open.get(name);
  }

  // Whether what was given is the PIN of a deck that has one. A wrong PIN waits its turn,
  // and is refused.
  async function checked(name, pin) {
    if (samePin(pin, pinOf(name))) return;
    await refusals.wait();
    throw new WrongPin('That is not the PIN');
  }

  // Unlocks a deck with its PIN: for everyone, from now on.
  async function unlock(name, pin) {
    if (pinOf(name) === null) invalid(`The deck ${name} has no PIN`);
    await checked(name, pin);
    unlockedAt.set(name, now());
  }

  // Locks a deck that has a PIN, for everyone. (That takes no PIN: who can reach the
  // deck may close it.)
  function lock(name) {
    if (pinOf(name) === null) invalid(`The deck ${name} has no PIN`);
    unlockedAt.delete(name);
  }

  // Puts a PIN in front of a deck, or another one in the place of the one it has: that
  // only with the PIN it has (`current`), as the deck is open to everyone while it is
  // unlocked. A deck that is given its first PIN is unlocked, until it is locked.
  async function setPin(name, pin, current) {
    const decks = written();
    if (!isPin(pin)) invalid('A PIN is 4 to 12 digits');
    const first = pinOf(name) === null;
    if (first) alone(name, get(name).settings.places(), true);
    else await checked(name, current);
    file.change({ decks: { ...decks, [name]: { ...decks[name], pin } } });
    if (first) unlockedAt.set(name, now());
  }

  // Takes the PIN of a deck away, with the PIN: the deck is open to everyone then.
  async function removePin(name, current) {
    if (pinOf(name) === null) invalid(`The deck ${name} has no PIN`);
    await checked(name, current);
    const decks = written();
    const { pin, ...others } = decks[name];
    file.change({ decks: { ...decks, [name]: others } });
    unlockedAt.delete(name);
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
  // in the place it had among the decks, and what it has shown goes with it. A deck with
  // a PIN is renamed only with its PIN; it is as open at its new name as it was: the PIN
  // that renames it does not unlock it.
  async function rename(name, newName, pin) {
    if (!Object.hasOwn(written(), name)) invalid(noDeckCalled(name));
    free(newName);
    if (pinOf(name) !== null) await checked(name, pin);
    // What it has shown is written down, and goes with it: the file is called as the deck is.
    if (waiting.has(name)) keepNow(name);
    file.change({ decks: Object.fromEntries(Object.entries(written()).map(([each, settings]) => [each === name ? newName : each, settings])) });
    if (statSync(keptAt(name), { throwIfNoEntry: false })) renameSync(keptAt(name), keptAt(newName));
    // What its screens showed is remembered at its new name, and what they show from now on with it.
    const was = open.get(name);
    open.delete(name);
    if (was) open.set(newName, opened(newName, was.shown));
    if (unlockedAt.has(name)) unlockedAt.set(newName, unlockedAt.get(name));
    unlockedAt.delete(name);
  }

  // Takes a deck away: its settings, and what was remembered of it. Its pictures and
  // their folders are not touched. A deck with a PIN is taken away only with its PIN.
  async function remove(name, pin) {
    if (!Object.hasOwn(written(), name)) invalid(noDeckCalled(name));
    if (pinOf(name) !== null) await checked(name, pin);
    const { [name]: gone, ...others } = written();
    file.change({ decks: others });
    open.delete(name);
    unlockedAt.delete(name);
    // Nothing is kept of what it has shown.
    clearTimeout(waiting.get(name));
    waiting.delete(name);
    rmSync(keptAt(name), { force: true });
  }

  return {
    names: () => Object.keys(written()),
    get,
    add,
    rename,
    remove,
    sizes,
    // Whether a deck has a PIN; and whether it is locked, which it is for everyone.
    hasPin: (name) => pinOf(name) !== null,
    // How many digits the PIN of a deck has; null where it has none. (A page that asks
    // for the PIN is told: it unlocks at the last digit.)
    pinLength: (name) => pinOf(name)?.length ?? null,
    locked,
    lockState,
    unlock,
    lock,
    setPin,
    removePin,
    // Looks over the file and the settings of every deck, and over what is kept of what
    // each has shown; an error when something in it cannot be.
    check() {
      for (const name of Object.keys(written())) get(name).settings.values();
    },
    // Writes down what the decks have shown, for when Digital Deck stops.
    close() {
      for (const name of [...waiting.keys()]) keepNow(name);
    },
  };
}
