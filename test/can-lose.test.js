import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAnimatedGif, isAnimatedPng, isSpecialPng } from '../src/can-lose.js';
import { u32 } from './fake-pictures.js';

// A PNG: so many bits a colour, a kind of colours, and the parts before its picture.
const chunk = (type, body = Buffer.alloc(0)) => Buffer.concat([u32(body.length), Buffer.from(type), body, u32(0)]);
const png = (bits, colours, ...before) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.concat([u32(3), u32(2), Buffer.from([bits, colours, 0, 0, 0])])), ...before, chunk('IDAT', Buffer.alloc(5)), chunk('IEND')]);
// A GIF of so many pictures, each with a table of colours of its own or not.
const gif = (pictures, { own = false } = {}) => Buffer.concat([Buffer.from('GIF89a'), Buffer.from([3, 0, 2, 0, 0x80, 0, 0]), Buffer.alloc(6, 0x2c), Buffer.from([0x21, 0xfe, 2, 0x2c, 0x3b, 0]),
  ...Array(pictures).fill(Buffer.concat([Buffer.from([0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 3, 0, 2, 0, own ? 0x81 : 0]), Buffer.alloc(own ? 12 : 0, 0x3b), Buffer.from([2, 2, 0x2c, 0x3b, 0])])), Buffer.from([0x3b])]);

test('a PNG that is plain loses nothing; of 16 bits, with transparency or animated, it can with sips, and animated with ImageMagick too', () => {
  const plain = [png(8, 2), png(8, 3, chunk('PLTE', Buffer.alloc(6))), readFileSync(new URL('../src/png-sample.png', import.meta.url))];
  const special = [png(16, 2), png(8, 6), png(8, 4), png(8, 3, chunk('tRNS', Buffer.alloc(2)))];
  const animated = png(8, 2, chunk('acTL', Buffer.alloc(8)));
  for (const each of plain) assert.deepEqual([isSpecialPng(each), isAnimatedPng(each)], [false, false]);
  for (const each of special) assert.deepEqual([isSpecialPng(each), isAnimatedPng(each)], [true, false]);
  assert.deepEqual([isSpecialPng(animated), isAnimatedPng(animated)], [true, true]);
});

test('a GIF is animated when it has more than one picture, whatever else is in it', () => {
  for (const own of [false, true]) assert.deepEqual([1, 2, 5].map((many) => isAnimatedGif(gif(many, { own }))), [false, true, true]);
});

test('a file that cannot be read so far can lose something', () => {
  for (const bytes of [Buffer.alloc(0), Buffer.from('not a picture'), png(8, 2).subarray(0, 30), gif(1).subarray(0, 20)]) {
    assert.deepEqual([isSpecialPng(bytes), isAnimatedPng(bytes), isAnimatedGif(bytes)], [true, true, true]);
  }
});
