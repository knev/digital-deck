import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openDeckSettings } from '../src/deck-settings.js';
import { openConverters } from '../src/converters.js';
import { openSettingsFile } from '../src/settings-file.js';
import { ValidationError } from '../src/validation.js';
import { FAKES, folderOfTools } from './fake-tools.js';

// A computer of its own: a home folder with picture folders in it, a folder that $PHOTOS
// names, and a settings file that is not there yet. `tools` are the programs it has to
// convert pictures with (see fake-tools.js): none, where nothing is said.
function computer(files = [], tools = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-settings-')));
  const [home, photos, copies] = [join(root, 'home'), join(root, 'photos'), join(root, 'copies')];
  for (const folder of [home, photos, copies]) mkdirSync(folder);
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  const path = join(root, 'settings.json');
  const converters = openConverters({ searchPath: folderOfTools(tools), directory: copies });
  // How often the settings said that the deck was changed.
  const told = { times: 0 };
  return { root, home, photos, copies, path, converters, told, settings: openDeckSettings({ settings: openSettingsFile(path), baseDir: root, homeDir: home, env: { PHOTOS: photos }, converters, changed: () => { told.times += 1; } }) };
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
  const described = await settings.set({ pictureDirs: ['~/holiday/**', '  $PHOTOS/family '] });
  assert.deepEqual(described.pictureDirs, [
    { written: '~/holiday/**', directory: join(home, 'holiday'), withFoldersIn: true, pictures: 2, problem: null },
    { written: '$PHOTOS/family', directory: join(photos, 'family'), withFoldersIn: false, pictures: 1, problem: null },
  ]);
  assert.deepEqual(written(path), { pictureDirs: ['~/holiday/**', '$PHOTOS/family'] });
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
  await assert.rejects(settings.set({ pictureDirs: ['~/holiday/**', '~/holiday/*'] }), correctable(/holiday is there twice/));
  await assert.rejects(settings.set({ pictureDirs: ['~/holiday/day 2', '~/holiday/**'] }), correctable(/day 2 is inside .*holiday/));
});

test('a folder that is inside another is taken when that one is meant alone: none of its pictures comes twice', async () => {
  const { settings } = computer(['home/holiday/a.jpg', 'home/holiday/day 2/b.png', 'home/holiday/day 2/evening/c.jpg']);
  await settings.set({ pictureDirs: ['~/holiday/day 2/**', '~/holiday'] });
  assert.deepEqual((await settings.deck()).pictures, [{ folder: 0, path: 'b.png' }, { folder: 0, path: 'evening/c.jpg' }, { folder: 1, path: 'a.jpg' }]);
});

test('a folder is meant alone: its own pictures. With /** after it, those of the folders in it are meant too', async () => {
  const { settings, home } = computer(['home/holiday/a.jpg', 'home/holiday/day 2/b.png', 'home/holiday/day 2/evening/c.jpg']);
  for (const alone of ['~/holiday', '~/holiday/*', "'~/holiday/*'"]) {
    const described = await settings.set({ pictureDirs: [alone] });
    assert.deepEqual(described.pictureDirs, [{ written: alone, directory: join(home, 'holiday'), withFoldersIn: false, pictures: 1, problem: null }], alone);
    assert.deepEqual((await settings.deck()).pictures, [{ folder: 0, path: 'a.jpg' }], alone);
  }
  const described = await settings.set({ pictureDirs: ['~/holiday/**'] });
  assert.deepEqual(described.pictureDirs, [{ written: '~/holiday/**', directory: join(home, 'holiday'), withFoldersIn: true, pictures: 3, problem: null }]);
  assert.deepEqual((await settings.deck()).pictures.map((picture) => picture.path), ['a.jpg', 'day 2/b.png', 'day 2/evening/c.jpg']);
});

