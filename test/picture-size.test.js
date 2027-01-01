import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sizeIn, sizeOf } from '../src/picture-size.js';
import { openDisk } from '../src/disk.js';

// ---- The files of pictures, made by hand: only what says the size, and what it is said among.

const u16 = (n) => Buffer.from([n >> 8, n & 255]);
const u32 = (n) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const le16 = (n) => Buffer.from([n & 255, n >> 8]);
const le32 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24]);
const le24 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255]);

// A JPEG: its parts, each with what it is and how long it is; the part that starts the picture says its size.
const part = (marker, body) => Buffer.concat([Buffer.from([0xff, marker]), u16(body.length + 2), body]);
const frame = (width, height, marker = 0xc0) => part(marker, Buffer.concat([Buffer.from([8]), u16(height), u16(width), Buffer.from([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])]));
// What a camera says of the picture, and in it which way the picture is turned (1 to 8); written from the high byte or from the low one.
const turned = (orientation, low = false) => {
  const [two, four] = low ? [le16, le32] : [u16, u32];
  const tiff = Buffer.concat([Buffer.from(low ? 'II' : 'MM'), two(42), four(8), two(2),
    two(0x010f), two(2), four(4), Buffer.from('Ab\0\0'),
    two(0x0112), two(3), four(1), two(orientation), two(0),
    four(0)]);
  return part(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff]));
};
const jpeg = (...parts) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...parts, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3])]);

const png = (width, height) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(width), u32(height), Buffer.from([8, 2, 0, 0, 0, 1, 2, 3, 4])]);
const gif = (width, height) => Buffer.concat([Buffer.from('GIF89a'), le16(width), le16(height), Buffer.from([0, 0, 0])]);
const webp = (kind, body) => Buffer.concat([Buffer.from('RIFF'), le32(4 + 8 + body.length), Buffer.from('WEBP'), Buffer.from(kind), le32(body.length), body]);

// A HEIC or an AVIF: boxes in boxes. The size of the picture is a property (ispe), and so is how it is turned (irot);
// which properties are the picture's own is said for each thing in the file (ipma), and which thing is the picture (pitm).
const box = (type, ...inside) => { const body = Buffer.concat(inside); return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]); };
const full = (type, version, ...inside) => box(type, Buffer.from([version, 0, 0, 0]), ...inside);
const ispe = (width, height) => full('ispe', 0, u32(width), u32(height));
const irot = (quarters) => box('irot', Buffer.from([quarters]));
// `things` are the things of the file, each with the numbers of its properties (from 1); the first is the picture.
const heif = (brand, properties, things) => Buffer.concat([
  box('ftyp', Buffer.from(brand), u32(0), Buffer.from('mif1')),
  full('meta', 0,
    full('hdlr', 0, u32(0), Buffer.from('pict'), Buffer.alloc(13)),
    full('pitm', 0, u16(1)),
    box('iprp',
      box('ipco', ...properties),
      full('ipma', 0, u32(things.length), ...things.map((numbers, place) => Buffer.concat([u16(place + 1), Buffer.from([numbers.length, ...numbers])]))))),
  box('mdat', Buffer.alloc(16)),
]);

// ---- What a file says of the size of its picture.

