// What is set about the deck on this computer, kept in its settings file: the folders the
// pictures are in, how long each picture is shown, and whether they are shuffled. And the
// deck that is made of it: the pictures of those folders, and the file of each.
import { statSync } from 'node:fs';
import { sep } from 'node:path';
import { FileBody, readJson } from './http.js';
import { resolveDir } from './paths.js';
import { PICTURE_TYPES, endingOf, picturesIn, pictureAt } from './pictures.js';
import { openSettingsFile } from './settings-file.js';
import { ValidationError, invalid } from './validation.js';

// The settings: what each is until it is set, whether a value can be one, and what to say
// of a value that cannot.
const SETTINGS = {
  // The folders the pictures are in, each as the person wrote it (see paths.js for what can be written).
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
  // Whether the pictures come in an order of chance, or in that of their folders and names.
  shuffle: {
    unset: true,
    fits: (value) => typeof value === 'boolean',
    form: 'shuffle has to be true or false',
  },
};

const isDirectory = (path) => Boolean(statSync(path, { throwIfNoEntry: false })?.isDirectory());

// `path` is the settings file; `baseDir`, `homeDir` and `env` are what a written folder is
// resolved with. `converters` is what converts the pictures that a browser cannot show
// (see converters.js).
export function openDeckSettings({ path, baseDir, homeDir, env, converters }) {
  const locate = (written) => resolveDir(written, { baseDir, homeDir, env });
  const file = openSettingsFile(path);

  // The endings of the files that are pictures here now: those a browser shows, and those
  // that a tool of this computer converts. The others are passed over.
  const pictureEndings = async () => [...Object.keys(PICTURE_TYPES), ...(await converters.endings())];

  // Every setting as the file has it, or as it is until it is set. A file that was written
  // by hand may hold what cannot be a setting: that is an error, not something to make do with.
  const stored = () => Object.fromEntries(Object.entries(SETTINGS).map(([name, { unset, fits, form }]) => {
    const written = file.value(name);
    if (written === undefined) return [name, unset];
    if (!fits(written)) throw new Error(`The settings file ${file.path} has a ${name} that cannot be one. ${form}`);
    return [name, written];
  }));

  // A folder as it was written: where that is on this computer and the pictures in it
  // (the files with one of `endings`), or the problem with it (it cannot be found here, is
  // not there, cannot be read).
  async function look(written, endings) {
    const withProblem = (directory, problem) => ({ written, directory, pictures: null, problem });
    let directory;
    try {
      directory = locate(written);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      return withProblem(null, error.message);
    }
    if (!isDirectory(directory)) return withProblem(directory, `The folder ${directory} does not exist`);
    try {
      return { written, directory, pictures: await picturesIn(directory, endings), problem: null };
    } catch (error) {
      // What the file system refuses (no permission, a disk that is gone) has a code.
      if (typeof error.code !== 'string') throw error;
      return withProblem(directory, `The folder ${directory} cannot be read: ${error.message}`);
    }
  }
  async function lookAtAll(pictureDirs) {
    const endings = await pictureEndings();
    return Promise.all(pictureDirs.map((written) => look(written, endings)));
  }

  // The settings as the Settings page shows them: each folder with where it is on this
  // computer and how many pictures it holds, or the problem with it. With them comes what
  // was counted as a picture (the endings of the files that are shown), and what converts
  // the kinds of picture that a browser cannot show.
  async function describe() {
    const { pictureDirs, ...others } = stored();
    const folders = await lookAtAll(pictureDirs);
    return {
      pictureDirs: folders.map((folder) => ({ ...folder, pictures: folder.pictures?.length ?? null })),
      ...others,
      pictureEndings: await pictureEndings(),
      converters: await converters.status(),
    };
  }

  // The folders a person gave, as they are kept: each has to be there to be read, and
  // none may hold another, whose pictures would then be shown twice.
  async function checkedFolders(given) {
    const folders = await lookAtAll(given.map((each) => each.trim()));
    for (const folder of folders) if (folder.problem) invalid(folder.problem);
    for (const folder of folders) {
      const others = folders.filter((other) => other !== folder);
      if (others.some((other) => other.directory === folder.directory)) invalid(`The folder ${folder.directory} is there twice`);
      const around = others.find((other) => folder.directory.startsWith(other.directory + sep));
      if (around) invalid(`The folder ${folder.directory} is inside ${around.directory}, which is shown with all the folders in it`);
    }
    return folders.map((folder) => folder.written);
  }

  // Changes the settings that `input` names, and leaves the others. All of it is taken, or none.
  async function set(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) invalid('Send the settings to change');
    for (const [name, value] of Object.entries(input)) {
      if (!Object.hasOwn(SETTINGS, name)) invalid(`${name} is not a setting`);
      if (!SETTINGS[name].fits(value)) invalid(SETTINGS[name].form);
    }
    file.change(Object.hasOwn(input, 'pictureDirs') ? { ...input, pictureDirs: await checkedFolders(input.pictureDirs) } : input);
    return describe();
  }

  // What there is to show: every picture, as the folder it is in (its place among the
  // folders) and its path in that folder, and how the pictures are shown. A folder with a
  // problem stops it all: the pictures of the others are not shown as if they were the deck.
  async function deck() {
    const { pictureDirs, ...others } = stored();
    const folders = await lookAtAll(pictureDirs);
    for (const folder of folders) if (folder.problem) invalid(`${folder.problem}. Choose the picture folders under Settings.`);
    return { pictures: folders.flatMap((folder, index) => folder.pictures.map((picture) => ({ folder: index, path: picture }))), ...others };
  }

  // What to send for the picture that the deck names so; null when there is none. A
  // picture that a browser shows is sent as it is; of another kind, its JPEG copy is sent,
  // which is made now when there is none yet.
  async function picture(folder, at) {
    const { pictureDirs } = stored();
    if (!Number.isInteger(folder) || folder < 0 || folder >= pictureDirs.length) return null;
    const found = await pictureAt(locate(pictureDirs[folder]), at, await pictureEndings());
    if (found === null) return null;
    const type = PICTURE_TYPES[endingOf(found)];
    return type ? new FileBody(found, type) : new FileBody(await converters.converted(found), 'image/jpeg');
  }

  return {
    // Every setting as it is now; an error when the file holds what cannot be one.
    values: stored,
    describe,
    set,
    deck,
    picture,
    // What the server adds for the Settings page.
    routes: {
      'GET /api/settings': async () => [200, await describe()],
      'PUT /api/settings': async (req) => [200, await set(await readJson(req))],
    },
  };
}