test('of a folder that is meant alone, a picture in a folder in it is no picture: not found, not to be excluded or deleted', async () => {
  const { settings, home } = computer(['home/holiday/a.jpg', 'home/holiday/day 2/b.png']);
  await settings.set({ pictureDirs: ['~/holiday'] });
  const inside = join(home, 'holiday', 'day 2', 'b.png');
  assert.equal(await settings.fileOf(0, 'day 2/b.png'), null);
  assert.equal(await settings.picture(0, 'day 2/b.png'), null);
  await assert.rejects(settings.exclude(inside), correctable(/is not a picture of the folders/));
  await assert.rejects(settings.discard(inside), correctable(/is not a picture of the folders/));
  assert.equal(existsSync(inside), true);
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
  await settings.set({ pictureDirs: ['$PHOTOS/family', '~/holiday/**'], secondsPerPicture: 5, shuffle: false });
  assert.deepEqual(await settings.deck(), {
    pictures: [{ folder: 0, path: 'c.jpg' }, { folder: 1, path: 'a.jpg' }, { folder: 1, path: 'day 2/b.png' }],
    secondsPerPicture: 5,
    shuffle: false,
    kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0,
  });
});

test('a picture stands still while it is shown, until it is given a speed to move at, across or up and down: so many pixels a second', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  const { kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond } = await settings.describe();
  assert.deepEqual([kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond], [15, 0, 0]);
  const set = await settings.set({ kenBurnsZoomPercent: 22.5, kenBurnsHorizontalPixelsPerSecond: 12.5, kenBurnsVerticalPixelsPerSecond: 3 });
  assert.deepEqual([set.kenBurnsZoomPercent, set.kenBurnsHorizontalPixelsPerSecond, set.kenBurnsVerticalPixelsPerSecond], [22.5, 12.5, 3]);
  assert.deepEqual(written(path), { kenBurnsZoomPercent: 22.5, kenBurnsHorizontalPixelsPerSecond: 12.5, kenBurnsVerticalPixelsPerSecond: 3 });
  const deck = await settings.deck();
  assert.deepEqual([deck.kenBurnsZoomPercent, deck.kenBurnsHorizontalPixelsPerSecond, deck.kenBurnsVerticalPixelsPerSecond], [22.5, 12.5, 3]);
});

test('a speed is a number of pixels a second from 0 to 1000, and the zoom a number of percent from 0 to 100', async () => {
  const { settings } = computer();
  for (const name of ['kenBurnsHorizontalPixelsPerSecond', 'kenBurnsVerticalPixelsPerSecond']) {
    for (const speed of [0, 1000]) assert.equal((await settings.set({ [name]: speed }))[name], speed);
    for (const speed of [-1, 1000.5, '10', null, true]) await assert.rejects(settings.set({ [name]: speed }), correctable(/Ken Burns timing.*has to be a number of pixels per second from 0 to 1000/), `${name} ${speed}`);
  }
  await assert.rejects(settings.set({ kenBurnsHorizontalPixelsPerSecond: -1 }), correctable(/horizontal/));
  await assert.rejects(settings.set({ kenBurnsVerticalPixelsPerSecond: -1 }), correctable(/vertical/));
  for (const zoom of [0, 100]) assert.equal((await settings.set({ kenBurnsZoomPercent: zoom })).kenBurnsZoomPercent, zoom);
  for (const zoom of [-1, 100.5, '15', null]) await assert.rejects(settings.set({ kenBurnsZoomPercent: zoom }), correctable(/Ken Burns zoom has to be a number of percent from 0 to 100/), String(zoom));
});

test('the one speed that there was before there were two is not a setting any more', async () => {
  const { settings } = computer();
  await assert.rejects(settings.set({ kenBurnsPixelsPerSecond: 10 }), correctable(/kenBurnsPixelsPerSecond is not a setting/));
});

test('a folder that was set and is no longer there stops the deck, which says so', async () => {
  const { settings, home } = computer(['home/holiday/a.jpg', 'photos/family/c.jpg']);
  await settings.set({ pictureDirs: ['$PHOTOS/family', '~/holiday'] });
  rmSync(join(home, 'holiday'), { recursive: true });
  await assert.rejects(settings.deck(), correctable(new RegExp(`${join(home, 'holiday')} does not exist.*Settings`)));
  assert.deepEqual((await settings.describe()).pictureDirs[1], { written: '~/holiday', directory: join(home, 'holiday'), withFoldersIn: false, pictures: null, problem: `The folder ${join(home, 'holiday')} does not exist` });
});

