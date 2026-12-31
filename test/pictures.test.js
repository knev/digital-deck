import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { picturesIn, pictureAt } from '../src/pictures.js';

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
  assert.deepEqual(await picturesIn(folder), ['a.jpg', 'b.JPEG', 'c.png', 'd.webp', 'e.gif', 'f.avif']);
});

test('the pictures of the folders in a folder follow its own, each written with its path', async () => {
  const folder = folderWith(['z.jpg', 'a.jpg', 'summer/beach.jpg', 'summer/day 2/boat.png', 'autumn/leaf.jpg']);
  assert.deepEqual(await picturesIn(folder), ['a.jpg', 'z.jpg', 'autumn/leaf.jpg', 'summer/beach.jpg', 'summer/day 2/boat.png']);
});

test('pictures are in the order of their names, a number in a name counted as a number', async () => {
  const folder = folderWith(['IMG_10.jpg', 'IMG_9.jpg', 'IMG_100.jpg']);
  assert.deepEqual(await picturesIn(folder), ['IMG_9.jpg', 'IMG_10.jpg', 'IMG_100.jpg']);
});

test('what is hidden is left out: a file or a folder whose name starts with a dot', async () => {
  const folder = folderWith(['seen.jpg', '.hidden.jpg', '.sync/Archive/deleted.jpg', 'album/.thumbnails/small.jpg']);
  assert.deepEqual(await picturesIn(folder), ['seen.jpg']);
});

test('a link is not followed, neither to a folder nor to a picture', async () => {
  const elsewhere = folderWith(['private.jpg']);
  const folder = folderWith(['seen.jpg']);
  symlinkSync(elsewhere, join(folder, 'linked-folder'));
  symlinkSync(join(elsewhere, 'private.jpg'), join(folder, 'linked.jpg'));
  assert.deepEqual(await picturesIn(folder), ['seen.jpg']);
});

test('a folder that is not there cannot be listed', async () => {
  await assert.rejects(picturesIn(join(folderWith([]), 'gone')), { code: 'ENOENT' });
});

test('a picture of a folder is found by its path, as the file it is and the type to send it as', async () => {
  const folder = folderWith(['summer/day 2/boat.PNG']);
  const found = await pictureAt(folder, 'summer/day 2/boat.PNG');
  assert.deepEqual([found.path, found.type], [join(folder, 'summer', 'day 2', 'boat.PNG'), 'image/png']);
});

test('nothing is found for what the list of pictures would not hold', async () => {
  const folder = folderWith(['seen.jpg', 'notes.txt', '.hidden.jpg', '.sync/deleted.jpg', 'album.jpg/inside.txt']);
  for (const path of ['gone.jpg', 'notes.txt', '.hidden.jpg', '.sync/deleted.jpg', 'album.jpg', 'seen.jpg/more.jpg', '', 'seen.jpg/']) {
    assert.equal(await pictureAt(folder, path), null, path);
  }
});

test('nothing outside the folder is found, however the path is written', async () => {
  const outer = folderWith(['secret.jpg', 'pictures/seen.jpg']);
  const folder = join(outer, 'pictures');
  for (const path of ['../secret.jpg', 'x/../../secret.jpg', join(outer, 'secret.jpg'), '/secret.jpg', './seen.jpg']) {
    assert.equal(await pictureAt(folder, path), null, path);
  }
});

test('a link is not followed to a picture, nor through a folder', async () => {
  const elsewhere = folderWith(['private.jpg']);
  const folder = folderWith(['seen.jpg']);
  symlinkSync(elsewhere, join(folder, 'linked-folder'));
  symlinkSync(join(elsewhere, 'private.jpg'), join(folder, 'linked.jpg'));
  assert.equal(await pictureAt(folder, 'linked.jpg'), null);
  assert.equal(await pictureAt(folder, 'linked-folder/private.jpg'), null);
});

test('a folder that is itself reached by a link shows its pictures', async () => {
  const real = folderWith(['seen.jpg']);
  const link = join(folderWith([]), 'pictures');
  symlinkSync(real, link);
  assert.deepEqual(await picturesIn(link), ['seen.jpg']);
  assert.equal((await pictureAt(link, 'seen.jpg')).path, join(link, 'seen.jpg'));
});
