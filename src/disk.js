// The disk as Digital Deck sees the pictures on it. On a server at home Digital Deck runs
// in a container, which sees only the folders of the server that are handed to it, each
// under one folder of the container: /TorrentSync/Fotos of the server is
// /mapped-dirs/TorrentSync/Fotos there. Digital Deck works with the paths of the server
// all the way: they are what is written under Settings, what the pages say, and what is
// kept. Only here, where the disk is touched, is the folder they are mapped under put in
// front. So what is set does not depend on which folders are handed over, or how: a
// folder of the server has the same path, whether it is handed over itself or the folder
// around it is.
//
// Without such a folder a path is where it says: Digital Deck that runs on a computer
// itself sees the disk as it is.
import { lstatSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, open, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';

// Writes a file whole: what is to be in it is written beside it, and put in its place in
// one go. So the file is what it was or what it is to be, and never half of it, whenever
// Digital Deck is ended while it writes: a file that is written where it is is empty
// first, and stays so when the writing is cut short.
function writeWhole(path, content) {
  const beside = `${path}.writing`;
  writeFileSync(beside, content);
  renameSync(beside, path);
}

// The start of a file: its first `length` bytes, or all of it where it is shorter.
async function startOf(path, length) {
  const file = await open(path, 'r');
  try {
    const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

// `prefix` is the folder the pictures are mapped under, as a full path without a / at
// its end; nothing, where they are not mapped.
export function openDisk(prefix = '') {
  // Where a path really is.
  const real = (path) => prefix + path;
  // A place of the disk as it is seen: without the folder in front. (One that is not
  // under it, where a link leads out of it, is told as it is.)
  const seen = (place) => {
    if (prefix === '' || typeof place !== 'string') return place;
    if (place === prefix) return '/';
    return place.startsWith(`${prefix}/`) ? place.slice(prefix.length) : place;
  };
  // What the disk says went wrong names the place: that is said as the place is seen.
  function asSeen(error) {
    if (prefix !== '' && error !== null && typeof error === 'object') {
      if (typeof error.message === 'string') error.message = error.message.split(`${prefix}/`).join('/');
      for (const where of ['path', 'dest']) if (typeof error[where] === 'string') error[where] = seen(error[where]);
    }
    return error;
  }
  // What is done with paths, done where they really are: `paths` is how many of what it
  // is given are paths, from the first.
  const now = (work, paths = 1) => (...given) => {
    try {
      return work(...given.map((each, place) => (place < paths ? real(each) : each)));
    } catch (error) {
      throw asSeen(error);
    }
  };
  const later = (work, paths = 1) => async (...given) => {
    try {
      return await work(...given.map((each, place) => (place < paths ? real(each) : each)));
    } catch (error) {
      throw asSeen(error);
    }
  };
  const leadsTo = later(realpath);

  return {
    real,
    readdir: later(readdir),
    stat: later(stat),
    mkdir: later(mkdir),
    rename: later(rename, 2),
    readFile: later(readFile),
    writeFile: later(writeFile),
    chmod: later(chmod),
    rm: later(rm),
    readStart: later(startOf),
    // Where a path really leads, links followed, told as it is seen.
    realpath: async (path) => seen(await leadsTo(path)),
    statSync: now(statSync),
    lstatSync: now(lstatSync),
    readFileSync: now(readFileSync),
    writeFileSync: now(writeFileSync),
    writeWholeSync: now(writeWhole),
    rmSync: now(rmSync),
  };
}

// The disk as it is.
export const PLAIN_DISK = openDisk();