test('a folder written with a variable that this computer does not have is a problem, not an empty folder', async () => {
  const { settings, path } = computer();
  writeFileSync(path, JSON.stringify({ pictureDirs: ['$NOWHERE/pictures'] }));
  assert.deepEqual((await settings.describe()).pictureDirs, [{ written: '$NOWHERE/pictures', directory: null, withFoldersIn: false, pictures: null, problem: 'The environment variable NOWHERE is not set on this computer' }]);
  await assert.rejects(settings.deck(), correctable(/NOWHERE is not set/));
});

// (Whoever runs as root can read everything.)
test('a folder that cannot be read is a problem that names it', { skip: process.getuid?.() === 0 }, async (t) => {
  const { settings, home } = computer(['home/holiday/a.jpg', 'home/holiday/locked/b.jpg']);
  await settings.set({ pictureDirs: ['~/holiday/**'] });
  chmodSync(join(home, 'holiday', 'locked'), 0o000);
  t.after(() => chmodSync(join(home, 'holiday', 'locked'), 0o700));
  await assert.rejects(settings.deck(), correctable(new RegExp(`${join(home, 'holiday')} cannot be read.*EACCES`)));
  assert.match((await settings.describe()).pictureDirs[0].problem, /cannot be read.*EACCES/);
});

