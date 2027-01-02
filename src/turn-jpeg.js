// Turns a JPEG a quarter, without touching the picture in it: a JPEG can say which way it
// is turned, as a phone that was held upright has it say, and whoever shows it turns it
// so. Only that is changed. So nothing of the picture is lost, however often it is
// turned, and it takes no tool.
import { exifList } from './exif.js';

// The ways a picture can be turned, each a quarter to the right of the one before it; and
// those of a picture that is mirrored as well.
const ROUNDS = [[1, 6, 3, 8], [2, 7, 4, 5]];
function quarterFrom(orientation, direction) {
  // (What is none of the eight says nothing: the picture is as it is stored.)
  const round = ROUNDS.find((each) => each.includes(orientation)) ?? ROUNDS[0];
  const from = Math.max(0, round.indexOf(orientation));
  return round[(from + (direction === 'right' ? 1 : 3)) % 4];
}

const EXIF = 'Exif\0\0';
// A part of a JPEG says in two bytes how long it is, those two bytes included.
const LONGEST = 0xffff;

// The part that says how a picture is turned, where the JPEG had none: a list of that alone.
function partSaying(orientation) {
  const part = Buffer.alloc(36);
  part.writeUInt16BE(0xffe1, 0);
  part.writeUInt16BE(part.length - 2, 2);
  part.write(`${EXIF}MM`, 4, 'latin1');
  part.writeUInt16BE(42, 12);
  part.writeUInt32BE(8, 14);
  part.writeUInt16BE(1, 18);
  entrySaying(orientation, false).copy(part, 20);
  return part;
}

// The entry of such a list: its number, that it is one number of two bytes, and the number.
function entrySaying(orientation, low) {
  const entry = Buffer.alloc(12);
  const two = (value, at) => (low ? entry.writeUInt16LE(value, at) : entry.writeUInt16BE(value, at));
  two(0x0112, 0);
  two(3, 2);
  if (low) entry.writeUInt32LE(1, 4);
  else entry.writeUInt32BE(1, 4);
  two(orientation, 8);
  return entry;
}

// What a camera wrote (`tiff`, with its list `found`, which does not say how the picture
// is turned), saying it too. The list is written anew at the end, with the entry in its
// place among the others: nothing that is there moves, as the entries say where in it
// things are.
function withEntry(tiff, found, orientation) {
  const { low, list, count, two } = found;
  const first = list + 2;
  const end = first + count * 12;
  // (A list ends with where the next one is.)
  if (end + 4 > tiff.length) return null;
  const entries = Array.from({ length: count }, (_, entry) => tiff.subarray(first + entry * 12, first + entry * 12 + 12));
  const before = entries.filter((_, entry) => two(first + entry * 12) < 0x0112);
  const counted = Buffer.alloc(2);
  const start = Buffer.from(tiff);
  // (It starts at an even place.)
  const at = tiff.length + (tiff.length % 2);
  if (low) {
    counted.writeUInt16LE(count + 1);
    start.writeUInt32LE(at, 4);
  } else {
    counted.writeUInt16BE(count + 1);
    start.writeUInt32BE(at, 4);
  }
  return Buffer.concat([start, Buffer.alloc(at - tiff.length), counted, ...before, entrySaying(orientation, low), ...entries.slice(before.length), tiff.subarray(end, end + 4)]);
}

// The JPEG in `bytes`, turned a quarter in `direction` ('left' or 'right'). Null where
// `bytes` is not a JPEG that can be read so far as that takes.
export function turnedJpeg(bytes, direction) {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return null;
  // Where a part is put that is not there yet: first, but after the one that a JPEG
  // starts with where it has it.
  let putAt = 2;
  let at = 2;
  // The parts before the picture, until the one that the camera wrote.
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const what = bytes[at + 1];
    if (what === 0xff) {
      at += 1;
      continue;
    }
    // (The data of the picture starts: no camera wrote anything.)
    if (what === 0xda) return Buffer.concat([bytes.subarray(0, putAt), partSaying(quarterFrom(1, direction)), bytes.subarray(putAt)]);
    const length = bytes.readUInt16BE(at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > bytes.length) return null;
    if (what === 0xe0 && at === 2) putAt = end;
    if (what === 0xe1 && bytes.toString('latin1', at + 4, at + 10) === EXIF) {
      const tiff = bytes.subarray(at + 10, end);
      const found = exifList(tiff);
      if (found === null) return null;
      if (found.at !== null) {
        if (found.at + 12 > tiff.length) return null;
        const turned = Buffer.from(bytes);
        const place = at + 10 + found.at + 8;
        const orientation = quarterFrom(found.two(found.at + 8), direction);
        if (found.low) turned.writeUInt16LE(orientation, place);
        else turned.writeUInt16BE(orientation, place);
        return turned;
      }
      const written = withEntry(tiff, found, quarterFrom(1, direction));
      if (written === null || written.length + 8 > LONGEST) return null;
      const head = Buffer.from(bytes.subarray(at, at + 10));
      head.writeUInt16BE(written.length + 8, 2);
      return Buffer.concat([bytes.subarray(0, at), head, written, bytes.subarray(end)]);
    }
    at = end;
  }
  return null;
}
