import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openDeckSettings } from '../src/deck-settings.js';
import { ValidationError } from '../src/validation.js';

// A computer of its own: a home folder with picture folders in it, a folder that $PHOTOS
// names, and a settings file that is not there yet.
function computer(files = []) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-settings-')));
  const [home, photos] = [join(root, 'home'), join(root, 'photos')];
  for (const folder of [home, photos]) mkdirSync(folder);
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  const path = join(root, 'settings.json');
  return { root, home, photos, path, settings: openDeckSettings({ path, baseDir: root, homeDir: home, env: { PHOTOS: photos } }) };
}
const written = (path) => JSON.parse(readFileSync(path, 'utf8'));
// What a person can correct, with a message that says `what`.
const correctable = (what) => (error) => error instanceof ValidationError && what.test(error.message);

test('until anything is set there are no folders, ten seconds per picture, and the pictures are shuffled', async () => {
  const { pictureDirs, secondsPerPicture, shuffle } = await computer().settings.describe();
  assert.deepEqual({ pictureDirs, secondsPerPicture, shuffle }, { pictureDirs: [], secondsPerPicture: 10, shuffle: true });
});

test('with the settings comes what counts as a picture: the endings of the files that are shown', async () => {
  assert.deepEqual((await computer().settings.describe()).pictureEndings, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']);
});

test('the picture folders are kept as they were written, and described with where they are and how many pictures they hold', async () => {
  const { settings, home, photos, path } = computer(['home/holiday/a.jpg', 'home/holiday/day 2/b.png', 'photos/family/c.jpg', 'photos/family/notes.txt']);
  const described = await settings.set({ pictureDirs: ['~/holiday', '  $PHOTOS/family '] });
  assert.deepEqual(described.pictureDirs, [
    { written: '~/holiday', directory: join(home, 'holiday'), pictures: 2, problem: null },
    { written: '$PHOTOS/family', directory: join(photos, 'family'), pictures: 1, problem: null },
  ]);
  assert.deepEqual(written(path), { pictureDirs: ['~/holiday', '$PHOTOS/family'] });
  assert.deepEqual(await settings.describe(), described);
});

test('a folder that does not exist is not taken, and nothing is changed', async () => {
  const { settings, home, path } = computer(['home/holiday/a.jpg']);
  await settings.set({ pictureDirs: ['~/holiday'] });
  await assert.rejects(settings.set({ pictureDirs: ['~/holiday', '~/gone'] }), correctable(new RegExp(`${join(home, 'gone')} does not exist`)));
  await assert.rejects(settings.set({ pictureDirs: ['$NOWHERE/pictures'] }), correctable(/NOWHERE is not set/));
  assert.deepEqual(written(path), { pictureDirs: ['~/holiday'] });
});

test('a folder is not taken twice, nor one that is inside another', async () => {
  const { settings, home } = computer(['home/holiday/day 2/b.png']);
  await assert.rejects(settings.set({ pictureDirs: ['~/holiday', join(home, 'holiday')] }), correctable(/holiday is there twice/));
  await assert.rejects(settings.set({ pictureDirs: ['~/holiday/day 2', '~/holiday'] }), correctable(/day 2 is inside .*holiday/));
});

test('the picture folders are a list of folders that are written out', async () => {
  const { settings } = computer();
  for (const pictureDirs of ['~', ['~', ''], ['~', '   '], [7], null]) {
    await assert.rejects(settings.set({ pictureDirs }), correctable(/picture folders/), JSON.stringify(pictureDirs));
  }
  assert.deepEqual((await settings.set({ pictureDirs: [] })).pictureDirs, []);
});

test('the time per picture is a whole number of seconds from 1 to 86400', async () => {
  const { settings } = computer();
  for (const secondsPerPicture of [0, 1.5, '10', 86401, null]) {
    await assert.rejects(settings.set({ secondsPerPicture }), correctable(/whole number of seconds from 1 to 86400 \(24 hours\)/), JSON.stringify(secondsPerPicture));
  }
  assert.equal((await settings.set({ secondsPerPicture: 1 })).secondsPerPicture, 1);
  assert.equal((await settings.set({ secondsPerPicture: 86400 })).secondsPerPicture, 86400);
});

test('shuffling is on or off', async () => {
  const { settings } = computer();
  await assert.rejects(settings.set({ shuffle: 'yes' }), correctable(/shuffle/));
  assert.equal((await settings.set({ shuffle: false })).shuffle, false);
});

test('what is not a setting is not taken', async () => {
  const { settings, path } = computer();
  await assert.rejects(settings.set({ shuffle: false, volume: 3 }), correctable(/volume is not a setting/));
  for (const input of [null, [], 'shuffle']) await assert.rejects(settings.set(input), correctable(/settings/), JSON.stringify(input));
  assert.throws(() => readFileSync(path), { code: 'ENOENT' });
});

test('one setting is changed without touching the others', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  await settings.set({ pictureDirs: ['~/holiday'], secondsPerPicture: 30 });
  await settings.set({ shuffle: false });
  assert.deepEqual(written(path), { pictureDirs: ['~/holiday'], secondsPerPicture: 30, shuffle: false });
});