test('a picture is found by its folder and its path in it', async () => {
  const { settings, home } = computer(['home/holiday/day 2/b.png', 'photos/family/c.jpg', 'home/secret.jpg']);
  await settings.set({ pictureDirs: ['$PHOTOS/family', '~/holiday/**'] });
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

test('pictures of a kind that a tool here converts are pictures of the deck; without the tool they are passed over', async () => {
  const files = ['home/holiday/a.jpg', 'home/holiday/phone.HEIC', 'home/holiday/camera.cr2', 'home/holiday/notes.txt'];
  const without = computer(files);
  assert.equal((await without.settings.set({ pictureDirs: ['~/holiday'] })).pictureDirs[0].pictures, 1);
  assert.deepEqual((await without.settings.deck()).pictures, [{ folder: 0, path: 'a.jpg' }]);
  const withSips = computer(files, { sips: FAKES.sips() });
  assert.equal((await withSips.settings.set({ pictureDirs: ['~/holiday'] })).pictureDirs[0].pictures, 3);
  assert.deepEqual((await withSips.settings.deck()).pictures, [{ folder: 0, path: 'a.jpg' }, { folder: 0, path: 'camera.cr2' }, { folder: 0, path: 'phone.HEIC' }]);
  // A tool that converts one of the kinds: the other kind is passed over.
  const onlyRaw = computer(files, { magick: FAKES.imageMagick({ heic: false }) });
  await onlyRaw.settings.set({ pictureDirs: ['~/holiday'] });
  assert.deepEqual((await onlyRaw.settings.deck()).pictures, [{ folder: 0, path: 'a.jpg' }, { folder: 0, path: 'camera.cr2' }]);
});

test('the file of a picture that is converted is its JPEG copy; that of a picture a browser shows is the picture', async () => {
  const { settings, home, copies } = computer(['home/holiday/a.jpg', 'home/holiday/phone.HEIC'], { sips: FAKES.sips() });
  await settings.set({ pictureDirs: ['~/holiday'] });
  const shown = await settings.picture(0, 'a.jpg');
  assert.deepEqual([shown.path, shown.type], [join(home, 'holiday', 'a.jpg'), 'image/jpeg']);
  const copy = await settings.picture(0, 'phone.HEIC');
  assert.deepEqual([dirname(copy.path), copy.type], [copies, 'image/jpeg']);
  assert.equal(readFileSync(copy.path, 'utf8'), 'JPEG by sips:home/holiday/phone.HEIC');
});

test('a picture of a kind that nothing here converts is not found', async () => {
  const { settings } = computer(['home/holiday/a.jpg', 'home/holiday/phone.HEIC']);
  await settings.set({ pictureDirs: ['~/holiday'] });
  assert.equal(await settings.picture(0, 'phone.HEIC'), null);
});

test('with the settings comes what converts the other kinds of picture, and their endings count as pictures', async () => {
  const { settings, converters } = computer([], { sips: FAKES.sips() });
  const described = await settings.describe();
  assert.deepEqual(described.converters, await converters.status());
  assert.deepEqual(described.pictureEndings, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif', ...described.converters.kinds[1].endings]);
});

test('a folder written in quotes is taken, and kept as it was written', async () => {
  const { settings, home, path } = computer(['home/Photos Library/a.jpg']);
  const described = await settings.set({ pictureDirs: ["'~/Photos Library'"] });
  assert.deepEqual(described.pictureDirs, [{ written: "'~/Photos Library'", directory: join(home, 'Photos Library'), withFoldersIn: false, pictures: 1, problem: null }]);
  assert.deepEqual(written(path), { pictureDirs: ["'~/Photos Library'"] });
  assert.deepEqual((await settings.deck()).pictures, [{ folder: 0, path: 'a.jpg' }]);
  // The same folder with and without quotes is the same folder.
  await assert.rejects(settings.set({ pictureDirs: ["'~/Photos Library'", '~/Photos Library'] }), correctable(/Photos Library is there twice/));
});

// ---- Pictures that are excluded, and pictures that are deleted ----

// A computer with two picture folders set: ~/holiday with the folders in it (a.jpg and day 2/b.png) and $PHOTOS/family (c.jpg).
async function withFolders(tools = {}) {
  const made = computer(['home/holiday/a.jpg', 'home/holiday/day 2/b.png', 'photos/family/c.jpg', 'home/elsewhere.jpg'], tools);
  await made.settings.set({ pictureDirs: ['~/holiday/**', '$PHOTOS/family'] });
  return { ...made, a: join(made.home, 'holiday', 'a.jpg'), b: join(made.home, 'holiday', 'day 2', 'b.png'), c: join(made.photos, 'family', 'c.jpg') };
}
const pathsOf = async (settings) => (await settings.deck()).pictures.map((picture) => picture.path);

test('until a picture is excluded, none is', async () => {
  assert.deepEqual((await computer().settings.describe()).excluded, []);
});

test('an excluded picture is not of the deck; its file is left alone, and it is listed with where it is', async () => {
  const { settings, path, a, b } = await withFolders();
  await settings.exclude(b);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'c.jpg']);
  assert.equal(readFileSync(b, 'utf8'), 'home/holiday/day 2/b.png');
  assert.deepEqual((await settings.describe()).excluded, [{ file: b, folder: 0, path: 'day 2/b.png' }]);
  assert.deepEqual(written(path).excluded, [b]);
  // Excluded again, it is on the list once; another one comes after it.
  await settings.exclude(b);
  await settings.exclude(a);
  assert.deepEqual(written(path).excluded, [b, a]);
  assert.deepEqual(await pathsOf(settings), ['c.jpg']);
});

test('a folder still counts its excluded pictures: they are in it', async () => {
  const { settings, b } = await withFolders();
  await settings.exclude(b);
  assert.deepEqual((await settings.describe()).pictureDirs.map((folder) => folder.pictures), [2, 1]);
});

test('only a picture of the folders that are set can be excluded', async () => {
  const { settings, home, path } = await withFolders();
  writeFileSync(join(home, 'holiday', 'notes.txt'), 'no picture');
  for (const file of [join(home, 'elsewhere.jpg'), join(home, 'holiday', 'gone.jpg'), join(home, 'holiday', 'notes.txt'), join(home, 'holiday'), 'a.jpg', '', 7, null]) {
    await assert.rejects(settings.exclude(file), correctable(/is not a picture of the folders/), String(file));
  }
  assert.equal(written(path).excluded, undefined);
});

test('an excluded picture that is included again is of the deck again', async () => {
  const { settings, path, a, b } = await withFolders();
  await settings.exclude(a);
  await settings.exclude(b);
  await settings.include(a);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'c.jpg']);
  assert.deepEqual(written(path).excluded, [b]);
  await assert.rejects(settings.include(a), correctable(/a\.jpg is not excluded/));
});

