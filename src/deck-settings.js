// What is set about a deck on this computer: the folders the pictures are in, how long
// each picture is shown, and whether they are shuffled. And the deck that is made of it:
// the pictures of those folders that are not excluded, and the file of each. Which
// pictures are excluded is kept in the picture folders themselves (see excluded.js).
// Where the settings are kept is said by who opens them (see decks.js).
import { basename, dirname, extname, join, sep } from 'node:path';
import { ToolFailed } from './converters.js';
import { PLAIN_DISK } from './disk.js';
import { EXCLUDED_LIST, filesNamedBy, listsOver, putOnList, renameOnLists, takeOffLists } from './excluded.js';
import { foldersIn } from './folders.js';
import { FileBody } from './http.js';
import { resolveDir, withFoldersIn } from './paths.js';
import { PICTURE_TYPES, endingOf, picturesIn, pictureAt } from './pictures.js';
import { turnedJpeg } from './turn-jpeg.js';
import { ValidationError, invalid } from './validation.js';

// The settings: what each is until it is set, whether a value can be one, and what to say
// of a value that cannot. And whether it is of how the deck is shown on a screen
// (`display`): where the pictures are put, how, and how they move there. Those are what
// a page that shows the deck is told (see `displayOf`): a setting that is marked so is
// told, and no other.
const SETTINGS = {
  // The folders the pictures are in, each as the person wrote it (see paths.js for what
  // can be written). A folder is meant alone, with the pictures that are in it itself;
  // one that ends in /** is meant with the folders in it.
  pictureDirs: {
    unset: [],
    fits: (value) => Array.isArray(value) && value.every((each) => typeof each === 'string' && each.trim() !== ''),
    form: 'The picture folders have to be a list of folders, each written out',
  },
  // A deck with a PIN that was unlocked (see decks.js) locks by itself when this time is
  // up, counted from when it was unlocked. None until it is set: it then stays unlocked
  // until it is locked, or Digital Deck is started anew.
  lockAfterSeconds: {
    unset: null,
    fits: (value) => value === null || (Number.isInteger(value) && value >= 1 && value <= 2592000),
    form: 'The time after which the deck locks by itself has to be a whole number of seconds from 1 to 2592000 (30 days), or nothing for never',
  },
  // The resolution of the screen that the deck is made for: so many pixels wide and high.
  // The pictures are put in a space of that size, which a screen shows as large as fits
  // its window (see public/stage.js). None until it is set: the space is then the window.
  targetResolution: {
    unset: null,
    fits: (value) => value === null || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join() === 'height,width' && [value.width, value.height].every((pixels) => Number.isInteger(pixels) && pixels >= 1 && pixels <= 16384)),
    form: 'The Target Resolution has to be a width and a height, each a whole number of pixels from 1 to 16384, or neither',
    display: true,
  },
  // Whether what is outside that space is shown as such, where a window is another shape
  // than the space: grey, where it is dark otherwise, to see where the screen of that
  // resolution ends. (Without a target resolution there is nothing outside.)
  showBorder: {
    unset: false,
    fits: (value) => typeof value === 'boolean',
    form: 'showBorder has to be true or false',
    display: true,
  },
  // Whether two pictures are put on the screen side by side: a picture that leaves the
  // screen dark is given a second one there, where one fits (see pairing.js). It takes
  // a target resolution: the screen that the two are put on is the space of that. So it
  // is switched on only where the deck has one, and off with a target resolution that
  // is taken away (see `set`).
  sideBySide: {
    unset: false,
    fits: (value) => typeof value === 'boolean',
    form: 'sideBySide has to be true or false',
  },
  // How a picture is put on the screen (see public/fit.js). Whole, with the screen dark
  // where the picture does not reach, until the deck may do one of two things about the
  // dark, each of them only within its maximum, of a hundred; null is no maximum.
  // Filling the screen: the picture is stretched, the way in which it leaves the screen
  // dark, until the dark is gone. Nothing of it is cut away. The maximum is how much of
  // the screen may be dark to be filled so, both sides together.
  fillScreen: {
    unset: false,
    fits: (value) => typeof value === 'boolean',
    form: 'fillScreen has to be true or false',
    display: true,
  },
  fillScreenMaxPercent: {
    unset: null,
    fits: (value) => value === null || (typeof value === 'number' && value >= 0 && value <= 100),
    form: 'The maximum of Fill Screen has to be a number of percent from 0 to 100, or nothing for no limit',
    display: true,
  },
  // Cropping: the picture is made larger, in its own shape, until the dark is gone, and
  // what of it is outside the screen then is cut away. The maximum is how much of the
  // picture may be cut away so. It is for the pictures that are not stretched: filling
  // the screen comes first.
  crop: {
    unset: false,
    fits: (value) => typeof value === 'boolean',
    form: 'crop has to be true or false',
    display: true,
  },
  cropMaxPercent: {
    unset: null,
    fits: (value) => value === null || (typeof value === 'number' && value >= 0 && value <= 100),
    form: 'The maximum of Crop has to be a number of percent from 0 to 100, or nothing for no limit',
    display: true,
  },
  // How long each picture is shown.
  secondsPerPicture: {
    unset: 10,
    fits: (value) => Number.isInteger(value) && value >= 1 && value <= 86400,
    form: 'The time per picture has to be a whole number of seconds from 1 to 86400 (24 hours)',
  },
  // The Ken Burns effect (see public/motion.js): a picture that moves while it is shown.
  // Whether it is switched on: switched off, the pictures stand still, and what else is
  // set of it is kept as it is.
  kenBurns: {
    unset: true,
    fits: (value) => typeof value === 'boolean',
    form: 'kenBurns has to be true or false',
    display: true,
  },
  // How much larger than it fits the window a picture is shown then, in parts of a
  // hundred, which is also how far it goes; and how fast it moves, across and up and
  // down, in pixels a second. With no speed it stands still, and is shown whole.
  kenBurnsZoomPercent: {
    unset: 15,
    fits: (value) => typeof value === 'number' && value >= 0 && value <= 100,
    form: 'The Ken Burns zoom has to be a number of percent from 0 to 100',
    display: true,
  },
  kenBurnsHorizontalPixelsPerSecond: {
    unset: 0,
    fits: (value) => typeof value === 'number' && value >= 0 && value <= 1000,
    form: 'The Ken Burns timing, horizontal, has to be a number of pixels per second from 0 to 1000',
    display: true,
  },
  kenBurnsVerticalPixelsPerSecond: {
    unset: 0,
    fits: (value) => typeof value === 'number' && value >= 0 && value <= 1000,
    form: 'The Ken Burns timing, vertical, has to be a number of pixels per second from 0 to 1000',
    display: true,
  },
  // Whether the pictures come in an order of chance, or in that of their folders and names.
  shuffle: {
    unset: true,
    fits: (value) => typeof value === 'boolean',
    form: 'shuffle has to be true or false',
  },
};
// Until the excluded pictures were kept in the picture folders, they were a setting of
// this name: a list of files.
const EXCLUDED_BEFORE = 'excluded';