test('a JPEG says its size where the picture starts, after what else the camera wrote', () => {
  assert.deepEqual(sizeIn(jpeg(frame(4032, 3024))), { width: 4032, height: 3024 });
  assert.deepEqual(sizeIn(jpeg(part(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')), part(0xdb, Buffer.alloc(65)), frame(1600, 1200))), { width: 1600, height: 1200 });
  // (Each way a JPEG can be written starts the picture with a part of its own.)
  for (const marker of [0xc0, 0xc1, 0xc2, 0xc9]) assert.deepEqual(sizeIn(jpeg(frame(800, 600, marker))), { width: 800, height: 600 }, marker.toString(16));
  // What is no start of a picture, though its number is among those: the tables.
  assert.deepEqual(sizeIn(jpeg(part(0xc4, Buffer.alloc(30)), frame(640, 480))), { width: 640, height: 480 });
});

test('a JPEG that the camera says is turned on its side is as wide as it is stored high: it is shown turned', () => {
  // A phone held upright stores the picture lying, and says that it is turned.
  for (const low of [false, true]) {
    assert.deepEqual(sizeIn(jpeg(turned(6, low), frame(4032, 3024))), { width: 3024, height: 4032 }, low ? 'low byte first' : 'high byte first');
  }
  for (const orientation of [5, 6, 7, 8]) assert.deepEqual(sizeIn(jpeg(turned(orientation), frame(4032, 3024))), { width: 3024, height: 4032 }, String(orientation));
  // Not turned, upside down, or mirrored: as wide as it is stored.
  for (const orientation of [1, 2, 3, 4]) assert.deepEqual(sizeIn(jpeg(turned(orientation), frame(4032, 3024))), { width: 4032, height: 3024 }, String(orientation));
});

test('a PNG, a GIF and a WebP say their size at their start', () => {
  assert.deepEqual(sizeIn(png(1500, 1000)), { width: 1500, height: 1000 });
  assert.deepEqual(sizeIn(gif(320, 200)), { width: 320, height: 200 });
  // A WebP is written in one of three ways.
  assert.deepEqual(sizeIn(webp('VP8X', Buffer.concat([Buffer.from([0, 0, 0, 0]), le24(3840 - 1), le24(2160 - 1)]))), { width: 3840, height: 2160 });
  assert.deepEqual(sizeIn(webp('VP8 ', Buffer.concat([Buffer.from([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a]), le16(1280), le16(720), Buffer.alloc(8)]))), { width: 1280, height: 720 });
  // (Here the two are packed into four bytes, each less one: 14 bits the width, 14 the height.)
  assert.deepEqual(sizeIn(webp('VP8L', Buffer.concat([Buffer.from([0x2f]), le32((400 - 1) | ((300 - 1) << 14)), Buffer.alloc(4)]))), { width: 400, height: 300 });
});

test('a HEIC and an AVIF say the size of their picture among its properties, and whether it is turned', () => {
  assert.deepEqual(sizeIn(readFileSync(fileURLToPath(new URL('../src/heic-sample.heic', import.meta.url)))), { width: 16, height: 16 });
  assert.deepEqual(sizeIn(heif('avif', [ispe(4000, 3000)], [[1]])), { width: 4000, height: 3000 });
  // A phone held upright: stored lying, and turned by a quarter, or by three.
  assert.deepEqual(sizeIn(heif('heic', [ispe(4032, 3024), irot(1)], [[1, 2]])), { width: 3024, height: 4032 });
  assert.deepEqual(sizeIn(heif('heic', [ispe(4032, 3024), irot(3)], [[1, 2]])), { width: 3024, height: 4032 });
  assert.deepEqual(sizeIn(heif('heic', [ispe(4032, 3024), irot(2)], [[1, 2]])), { width: 4032, height: 3024 });
  // The size is the picture's own: not that of a small one that is in the file with it, nor of the tiles it is made of.
  assert.deepEqual(sizeIn(heif('heic', [ispe(512, 512), ispe(4032, 3024), irot(1), ispe(320, 240)], [[2, 3], [1], [4]])), { width: 3024, height: 4032 });
});

test('what is no picture of these kinds says no size; and the start of a file that ends before the size is said says that more is to be read', () => {
  // (A RAW picture is written as a camera maker has it: its size is not looked for.)
  for (const bytes of [Buffer.from('II*\0\x08\0\0\0 the picture of a camera, as it took it'), Buffer.from('a text'), Buffer.alloc(0)]) assert.equal(sizeIn(bytes), null, JSON.stringify(bytes.toString('latin1')));
  // A JPEG in which the camera wrote a great deal before the picture starts: its start alone does not say the size.
  const long = jpeg(part(0xe1, Buffer.alloc(60000)), part(0xe2, Buffer.alloc(60000)), frame(4032, 3024));
  assert.equal(sizeIn(long.subarray(0, 65536)), undefined);
  assert.equal(sizeIn(Buffer.from([0xff, 0xd8])), undefined);
  assert.deepEqual(sizeIn(long), { width: 4032, height: 3024 });
  const boxes = heif('heic', [ispe(4032, 3024)], [[1]]);
  assert.equal(sizeIn(boxes.subarray(0, 60)), undefined);
});

test('a HEIC or an AVIF whose boxes are not as boxes have to be says no size: it is a file that is not read, and nothing goes wrong for it', () => {
  // What is in the box of the properties is followed by four bytes of nothing, which are no box.
  const padded = Buffer.concat([
    box('ftyp', Buffer.from('heic'), u32(0), Buffer.from('mif1')),
    full('meta', 0, full('hdlr', 0, u32(0), Buffer.from('pict'), Buffer.alloc(13)), full('pitm', 0, u16(1)), box('iprp', box('ipco', ispe(4032, 3024)), full('ipma', 0, u32(1), u16(1), Buffer.from([1, 1]))), Buffer.alloc(4)),
    box('mdat', Buffer.alloc(16)),
  ]);
  assert.equal(sizeIn(padded), null);
  // The same in the list of the properties, and in the box around it.
  const inTheList = heif('heic', [ispe(4032, 3024), Buffer.alloc(4)], [[1]]);
  assert.equal(sizeIn(inTheList), null);
  const around = Buffer.concat([
    box('ftyp', Buffer.from('heic'), u32(0), Buffer.from('mif1')),
    full('meta', 0, full('pitm', 0, u16(1)), box('iprp', box('ipco', ispe(4032, 3024)), Buffer.alloc(5))),
  ]);
  assert.equal(sizeIn(around), null);
  // A box in the list that says it is longer than the list is.
  const long = heif('heic', [ispe(4032, 3024)], [[1]]);
  const listAt = long.indexOf('ipco') - 4;
  long.writeUInt32BE(long.readUInt32BE(listAt + 8) + 64, listAt + 8);
  assert.equal(sizeIn(long), null);
  // One that names a property that is not in the list, or none that is a size.
  assert.equal(sizeIn(heif('heic', [ispe(4032, 3024)], [[7]])), null);
  assert.equal(sizeIn(heif('heic', [irot(1)], [[1]])), null);
});

test('a JPEG whose camera wrote something of the picture that cannot be read says its size all the same: as it is stored, as nothing says that it is turned', () => {
  // What the camera wrote says that its list starts far beyond where it ends.
  const broken = part(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from('MM'), u16(42), u32(90000), u16(1)]));
  assert.deepEqual(sizeIn(jpeg(broken, frame(4032, 3024))), { width: 4032, height: 3024 });
  // Or that the list has more in it than there is of it.
  const short = part(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from('II'), le16(42), le32(8), le16(200), le16(0x010f), le16(2)]));
  assert.deepEqual(sizeIn(jpeg(short, frame(1600, 1200))), { width: 1600, height: 1200 });
});

