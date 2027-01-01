import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLAIN_DISK, openDisk } from '../src/disk.js';

// A folder of this computer under which the pictures are: what the server knows as
// /TorrentSync/Fotos is, here, mapped/TorrentSync/Fotos.
function mapped() {
  const prefix = join(realpathSync(mkdtempSync(join(tmpdir(), 'deck-disk-'))), 'mapped');
  mkdirSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool'), { recursive: true });
  writeFileSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool', 'a.jpg'), 'the picture a');
  return { prefix, disk: openDisk(prefix) };
}

test('a path is, on the disk, under the folder the pictures are mapped under: what is seen as /TorrentSync/Fotos is there', () => {
  const { prefix, disk } = mapped();
  assert.equal(disk.real('/TorrentSync/Fotos/Cool/a.jpg'), join(prefix, 'TorrentSync', 'Fotos', 'Cool', 'a.jpg'));
  assert.equal(disk.real('/'), `${prefix}/`);
});

test('without such a folder a path is where it says: the disk as it is', () => {
  assert.equal(PLAIN_DISK.real('/TorrentSync/Fotos'), '/TorrentSync/Fotos');
  assert.equal(openDisk('').real('/a/b'), '/a/b');
  const { prefix } = mapped();
  assert.equal(PLAIN_DISK.readFileSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool', 'a.jpg'), 'utf8'), 'the picture a');
});

test('what is read, looked at and listed is what is there under the mapped folder', async () => {
  const { disk } = mapped();
  assert.equal(disk.readFileSync('/TorrentSync/Fotos/Cool/a.jpg', 'utf8'), 'the picture a');
  assert.deepEqual((await disk.readdir('/TorrentSync/Fotos', { withFileTypes: true })).map((entry) => [entry.name, entry.isDirectory()]), [['Cool', true]]);
  assert.deepEqual(await disk.readdir('/'), ['TorrentSync']);
  assert.equal((await disk.stat('/TorrentSync/Fotos/Cool/a.jpg')).isFile(), true);
  assert.equal(disk.statSync('/TorrentSync/Fotos').isDirectory(), true);
  assert.equal(disk.lstatSync('/TorrentSync/Fotos/Cool/a.jpg').isFile(), true);
  // What is not there is not there, as the disk itself says it where it is asked not to make a fuss.
  assert.equal(disk.statSync('/TorrentSync/Gone', { throwIfNoEntry: false }), undefined);
  assert.equal(disk.lstatSync('/TorrentSync/Gone', { throwIfNoEntry: false }), undefined);
});

test('what is written, made, moved and taken away is so under the mapped folder', async () => {
  const { prefix, disk } = mapped();
  disk.writeFileSync('/TorrentSync/Fotos/.list', '["a"]\n');
  assert.equal(readFileSync(join(prefix, 'TorrentSync', 'Fotos', '.list'), 'utf8'), '["a"]\n');
  await disk.mkdir('/TorrentSync/Fotos/.deleted/Cool', { recursive: true });
  await disk.rename('/TorrentSync/Fotos/Cool/a.jpg', '/TorrentSync/Fotos/.deleted/Cool/a.jpg');
  assert.deepEqual([existsSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool', 'a.jpg')), readFileSync(join(prefix, 'TorrentSync', 'Fotos', '.deleted', 'Cool', 'a.jpg'), 'utf8')], [false, 'the picture a']);
  disk.rmSync('/TorrentSync/Fotos/.list', { force: true });
  assert.equal(existsSync(join(prefix, 'TorrentSync', 'Fotos', '.list')), false);
});

test('where a path really leads is told as it is seen: without the mapped folder in front', async () => {
  const { prefix, disk } = mapped();
  assert.equal(await disk.realpath('/TorrentSync/Fotos/Cool/a.jpg'), '/TorrentSync/Fotos/Cool/a.jpg');
  assert.equal(await disk.realpath('/'), '/');
  // A link that leads on inside is followed, and told as seen; one that leads out of the mapped folder is told as where it leads.
  symlinkSync(join(prefix, 'TorrentSync', 'Fotos'), join(prefix, 'Linked'));
  assert.equal(await disk.realpath('/Linked/Cool/a.jpg'), '/TorrentSync/Fotos/Cool/a.jpg');
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'deck-disk-outside-')));
  symlinkSync(outside, join(prefix, 'Out'));
  assert.equal(await disk.realpath('/Out'), outside);
});

test('what the disk says went wrong names the place as it is seen, not as where it really is', async (t) => {
  const { prefix, disk } = mapped();
  const seenOnly = (error) => typeof error.code === 'string' && error.message.includes("'/TorrentSync/Gone") && !error.message.includes(prefix) && !String(error.path).includes(prefix);
  await assert.rejects(disk.readdir('/TorrentSync/Gone'), seenOnly);
  await assert.rejects(disk.stat('/TorrentSync/Gone/a.jpg'), seenOnly);
  await assert.rejects(disk.realpath('/TorrentSync/Gone'), seenOnly);
  await assert.rejects(disk.rename('/TorrentSync/Gone', '/TorrentSync/There'), (error) => error.code === 'ENOENT' && !error.message.includes(prefix));
  assert.throws(() => disk.readFileSync('/TorrentSync/Gone', 'utf8'), seenOnly);
  assert.throws(() => disk.statSync('/TorrentSync/Gone'), seenOnly);
  // (Whoever runs as root can write everywhere.)
  if (process.getuid?.() !== 0) {
    chmodSync(join(prefix, 'TorrentSync', 'Fotos'), 0o555);
    t.after(() => chmodSync(join(prefix, 'TorrentSync', 'Fotos'), 0o755));
    assert.throws(() => disk.writeFileSync('/TorrentSync/Fotos/.list', 'x'), (error) => /EACCES|EPERM/.test(error.code) && error.message.includes("'/TorrentSync/Fotos/.list'") && !error.message.includes(prefix));
  }
});

// ---- A file that is written whole ----

test('a file is written whole: what is to be in it is written beside it, and put in its place in one go, so the file is what it was or what it is to be, and never half of it', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-whole-')));
  const file = join(root, 'kept.json');
  const disk = openDisk();
  disk.writeWholeSync(file, 'the first\n');
  assert.equal(readFileSync(file, 'utf8'), 'the first\n');
  disk.writeWholeSync(file, 'the second, which is longer\n');
  assert.equal(readFileSync(file, 'utf8'), 'the second, which is longer\n');
  // Nothing is left beside it.
  assert.deepEqual(readdirSync(root), ['kept.json']);
  // What could not be written leaves the file as it was. (Here the place beside it, where it is written first, is taken by a folder.)
  mkdirSync(`${file}.writing`);
  assert.throws(() => disk.writeWholeSync(file, 'the third'), (error) => error.code === 'EISDIR');
  assert.equal(readFileSync(file, 'utf8'), 'the second, which is longer\n');
  // Under the folder the pictures are mapped under, it is written where it really is.
  openDisk(root).writeWholeSync('/list.json', '[]');
  assert.equal(readFileSync(join(root, 'list.json'), 'utf8'), '[]');
});
