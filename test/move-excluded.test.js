import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openConverters } from '../src/converters.js';
import { openDecks } from '../src/decks.js';
import { folderOfTools } from './fake-tools.js';

const tool = fileURLToPath(new URL('../src/move-excluded.js', import.meta.url));

// A computer with some pictures, and a settings file that holds `decks` as they were
// written before the excluded pictures were kept in the picture folders: `decks` is
// given where the pictures are, to name them by.
function computer(decks, others = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-move-')));
  for (const file of ['holiday/a.jpg', 'holiday/day 2/b.png', 'family/c.jpg', 'elsewhere/d.jpg']) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  mkdirSync(join(root, 'copies'));
  const path = join(root, 'settings.json');
  writeFileSync(path, JSON.stringify({ decks: decks(root), ...others }));
  return { root, path };
}
// Runs the tool on that settings file: how it ended, and what it said.
function move(path) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [tool], { env: { ...process.env, DECK_SETTINGS: path }, encoding: 'utf8' });
  return { status, said: stdout + stderr };
}
const written = (path) => JSON.parse(readFileSync(path, 'utf8'));
const listOf = (folder) => join(folder, '.digital-deck-excluded');
const listed = (folder) => JSON.parse(readFileSync(listOf(folder), 'utf8'));

test('the excluded pictures that a settings file names are moved to the lists of their picture folders, and taken out of the file; the rest of it is as it was', () => {
  const { root, path } = computer((at) => ({
    personal: { pictureDirs: [`${at}/holiday/**`, `'${at}/family'`], secondsPerPicture: 30, pin: '4711', excluded: [join(at, 'holiday', 'day 2', 'b.png'), join(at, 'family', 'c.jpg'), join(at, 'holiday', 'a.jpg')] },
    work: { pictureDirs: [`${at}/elsewhere`], excluded: [] },
    guests: { pictureDirs: [`${at}/family`] },
  }), { secret: 'a long text' });
  const { status, said } = move(path);
  assert.equal(status, 0, said);
  assert.deepEqual(listed(join(root, 'holiday')), ['day 2/b.png', 'a.jpg']);
  assert.deepEqual(listed(join(root, 'family')), ['c.jpg']);
  assert.deepEqual(written(path), {
    decks: {
      personal: { pictureDirs: [`${root}/holiday/**`, `'${root}/family'`], secondsPerPicture: 30, pin: '4711' },
      work: { pictureDirs: [`${root}/elsewhere`] },
      guests: { pictureDirs: [`${root}/family`] },
    },
    secret: 'a long text',
  });
  // It says what it did: how many pictures of which deck, and the lists they are on.
  assert.match(said, /personal: 3 excluded pictures moved/);
  assert.ok(said.includes(listOf(join(root, 'holiday'))) && said.includes(listOf(join(root, 'family'))), said);
});

