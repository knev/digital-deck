// The sizes of the pictures, as far as they are known: each is read from its file once
// (see picture-size.js), when it is wanted, and known from then on, for as long as
// Digital Deck runs. Reading goes on by itself, one file after the other: who wants a
// size does not wait for it, and is told meanwhile that it is not known yet. So a deck
// of thousands of pictures plays from the start, and is put side by side (see pairing.js)
// as the sizes come in.
import { sizeOf as readFromDisk } from './picture-size.js';
import { PLAIN_DISK } from './disk.js';

// `disk` is the disk the pictures are on, and `sizeOf` what reads the size of one.
export function openSizes({ disk = PLAIN_DISK, sizeOf = readFromDisk } = {}) {
  // The sizes that are known, by the file of the picture: a width and a height, or null
  // for a file that does not say them. And the files still to be read, with the reading
  // that is going on (none while there is nothing to read).
  const known = new Map();
  const waiting = new Set();
  let reading = null;
  // What went wrong while reading that is not of the disk: nothing is read from then on,
  // and whoever asks for a size is told it, so that it is seen and not passed over.
  let failure = null;
  const sound = () => {
    if (failure !== null) throw failure;
  };

  async function read() {
    for (const file of waiting) {
      let size;
      try {
        size = await sizeOf(file, { disk });
      } catch (error) {
        // A file that cannot be read (it is gone, it may not be read) says no size. What
        // else goes wrong is not of the disk.
        if (typeof error.code !== 'string') {
          failure = new Error(`The size of the picture in ${file} could not be read: ${error.message}`, { cause: error });
          waiting.clear();
          return;
        }
        size = null;
      }
      known.set(file, size);
      waiting.delete(file);
    }
  }

  return {
    // The size of the picture in `file`: its width and height as it is shown; null when
    // its file does not say; undefined while it was not read yet.
    of(file) {
      sound();
      return known.get(file);
    },
    // The sizes of these are wanted: those that are not known are read, after what is
    // being read already.
    want(files) {
      sound();
      for (const file of files) if (!known.has(file)) waiting.add(file);
      if (reading === null && waiting.size > 0) reading = read().finally(() => { reading = null; });
    },
    // (For who has to wait all the same: done when nothing is left to read.)
    settled: async () => {
      await reading;
      sound();
    },
  };
}
