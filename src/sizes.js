// The sizes of the pictures, as far as they are known: each is read from its file (see
// picture-size.js) when it is wanted, and known from then on, for as long as Digital
// Deck runs and the file is the one it was. Reading goes on by itself, one file after
// the other: who wants a size does not wait for it, and is told meanwhile that it is not
// known yet. So a deck of thousands of pictures plays from the start, and is put side by
// side (see pairing.js) as the sizes come in.
import { sizeOf as readFromDisk } from './picture-size.js';
import { PLAIN_DISK } from './disk.js';

// `disk` is the disk the pictures are on, and `sizeOf` what reads the size of one.
// `stampOf` says how a file is now, as a text that is another once the file was changed:
// when it was changed last, and how large it is.
export function openSizes({ disk = PLAIN_DISK, sizeOf = readFromDisk, stampOf = async (file) => { const { mtimeMs, size } = await disk.stat(file); return `${mtimeMs} ${size}`; } } = {}) {
  // What is known, by the file of the picture: its size (a width and a height, or null
  // for a file that does not say them) and how the file was when that was read. And the
  // files still to be looked at, with the looking that is going on (none while there is
  // nothing to look at).
  const known = new Map();
  const waiting = new Set();
  let reading = null;
  // The files that could not be read, and of which that was said: it is said once.
  const unread = new Set();
  // What went wrong while reading that is not of the disk: nothing is read from then on,
  // and whoever asks for a size is told it, so that it is seen and not passed over.
  let failure = null;
  const sound = () => {
    if (failure !== null) throw failure;
  };

  // Looks at the files that are waiting: one that is as it was when it was read is left
  // as it is known; another is read.
  async function read() {
    for (const file of waiting) {
      try {
        const stamp = await stampOf(file);
        if (known.get(file)?.stamp !== stamp) known.set(file, { size: await sizeOf(file, { disk }), stamp });
        unread.delete(file);
      } catch (error) {
        // What goes wrong that is not of the disk is a fault of the program.
        if (typeof error.code !== 'string') {
          failure = new Error(`The size of the picture in ${file} could not be read: ${error.message}`, { cause: error });
          waiting.clear();
          return;
        }
        // A file that cannot be read now (it is gone, its disk does not answer) has no
        // size that is known: it is read again when its size is wanted next.
        known.delete(file);
        if (!unread.has(file)) console.error(`The size of the picture in ${file} could not be read: ${error.message}`);
        unread.add(file);
      }
      waiting.delete(file);
    }
  }
  // (What was wanted as the reading ended is read after it.)
  function go() {
    reading = read().finally(() => {
      reading = null;
      if (waiting.size > 0 && failure === null) go();
    });
  }

  return {
    // The size of the picture in `file`: its width and height as it is shown; null when
    // its file does not say; undefined while it is not known (it was not read yet, or
    // could not be).
    of(file) {
      sound();
      return known.get(file)?.size;
    },
    // The sizes of these are wanted: each file is looked at, after what is being looked
    // at already, and read where it was not read yet or is another file than it was.
    want(files) {
      sound();
      for (const file of files) waiting.add(file);
      if (reading === null && waiting.size > 0) go();
    },
    // (For who has to wait all the same: done when nothing is left to look at.)
    settled: async () => {
      while (reading !== null) await reading;
      sound();
    },
  };
}