// The folder that deleted pictures are moved into, in the picture folder they were in.
// Its name starts with a dot, so what is in it is hidden: no picture of the folder.
const DELETED_DIR = '.digital-deck-deleted';

// A time as it is written in the name of a file, by the clock of this computer, to the
// thousandth of a second: 2027-01-02 14.30.05.123. (A colon cannot be in the name of a
// file everywhere.)
function stampOf(ms) {
  const at = new Date(ms);
  const digits = (value, many = 2) => String(value).padStart(many, '0');
  return `${at.getFullYear()}-${digits(at.getMonth() + 1)}-${digits(at.getDate())} ${[at.getHours(), at.getMinutes(), at.getSeconds()].map((each) => digits(each)).join('.')}.${digits(at.getMilliseconds(), 3)}`;
}
// What a file is called among the deleted: with when it came there behind its name, and
// its ending as it was: boat.png is "boat - 2027-01-02 14.30.05.123.png".
const stamped = (name, ms) => `${basename(name, extname(name))} - ${stampOf(ms)}${extname(name)}`;

// A picture that can have lost something when it was rotated says so in its name, before
// its ending: boat.heic is "boat-LOSSY.heic" from then on, however often it is rotated.
const LOSSY = '-LOSSY';
const asLossy = (file) => {
  const name = basename(file, extname(file));
  return name.endsWith(LOSSY) ? file : join(dirname(file), `${name}${LOSSY}${extname(file)}`);
};

// The ways a picture can be rotated, a quarter each.
const DIRECTIONS = ['left', 'right'];

