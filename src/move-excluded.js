// Run by hand, once, on a settings file of the time when the excluded pictures of a deck
// were kept in it (under "excluded", each as the file it is):
//
//   node src/move-excluded.js          (with Docker: ./compose run --rm deck node src/move-excluded.js)
//
// The excluded pictures are kept in the picture folders now, those of each folder in a
// list at its top (see excluded.js), and Digital Deck does not start on a settings file
// that still names some: they would be shown again. This puts each on the list of its
// picture folder and takes it out of the settings file. What it cannot put on a list is
// left in the file, and said. It is the settings file that Digital Deck itself would
// take (DECK_SETTINGS names another), and it can be run again.
import { join, sep } from 'node:path';
import { config } from './config.js';
import { openDisk } from './disk.js';
import { EXCLUDED_LIST, canBeListed, putOnList } from './excluded.js';
import { resolveDir, withFoldersIn } from './paths.js';
import { openSettingsFile } from './settings-file.js';
import { ValidationError } from './validation.js';

const { path, baseDir, homeDir, env, mappedPrefix } = config.settings;
// (Where the pictures are mapped under a folder, as in a container, the files are named
// without it, as Digital Deck names them: see disk.js.)
const disk = openDisk(mappedPrefix);
const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const say = (line) => console.log(line);

// Where the picture folders of a deck are on this computer, each with whether the folders
// in it are meant too: those that can be told here.
function placesOf(deck) {
  const written = Array.isArray(deck.pictureDirs) ? deck.pictureDirs.filter((each) => typeof each === 'string') : [];
  return written.flatMap((each) => {
    try {
      return [{ directory: resolveDir(each.trim(), { baseDir, homeDir, env }), withFoldersIn: withFoldersIn(each.trim()) }];
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      return [];
    }
  });
}

// The picture folder whose list is to name `file`, and the path of the file in it: the
// folder that shows the file, where one does; of several, the one nearest to it. Null
// when the file is in none of `places`.
function listFor(file, places) {
  const within = places.filter(({ directory }) => file.startsWith(directory + sep))
    .map((place) => ({ ...place, at: file.slice(place.directory.length + 1).split(sep).join('/') }))
    .filter(({ at }) => canBeListed(at))
    .sort((a, b) => b.directory.length - a.directory.length);
  return within.find(({ at, withFoldersIn: deep }) => deep || !at.includes('/')) ?? within[0] ?? null;
}

// Puts each of `files` on the list of its picture folder. Tells the lists that were
// written to, and the files that are on none, each with why.
function move(files, places) {
  const lists = new Set();
  const left = [];
  for (const file of files) {
    const found = listFor(file, places);
    if (found === null) {
      left.push({ file, why: 'it is in none of the picture folders of the deck' });
      continue;
    }
    const list = join(found.directory, EXCLUDED_LIST);
    try {
      putOnList(found.directory, found.at, disk);
      lists.add(list);
    } catch (error) {
      // A list that cannot be one says so itself; what the file system refuses has a code.
      if (!(error instanceof ValidationError) && typeof error.code !== 'string') throw error;
      left.push({ file, why: error instanceof ValidationError ? error.message : `the list ${list} could not be written: ${error.message}` });
    }
  }
  return { lists: [...lists], left };
}

function run() {
  const file = openSettingsFile(path);
  const { decks } = file.values();
  const naming = isPlain(decks) ? Object.entries(decks).filter(([, deck]) => isPlain(deck) && Object.hasOwn(deck, 'excluded')) : [];
  if (naming.length === 0) {
    say(`No deck in ${path} names excluded pictures: there is nothing to move.`);
    return 0;
  }
  // Nothing is changed while something of it cannot be made sense of.
  const unfit = naming.filter(([, deck]) => !Array.isArray(deck.excluded) || !deck.excluded.every((each) => typeof each === 'string'));
  if (unfit.length > 0) {
    for (const [name] of unfit) say(`${name}: what is under "excluded" in ${path} is not a list of files. Nothing was moved.`);
    return 1;
  }

  const after = { ...decks };
  let anyLeft = false;
  for (const [name, { excluded, ...others }] of naming) {
    const { lists, left } = move(excluded, placesOf(others));
    const moved = excluded.length - left.length;
    if (moved > 0) {
      say(`${name}: ${moved} excluded ${moved === 1 ? 'picture' : 'pictures'} moved to the ${lists.length === 1 ? 'list of their picture folder' : 'lists of their picture folders'}:`);
      for (const list of lists) say(`  ${list}`);
    }
    if (left.length > 0) {
      anyLeft = true;
      say(`${name}: ${left.length} ${left.length === 1 ? 'was' : 'were'} left in the settings file:`);
      for (const { file: each, why } of left) say(`  ${each}: ${why}`);
    }
    after[name] = left.length > 0 ? { ...others, excluded: left.map((each) => each.file) } : others;
  }
  file.change({ decks: after });
  if (anyLeft) say(`What was left is still under "excluded" in ${path}, and Digital Deck does not start on it. Take it out of the file by hand: those pictures are then shown again, where a deck has them.`);
  return anyLeft ? 1 : 0;
}

try {
  process.exitCode = run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
