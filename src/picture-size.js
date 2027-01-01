// The size of a picture, as it is shown: so many pixels wide and high. It is read from the
// file of the picture, where the file says it near its start: a JPEG, a PNG, a GIF, a
// WebP, and a HEIC or an AVIF. A picture that a camera stored lying and says is turned
// on its side (a phone that was held upright) is as wide as it is stored high: a browser
// shows it turned. The size is what Digital Deck puts two pictures side by side by (see
// pairing.js); a picture whose file does not say it so (a RAW picture, which is written
// as the maker of the camera has it) is shown by itself.
import { PLAIN_DISK } from './disk.js';

const text = (bytes, from, to) => bytes.toString('latin1', from, to);
const turnedOnItsSide = ({ width, height }) => ({ width: height, height: width });

// Which way the camera says the picture is turned (1 to 8), in what it wrote of the
// picture (`exif`, from "Exif" on); null where it does not say, or where what it wrote
// cannot be read (it points beyond its own end): the picture is then as it is stored.
function orientationIn(exif) {
  try {
    return orientationOf(exif.subarray(6));
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
function orientationOf(tiff) {
  const low = text(tiff, 0, 2) === 'II';
  if (!low && text(tiff, 0, 2) !== 'MM') return null;
  const two = (at) => (low ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const four = (at) => (low ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  if (two(2) !== 42) return null;
  const list = four(4);
  for (let entry = 0; entry < two(list); entry += 1) {
    const at = list + 2 + entry * 12;
    if (two(at) === 0x0112) return two(at + 8);
  }
  return null;
}

// A JPEG is parts, one after the other, each saying what it is and how long it is. The
// part that starts the picture says its size; before it is what the camera wrote.
function inJpeg(bytes) {
  let at = 2;
  let onItsSide = false;
  for (;;) {
    if (at + 4 > bytes.length) return undefined;
    if (bytes[at] !== 0xff) return null;
    const what = bytes[at + 1];
    // (A byte that only fills; and the parts that have no length.)
    if (what === 0xff) {
      at += 1;
    } else if ((what >= 0xd0 && what <= 0xd8) || what === 0x01) {
      at += 2;
    } else {
      // (The data of the picture, or its end, before anything started it.)
      if (what === 0xd9 || what === 0xda) return null;
      const length = bytes.readUInt16BE(at + 2);
      if (length < 2) return null;
      const startsThePicture = what >= 0xc0 && what <= 0xcf && what !== 0xc4 && what !== 0xc8 && what !== 0xcc;
      if (startsThePicture) {
        if (at + 9 > bytes.length) return undefined;
        const size = { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
        return onItsSide ? turnedOnItsSide(size) : size;
      }
      if (what === 0xe1) {
        if (at + 10 > bytes.length) return undefined;
        if (text(bytes, at + 4, at + 10) === 'Exif\0\0') {
          if (at + 2 + length > bytes.length) return undefined;
          const orientation = orientationIn(bytes.subarray(at + 4, at + 2 + length));
          onItsSide = orientation >= 5 && orientation <= 8;
        }
      }
      at += 2 + length;
    }
  }
}

function inPng(bytes) {
  if (bytes.length < 24) return undefined;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function inGif(bytes) {
  if (bytes.length < 10) return undefined;
  return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
}

// A WebP is written in one of three ways, each saying the size in its own.
function inWebp(bytes) {
  if (bytes.length < 16) return undefined;
  const kind = text(bytes, 12, 16);
  // (What is read lies within the bytes, or the bytes have ended too soon: see sizeIn.)
  if (kind === 'VP8X') return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (kind === 'VP8 ') {
    const size = { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    return bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a ? size : null;
  }
  if (kind === 'VP8L') {
    const packed = bytes.readUInt32LE(21);
    return bytes[20] === 0x2f ? { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 } : null;
  }
  return null;
}

// A HEIC or an AVIF is boxes, some of them in others, each saying how long it is and
// what it is. The boxes in `bytes` from `from` to `to`, each with where what is in it
// starts and ends; undefined where the bytes end before the boxes do.
function boxesIn(bytes, from, to) {
  const boxes = [];
  let at = from;
  while (at < to) {
    if (at + 8 > bytes.length) return undefined;
    let length = bytes.readUInt32BE(at);
    let inside = at + 8;
    if (length === 1) {
      if (at + 16 > bytes.length) return undefined;
      length = Number(bytes.readBigUInt64BE(at + 8));
      inside = at + 16;
    } else if (length === 0) {
      length = to - at;
    }
    if (length < inside - at) return null;
    boxes.push({ type: text(bytes, at + 4, at + 8), start: inside, end: at + length });
    at += length;
  }
  return boxes;
}

// The size of the picture is one of the properties that the file lists (ispe), and how
// the picture is turned another (irot). A file can hold more than one thing (a small
// picture beside the large one, the tiles a large one is made of): which thing is the
// picture is said (pitm), and which of the properties are its own (ipma).
function inHeif(bytes) {
  const top = boxesIn(bytes, 0, bytes.length);
  if (!top) return top;
  const meta = top.find((box) => box.type === 'meta');
  // (Not among the boxes that are there: it may come after them.)
  if (!meta) return undefined;
  if (meta.end > bytes.length) return undefined;
  const of = (boxes, type) => boxes.find((box) => box.type === type);
  // The boxes in a box that is all there: they are as boxes have to be, each within the
  // box it is in, or the file is not one that is read here.
  const inBox = (start, end) => {
    const boxes = boxesIn(bytes, start, end);
    return boxes && boxes.every((box) => box.end <= end) ? boxes : null;
  };
  // (A box that says its version before what is in it: four bytes.)
  const inMeta = inBox(meta.start + 4, meta.end);
  if (inMeta === null) return null;
  const [which, all] = [of(inMeta, 'pitm'), of(inMeta, 'iprp')];
  if (!which || !all) return null;
  const inAll = inBox(all.start, all.end);
  if (inAll === null) return null;
  const [properties, whose] = [of(inAll, 'ipco'), of(inAll, 'ipma')];
  if (!properties || !whose) return null;
  const picture = bytes[which.start] === 0 ? bytes.readUInt16BE(which.start + 4) : bytes.readUInt32BE(which.start + 4);
  const listed = inBox(properties.start, properties.end);
  if (listed === null) return null;
  // The properties of each thing, by their numbers in the list, from 1.
  const wideNumbers = (bytes[whose.start + 3] & 1) === 1;
  let at = whose.start + 8;
  for (let thing = 0; thing < bytes.readUInt32BE(whose.start + 4); thing += 1) {
    const id = bytes[whose.start] < 1 ? bytes.readUInt16BE(at) : bytes.readUInt32BE(at);
    at += bytes[whose.start] < 1 ? 2 : 4;
    const count = bytes[at];
    at += 1;
    const own = [];
    for (let each = 0; each < count; each += 1) {
      own.push(wideNumbers ? bytes.readUInt16BE(at) & 0x7fff : bytes[at] & 0x7f);
      at += wideNumbers ? 2 : 1;
    }
    if (id === picture) {
      const ofThePicture = own.map((number) => listed[number - 1]).filter(Boolean);
      const [size, turn] = [of(ofThePicture, 'ispe'), of(ofThePicture, 'irot')];
      if (!size) return null;
      const stored = { width: bytes.readUInt32BE(size.start + 4), height: bytes.readUInt32BE(size.start + 8) };
      // (Turned by so many quarters: by one or by three it is on its side.)
      return turn && (bytes[turn.start] & 1) === 1 ? turnedOnItsSide(stored) : stored;
    }
  }
  return null;
}

// What a file says, by the kind it is.
function asItSays(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return inJpeg(bytes);
  if (text(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return inPng(bytes);
  if (text(bytes, 0, 6) === 'GIF87a' || text(bytes, 0, 6) === 'GIF89a') return inGif(bytes);
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return inWebp(bytes);
  if (text(bytes, 4, 8) === 'ftyp') return inHeif(bytes);
  return null;
}

// What the start of a file (`bytes`) says of the size of its picture: its width and its
// height, as the picture is shown. Null where the file is not of a kind that is read
// here, or is not as such a file has to be. Undefined where the bytes end before the
// size is said: more of the file is to be read.
export function sizeIn(bytes) {
  try {
    const size = asItSays(bytes);
    // (A picture that is said to be nothing wide, or nothing high, has no size.)
    return size && !(size.width > 0 && size.height > 0) ? null : size;
  } catch (error) {
    // (What was to be read lies beyond the bytes that are there.)
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

// How much of a file is read for the size of its picture: its start, and, where that
// does not say (a camera can write a great deal before the picture starts), this much.
const START = 64 * 1024;
const MORE = 2 * 1024 * 1024;

// The size of the picture in `file`, read from `disk`; null where the file does not say
// it. (A file that cannot be read is an error, as the disk says it.)
export async function sizeOf(file, { disk = PLAIN_DISK } = {}) {
  for (const length of [START, MORE]) {
    const bytes = await disk.readStart(file, length);
    const size = sizeIn(bytes);
    if (size !== undefined) return size;
    // (That was all of the file.)
    if (bytes.length < length) return null;
  }
  return null;
}