test('a picture that is said to be nothing wide or nothing high has no size', () => {
  assert.equal(sizeIn(png(0, 1000)), null);
  assert.equal(sizeIn(png(1500, 0)), null);
  assert.equal(sizeIn(gif(0, 0)), null);
  assert.equal(sizeIn(jpeg(frame(4032, 0))), null);
  assert.equal(sizeIn(heif('avif', [ispe(0, 3000)], [[1]])), null);
});

// ---- Read from the disk.

test('the size of a picture is read from the start of its file, and from more of it where the start does not say', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-size-')));
  writeFileSync(join(root, 'a.jpg'), jpeg(turned(6), frame(4032, 3024)));
  writeFileSync(join(root, 'long.jpg'), jpeg(part(0xe1, Buffer.alloc(60000)), part(0xe2, Buffer.alloc(60000)), frame(3504, 4672)));
  writeFileSync(join(root, 'b.png'), png(1500, 1000));
  writeFileSync(join(root, 'raw.dng'), Buffer.from('II*\0\x08\0\0\0 as the camera took it'));
  const disk = openDisk();
  assert.deepEqual(await sizeOf(join(root, 'a.jpg'), { disk }), { width: 3024, height: 4032 });
  assert.deepEqual(await sizeOf(join(root, 'long.jpg'), { disk }), { width: 3504, height: 4672 });
  assert.deepEqual(await sizeOf(join(root, 'b.png'), { disk }), { width: 1500, height: 1000 });
  assert.equal(await sizeOf(join(root, 'raw.dng'), { disk }), null);
  await assert.rejects(sizeOf(join(root, 'gone.jpg'), { disk }), (error) => error.code === 'ENOENT');
  // Where the pictures are mapped under a folder, the file is read where it really is.
  assert.deepEqual(await sizeOf('/b.png', { disk: openDisk(root) }), { width: 1500, height: 1000 });
});
