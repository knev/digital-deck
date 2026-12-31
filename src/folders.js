// Looking into a folder of this computer: the folders in it, and how many pictures it
// has itself. It is how the Settings page lets a folder be chosen by going to it, where
// its path cannot be copied from: Digital Deck runs on another computer than the browser.
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { PLAIN_DISK } from './disk.js';
import { byName, endingOf, isHidden } from './pictures.js';
import { invalid } from './validation.js';

// What is in `directory`, which is named by its full path:
//   directory  where it is, written the plain way
//   parent     the folder it is in; null for the top of the file system
//   folders    the folders in it, each by its name and where it is, in the order of their names
//   pictures   how many pictures it has itself: the files with one of `endings`
// What is hidden is left out, and a link is not a folder to go into: as with the pictures
// of a folder (see pictures.js). A ValidationError when the folder is not named by its
// full path, is not there, or cannot be read. `disk` is the disk as Digital Deck sees it
// (see disk.js): its top is the top of what can be looked into.
export async function foldersIn(written, endings, disk = PLAIN_DISK) {
  if (typeof written !== 'string' || !isAbsolute(written)) invalid('Name the folder to look into by its full path');
  const directory = resolve(written);
  let entries;
  try {
    entries = await disk.readdir(directory, { withFileTypes: true });
  } catch (error) {
    // What the file system refuses has a code: it is not there (or is a file), or may not be read.
    if (typeof error.code !== 'string') throw error;
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') invalid(`The folder ${directory} does not exist`);
    invalid(`The folder ${directory} cannot be read: ${error.message}`);
  }
  const shown = entries.filter((entry) => !isHidden(entry.name)).sort((a, b) => byName(a.name, b.name));
  const parent = dirname(directory);
  return {
    directory,
    parent: parent === directory ? null : parent,
    folders: shown.filter((entry) => entry.isDirectory()).map((entry) => ({ name: entry.name, directory: join(directory, entry.name) })),
    pictures: shown.filter((entry) => entry.isFile() && endings.includes(endingOf(entry.name))).length,
  };
}
