// What is set about a deck on this computer: the folders the pictures are in, how long
// each picture is shown, whether they are shuffled, and which pictures are left out. And
// the deck that is made of it: the pictures of those folders, and the file of each.
// Where the settings are kept is said by who opens them (see decks.js).
import { lstatSync, statSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { foldersIn } from './folders.js';
import { FileBody } from './http.js';
import { resolveDir, withFoldersIn } from './paths.js';
import { PICTURE_TYPES, endingOf, picturesIn, pictureAt } from './pictures.js';
import { ValidationError, invalid } from './validation.js';

// The settings: what each is until it is set, whether a value can be one, and what to say
// of a value that cannot.
const SETTINGS = {
  // The folders the pictures are in, each as the person wrote it (see paths.js for what
  // can be written). A folder is meant alone, with the pictures that are in it itself;
  // one that ends in /** is meant with the folders in it.
  pictureDirs: {
    unset: [],
    fits: (value) => Array.isArray(value) && value.every((each) => typeof each === 'string' && each.trim() !== ''),
    form: 'The picture folders have to be a list of folders, each written out',
  },
  // How long each picture is shown.
  secondsPerPicture: {
    unset: 10,
    fits: (value) => Number.isInteger(value) && value >= 1 && value <= 86400,
    form: 'The time per picture has to be a whole number of seconds from 1 to 86400 (24 hours)',
  },
  // The Ken Burns effect (see public/motion.js): a picture that moves while it is shown.
  // How much larger than it fits the window it is shown then, in parts of a hundred,
  // which is also how far it goes; and how fast it moves, across and up and down, in
  // pixels a second. With no speed it stands still, and is shown whole.
  kenBurnsZoomPercent: {
    unset: 15,
    fits: (value) => typeof value === 'number' && value >= 0 && value <= 100,
    form: 'The Ken Burns zoom has to be a number of percent from 0 to 100',
  },
  kenBurnsHorizontalPixelsPerSecond: {
    unset: 0,
    fits: (value) => typeof value === 'number' && value >= 0 && value <= 1000,
    form: 'The Ken Burns timing, horizontal, has to be a number of pixels per second from 0 to 1000',
  },
  kenBurnsVerticalPixelsPerSecond: {
    unset: 0,
    fits: (value) => typeof value === 'number' && value >= 0 && value <= 1000,
    form: 'The Ken Burns timing, vertical, has to be a number of pixels per second from 0 to 1000',
  },
  // Whether the pictures come in an order of chance, or in that of their folders and names.
  shuffle: {
    unset: true,
    fits: (value) => typeof value === 'boolean',
    form: 'shuffle has to be true or false',
  },
  // The pictures that are left out of the deck, each as the file it is on this computer.
  // (They are put on the list and taken off it one at a time: see exclude and include.)
  excluded: {
    unset: [],
    fits: (value) => Array.isArray(value) && value.every((each) => typeof each === 'string' && each !== ''),
    form: 'The excluded pictures have to be a list of files',
  },
};

// The folder that deleted pictures are moved into, in the picture folder they were in.
// Its name starts with a dot, so what is in it is hidden: no picture of the folder.
const DELETED_DIR = '.digital-deck-deleted';

const isDirectory = (path) => Boolean(statSync(path, { throwIfNoEntry: false })?.isDirectory());

// The names of the settings of a deck.
export const SETTING_NAMES = Object.keys(SETTINGS);

// `settings` is where the settings are kept: what is written there under a name (`value`),
// a way to change some of it (`change`), and what it is, for saying where something wrong
// was found (`where`). `baseDir`, `homeDir` and `env` are what a written folder is
// resolved with. `converters` is what converts the pictures that a browser cannot show
// (see converters.js). `foldersAllowed` is asked before folders are taken, with where
// each is: it refuses, with a ValidationError, those that this deck may not have (see
// decks.js, which knows of the other decks). `changed` is told each time something of the
// deck was changed: a setting, or a picture that was excluded, taken in again or deleted.
// `browseFrom` is the folder that looking for a folder starts in: the home folder, until
// another is named.
export function openDeckSettings({ settings, baseDir, homeDir, env, converters, foldersAllowed = () => {}, changed = () => {}, browseFrom = homeDir }) {
  const locate = (written) => resolveDir(written, { baseDir, homeDir, env });

  // The endings of the files that are pictures here now: those a browser shows, and those
  // that a tool of this computer converts. The others are passed over.
  const pictureEndings = async () => [...Object.keys(PICTURE_TYPES), ...(await converters.endings())];

  // Every setting as the file has it, or as it is until it is set. A file that was written
  // by hand may hold what cannot be a setting: that is an error, not something to make do with.
  const stored = () => Object.fromEntries(Object.entries(SETTINGS).map(([name, { unset, fits, form }]) => {
    const written = settings.value(name);
    if (written === undefined) return [name, unset];
    if (!fits(written)) throw new Error(`${settings.where} has a ${name} that cannot be one. ${form}`);
    return [name, written];
  }));

  // Where a folder that was written is on this computer, and whether the folders in it
  // are meant too. A ValidationError when that cannot be told here.
  const place = (written) => ({ directory: locate(written), withFoldersIn: withFoldersIn(written) });

  // A folder as it was written: where that is on this computer, whether the folders in it
  // are meant too, and the pictures in it (the files with one of `endings`); or the
  // problem with it (it cannot be found here, is not there, cannot be read).
  async function look(written, endings) {
    let at;
    try {
      at = place(written);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      return { written, directory: null, withFoldersIn: false, pictures: null, problem: error.message };
    }
    const withProblem = (problem) => ({ written, ...at, pictures: null, problem });
    if (!isDirectory(at.directory)) return withProblem(`The folder ${at.directory} does not exist`);
    try {
      return { written, ...at, pictures: await picturesIn(at.directory, endings, at), problem: null };
    } catch (error) {
      // What the file system refuses (no permission, a disk that is gone) has a code.
      if (typeof error.code !== 'string') throw error;
      return withProblem(`The folder ${at.directory} cannot be read: ${error.message}`);
    }
  }
  async function lookAtAll(pictureDirs) {
    const endings = await pictureEndings();
    return Promise.all(pictureDirs.map((written) => look(written, endings)));
  }

  // Of each of `files`, the picture that it is: the folder it is in (its place among the
  // folders) and its path in that folder, and whether it is excluded. A file that is no
  // picture of the folders that are set has neither a folder nor a path. The files come
  // from a browser or from the settings file, and are not trusted to be pictures.
  async function pictures(files) {
    const { pictureDirs, excluded } = stored();
    const endings = await pictureEndings();
    // Where each folder is on this computer; null where that cannot be told.
    const places = pictureDirs.map((written) => {
      try {
        return place(written);
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        return null;
      }
    });
    return Promise.all(files.map(async (file) => {
      const picture = { file, folder: null, path: null, excluded: excluded.includes(file) };
      if (typeof file !== 'string') return picture;
      for (const [folder, at] of places.entries()) {
        if (at === null || !file.startsWith(at.directory + sep)) continue;
        const path = file.slice(at.directory.length + 1).split(sep).join('/');
        if (await pictureAt(at.directory, path, endings, at) !== null) return { ...picture, folder, path };
      }
      return picture;
    }));
  }

  // The settings as the Settings page shows them: each folder with where it is on this
  // computer and how many pictures it holds, or the problem with it; each excluded
  // picture with where it is among the folders (nowhere, when it is not there any more).
  // With them comes what was counted as a picture (the endings of the files that are
  // shown), what converts the kinds of picture that a browser cannot show, and the name
  // of the folder that deleted pictures are moved into.
  async function describe() {
    const { pictureDirs, excluded, ...others } = stored();
    const folders = await lookAtAll(pictureDirs);
    return {
      pictureDirs: folders.map((folder) => ({ ...folder, pictures: folder.pictures?.length ?? null })),
      ...others,
      excluded: (await pictures(excluded)).map(({ file, folder, path }) => ({ file, folder, path })),
      pictureEndings: await pictureEndings(),
      converters: await converters.status(),
      deletedDir: DELETED_DIR,
    };
  }

  // The folders a person gave, as they are kept: each has to be there to be read, and no
  // picture may be in two of them, as it would then be shown twice: a folder is not there
  // twice, and not inside one that is meant with the folders in it.
  async function checkedFolders(given) {
    const folders = await lookAtAll(given.map((each) => each.trim()));
    for (const folder of folders) if (folder.problem) invalid(folder.problem);
    for (const folder of folders) {
      const others = folders.filter((other) => other !== folder);
      if (others.some((other) => other.directory === folder.directory)) invalid(`The folder ${folder.directory} is there twice`);
      const around = others.find((other) => other.withFoldersIn && folder.directory.startsWith(other.directory + sep));
      if (around) invalid(`The folder ${folder.directory} is inside ${around.directory}, which is shown with all the folders in it`);
    }
    foldersAllowed(folders.map(({ directory, withFoldersIn: deep }) => ({ directory, withFoldersIn: deep })));
    return folders.map((folder) => folder.written);
  }

  // Where the folders that are set are on this computer, each with whether the folders in
  // it are meant too: those of them that can be told here.
  function places() {
    return stored().pictureDirs.flatMap((written) => {
      try {
        return [place(written)];
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        return [];
      }
    });
  }

  // Changes the settings that `input` names, and leaves the others. All of it is taken, or none.
  async function set(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) invalid('Send the settings to change');
    for (const [name, value] of Object.entries(input)) {
      if (!Object.hasOwn(SETTINGS, name)) invalid(`${name} is not a setting`);
      if (!SETTINGS[name].fits(value)) invalid(SETTINGS[name].form);
    }
    settings.change(Object.hasOwn(input, 'pictureDirs') ? { ...input, pictureDirs: await checkedFolders(input.pictureDirs) } : input);
    return describe();
  }

  // What there is to show: every picture that is not excluded, as the folder it is in
  // (its place among the folders) and its path in that folder, and how the pictures are
  // shown. A folder with a problem stops it all: the pictures of the others are not shown
  // as if they were the deck.
  async function deck() {
    const { pictureDirs, excluded, ...others } = stored();
    const folders = await lookAtAll(pictureDirs);
    for (const folder of folders) if (folder.problem) invalid(`${folder.problem}. Choose the picture folders under Settings.`);
    const leftOut = new Set(excluded);
    const shown = (folder) => folder.pictures.filter((path) => !leftOut.has(join(folder.directory, ...path.split('/'))));
    return { pictures: folders.flatMap((folder, index) => shown(folder).map((path) => ({ folder: index, path }))), ...others };
  }

  // The file of the picture that the deck names so (also of one that is excluded: it is
  // still a picture of its folder); null when there is none.
  async function fileOf(folder, at) {
    const { pictureDirs } = stored();
    if (!Number.isInteger(folder) || folder < 0 || folder >= pictureDirs.length) return null;
    const { directory, ...which } = place(pictureDirs[folder]);
    return pictureAt(directory, at, await pictureEndings(), which);
  }

  // What to send for that picture; null when there is none. A picture that a browser
  // shows is sent as it is; of another kind, its JPEG copy is sent, which is made now
  // when there is none yet.
  async function picture(folder, at) {
    const found = await fileOf(folder, at);
    if (found === null) return null;
    const type = PICTURE_TYPES[endingOf(found)];
    return type ? new FileBody(found, type) : new FileBody(await converters.converted(found), 'image/jpeg');
  }

  // The picture at `file`, which has to be one of the folders that are set.
  async function pictureOfTheFolders(file) {
    const [found] = await pictures([file]);
    if (found.folder === null) invalid(`${file} is not a picture of the folders that are set`);
    return found;
  }

  // Leaves the picture at `file` out of the deck from now on. Its file is left alone.
  async function exclude(file) {
    const { excluded } = await pictureOfTheFolders(file);
    if (!excluded) settings.change({ excluded: [...stored().excluded, file] });
  }

  // Takes `file` off the list of the excluded: the picture is of the deck again. (A file
  // that is not there any more is taken off the list the same way.)
  async function include(file) {
    const { excluded } = stored();
    if (!excluded.includes(file)) invalid(`${file} is not excluded`);
    settings.change({ excluded: excluded.filter((each) => each !== file) });
  }

  // Deletes the picture at `file` as far as the deck goes: the file is moved out of the
  // way, into a hidden folder of the picture folder it is in, under the path it had there.
  // Nothing is erased, and nothing among the deleted is written over. Gives where the file
  // is now.
  async function discard(file) {
    const { folder, path: at, excluded } = await pictureOfTheFolders(file);
    const to = join(locate(stored().pictureDirs[folder]), DELETED_DIR, ...at.split('/'));
    if (lstatSync(to, { throwIfNoEntry: false })) invalid(`${file} is among the deleted already, as ${to}: move that one away first`);
    try {
      await mkdir(dirname(to), { recursive: true });
      await rename(file, to);
    } catch (error) {
      // What the file system refuses (a folder that may only be read) has a code.
      if (typeof error.code !== 'string') throw error;
      invalid(`${file} could not be moved to ${to}: ${error.message}`);
    }
    // It is no longer there to be excluded.
    if (excluded) await include(file);
    return to;
  }

  // Looks into a folder of this computer, for a picture folder to be chosen by going to
  // it (see folders.js): the folder at `written`, a full path, or the one that looking
  // starts in, where none is named. The pictures counted are those of this deck.
  const lookInto = async (written) => foldersIn(written === '' ? browseFrom : written, await pictureEndings());

  // What changes the deck says so once it is done (and not when it was refused).
  const telling = (change) => async (...given) => {
    const done = await change(...given);
    changed();
    return done;
  };

  return {
    // Every setting as it is now; an error when the file holds what cannot be one.
    values: stored,
    places,
    describe,
    set: telling(set),
    deck,
    pictures,
    fileOf,
    picture,
    foldersIn: lookInto,
    exclude: telling(exclude),
    include: telling(include),
    discard: telling(discard),
  };
}