test('an excluded picture that is no longer there stays on the list, as one that is nowhere, until it is taken off', async () => {
  const { settings, a } = await withFolders();
  await settings.exclude(a);
  rmSync(a);
  assert.deepEqual((await settings.describe()).excluded, [{ file: a, folder: null, path: null }]);
  await settings.include(a);
  assert.deepEqual((await settings.describe()).excluded, []);
});

test('the pictures at some files are told: where each is among the folders, and whether it is excluded', async () => {
  const { settings, home, a, b, c } = await withFolders();
  await settings.exclude(c);
  assert.deepEqual(await settings.pictures([b, c, join(home, 'elsewhere.jpg'), a]), [
    { file: b, folder: 0, path: 'day 2/b.png', excluded: false },
    { file: c, folder: 1, path: 'c.jpg', excluded: true },
    { file: join(home, 'elsewhere.jpg'), folder: null, path: null, excluded: false },
    { file: a, folder: 0, path: 'a.jpg', excluded: false },
  ]);
});

test('the file of a picture is told by its folder and its path, without converting anything', async () => {
  const { settings, home, copies } = await withFolders({ sips: FAKES.sips() });
  writeFileSync(join(home, 'holiday', 'phone.heic'), 'a phone picture');
  assert.equal(await settings.fileOf(0, 'phone.heic'), join(home, 'holiday', 'phone.heic'));
  assert.equal(await settings.fileOf(0, 'gone.heic'), null);
  assert.equal(await settings.fileOf(5, 'a.jpg'), null);
  assert.deepEqual(readdirSync(copies), []);
});

test('a deleted picture is moved into a hidden folder of its picture folder, under its own path, and is no longer of the deck', async () => {
  const { settings, home, b } = await withFolders();
  const movedTo = await settings.discard(b);
  assert.equal(movedTo, join(home, 'holiday', '.digital-deck-deleted', 'day 2', 'b.png'));
  assert.deepEqual([existsSync(b), readFileSync(movedTo, 'utf8')], [false, 'home/holiday/day 2/b.png']);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'c.jpg']);
  // What is among the deleted is no picture of the folder: it is not listed, not counted, and not found.
  assert.deepEqual((await settings.describe()).pictureDirs.map((folder) => folder.pictures), [1, 1]);
  assert.equal(await settings.fileOf(0, '.digital-deck-deleted/day 2/b.png'), null);
  assert.equal((await settings.describe()).deletedDir, '.digital-deck-deleted');
});

test('a picture that is deleted is taken off the list of the excluded', async () => {
  const { settings, path, a, b } = await withFolders();
  await settings.exclude(a);
  await settings.exclude(b);
  await settings.discard(a);
  assert.deepEqual(written(path).excluded, [b]);
});

test('nothing among the deleted is written over', async () => {
  const { settings, b } = await withFolders();
  const movedTo = await settings.discard(b);
  writeFileSync(b, 'another picture of the same name');
  await assert.rejects(settings.discard(b), correctable(/b\.png is among the deleted already/));
  assert.deepEqual([readFileSync(b, 'utf8'), readFileSync(movedTo, 'utf8')], ['another picture of the same name', 'home/holiday/day 2/b.png']);
});

test('only a picture of the folders that are set can be deleted', async () => {
  const { settings, home, a } = await withFolders();
  symlinkSync(join(home, 'elsewhere.jpg'), join(home, 'holiday', 'linked.jpg'));
  for (const file of [join(home, 'elsewhere.jpg'), join(home, 'holiday', 'linked.jpg'), join(home, 'holiday', 'gone.jpg'), join(home, 'holiday'), `${join(home, 'holiday', 'day 2')}/../a.jpg`, '', null]) {
    await assert.rejects(settings.discard(file), correctable(/is not a picture of the folders/), String(file));
  }
  assert.deepEqual([existsSync(a), existsSync(join(home, 'elsewhere.jpg')), existsSync(join(home, 'holiday', '.digital-deck-deleted'))], [true, true, false]);
});

