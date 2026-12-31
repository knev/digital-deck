import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXCLUDED_LIST, canBeListed, filesNamedBy, listIn, listsOver, putOnList, takeOffList, takeOffLists } from '../src/excluded.js';
import { ValidationError } from '../src/validation.js';

// A picture folder of its own, with the folders named in it.
function folder(...inside) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'deck-excluded-')));
  for (const each of inside) mkdirSync(join(directory, each), { recursive: true });
  return directory;
}
const listOf = (directory) => join(directory, EXCLUDED_LIST);
const written = (directory) => JSON.parse(readFileSync(listOf(directory), 'utf8'));
const correctable = (what) => (error) => error instanceof ValidationError && what.test(error.message);

test('the list of a picture folder is a hidden file at its top, called .digital-deck-excluded', () => {
  assert.equal(EXCLUDED_LIST, '.digital-deck-excluded');
});

test('a folder without a list has none', () => {
  assert.equal(listIn(folder()), null);
});

test('a picture that is put on the list of its folder is named by it, as its path in the folder; the list keeps the order the pictures were put on it in', () => {
  const directory = folder();
  putOnList(directory, 'day 2/b.png');
  putOnList(directory, 'a.jpg');
  assert.deepEqual(written(directory), ['day 2/b.png', 'a.jpg']);
  assert.deepEqual(listIn(directory).names, ['day 2/b.png', 'a.jpg']);
  assert.equal(listIn(directory).directory, directory);
  // (And the file that the list is.)
  assert.equal(listIn(directory).file, listOf(directory));
  // The file is one that a person can read and write: a name on each line.
  assert.equal(readFileSync(listOf(directory), 'utf8'), '[\n  "day 2/b.png",\n  "a.jpg"\n]\n');
});

test('a picture is on the list once, however often it is put there', () => {
  const directory = folder();
  putOnList(directory, 'a.jpg');
  putOnList(directory, 'a.jpg');
  assert.deepEqual(written(directory), ['a.jpg']);
});

test('a picture that is taken off the list is named no more; a list that names nothing is taken away', () => {
  const directory = folder();
  putOnList(directory, 'a.jpg');
  putOnList(directory, 'b.jpg');
  takeOffList(directory, 'a.jpg');
  assert.deepEqual(written(directory), ['b.jpg']);
  takeOffList(directory, 'b.jpg');
  assert.equal(existsSync(listOf(directory)), false);
  assert.equal(listIn(directory), null);
});

test('a list is told with when it was written', () => {
  const directory = folder();
  putOnList(directory, 'a.jpg');
  utimesSync(listOf(directory), new Date(1_700_000_000_000), new Date(1_700_000_000_000));
  assert.equal(listIn(directory).writtenMs, 1_700_000_000_000);
});

test('a list that does not hold a list of pictures is something to correct, and is named', () => {
  const directory = folder();
  for (const held of ['not json', '{"a.jpg": true}', '"a.jpg"', '[7]', '[""]', '["/a.jpg"]', '["../a.jpg"]', '["day 2//b.png"]', '[".hidden/a.jpg"]', '["a.jpg", null]']) {
    writeFileSync(listOf(directory), held);
    assert.throws(() => listIn(directory), correctable(new RegExp(`${EXCLUDED_LIST.replaceAll('.', '\\.')}`)), held);
    // Nothing is put on such a list, or taken off it: it is left as it was found.
    assert.throws(() => putOnList(directory, 'c.jpg'), correctable(/excluded/), held);
    assert.throws(() => takeOffList(directory, 'a.jpg'), correctable(/excluded/), held);
    assert.equal(readFileSync(listOf(directory), 'utf8'), held);
  }
});

test('what is called as a list is, and is no file, is no list: not a folder, and not a link to a file elsewhere', () => {
  const asFolder = folder(EXCLUDED_LIST);
  assert.throws(() => listIn(asFolder), correctable(/is not a file/));
  assert.throws(() => putOnList(asFolder, 'a.jpg'), correctable(/is not a file/));

  const linked = folder();
  const elsewhere = join(folder(), 'list.json');
  writeFileSync(elsewhere, '["a.jpg"]');
  symlinkSync(elsewhere, listOf(linked));
  assert.throws(() => listIn(linked), correctable(/is not a file/));
  assert.throws(() => putOnList(linked, 'b.jpg'), correctable(/is not a file/));
  assert.equal(readFileSync(elsewhere, 'utf8'), '["a.jpg"]');
});

