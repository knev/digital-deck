import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openShown } from '../src/shown.js';

test('nothing was shown until a screen says so', () => {
  assert.deepEqual(openShown().recent(), []);
});

test('the pictures shown last are kept, the latest first', () => {
  const shown = openShown();
  for (const file of ['/pictures/a.jpg', '/pictures/b.jpg', '/pictures/c.jpg']) shown.show(file);
  assert.deepEqual(shown.recent(), ['/pictures/c.jpg', '/pictures/b.jpg', '/pictures/a.jpg']);
});

test('a picture that is shown again is the latest, and is there once', () => {
  const shown = openShown();
  for (const file of ['/pictures/a.jpg', '/pictures/b.jpg', '/pictures/a.jpg']) shown.show(file);
  assert.deepEqual(shown.recent(), ['/pictures/a.jpg', '/pictures/b.jpg']);
});

test('only so many are remembered: of more, the one shown longest ago is forgotten', () => {
  const shown = openShown({ remember: 3 });
  for (const file of ['a', 'b', 'c', 'd']) shown.show(file);
  assert.deepEqual(shown.recent(), ['d', 'c', 'b']);
});

// What is listed of some files, as the list asks it: here, of each file the file itself;
// and nothing (null) of those in `gone`, which are no pictures of the deck any more.
const allBut = (...gone) => async (files) => files.map((file) => (gone.includes(file) ? null : file));
const all = allBut();

test('the few pictures shown last are listed, the latest first: six, until it is said how many', async () => {
  assert.deepEqual(await openShown().latest(all), []);
  const shown = openShown({ keep: 3 });
  for (const file of ['a', 'b', 'c', 'd']) shown.show(file);
  assert.deepEqual(await shown.latest(all), ['d', 'c', 'b']);
  const six = openShown();
  for (const file of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) six.show(file);
  assert.deepEqual(await six.latest(all), ['h', 'g', 'f', 'e', 'd', 'c']);
});

test('what is listed of a picture is what is told of its file', async () => {
  const shown = openShown();
  for (const file of ['a', 'b']) shown.show(file);
  assert.deepEqual(await shown.latest(async (files) => files.map((file) => ({ file, picture: `/picture/${file}` }))), [{ file: 'b', picture: '/picture/b' }, { file: 'a', picture: '/picture/a' }]);
});

test('a picture that is not to be listed any more does not count as one of the few: the one shown before them is listed in its place', async () => {
  const shown = openShown({ keep: 3 });
  for (const file of ['a', 'b', 'c', 'd', 'e']) shown.show(file);
  assert.deepEqual(await shown.latest(allBut('d')), ['e', 'c', 'b']);
  // The next one comes on screen: of the three that are listed, the one shown longest ago goes for it, and no other.
  shown.show('f');
  assert.deepEqual(await shown.latest(allBut('d')), ['f', 'e', 'c']);
  // However many are not: those that are listed are the latest of the others.
  assert.deepEqual(await shown.latest(allBut('f', 'e', 'd')), ['c', 'b', 'a']);
  assert.deepEqual(await shown.latest(allBut('f', 'e', 'd', 'b')), ['c', 'a']);
  // One that is to be listed again (it was excluded, and is included) is where it was.
  assert.deepEqual(await shown.latest(all), ['f', 'e', 'd']);
});

test('the files are asked about a few at a time, the latest first, and no more of them than it takes', async () => {
  const shown = openShown({ keep: 2 });
  for (const file of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) shown.show(file);
  const asked = [];
  const telling = (tell) => async (files) => { asked.push(files); return tell(files); };
  assert.deepEqual(await shown.latest(telling(all)), ['g', 'f']);
  assert.deepEqual(asked, [['g', 'f']]);
  asked.length = 0;
  assert.deepEqual(await shown.latest(telling(allBut('g', 'e'))), ['f', 'd']);
  assert.deepEqual(asked, [['g', 'f'], ['e', 'd']]);
});

test('a picture that comes on screen while the list is made is in the list the next time: the list is of the pictures as they were when it was asked for', async () => {
  const shown = openShown({ keep: 2 });
  for (const file of ['a', 'b', 'c', 'd']) shown.show(file);
  const meanwhile = async (files) => { shown.show('z'); return files.map((file) => (file === 'd' ? null : file)); };
  assert.deepEqual(await shown.latest(meanwhile), ['c', 'b']);
  assert.deepEqual(await shown.latest(all), ['z', 'd']);
});

test('what is given of the pictures shown is not the list itself', () => {
  const shown = openShown();
  shown.show('a');
  shown.recent().push('b');
  assert.deepEqual(shown.recent(), ['a']);
});