test('the deck is the pictures of all the folders, each with the folder it is in, and how they are shown', async () => {
  const { settings } = computer(['home/holiday/a.jpg', 'home/holiday/day 2/b.png', 'photos/family/c.jpg']);
  await settings.set({ pictureDirs: ['$PHOTOS/family', '~/holiday'], secondsPerPicture: 5, shuffle: false });
  assert.deepEqual(await settings.deck(), {
    pictures: [{ folder: 0, path: 'c.jpg' }, { folder: 1, path: 'a.jpg' }, { folder: 1, path: 'day 2/b.png' }],
    secondsPerPicture: 5,
    shuffle: false,
  });
});

test('a folder that was set and is no longer there stops the deck, which says so', async () => {
  const { settings, home } = computer(['home/holiday/a.jpg', 'photos/family/c.jpg']);
  await settings.set({ pictureDirs: ['$PHOTOS/family', '~/holiday'] });
  rmSync(join(home, 'holiday'), { recursive: true });
  await assert.rejects(settings.deck(), correctable(new RegExp(`${join(home, 'holiday')} does not exist.*Settings`)));
  assert.deepEqual((await settings.describe()).pictureDirs[1], { written: '~/holiday', directory: join(home, 'holiday'), pictures: null, problem: `The folder ${join(home, 'holiday')} does not exist` });
});

test('a folder written with a variable that this computer does not have is a problem, not an empty folder', async () => {
  const { settings, path } = computer();
  writeFileSync(path, JSON.stringify({ pictureDirs: ['$NOWHERE/pictures'] }));
  assert.deepEqual((await settings.describe()).pictureDirs, [{ written: '$NOWHERE/pictures', directory: null, pictures: null, problem: 'The environment variable NOWHERE is not set on this computer' }]);
  await assert.rejects(settings.deck(), correctable(/NOWHERE is not set/));
});

// (Whoever runs as root can read everything.)
test('a folder that cannot be read is a problem that names it', { skip: process.getuid?.() === 0 }, async (t) => {
  const { settings, home } = computer(['home/holiday/a.jpg', 'home/holiday/locked/b.jpg']);
  await settings.set({ pictureDirs: ['~/holiday'] });
  chmodSync(join(home, 'holiday', 'locked'), 0o000);
  t.after(() => chmodSync(join(home, 'holiday', 'locked'), 0o700));
  await assert.rejects(settings.deck(), correctable(new RegExp(`${join(home, 'holiday')} cannot be read.*EACCES`)));
  assert.match((await settings.describe()).pictureDirs[0].problem, /cannot be read.*EACCES/);
});

test('a picture is found by its folder and its path in it', async () => {
  const { settings, home } = computer(['home/holiday/day 2/b.png', 'photos/family/c.jpg', 'home/secret.jpg']);
  await settings.set({ pictureDirs: ['$PHOTOS/family', '~/holiday'] });
  assert.equal((await settings.picture(1, 'day 2/b.png')).path, join(home, 'holiday', 'day 2', 'b.png'));
  for (const [folder, path] of [[0, 'day 2/b.png'], [2, 'c.jpg'], [-1, 'c.jpg'], ['constructor', 'c.jpg'], ['0', 'c.jpg'], [1, '../secret.jpg']]) {
    assert.equal(await settings.picture(folder, path), null, `${folder} ${path}`);
  }
});

test('a settings file that holds something that cannot be a setting is an error that names the file', async () => {
  const { settings, path } = computer();
  writeFileSync(path, JSON.stringify({ secondsPerPicture: 'fast' }));
  const naming = (error) => !(error instanceof ValidationError) && error.message.includes(path) && /secondsPerPicture/.test(error.message);
  await assert.rejects(settings.describe(), naming);
  await assert.rejects(settings.deck(), naming);
});
