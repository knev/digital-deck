import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PICTURE_TYPES, endingOf, picturesIn, pictureAt } from '../src/pictures.js';

// The endings that are listed where nothing else is said: those of the pictures a browser shows.
const SHOWN = Object.keys(PICTURE_TYPES);
// A folder with the folders in it: what most of these tests are about.
const DEEP = { withFoldersIn: true };

// A folder with the files named, each a path seen from the folder; the folders on the way are made.
function folderWith(files) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'deck-pictures-')));
  for (const file of files) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), file);
  }
  return folder;
}

test('the pictures of a folder are the files a browser can show, whatever the case of their ending', async () => {
  const folder = folderWith(['a.jpg', 'b.JPEG', 'c.png', 'd.webp', 'e.gif', 'f.avif', 'notes.txt', 'film.mov', 'jpg', 'raw.heic']);
  assert.deepEqual(await picturesIn(folder, SHOWN, DEEP), ['a.jpg', 'b.JPEG', 'c.png', 'd.webp', 'e.gif', 'f.avif']);
});

test('the pictures of the folders in a folder follow its own, each written with its path', async () => {
  const folder = folderWith(['z.jpg', 'a.jpg', 'summer/beach.jpg', 'summer/day 2/boat.png', 'autumn/leaf.jpg']);
  assert.deepEqual(await picturesIn(folder, SHOWN, DEEP), ['a.jpg', 'z.jpg', 'autumn/leaf.jpg', 'summer/beach.jpg', 'summer/day 2/boat.png']);
});

test('pictures are in the order of their names, a number in a name counted as a number', async () => {
  const folder = folderWith(['IMG_10.jpg', 'IMG_9.jpg', 'IMG_100.jpg']);
  assert.deepEqual(await picturesIn(folder, SHOWN, DEEP), ['IMG_9.jpg', 'IMG_10.jpg', 'IMG_100.jpg']);
});

test('what is hidden is left out: a file or a folder whose name starts with a dot', async () => {
  const folder = folderWith(['seen.jpg', '.hidden.jpg', '.sync/Archive/deleted.jpg', 'album/.thumbnails/small.jpg']);
  assert.deepEqual(await picturesIn(folder, SHOWN, DEEP), ['seen.jpg']);
});

test('a link is not followed, neither to a folder nor to a picture', async () => {
  const elsewhere = folderWith(['private.jpg']);
  const folder = folderWith(['seen.jpg']);
  symlinkSync(elsewhere, join(folder, 'linked-folder'));
  symlinkSync(join(elsewhere, 'private.jpg'), join(folder, 'linked.jpg'));
  assert.deepEqual(await picturesIn(folder, SHOWN, DEEP), ['seen.jpg']);
});

test('a folder that is not there cannot be listed', async () => {
  await assert.rejects(picturesIn(join(folderWith([]), 'gone'), SHOWN, DEEP), { code: 'ENOENT' });
});

test('a picture of a folder is found by its path, as the file it is and the type to send it as', async () => {
  const folder = folderWith(['summer/day 2/boat.PNG']);
  assert.equal(await pictureAt(folder, 'summer/day 2/boat.PNG', SHOWN, DEEP), join(folder, 'summer', 'day 2', 'boat.PNG'));
});

test('what a browser shows is known by its ending, with the type it is sent as', () => {
  assert.deepEqual([PICTURE_TYPES[endingOf('boat.PNG')], PICTURE_TYPES[endingOf('a.b.jpeg')]], ['image/png', 'image/jpeg']);
  assert.deepEqual([endingOf('jpg'), endingOf('.hidden'), PICTURE_TYPES[endingOf('raw.heic')]], [undefined, 'hidden', undefined]);
});

test('files of other endings are pictures where those endings are asked for', async () => {
  const folder = folderWith(['a.jpg', 'phone.HEIC', 'camera.cr2', 'notes.txt']);
  assert.deepEqual(await picturesIn(folder, [...SHOWN, 'heic'], DEEP), ['a.jpg', 'phone.HEIC']);
  assert.deepEqual(await picturesIn(folder, ['cr2'], DEEP), ['camera.cr2']);
  assert.equal(await pictureAt(folder, 'phone.HEIC', [...SHOWN, 'heic'], DEEP), join(folder, 'phone.HEIC'));
  assert.equal(await pictureAt(folder, 'phone.HEIC', SHOWN, DEEP), null);
});

test('nothing is found for what the list of pictures would not hold', async () => {
  const folder = folderWith(['seen.jpg', 'notes.txt', '.hidden.jpg', '.sync/deleted.jpg', 'album.jpg/inside.txt']);
  for (const path of ['gone.jpg', 'notes.txt', '.hidden.jpg', '.sync/deleted.jpg', 'album.jpg', 'seen.jpg/more.jpg', '', 'seen.jpg/']) {
    assert.equal(await pictureAt(folder, path, SHOWN, DEEP), null, path);
  }
});

test('nothing outside the folder is found, however the path is written', async () => {
  const outer = folderWith(['secret.jpg', 'pictures/seen.jpg']);
  const folder = join(outer, 'pictures');
  for (const path of ['../secret.jpg', 'x/../../secret.jpg', join(outer, 'secret.jpg'), '/secret.jpg', './seen.jpg']) {
    assert.equal(await pictureAt(folder, path, SHOWN, DEEP), null, path);
  }
});

test('a link is not followed to a picture, nor through a folder', async () => {
  const elsewhere = folderWith(['private.jpg']);
  const folder = folderWith(['seen.jpg']);
  symlinkSync(elsewhere, join(folder, 'linked-folder'));
  symlinkSync(join(elsewhere, 'private.jpg'), join(folder, 'linked.jpg'));
  assert.equal(await pictureAt(folder, 'linked.jpg', SHOWN, DEEP), null);
  assert.equal(await pictureAt(folder, 'linked-folder/private.jpg', SHOWN, DEEP), null);
});

test('a folder that is itself reached by a link shows its pictures', async () => {
  const real = folderWith(['seen.jpg']);
  const link = join(folderWith([]), 'pictures');
  symlinkSync(real, link);
  assert.deepEqual(await picturesIn(link, SHOWN, DEEP), ['seen.jpg']);
  assert.equal(await pictureAt(link, 'seen.jpg', SHOWN, DEEP), join(link, 'seen.jpg'));
});

// ---- A folder by itself, without the folders in it ----

test('asked for the folder alone, the pictures of the folders in it are left out', async () => {
  const folder = folderWith(['z.jpg', 'a.jpg', 'summer/beach.jpg', 'summer/day 2/boat.png']);
  assert.deepEqual(await picturesIn(folder, SHOWN, { withFoldersIn: false }), ['a.jpg', 'z.jpg']);
  assert.deepEqual(await picturesIn(folder, SHOWN, { withFoldersIn: true }), ['a.jpg', 'z.jpg', 'summer/beach.jpg', 'summer/day 2/boat.png']);
});

test('in a folder alone, a picture in a folder in it is not found', async () => {
  const folder = folderWith(['a.jpg', 'summer/beach.jpg']);
  assert.equal(await pictureAt(folder, 'a.jpg', SHOWN, { withFoldersIn: false }), join(folder, 'a.jpg'));
  assert.equal(await pictureAt(folder, 'summer/beach.jpg', SHOWN, { withFoldersIn: false }), null);
  assert.equal(await pictureAt(folder, 'summer/beach.jpg', SHOWN, { withFoldersIn: true }), join(folder, 'summer', 'beach.jpg'));
});
