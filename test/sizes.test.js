import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openSizes } from '../src/sizes.js';

// A disk as the sizes see it: each file with the size of its picture (or the error that
// reading it gives), and a stamp that is another once the file was changed. It says
// which files were read, in order.
function disk(files, { held = null } = {}) {
  const read = [];
  return {
    files,
    read,
    sizeOf: async (file) => {
      read.push(file);
      if (held !== null) await held;
      if (files[file].size instanceof Error) throw files[file].size;
      return files[file].size;
    },
    stampOf: async (file) => {
      if (!Object.hasOwn(files, file)) throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
      return files[file].stamp;
    },
  };
}
const wide = { width: 4032, height: 3024 };
const upright = { width: 3024, height: 4032 };
const gone = () => Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });

test('the size of a picture is not known until it was read; it is read when it is wanted, and known from then on', async () => {
  const { sizeOf, stampOf, read } = disk({ a: { size: wide, stamp: 1 }, b: { size: upright, stamp: 1 } });
  const sizes = openSizes({ sizeOf, stampOf });
  assert.equal(sizes.of('a'), undefined);
  sizes.want(['a', 'b']);
  // (It is read meanwhile: who wants it does not wait for it.)
  assert.equal(sizes.of('a'), undefined);
  await sizes.settled();
  assert.deepEqual([sizes.of('a'), sizes.of('b')], [wide, upright]);
  assert.deepEqual(read, ['a', 'b']);
});

test('a file is read once, however often its size is wanted, for as long as it is the file it was', async () => {
  const { sizeOf, stampOf, read } = disk({ a: { size: wide, stamp: 1 }, b: { size: upright, stamp: 1 }, c: { size: wide, stamp: 1 } });
  const sizes = openSizes({ sizeOf, stampOf });
  sizes.want(['a', 'b']);
  sizes.want(['b', 'a', 'c']);
  await sizes.settled();
  sizes.want(['a', 'b', 'c']);
  await sizes.settled();
  assert.deepEqual(read, ['a', 'b', 'c']);
});

test('a file that was changed since (another picture was put in its place, it was turned) is read again when its size is wanted next', async () => {
  const on = disk({ a: { size: wide, stamp: 1 }, b: { size: wide, stamp: 1 } });
  const sizes = openSizes(on);
  sizes.want(['a', 'b']);
  await sizes.settled();
  on.files.a = { size: upright, stamp: 2 };
  // Until it is wanted again, it is as it was read.
  assert.equal(sizes.of('a'), wide);
  sizes.want(['a', 'b']);
  await sizes.settled();
  assert.deepEqual([sizes.of('a'), sizes.of('b')], [upright, wide]);
  assert.deepEqual(on.read, ['a', 'b', 'a']);
});

test('a file that does not say the size of its picture has none: that is known too, and it is not read again while it is the file it was', async () => {
  const { sizeOf, stampOf, read } = disk({ raw: { size: null, stamp: 1 }, a: { size: wide, stamp: 1 } });
  const sizes = openSizes({ sizeOf, stampOf });
  sizes.want(['raw', 'a']);
  await sizes.settled();
  assert.deepEqual([sizes.of('raw'), sizes.of('a')], [null, wide]);
  sizes.want(['raw']);
  await sizes.settled();
  assert.deepEqual(read, ['raw', 'a']);
});

test('a file that cannot be read now (it is gone, its disk does not answer) has no size that is known: that is said once, and it is read again when its size is wanted next', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const on = disk({ a: { size: gone(), stamp: 1 }, b: { size: wide, stamp: 1 } });
  const sizes = openSizes(on);
  sizes.want(['a', 'b', 'not there']);
  await sizes.settled();
  assert.deepEqual([sizes.of('a'), sizes.of('not there'), sizes.of('b')], [undefined, undefined, wide]);
  assert.deepEqual(said.mock.calls.map((call) => call.arguments[0]), ['The size of the picture in a could not be read: ENOENT: no such file', 'The size of the picture in not there could not be read: ENOENT: no such file']);
  // Wanted again while it still cannot be read: tried again, and not said again.
  sizes.want(['a']);
  await sizes.settled();
  assert.equal(said.mock.calls.length, 2);
  // It can be read: it has its size. One that was known and cannot be read any more has none.
  on.files.a = { size: upright, stamp: 1 };
  on.files.b = { size: gone(), stamp: 2 };
  sizes.want(['a', 'b']);
  await sizes.settled();
  assert.deepEqual([sizes.of('a'), sizes.of('b')], [upright, undefined]);
  assert.deepEqual(on.read, ['a', 'b', 'a', 'a', 'b']);
});

test('what goes wrong that is not of the disk is not passed over: whoever asks for a size from then on is told what went wrong, and for which file', async () => {
  const { sizeOf, stampOf, read } = disk({ a: { size: new TypeError('something of the program'), stamp: 1 }, b: { size: wide, stamp: 1 } });
  const sizes = openSizes({ sizeOf, stampOf });
  sizes.want(['a', 'b']);
  await assert.rejects(sizes.settled(), (error) => error.cause instanceof TypeError);
  assert.throws(() => sizes.of('b'), /The size of the picture in a could not be read: something of the program/);
  assert.throws(() => sizes.want(['b']), /The size of the picture in a could not be read: something of the program/);
  // (Nothing more is read.)
  assert.deepEqual(read, ['a']);
});

test('files that are wanted while others are being read are read after them, also those that are wanted as the reading ends', async () => {
  let letGo;
  const held = new Promise((resolve) => { letGo = resolve; });
  const on = disk({ a: { size: wide, stamp: 1 }, b: { size: upright, stamp: 1 }, c: { size: wide, stamp: 1 } }, { held });
  const sizes = openSizes(on);
  sizes.want(['a']);
  sizes.want(['b', 'c']);
  letGo();
  await sizes.settled();
  assert.deepEqual(on.read, ['a', 'b', 'c']);
  assert.deepEqual([sizes.of('b'), sizes.of('c')], [upright, wide]);
  // Wanted in the moment the reading has nothing left: it is read all the same.
  on.files.d = { size: upright, stamp: 1 };
  const done = sizes.settled();
  sizes.want(['d']);
  await done;
  await sizes.settled();
  assert.equal(sizes.of('d'), upright);
});

test('how a file was when it was read is told by the disk: when it was changed last, and how large it is', async () => {
  const stats = { '/pictures/a.jpg': { mtimeMs: 1000, size: 50 } };
  const read = [];
  const sizes = openSizes({ disk: { stat: async (file) => stats[file] }, sizeOf: async (file) => { read.push(file); return wide; } });
  sizes.want(['/pictures/a.jpg']);
  await sizes.settled();
  sizes.want(['/pictures/a.jpg']);
  await sizes.settled();
  assert.deepEqual(read, ['/pictures/a.jpg']);
  // Another time, or another length: another file.
  stats['/pictures/a.jpg'] = { mtimeMs: 1000, size: 51 };
  sizes.want(['/pictures/a.jpg']);
  await sizes.settled();
  stats['/pictures/a.jpg'] = { mtimeMs: 2000, size: 51 };
  sizes.want(['/pictures/a.jpg']);
  await sizes.settled();
  assert.equal(read.length, 3);
});