// (Whoever runs as root can write everywhere.)
test('a picture that cannot be moved stays where it is, and why is said', { skip: process.getuid?.() === 0 }, async (t) => {
  const { settings, home, a } = await withFolders();
  chmodSync(join(home, 'holiday'), 0o555);
  t.after(() => chmodSync(join(home, 'holiday'), 0o755));
  await assert.rejects(settings.discard(a), correctable(/a\.jpg could not be moved.*(EACCES|EPERM)/));
  assert.equal(existsSync(a), true);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'day 2/b.png', 'c.jpg']);
});

test('a settings file whose excluded pictures are not a list of files is an error', async () => {
  const { settings, path } = computer();
  writeFileSync(path, JSON.stringify({ excluded: '/pictures/a.jpg' }));
  await assert.rejects(settings.deck(), (error) => !(error instanceof ValidationError) && /excluded/.test(error.message));
});

test('what changes a deck says so once it is done: setting, excluding, including and deleting; looking at the deck does not, and neither does what is refused', async () => {
  const { root, settings, told } = computer(['home/holiday/a.jpg', 'home/holiday/b.jpg']);
  const a = join(root, 'home', 'holiday', 'a.jpg');
  await settings.set({ pictureDirs: ['~/holiday'] });
  assert.equal(told.times, 1);
  await settings.describe();
  await settings.deck();
  await settings.pictures([a]);
  await settings.fileOf(0, 'a.jpg');
  settings.values();
  assert.equal(told.times, 1);
  await assert.rejects(settings.set({ secondsPerPicture: 0 }));
  await assert.rejects(settings.exclude(join(root, 'home', 'holiday', 'none.jpg')));
  await assert.rejects(settings.include(a));
  await assert.rejects(settings.discard(join(root, 'home', 'holiday', 'none.jpg')));
  assert.equal(told.times, 1);
  await settings.exclude(a);
  assert.equal(told.times, 2);
  await settings.include(a);
  assert.equal(told.times, 3);
  await settings.discard(a);
  assert.equal(told.times, 4);
  // A picture that is excluded is deleted in one go.
  const b = join(root, 'home', 'holiday', 'b.jpg');
  await settings.exclude(b);
  await settings.discard(b);
  assert.equal(told.times, 6);
});

test('the folders of this computer are looked into, for a folder to be chosen: from the home folder, where nothing else is said', async () => {
  const { root, home, settings } = computer(['home/Pictures/Holiday/a.jpg', 'home/Pictures/b.jpg', 'home/Pictures/c.heic', 'home/Music/song.mp3']);
  const start = await settings.foldersIn('');
  assert.deepEqual([start.directory, start.parent, start.folders, start.pictures], [home, root, [{ name: 'Music', directory: join(home, 'Music') }, { name: 'Pictures', directory: join(home, 'Pictures') }], 0]);
  const pictures = await settings.foldersIn(join(home, 'Pictures'));
  assert.deepEqual([pictures.directory, pictures.parent, pictures.folders, pictures.pictures], [join(home, 'Pictures'), home, [{ name: 'Holiday', directory: join(home, 'Pictures', 'Holiday') }], 1]);
  await assert.rejects(settings.foldersIn('Pictures'), correctable(/full path/));
  await assert.rejects(settings.foldersIn(join(home, 'none')), correctable(/does not exist/));
});

test('the pictures counted in a folder are those of the deck: with a tool that converts them, HEIC pictures too', async () => {
  const { home, settings } = computer(['home/Pictures/b.jpg', 'home/Pictures/c.heic'], { sips: FAKES.sips() });
  assert.equal((await settings.foldersIn(join(home, 'Pictures'))).pictures, 2);
});

test('looking into the folders starts where it is told to, when it is', async () => {
  const { root, photos, path, converters } = computer(['photos/2024/a.jpg']);
  const settings = openDeckSettings({ settings: openSettingsFile(path), baseDir: root, homeDir: join(root, 'home'), env: {}, converters, browseFrom: photos });
  assert.deepEqual((await settings.foldersIn('')).folders, [{ name: '2024', directory: join(photos, '2024') }]);
});

test('looking into the folders changes nothing of the deck', async () => {
  const { home, settings, told } = computer(['home/Pictures/b.jpg']);
  await settings.foldersIn('');
  await settings.foldersIn(join(home, 'Pictures'));
  assert.equal(told.times, 0);
});