test('once they are moved, Digital Deck takes the settings file, and leaves those pictures out as before', async () => {
  const { root, path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday/**`], excluded: [join(at, 'holiday', 'a.jpg')] } }));
  const decks = () => openDecks({ path, baseDir: root, homeDir: root, env: {}, converters: openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') }) });
  assert.throws(() => decks().check(), /still names excluded pictures/);
  assert.equal(move(path).status, 0);
  decks().check();
  assert.deepEqual((await decks().get('personal').settings.deck()).pictures, [{ folder: 0, path: 'day 2/b.png' }]);
});

test('a picture that is on the list of its folder already is not put there again: the tool can be run a second time', () => {
  const { root, path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday`], excluded: [join(at, 'holiday', 'a.jpg')] } }));
  writeFileSync(listOf(join(root, 'holiday')), JSON.stringify(['a.jpg']));
  assert.equal(move(path).status, 0);
  assert.deepEqual(listed(join(root, 'holiday')), ['a.jpg']);
  const second = move(path);
  assert.equal(second.status, 0);
  assert.match(second.said, /nothing to move/);
  assert.deepEqual(listed(join(root, 'holiday')), ['a.jpg']);
});

test('a picture goes on the list of the picture folder that shows it: of a folder inside another that is meant alone, the one inside', () => {
  const { root, path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday`, `${at}/holiday/day 2/**`], excluded: [join(at, 'holiday', 'day 2', 'b.png'), join(at, 'holiday', 'a.jpg')] } }));
  assert.equal(move(path).status, 0);
  assert.deepEqual(listed(join(root, 'holiday')), ['a.jpg']);
  assert.deepEqual(listed(join(root, 'holiday', 'day 2')), ['b.png']);
});

test('a file that is gone is moved with the others: its folder is still there to keep the list', () => {
  const { root, path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday`], excluded: [join(at, 'holiday', 'gone.jpg')] } }));
  assert.equal(move(path).status, 0);
  assert.deepEqual(listed(join(root, 'holiday')), ['gone.jpg']);
});

test('what is in none of the picture folders of its deck is left in the settings file, and said: the tool ends with 1, and Digital Deck still does not take the file', () => {
  const { root, path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday`, '$NOWHERE/pictures'], excluded: [join(at, 'elsewhere', 'd.jpg'), join(at, 'holiday', 'a.jpg'), join(at, 'holiday', '.hidden', 'e.jpg')] } }));
  const { status, said } = move(path);
  assert.equal(status, 1, said);
  assert.deepEqual(listed(join(root, 'holiday')), ['a.jpg']);
  assert.deepEqual(written(path).decks.personal, { pictureDirs: [`${root}/holiday`, '$NOWHERE/pictures'], excluded: [join(root, 'elsewhere', 'd.jpg'), join(root, 'holiday', '.hidden', 'e.jpg')] });
  assert.match(said, /personal: 1 excluded picture moved/);
  assert.match(said, /personal: 2 were left/);
  assert.ok(said.includes(`${join(root, 'elsewhere', 'd.jpg')}: `) && said.includes(path), said);
});

// (Whoever runs as root can write everywhere.)
test('what is in a picture folder that cannot be written to is left in the settings file, with why', { skip: process.getuid?.() === 0 }, (t) => {
  const { root, path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday`, `${at}/family`], excluded: [join(at, 'holiday', 'a.jpg'), join(at, 'family', 'c.jpg')] } }));
  chmodSync(join(root, 'holiday'), 0o555);
  t.after(() => chmodSync(join(root, 'holiday'), 0o755));
  const { status, said } = move(path);
  assert.equal(status, 1, said);
  assert.equal(existsSync(listOf(join(root, 'holiday'))), false);
  assert.deepEqual(listed(join(root, 'family')), ['c.jpg']);
  assert.deepEqual(written(path).decks.personal.excluded, [join(root, 'holiday', 'a.jpg')]);
  assert.match(said, /a\.jpg: .*(EACCES|EPERM)/);
});

test('what is no list of files under "excluded" is not moved: the tool says which deck has it, and changes nothing', () => {
  const { root, path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday`], excluded: [join(at, 'holiday', 'a.jpg')] }, work: { excluded: 'a.jpg' } }));
  const before = readFileSync(path, 'utf8');
  const { status, said } = move(path);
  assert.equal(status, 1, said);
  assert.match(said, /work.*"excluded".*list of files/);
  assert.equal(readFileSync(path, 'utf8'), before);
  assert.equal(existsSync(listOf(join(root, 'holiday'))), false);
});

test('where the pictures are mapped under a folder (DECK_MAPPED_PREFIX), the files are named as the server has them, and the lists are written where the folders really are', () => {
  const { root, path } = computer(() => ({ personal: { pictureDirs: ['/holiday/**'], excluded: ['/holiday/day 2/b.png'] } }));
  const { status, stdout, stderr } = spawnSync(process.execPath, [tool], { env: { ...process.env, DECK_SETTINGS: path, DECK_MAPPED_PREFIX: root }, encoding: 'utf8' });
  assert.equal(status, 0, stdout + stderr);
  assert.deepEqual(listed(join(root, 'holiday')), ['day 2/b.png']);
  assert.deepEqual(written(path).decks.personal, { pictureDirs: ['/holiday/**'] });
  // The list is said by the path it is seen at.
  assert.ok(stdout.includes('  /holiday/.digital-deck-excluded') && !stdout.includes(root), stdout);
});

test('with nothing to move, the tool says so and leaves the settings file as it is; also when there is no file', () => {
  const { path } = computer((at) => ({ personal: { pictureDirs: [`${at}/holiday`] } }));
  const before = readFileSync(path, 'utf8');
  const { status, said } = move(path);
  assert.deepEqual([status, /nothing to move/.test(said)], [0, true], said);
  assert.equal(readFileSync(path, 'utf8'), before);
  const none = move(join(dirname(path), 'none.json'));
  assert.deepEqual([none.status, /nothing to move/.test(none.said), existsSync(join(dirname(path), 'none.json'))], [0, true, false], none.said);
});
