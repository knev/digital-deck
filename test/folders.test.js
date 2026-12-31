import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { foldersIn } from '../src/folders.js';
import { ValidationError } from '../src/validation.js';

const SHOWN = ['jpg', 'png'];
// A folder with the files named, each a path seen from the folder; the folders on the way are made.
function folderWith(files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-folders-')));
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  return root;
}
const correctable = (what) => (error) => error instanceof ValidationError && what.test(error.message);

test('the folders in a folder are told by name, each with where it is, in the order of their names', async () => {
  const root = folderWith(['Holiday/a.jpg', 'Family/b.jpg', 'Year 10/c.jpg', 'Year 9/d.jpg']);
  const { directory, folders } = await foldersIn(root, SHOWN);
  assert.equal(directory, root);
  assert.deepEqual(folders, ['Family', 'Holiday', 'Year 9', 'Year 10'].map((name) => ({ name, directory: join(root, name) })));
});

test('with them comes the folder that this one is in, to go up to; the top of the file system is in none', async () => {
  const root = folderWith(['Holiday/a.jpg']);
  assert.equal((await foldersIn(join(root, 'Holiday'), SHOWN)).parent, root);
  const top = parse(root).root;
  assert.equal((await foldersIn(top, SHOWN)).parent, null);
});

test('and how many pictures are in the folder itself: the files with one of the endings, not those of the folders in it', async () => {
  const root = folderWith(['a.jpg', 'b.PNG', 'notes.txt', 'c.heic', 'Holiday/d.jpg']);
  assert.equal((await foldersIn(root, SHOWN)).pictures, 2);
  assert.equal((await foldersIn(root, [...SHOWN, 'heic'])).pictures, 3);
  assert.equal((await foldersIn(join(root, 'Holiday'), SHOWN)).pictures, 1);
});

test('what is hidden is left out, and a link is not a folder to go into: as with the pictures', async () => {
  const root = folderWith(['Holiday/a.jpg', '.sync/b.jpg', '.hidden.jpg', 'elsewhere/c.jpg']);
  symlinkSync(join(root, 'elsewhere'), join(root, 'link'));
  const { folders, pictures } = await foldersIn(root, SHOWN);
  assert.deepEqual(folders.map((each) => each.name), ['elsewhere', 'Holiday']);
  assert.equal(pictures, 0);
});

test('a folder is named by its full path, however that is written', async () => {
  const root = folderWith(['Holiday/day 2/a.jpg']);
  assert.equal((await foldersIn(join(root, 'Holiday', 'day 2', '..', '..', 'Holiday') + '/', SHOWN)).directory, join(root, 'Holiday'));
  for (const written of ['Holiday', './Holiday', '~/Pictures', '', null, undefined, 7]) await assert.rejects(foldersIn(written, SHOWN), correctable(/full path/), String(written));
});

test('a folder that is not there, is a file, or may not be looked into is said to be so', async (t) => {
  const root = folderWith(['Holiday/a.jpg', 'closed/b.jpg']);
  await assert.rejects(foldersIn(join(root, 'none'), SHOWN), correctable(/The folder .*none does not exist/));
  await assert.rejects(foldersIn(join(root, 'Holiday', 'a.jpg'), SHOWN), correctable(/The folder .*a\.jpg does not exist/));
  if (process.getuid?.() === 0) return;
  chmodSync(join(root, 'closed'), 0o000);
  t.after(() => chmodSync(join(root, 'closed'), 0o755));
  await assert.rejects(foldersIn(join(root, 'closed'), SHOWN), correctable(/The folder .*closed cannot be read/));
});
