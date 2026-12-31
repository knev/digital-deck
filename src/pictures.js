// The pictures in a folder: which files are pictures, and the file of one of them. A
// picture is known by the ending of its name. Which endings are pictures is said by who
// asks: those a browser shows, and those that are converted on this computer (see
// converters.js).
import { join, resolve, sep } from 'node:path';
import { PLAIN_DISK } from './disk.js';

// The kinds of picture a browser shows, by the ending of the file name, with the type
// each is sent as.
export const PICTURE_TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
};

// The ending of a file's name, in small letters; undefined when it has none.
export const endingOf = (name) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
// A name that starts with a dot is hidden: what a sync program keeps of deleted files
// (.sync, .stversions), thumbnails, and the like.
export const isHidden = (name) => name.startsWith('.');
// In the order of the names, a number in a name counted as a number: IMG_9 before IMG_10.
export const byName = new Intl.Collator('en', { numeric: true }).compare;

// The pictures in `directory`: the files with one of `endings`, each as its path seen from
// `directory`, written with / on every computer. `withFoldersIn` says whether the pictures
// of the folders in it are meant too: they come after the folder's own. What is hidden is
// left out, and a link is not followed. `disk` is the disk the folder is on, as Digital
// Deck sees it (see disk.js): the disk as it is, where none is said.
export async function picturesIn(directory, endings, { withFoldersIn, disk = PLAIN_DISK }) {
  const entries = (await disk.readdir(directory, { withFileTypes: true }))
    .filter((entry) => !isHidden(entry.name))
    .sort((a, b) => byName(a.name, b.name));
  const own = entries.filter((entry) => entry.isFile() && endings.includes(endingOf(entry.name))).map((entry) => entry.name);
  if (!withFoldersIn) return own;
  const deeper = await Promise.all(entries.filter((entry) => entry.isDirectory())
    .map(async (entry) => (await picturesIn(join(directory, entry.name), endings, { withFoldersIn, disk })).map((path) => `${entry.name}/${path}`)));
  return [...own, ...deeper.flat()];
}

// The file of the picture at `path` (as picturesIn writes it) in `directory`; null when
// the list of pictures with these `endings`, with or without the folders in it, would not
// hold it. The path comes from a browser, so it is not trusted: it may not lead out of the
// folder, however it is written.
export async function pictureAt(directory, path, endings, { withFoldersIn, disk = PLAIN_DISK }) {
  const parts = path.split('/');
  // (A part that is empty or starts with a dot is also every way of writing "here" and "up".)
  if (parts.some((part) => part === '' || isHidden(part)) || !endings.includes(endingOf(path))) return null;
  if (!withFoldersIn && parts.length > 1) return null;
  const file = resolve(directory, ...parts);
  if (!file.startsWith(resolve(directory) + sep)) return null;
  try {
    // Where the file really is, is where its path says: no part of the path is a link.
    // (The folder itself may be reached by one: that is the person's own choice.)
    if (await disk.realpath(file) !== join(await disk.realpath(directory), ...parts)) return null;
    if (!(await disk.stat(file)).isFile()) return null;
  } catch (error) {
    // There is no such file, or a part of the path is a file and not a folder.
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    return null;
  }
  return file;
}