test('the lists that count for the pictures of a folder that is meant alone: its own', () => {
  const directory = folder('day 2');
  putOnList(directory, 'a.jpg');
  putOnList(join(directory, 'day 2'), 'b.png');
  assert.deepEqual(listsOver(directory, ['a.jpg', 'c.jpg'], { withFoldersIn: false }).map((list) => list.directory), [directory]);
});

test('with the folders in it, the lists of the folders on the way to a picture count too: each for the folder it is in', () => {
  const directory = folder('day 2/evening', 'day 3', 'empty');
  putOnList(directory, 'a.jpg');
  putOnList(join(directory, 'day 2'), 'b.png');
  putOnList(join(directory, 'day 2', 'evening'), 'c.jpg');
  // (No picture is in "empty", so its list is not looked for; "day 3" has none.)
  putOnList(join(directory, 'empty'), 'e.jpg');
  const lists = listsOver(directory, ['a.jpg', 'day 2/evening/c.jpg', 'day 2/evening/d.jpg', 'day 3/f.jpg'], { withFoldersIn: true });
  assert.deepEqual(lists.map((list) => [list.directory, list.names]), [
    [directory, ['a.jpg']],
    [join(directory, 'day 2'), ['b.png']],
    [join(directory, 'day 2', 'evening'), ['c.jpg']],
  ]);
});

test('a folder without a list of its own still has those of the folders in it', () => {
  const directory = folder('day 2');
  putOnList(join(directory, 'day 2'), 'b.png');
  assert.deepEqual(listsOver(directory, ['day 2/b.png'], { withFoldersIn: true }).map((list) => list.directory), [join(directory, 'day 2')]);
  assert.deepEqual(listsOver(directory, ['day 2/b.png'], { withFoldersIn: false }), []);
});

test('what lists exclude is told as the files they name, each seen from the folder its list is in', () => {
  const directory = folder('day 2');
  putOnList(directory, 'a.jpg');
  putOnList(directory, 'day 2/b.png');
  putOnList(join(directory, 'day 2'), 'c.jpg');
  assert.deepEqual(filesNamedBy(listsOver(directory, ['day 2/c.jpg'], { withFoldersIn: true })), [
    join(directory, 'a.jpg'), join(directory, 'day 2', 'b.png'), join(directory, 'day 2', 'c.jpg'),
  ]);
});

test('a file is taken off every list that names it, which says whether one did', () => {
  const directory = folder('day 2');
  putOnList(directory, 'a.jpg');
  putOnList(directory, 'day 2/b.png');
  putOnList(join(directory, 'day 2'), 'b.png');
  const lists = () => listsOver(directory, ['day 2/b.png'], { withFoldersIn: true });
  assert.equal(takeOffLists(lists(), join(directory, 'day 2', 'b.png')), true);
  assert.deepEqual(written(directory), ['a.jpg']);
  assert.equal(existsSync(listOf(join(directory, 'day 2'))), false);
  assert.equal(takeOffLists(lists(), join(directory, 'day 2', 'b.png')), false);
  assert.equal(takeOffLists(lists(), join(directory, 'c.jpg')), false);
  assert.deepEqual(written(directory), ['a.jpg']);
});

test('only what can name a picture of the folder is put on its list: a path into it, of which nothing is hidden', () => {
  const directory = folder();
  for (const path of ['', '../a.jpg', '.hidden/a.jpg', 'day 2//b.png', '/a.jpg', 'day 2/', 7, null]) {
    assert.equal(canBeListed(path), false, String(path));
    assert.throws(() => putOnList(directory, path), /cannot be on a list of excluded pictures/, String(path));
  }
  assert.equal(canBeListed('day 2/b.png'), true);
  assert.equal(listIn(directory), null);
});
