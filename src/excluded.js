// The pictures of a picture folder that are left out: a list of them is kept in the
// folder itself, in a hidden file at its top, beside the folder of the deleted. So it
// goes where the folder goes (another computer, another place it is mounted at), and is
// the same for every deck that shows the folder.
//
//   [
//     "blurred.jpg",
//     "day 2/thumb.png"
//   ]
//
// Each picture is named by its path seen from the folder the list is in, written with /
// on every computer. The file can be written by hand.
import { basename, join } from 'node:path';
import { PLAIN_DISK } from './disk.js';
import { isHidden } from './pictures.js';
import { invalid } from './validation.js';

// Its name starts with a dot, so it is hidden: no picture of the folder.
export const EXCLUDED_LIST = '.digital-deck-excluded';

const HOLDS = 'a list of pictures, each as its path in the folder: ["blurred.jpg", "day 2/thumb.png"]';

// Whether `name` can name a picture of the folder a list is in: a path into it, of
// which no part is hidden (which is also every way of writing "here" and "up").
export const canBeListed = (name) => typeof name === 'string' && name.split('/').every((part) => part !== '' && !isHidden(part));

// The list in `directory`: where it is (the folder, and the file that the list is), the
// pictures it names, in the order they were put on it, and when it was written. Null when
// the folder has none. A list that cannot be
// one is something to correct: it is said which, and it is left as it is. `disk`, here
// and below, is the disk the folder is on, as Digital Deck sees it (see disk.js): the
// disk as it is, where none is said.
export function listIn(directory, disk = PLAIN_DISK) {
  const file = join(directory, EXCLUDED_LIST);
  const found = disk.lstatSync(file, { throwIfNoEntry: false });
  if (!found) return null;
  // (A link is not followed: what is written would be written elsewhere.)
  if (!found.isFile()) invalid(`${file} is not a file, as the list of the excluded pictures of a folder has to be`);
  let names;
  try {
    names = JSON.parse(disk.readFileSync(file, 'utf8'));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    invalid(`The list of excluded pictures ${file} cannot be read: ${error.message}. It holds ${HOLDS}`);
  }
  if (!Array.isArray(names) || !names.every(canBeListed)) invalid(`The list of excluded pictures ${file} does not hold ${HOLDS}`);
  return { directory, file, names, writtenMs: found.mtimeMs };
}

// A list is written anew with every change. One that names nothing is taken away.
function write(directory, names, disk) {
  const file = join(directory, EXCLUDED_LIST);
  if (names.length === 0) disk.rmSync(file, { force: true });
  // (Written whole: see disk.js. What it is written beside it as starts with a dot, as the
  // list does: it is no picture of the folder.)
  else disk.writeWholeSync(file, `${JSON.stringify(names, null, 2)}\n`);
}

// Puts the picture at `path` in `directory` on the list of that folder, where it is not on it.
export function putOnList(directory, path, disk = PLAIN_DISK) {
  // (A list with such a name on it could not be read again.)
  if (!canBeListed(path)) throw new Error(`${JSON.stringify(path)} cannot be on a list of excluded pictures: it is no path of a picture in ${directory}`);
  const names = listIn(directory, disk)?.names ?? [];
  if (!names.includes(path)) write(directory, [...names, path], disk);
}

// Takes the picture at `path` in `directory` off the list of that folder.
export function takeOffList(directory, path, disk = PLAIN_DISK) {
  const names = listIn(directory, disk)?.names ?? [];
  if (names.includes(path)) write(directory, names.filter((each) => each !== path), disk);
}

// The lists that count for the pictures at `paths` in `directory`: that of the folder
// itself and, where the folders in it are meant too (`withFoldersIn`), those of the
// folders on the way to a picture. A list counts for the folder it is in: one that was
// written when a folder in this one was a picture folder by itself is still good.
export function listsOver(directory, paths, { withFoldersIn, disk = PLAIN_DISK }) {
  const folders = new Set(['']);
  if (withFoldersIn) {
    for (const path of paths) {
      const parts = path.split('/').slice(0, -1);
      for (const at of parts.keys()) folders.add(parts.slice(0, at + 1).join('/'));
    }
  }
  return [...folders].map((folder) => listIn(folder === '' ? directory : join(directory, ...folder.split('/')), disk)).filter((list) => list !== null);
}

// The file that a list names by `name`.
const fileOf = (list, name) => join(list.directory, ...name.split('/'));

// The files that lists name.
export const filesNamedBy = (lists) => lists.flatMap((list) => list.names.map((name) => fileOf(list, name)));

// Takes `file` off each of `lists` that names it, and says whether one did.
export function takeOffLists(lists, file, disk = PLAIN_DISK) {
  const naming = lists.flatMap((list) => list.names.filter((name) => fileOf(list, name) === file).map((name) => ({ list, name })));
  for (const { list, name } of naming) takeOffList(list.directory, name, disk);
  return naming.length > 0;
}

// Has each of `lists` that names `file` name `as` in its place: the picture was given
// another name, in the folder it is in.
export function renameOnLists(lists, file, as, disk = PLAIN_DISK) {
  for (const { directory } of lists) {
    const list = listIn(directory, disk);
    if (list === null || !filesNamedBy([list]).includes(file)) continue;
    write(directory, list.names.map((name) => (fileOf(list, name) === file ? [...name.split('/').slice(0, -1), basename(as)].join('/') : name)), disk);
  }
}
