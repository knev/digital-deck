import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openSizes } from '../src/sizes.js';

// Reads sizes as it is told to, and says which files it was asked for, in order.
function reader(sizes, { held = null } = {}) {
  const asked = [];
  return {
    asked,
    sizeOf: async (file) => {
      asked.push(file);
      if (held !== null) await held;
      if (sizes[file] instanceof Error) throw sizes[file];
      return sizes[file];
    },
  };
}
const wide = { width: 4032, height: 3024 };
const upright = { width: 3024, height: 4032 };

test('the size of a picture is not known until it was read; it is read when it is wanted, and known from then on', async () => {
  const { sizeOf, asked } = reader({ a: wide, b: upright });
  const sizes = openSizes({ sizeOf });
  assert.equal(sizes.of('a'), undefined);
  sizes.want(['a', 'b']);
  // (It is read meanwhile: who wants it does not wait for it.)
  assert.equal(sizes.of('a'), undefined);
  await sizes.settled();
  assert.deepEqual([sizes.of('a'), sizes.of('b')], [wide, upright]);
  assert.deepEqual(asked, ['a', 'b']);
});

test('a file is read once, however often its size is wanted', async () => {
  const { sizeOf, asked } = reader({ a: wide, b: upright, c: wide });
  const sizes = openSizes({ sizeOf });
  sizes.want(['a', 'b']);
  sizes.want(['b', 'a', 'c']);
  await sizes.settled();
  sizes.want(['a', 'b', 'c']);
  await sizes.settled();
  assert.deepEqual(asked, ['a', 'b', 'c']);
});

test('a file that does not say the size of its picture, and one that cannot be read, have none: that is known too, and they are not read again', async () => {
  const gone = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
  const { sizeOf, asked } = reader({ raw: null, gone, a: wide });
  const sizes = openSizes({ sizeOf });
  sizes.want(['raw', 'gone', 'a']);
  await sizes.settled();
  assert.deepEqual([sizes.of('raw'), sizes.of('gone'), sizes.of('a')], [null, null, wide]);
  sizes.want(['raw', 'gone']);
  await sizes.settled();
  assert.deepEqual(asked, ['raw', 'gone', 'a']);
});

test('what goes wrong that is not of the disk is not passed over: whoever asks for a size from then on is told what went wrong', async () => {
  const { sizeOf, asked } = reader({ a: new TypeError('something of the program'), b: wide });
  const sizes = openSizes({ sizeOf });
  sizes.want(['a', 'b']);
  await assert.rejects(sizes.settled(), (error) => error.cause instanceof TypeError);
  // (It is said of which file it was: that is where to look.)
  assert.throws(() => sizes.of('b'), /The size of the picture in a could not be read: something of the program/);
  assert.throws(() => sizes.want(['b']), /The size of the picture in a could not be read: something of the program/);
  // (Nothing more is read.)
  assert.deepEqual(asked, ['a']);
});

test('files that are wanted while others are being read are read after them', async () => {
  let letGo;
  const held = new Promise((resolve) => { letGo = resolve; });
  const { sizeOf, asked } = reader({ a: wide, b: upright, c: wide }, { held });
  const sizes = openSizes({ sizeOf });
  sizes.want(['a']);
  sizes.want(['b', 'c']);
  letGo();
  await sizes.settled();
  assert.deepEqual(asked, ['a', 'b', 'c']);
  assert.deepEqual([sizes.of('b'), sizes.of('c')], [upright, wide]);
});