// The names of the settings of a deck.
export const SETTING_NAMES = Object.keys(SETTINGS);

// What a page that shows a deck is told of what is set of the deck (`how`: its settings,
// as they are): how the deck is shown on a screen.
export const displayOf = (how) => Object.fromEntries(Object.entries(SETTINGS).filter(([, { display }]) => display === true).map(([name]) => [name, how[name]]));

// `settings` is where the settings are kept: what is written there under a name (`value`),
// a way to change some of it (`change`), and what it is, for saying where something wrong
// was found (`where`). `baseDir`, `homeDir` and `env` are what a written folder is
// resolved with. `converters` is what converts the pictures that a browser cannot show
// (see converters.js). `foldersAllowed` is asked before folders are taken, with where
// each is: it refuses, with a ValidationError, those that this deck may not have (see
// decks.js, which knows of the other decks). `changed` is told each time a setting of the
// deck was changed, and `picturesChanged` each time a picture was excluded, taken in
// again, deleted or rotated: that is so for whoever shows the folder, not for this deck alone.
// (Where none is given, `changed` is told of that too.) `browseFrom` is the folder that
// looking for a folder starts in: the home folder, until another is named. `disk` is the
// disk as Digital Deck sees the pictures on it (see disk.js): where the folders of a
// server are mapped under a folder, a path is one of the server all the way, here and in
// what is said and kept, and the disk knows where it really is. `rotatedAt` is when a
// picture was rotated last, by its file, for as long as Digital Deck runs: it is the same
// for every deck. `pictureRenamed` is told when a picture has another file than it had (the
// one it had, and the one it has), before `picturesChanged` is. `now` tells the time, in milliseconds.
export function openDeckSettings({ settings, baseDir, homeDir, env, converters, foldersAllowed = () => {}, changed = () => {}, picturesChanged = changed, pictureRenamed = () => {}, browseFrom = homeDir, disk = PLAIN_DISK, rotatedAt = new Map(), now = Date.now }) {
  const locate = (written) => resolveDir(written, { baseDir, homeDir, env });
  const isDirectory = (path) => Boolean(disk.statSync(path, { throwIfNoEntry: false })?.isDirectory());

  // The endings of the files that are pictures here now: those a browser shows, and those
  // that a tool of this computer converts. The others are passed over.
  const pictureEndings = async () => [...Object.keys(PICTURE_TYPES), ...(await converters.endings())];

  // Every setting as the file has it, or as it is until it is set. A file that was written
  // by hand may hold what cannot be a setting: that is an error, not something to make do with.
  function stored() {
    // Excluded pictures that are still named here would be shown again, were they passed
    // over. (A list that names none was left behind empty: there is nothing in it to lose.)
    const before = settings.value(EXCLUDED_BEFORE);
    if (before !== undefined && !(Array.isArray(before) && before.length === 0)) {
      throw new Error(`${settings.where} still names excluded pictures, under "${EXCLUDED_BEFORE}". They are kept in the picture folders now, those of each folder in a list at its top (${EXCLUDED_LIST}). `
        + 'Move them there with: node src/move-excluded.js (with Docker: ./compose run --rm deck node src/move-excluded.js). '
        + `Or take "${EXCLUDED_BEFORE}" out of the file, to have those pictures shown again.`);
    }
    return Object.fromEntries(Object.entries(SETTINGS).map(([name, { unset, fits, form }]) => {
      const written = settings.value(name);
      if (written === undefined) return [name, unset];
      if (!fits(written)) throw new Error(`${settings.where} has a ${name} that cannot be one. ${form}`);
      return [name, written];
    }));
  }

  // Where a folder that was written is on this computer, and whether the folders in it
  // are meant too. A ValidationError when that cannot be told here.
  const place = (written) => ({ directory: locate(written), withFoldersIn: withFoldersIn(written) });

  // A folder as it was written: where that is on this computer, whether the folders in it
  // are meant too, the pictures in it (the files with one of `endings`), and the lists
  // that say which of them are excluded; or the problem with it (it cannot be found here,
  // is not there, cannot be read, or has a list of excluded pictures that cannot be one).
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
      const pictures = await picturesIn(at.directory, endings, { ...at, disk });
      return { written, ...at, pictures, lists: listsOver(at.directory, pictures, { ...at, disk }), problem: null };
    } catch (error) {
      if (error instanceof ValidationError) return withProblem(error.message);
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
  // from a browser, and are not trusted to be pictures.
  async function pictures(files) {
    const { pictureDirs } = stored();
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
      const picture = { file, folder: null, path: null, excluded: false };
      if (typeof file !== 'string') return picture;
      for (const [folder, at] of places.entries()) {
        if (at === null || !file.startsWith(at.directory + sep)) continue;
        const path = file.slice(at.directory.length + 1).split(sep).join('/');
        if (await pictureAt(at.directory, path, endings, { ...at, disk }) !== null) return { file, folder, path, excluded: filesNamedBy(listsOver(at.directory, [path], { ...at, disk })).includes(file) };
      }
      return picture;
    }));
  }

  // The excluded pictures of `folders` (each as `look` tells it): every file that a list
  // names, with where it is among the folders (nowhere, when it is no picture of its
  // folder: not there any more, or in a folder of it that is not meant), and with the
  // lists that name it, each as the file it is. They come in the order they were excluded
  // in, as far as that is known: the lists by when they were written, the pictures of a
  // list as it has them. A file that two lists name comes once, with both.
  function excludedOf(folders) {
    const lists = folders.flatMap((folder, index) => (folder.lists ?? []).map((list) => ({ list, folder: index })))
      .sort((a, b) => a.list.writtenMs - b.list.writtenMs);
    const picturesOf = folders.map((folder) => new Set(folder.pictures ?? []));
    const named = new Map();
    for (const { list, folder } of lists) {
      for (const file of filesNamedBy([list])) {
        const path = file.slice(folders[folder].directory.length + 1).split(sep).join('/');
        const lists = [...(named.get(file)?.lists ?? []), list.file];
        named.delete(file);
        named.set(file, picturesOf[folder].has(path) ? { file, folder, path, lists } : { file, folder: null, path: null, lists });
      }
    }
    return [...named.values()];
  }

  // The settings as the Settings page shows them: each folder with where it is on this
  // computer and how many pictures it holds, or the problem with it; each excluded
  // picture with where it is among the folders (nowhere, when it is not there any more).
  // With them comes what was counted as a picture (the endings of the files that are
  // shown), what converts the kinds of picture that a browser cannot show, what rotates
  // those that take a tool for it, and the name
  // of the folder that deleted pictures are moved into.
  async function describe() {
    const { pictureDirs, ...others } = stored();
    const folders = await lookAtAll(pictureDirs);
    return {
      pictureDirs: folders.map(({ lists, ...folder }) => ({ ...folder, pictures: folder.pictures?.length ?? null })),
      ...others,
      excluded: excludedOf(folders),
      pictureEndings: await pictureEndings(),
      converters: await converters.status(),
      rotating: await converters.rotating(),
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
    // Side-by-side takes a target resolution: it is not switched on without one, and a
    // deck whose target resolution is taken away has it switched off with that.
    const change = { ...input };
    const target = Object.hasOwn(input, 'targetResolution') ? input.targetResolution : stored().targetResolution;
    if (target === null) {
      if (input.sideBySide === true) invalid('Side-by-side takes a Target Resolution: set that first');
      if (Object.hasOwn(input, 'targetResolution')) change.sideBySide = false;
    }
    settings.change(Object.hasOwn(change, 'pictureDirs') ? { ...change, pictureDirs: await checkedFolders(change.pictureDirs) } : change);
    return describe();
  }

  // What there is to play: every picture that is not excluded, as the file it is, the
  // folder it is in (its place among the folders) and its path in that folder; and how
  // the pictures are shown. A folder with a problem stops it all: the pictures of the
  // others are not shown as if they were the deck.
  async function playable() {
    const { pictureDirs, ...others } = stored();
    const folders = await lookAtAll(pictureDirs);
    for (const folder of folders) if (folder.problem) invalid(`${folder.problem}. See the picture folders under Settings.`);
    const leftOut = new Set(folders.flatMap((folder) => filesNamedBy(folder.lists)));
    const ofFolder = (folder, index) => folder.pictures.map((path) => ({ file: join(folder.directory, ...path.split('/')), folder: index, path }));
    return { pictures: folders.flatMap(ofFolder).filter(({ file }) => !leftOut.has(file)), ...others };
  }

  // What there is to show, as a page is told it: the same, each picture as its folder
  // and its path alone.
  async function deck() {
    const { pictures, ...others } = await playable();
    return { pictures: pictures.map(({ folder, path }) => ({ folder, path })), ...others };
  }

  // The file of the picture that the deck names so (also of one that is excluded: it is
  // still a picture of its folder); null when there is none.
  async function fileOf(folder, at) {
    const { pictureDirs } = stored();
    if (!Number.isInteger(folder) || folder < 0 || folder >= pictureDirs.length) return null;
    const { directory, ...which } = place(pictureDirs[folder]);
    return pictureAt(directory, at, await pictureEndings(), { ...which, disk });
  }

  // What to send for that picture; null when there is none. A picture that a browser
  // shows is sent as it is; of another kind, its JPEG copy is sent, which is made now
  // when there is none yet.
  async function picture(folder, at) {
    const found = await fileOf(folder, at);
    if (found === null) return null;
    const type = PICTURE_TYPES[endingOf(found)];
    // (What is sent, and what is converted, is the file where it really is.)
    return type ? new FileBody(disk.real(found), type) : new FileBody(await converters.converted(disk.real(found)), 'image/jpeg');
  }

  // The picture at `file`, which has to be one of the folders that are set.
  async function pictureOfTheFolders(file) {
    const [found] = await pictures([file]);
    if (found.folder === null) invalid(`${file} is not a picture of the folders that are set`);
    return found;
  }

  // Leaves the picture at `file` out from now on: it is put on the list of the excluded
  // of its picture folder, at the top of that folder. Its file is left alone.
  async function exclude(file) {
    const { folder, path: at, excluded } = await pictureOfTheFolders(file);
    if (excluded) return;
    const directory = locate(stored().pictureDirs[folder]);
    try {
      putOnList(directory, at, disk);
    } catch (error) {
      // What the file system refuses (a folder that may only be read) has a code.
      if (typeof error.code !== 'string') throw error;
      invalid(`${file} could not be excluded: the list of the excluded pictures of its folder, ${join(directory, EXCLUDED_LIST)}, could not be written: ${error.message}`);
    }
  }

  // Takes `file` off those of `lists` that name it, and says whether one did.
  function offTheLists(lists, file) {
    try {
      return takeOffLists(lists, file, disk);
    } catch (error) {
      if (typeof error.code !== 'string') throw error;
      return invalid(`${file} could not be taken off the list of the excluded pictures of its folder: ${error.message}`);
    }
  }

  // Takes `file` off every list of the picture folders that names it: the picture is of
  // the deck again. (A file that is not there any more is taken off the same way.)
  async function include(file) {
    const lists = (await lookAtAll(stored().pictureDirs)).flatMap((folder) => folder.lists ?? []);
    if (!offTheLists(lists, file)) invalid(`${file} is not excluded`);
  }

  // Moves the file of the picture at `at` in the picture folder `directory` out of the way,
  // into the folder of the deleted there: under the path it had, with the time behind its
  // name. Nothing among the deleted is written over. Gives where the file is now.
  async function putAmongTheDeleted(file, directory, at) {
    const to = join(directory, DELETED_DIR, ...at.split('/').slice(0, -1), stamped(basename(file), now()));
    if (disk.lstatSync(to, { throwIfNoEntry: false })) invalid(`${file} is among the deleted already, as ${to}: move that one away first`);
    try {
      await disk.mkdir(dirname(to), { recursive: true });
      await disk.rename(file, to);
    } catch (error) {
      // What the file system refuses (a folder that may only be read) has a code.
      if (typeof error.code !== 'string') throw error;
      invalid(`${file} could not be moved to ${to}: ${error.message}`);
    }
    return to;
  }

  // Deletes the picture at `file` as far as the deck goes: its file is put among the
  // deleted, and nothing is erased. Gives where the file is now.
  async function discard(file) {
    const { folder, path: at } = await pictureOfTheFolders(file);
    const { directory, ...which } = place(stored().pictureDirs[folder]);
    // The lists that count for it are looked for while it is still a picture of its folder.
    const lists = listsOver(directory, [at], { ...which, disk });
    const to = await putAmongTheDeleted(file, directory, at);
    // It is no longer there to be excluded.
    offTheLists(lists, file);
    return to;
  }

  // What the file of the picture at `file` is to hold once it is turned a quarter in
  // `direction` (`bytes`), and whether it can have lost something by it (`lossy`). A JPEG says how it is turned, and only that is changed (see
  // turn-jpeg.js); a picture of another kind is written anew, by a tool.
  async function turned(file, direction) {
    const ending = endingOf(file);
    if (PICTURE_TYPES[ending] === 'image/jpeg') {
      const bytes = turnedJpeg(await disk.readFile(file), direction) ?? invalid(`${file} could not be rotated: it cannot be read as a JPEG`);
      return { bytes, lossy: false };
    }
    try {
      return await converters.rotated(disk.real(file), direction) ?? invalid(`${file} cannot be rotated: no tool on this computer rotates .${ending} pictures. What it takes is said on the Settings page, under Supported file types`);
    } catch (error) {
      if (!(error instanceof ToolFailed)) throw error;
      console.error(error.message);
      return invalid(`${file} could not be rotated: the tool that rotates .${ending} pictures on this computer failed on it. The log of Digital Deck says why`);
    }
  }

  // Rotates the picture at `file` a quarter to the left or to the right, for good: what it
  // is then takes the place of its file, which is put among the deleted as it was. Where it
  // can have lost something by it, it is called so (see `asLossy`), and is the same picture
  // all the same: excluded, where it was. Gives the file that it is (`file`), and where the
  // one that it was is now (`movedTo`).
  async function rotate(file, direction) {
    if (!DIRECTIONS.includes(direction)) invalid(`A picture is rotated to the ${DIRECTIONS.join(' or to the ')}`);
    const { folder, path: at } = await pictureOfTheFolders(file);
    const { directory, ...which } = place(stored().pictureDirs[folder]);
    // (Written beside the picture first, hidden: so the picture is away only for as long
    // as it takes to call one file by another name.)
    const beside = join(dirname(file), `.digital-deck-rotated ${stampOf(now())}${extname(file)}`);
    try {
      const { bytes, lossy } = await turned(file, direction);
      await disk.writeFile(beside, bytes, { flag: 'wx' });
      // Who may read and write the picture is who might before.
      await disk.chmod(beside, (await disk.stat(file)).mode & 0o777);
      const rotated = lossy ? asLossy(file) : file;
      if (rotated !== file && disk.lstatSync(rotated, { throwIfNoEntry: false })) invalid(`${file} could not be rotated: it would be called ${rotated}, and there is one already`);
      const lists = listsOver(directory, [at], { ...which, disk });
      const movedTo = await putAmongTheDeleted(file, directory, at);
      try {
        await disk.rename(beside, rotated);
      } catch (error) {
        // The picture is put back where it was: it is not rotated, and not gone.
        await disk.rename(movedTo, file);
        throw error;
      }
      rotatedAt.set(rotated, now());
      if (rotated !== file) {
        renameOnLists(lists, file, rotated, disk);
        pictureRenamed(file, rotated);
      }
      return { file: rotated, movedTo };
    } catch (error) {
      await disk.rm(beside, { force: true });
      // What the file system refuses (a folder that may only be read) has a code.
      if (typeof error.code !== 'string') throw error;
      return invalid(`${file} could not be rotated: ${error.message}`);
    }
  }

  // Looks into a folder of this computer, for a picture folder to be chosen by going to
  // it (see folders.js): the folder at `written`, a full path, or the one that looking
  // starts in, where none is named. The pictures counted are those of this deck.
  const lookInto = async (written) => foldersIn(written === '' ? browseFrom : written, await pictureEndings(), disk);

  // What changes the deck says so once it is done (and not when it was refused), to
  // whoever is to be told of it (`tell`).
  const telling = (change, tell) => async (...given) => {
    const done = await change(...given);
    tell();
    return done;
  };

  return {
    // Every setting as it is now; an error when the file holds what cannot be one.
    values: stored,
    places,
    describe,
    set: telling(set, changed),
    deck,
    playable,
    pictures,
    // The pictures that are excluded now, in the order they were excluded in.
    excluded: async () => excludedOf(await lookAtAll(stored().pictureDirs)),
    fileOf,
    picture,
    foldersIn: lookInto,
    exclude: telling(exclude, picturesChanged),
    include: telling(include, picturesChanged),
    discard: telling(discard, picturesChanged),
    rotate: telling(rotate, picturesChanged),
    // When the picture at `file` was rotated last, since Digital Deck was started; null where it was not.
    rotatedAt: (file) => rotatedAt.get(file) ?? null,
  };
}
