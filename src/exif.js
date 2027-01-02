// What a camera wrote of a picture, as far as it says which way the picture is turned
// (1 to 8; 1 is as it is stored). It is a list of entries, in numbers that are written
// from the low byte or from the high one.

const TURNED = 0x0112;

// The list in `tiff` (what the camera wrote, from its first byte on): how its numbers are
// read and written (`low`: from the low byte), where the list is (`list`) and how many
// entries of 12 bytes it has (`count`), and where the entry is that says how the picture
// is turned (`at`, null where there is none). Null where it cannot be read.
export function exifList(tiff) {
  try {
    const low = tiff.toString('latin1', 0, 2) === 'II';
    if (!low && tiff.toString('latin1', 0, 2) !== 'MM') return null;
    const numbers = {
      two: (at) => (low ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at)),
      four: (at) => (low ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at)),
    };
    if (numbers.two(2) !== 42) return null;
    const list = numbers.four(4);
    const count = numbers.two(list);
    for (let entry = 0; entry < count; entry += 1) {
      const at = list + 2 + entry * 12;
      if (numbers.two(at) === TURNED) return { ...numbers, low, list, count, at };
    }
    return { ...numbers, low, list, count, at: null };
  } catch (error) {
    // (It points beyond its own end.)
    if (error instanceof RangeError) return null;
    throw error;
  }
}
