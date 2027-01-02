import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sizeIn } from '../src/picture-size.js';
import { turnedJpeg } from '../src/turn-jpeg.js';
import { u16, u32, part, frame, turned, jpeg } from './fake-pictures.js';

// Which way a JPEG says it is turned: what is in the first part a camera wrote.
function orientationsIn(bytes) {
  const found = [];
  for (let at = bytes.indexOf('Exif\0\0'); at !== -1; at = bytes.indexOf('Exif\0\0', at + 1)) {
    const tiff = bytes.subarray(at + 6);
    const low = tiff.toString('latin1', 0, 2) === 'II';
    const two = (place) => (low ? tiff.readUInt16LE(place) : tiff.readUInt16BE(place));
    const list = low ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let entry = 0; entry < two(list); entry += 1) if (two(list + 2 + entry * 12) === 0x0112) found.push(two(list + 10 + entry * 12));
  }
  return found;
}

test('a JPEG is turned by what it says of how it is turned: a quarter to the right or the left, or upside down, from each way it can be', () => {
  // (From 1, as it is stored, and from 2, mirrored: each goes round in four quarters.)
  for (const round of [[1, 6, 3, 8], [2, 7, 4, 5]]) {
    for (const [place, from] of round.entries()) {
      for (const low of [false, true]) {
        const picture = jpeg(turned(from, low), frame(300, 200));
        assert.deepEqual(orientationsIn(turnedJpeg(picture, 90)), [round[(place + 1) % 4]], `${from} to the right`);
        assert.deepEqual(orientationsIn(turnedJpeg(picture, 270)), [round[(place + 3) % 4]], `${from} to the left`);
        assert.deepEqual(orientationsIn(turnedJpeg(picture, 180)), [round[(place + 2) % 4]], `${from} upside down`);
      }
    }
  }
});

test('nothing else of a JPEG is another once it is turned: to the right and back to the left it is the file it was', () => {
  const picture = jpeg(turned(6), frame(300, 200));
  const once = turnedJpeg(picture, 90);
  assert.equal(once.length, picture.length);
  assert.equal([...once].filter((byte, at) => byte !== picture[at]).length, 1);
  assert.deepEqual(turnedJpeg(once, 270), picture);
});

test('a JPEG in which no camera wrote anything is given what says how it is turned, after the part that it starts with', () => {
  const start = part(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'));
  for (const picture of [jpeg(start, frame(300, 200)), jpeg(frame(300, 200))]) {
    const right = turnedJpeg(picture, 90);
    assert.deepEqual([orientationsIn(right), sizeIn(right)], [[6], { width: 200, height: 300 }]);
    // (What was there is there, all of it and in its order.)
    const at = right.indexOf('Exif\0\0') - 4;
    assert.deepEqual(Buffer.concat([right.subarray(0, at), right.subarray(at + 2 + right.readUInt16BE(at + 2))]), picture);
    assert.deepEqual(orientationsIn(turnedJpeg(right, 90)), [3]);
  }
  assert.equal(turnedJpeg(jpeg(start, frame(3, 2)), 90).indexOf('JFIF'), 6);
});

test('a JPEG of which the camera wrote something, and not how it is turned, is given that as well, and keeps the rest', () => {
  const tiff = Buffer.concat([Buffer.from('MM'), u16(42), u32(8), u16(2), u16(0x010f), u16(2), u32(4), Buffer.from('Ab\0\0'), u16(0x0131), u16(2), u32(4), Buffer.from('Xy\0\0'), u32(77)]);
  const right = turnedJpeg(jpeg(part(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff])), frame(300, 200)), 90);
  assert.deepEqual([orientationsIn(right), sizeIn(right)], [[6], { width: 200, height: 300 }]);
  const now = right.subarray(right.indexOf('Exif\0\0') + 6);
  const list = now.readUInt32BE(4);
  // The list has its entries in the order of their numbers, as it has to, and goes on to where it went on.
  assert.deepEqual([0, 1, 2].map((entry) => now.readUInt16BE(list + 2 + entry * 12)), [0x010f, 0x0112, 0x0131]);
  assert.equal(now.readUInt32BE(list + 2 + 36), 77);
});

test('what is no JPEG, or cannot be read as one, is not turned', () => {
  const broken = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from('MM'), u16(42), u32(9999)]);
  for (const bytes of [Buffer.from('the picture a.jpg'), Buffer.alloc(0), Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 90]), jpeg(part(0xe1, broken), frame(3, 2))]) {
    assert.equal(turnedJpeg(bytes, 90), null);
  }
});
