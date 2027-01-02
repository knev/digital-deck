import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { displayOf, openDeckSettings } from '../src/deck-settings.js';
import { openConverters } from '../src/converters.js';
import { openDisk } from '../src/disk.js';
import { openSettingsFile } from '../src/settings-file.js';
import { ValidationError } from '../src/validation.js';
import { FAKES, folderOfTools } from './fake-tools.js';
import { frame, jpeg, turned } from './fake-pictures.js';
import { sizeIn } from '../src/picture-size.js';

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
  // (And how much later than NOW it is.)
  const told = { times: 0, later: 0 };
  return { root, home, photos, copies, path, converters, told, settings: openDeckSettings({ settings: openSettingsFile(path), baseDir: root, homeDir: home, env: { PHOTOS: photos }, converters, changed: () => { told.times += 1; }, now: () => NOW + told.later }) };
}
// The time by the clock of these tests, and how it is written behind the name of a file that is put among the deleted.
const NOW = new Date(2027, 0, 2, 14, 30, 5, 123).getTime();
const STAMP = '2027-01-02 14.30.05.123';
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
    lockAfterSeconds: null,
    targetResolution: null, showBorder: false, sideBySide: false,
    fillScreen: false, fillScreenMaxPercent: null,
    crop: false, cropMaxPercent: null,
    kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0,
  });
});

test('what there is to play is the deck with the file of each picture: a picture is played by the file it is', async () => {
  const { settings, home, photos } = computer(['home/holiday/a.jpg', 'home/holiday/day 2/b.png', 'photos/family/c.jpg']);
  await settings.set({ pictureDirs: ['$PHOTOS/family', '~/holiday/**'], secondsPerPicture: 5, shuffle: false });
  const { pictures, ...how } = await settings.playable();
  assert.deepEqual(pictures, [
    { file: join(photos, 'family', 'c.jpg'), folder: 0, path: 'c.jpg' },
    { file: join(home, 'holiday', 'a.jpg'), folder: 1, path: 'a.jpg' },
    { file: join(home, 'holiday', 'day 2', 'b.png'), folder: 1, path: 'day 2/b.png' },
  ]);
  // It is the deck: the same pictures, shown in the same way.
  const deck = await settings.deck();
  assert.deepEqual(pictures.map(({ folder, path }) => ({ folder, path })), deck.pictures);
  assert.deepEqual({ pictures: deck.pictures, ...how }, deck);
  // What is excluded is not played, and a folder with a problem stops it as it stops the deck.
  await settings.exclude(join(home, 'holiday', 'a.jpg'));
  assert.deepEqual((await settings.playable()).pictures.map((picture) => picture.path), ['c.jpg', 'day 2/b.png']);
  rmSync(join(photos, 'family'), { recursive: true });
  await assert.rejects(settings.playable(), correctable(/family does not exist.*Settings/));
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

test('a deck has no target resolution until one is set: so many pixels wide and high, whole numbers, both or neither', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  assert.equal((await settings.describe()).targetResolution, null);
  assert.equal((await settings.deck()).targetResolution, null);
  const upright = { width: 2160, height: 3840 };
  assert.deepEqual((await settings.set({ targetResolution: upright })).targetResolution, upright);
  assert.deepEqual(written(path), { targetResolution: upright });
  assert.deepEqual((await settings.deck()).targetResolution, upright);
  assert.deepEqual((await settings.playable()).targetResolution, upright);
  for (const wrong of [{ width: 2160 }, { height: 3840 }, { width: 0, height: 3840 }, { width: 2160, height: -1 }, { width: 2160.5, height: 3840 }, { width: '2160', height: '3840' }, { width: 2160, height: 16385 }, { width: 2160, height: 3840, deep: 8 }, '2160x3840', [2160, 3840], 2160, true]) {
    await assert.rejects(settings.set({ targetResolution: wrong }), correctable(/The Target Resolution has to be a width and a height, each a whole number of pixels from 1 to 16384, or neither/), JSON.stringify(wrong));
  }
  // What could not be set left it as it was; and it is taken away again.
  assert.deepEqual((await settings.describe()).targetResolution, upright);
  assert.equal((await settings.set({ targetResolution: null })).targetResolution, null);
  // (Side-by-side, which takes a target resolution, is switched off with it.)
  assert.deepEqual(written(path), { targetResolution: null, sideBySide: false });
  assert.deepEqual((await settings.set({ targetResolution: { width: 1, height: 16384 } })).targetResolution, { width: 1, height: 16384 });
});

test('a deck that is unlocked stays so until a time is set after which it locks by itself: a whole number of seconds, up to thirty days', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  assert.equal((await settings.describe()).lockAfterSeconds, null);
  assert.equal((await settings.set({ lockAfterSeconds: 8 * 3600 })).lockAfterSeconds, 28800);
  assert.deepEqual(written(path), { lockAfterSeconds: 28800 });
  for (const edge of [1, 30 * 24 * 3600]) assert.equal((await settings.set({ lockAfterSeconds: edge })).lockAfterSeconds, edge);
  for (const value of [0, -1, 1.5, '60', true, 30 * 24 * 3600 + 1]) await assert.rejects(settings.set({ lockAfterSeconds: value }), correctable(/The time after which the deck locks by itself has to be a whole number of seconds from 1 to 2592000 \(30 days\), or nothing for never/), JSON.stringify(value));
  assert.equal((await settings.set({ lockAfterSeconds: null })).lockAfterSeconds, null);
});

test('what is outside the space of the target resolution is not shown as such until the deck is set to show the border: that is switched on, and off again', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  assert.equal((await settings.describe()).showBorder, false);
  assert.equal((await settings.deck()).showBorder, false);
  assert.equal((await settings.set({ showBorder: true })).showBorder, true);
  assert.deepEqual(written(path), { showBorder: true });
  assert.equal((await settings.playable()).showBorder, true);
  // It is a setting of its own: the deck need not have a target resolution for it to be set.
  assert.equal((await settings.describe()).targetResolution, null);
  assert.equal((await settings.set({ showBorder: false })).showBorder, false);
  for (const value of ['on', 1, null]) await assert.rejects(settings.set({ showBorder: value }), correctable(/showBorder has to be true or false/), String(value));
});

test('a deck shows its pictures one by one until it is set to put two side by side: that is switched on, and off again', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  assert.equal((await settings.describe()).sideBySide, false);
  assert.equal((await settings.deck()).sideBySide, false);
  const upright = { width: 2160, height: 3840 };
  await settings.set({ targetResolution: upright });
  assert.equal((await settings.set({ sideBySide: true })).sideBySide, true);
  assert.deepEqual(written(path), { targetResolution: upright, sideBySide: true });
  assert.equal((await settings.playable()).sideBySide, true);
  assert.equal((await settings.set({ sideBySide: false })).sideBySide, false);
  for (const value of ['on', 1, null]) await assert.rejects(settings.set({ sideBySide: value }), correctable(/sideBySide has to be true or false/), String(value));
});

test('Side-by-side takes a target resolution: it is switched on only where the deck has one, and a deck whose target resolution is taken away has it switched off with that', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  const upright = { width: 2160, height: 3840 };
  await assert.rejects(settings.set({ sideBySide: true }), correctable(/Side-by-side takes a Target Resolution: set that first/));
  assert.equal((await settings.describe()).sideBySide, false);
  // With one, also one that is set with it.
  assert.equal((await settings.set({ targetResolution: upright, sideBySide: true })).sideBySide, true);
  // Another resolution leaves it as it is.
  assert.equal((await settings.set({ targetResolution: { width: 3840, height: 2160 } })).sideBySide, true);
  // The target resolution is taken away: Side-by-side is off with it, and stays off when a deck is given one again.
  const erased = await settings.set({ targetResolution: null });
  assert.deepEqual([erased.targetResolution, erased.sideBySide], [null, false]);
  assert.deepEqual(written(path), { targetResolution: null, sideBySide: false });
  assert.equal((await settings.set({ targetResolution: upright })).sideBySide, false);
  // Switched on, and the target resolution taken away, in one: that cannot be, and nothing of it is taken.
  await settings.set({ sideBySide: true });
  await assert.rejects(settings.set({ targetResolution: null, sideBySide: true }), correctable(/Side-by-side takes a Target Resolution/));
  assert.deepEqual([(await settings.describe()).targetResolution, (await settings.describe()).sideBySide], [upright, true]);
  // Taken away again where it is not set: off all the same.
  await settings.set({ targetResolution: null });
  assert.equal((await settings.set({ targetResolution: null })).sideBySide, false);
});

test('a deck that has Side-by-side on and no target resolution, as a settings file from before that could not be may hold it, shows its pictures one by one; it is switched off as any other', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  writeFileSync(path, JSON.stringify({ sideBySide: true }));
  assert.deepEqual([(await settings.describe()).sideBySide, (await settings.describe()).targetResolution], [true, null]);
  assert.equal((await settings.set({ sideBySide: false })).sideBySide, false);
  assert.deepEqual(written(path), { sideBySide: false });
});

test('a picture is shown whole until the deck may fill the screen, which is switched on and off again; it may have a maximum, of a hundred, and has none until one is set', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  const of = ({ fillScreen, fillScreenMaxPercent }) => [fillScreen, fillScreenMaxPercent];
  assert.deepEqual(of(await settings.describe()), [false, null]);
  assert.deepEqual(of(await settings.deck()), [false, null]);
  assert.equal((await settings.set({ fillScreen: true })).fillScreen, true);
  assert.deepEqual(written(path), { fillScreen: true });
  assert.deepEqual(of(await settings.set({ fillScreenMaxPercent: 12.5 })), [true, 12.5]);
  assert.deepEqual(written(path), { fillScreen: true, fillScreenMaxPercent: 12.5 });
  assert.deepEqual(of(await settings.deck()), [true, 12.5]);
  assert.deepEqual(of(await settings.playable()), [true, 12.5]);
  for (const value of ['on', 1, null]) await assert.rejects(settings.set({ fillScreen: value }), correctable(/fillScreen has to be true or false/), String(value));
  for (const value of [-1, 100.5, '10', true, {}]) await assert.rejects(settings.set({ fillScreenMaxPercent: value }), correctable(/The maximum of Fill Screen has to be a number of percent from 0 to 100, or nothing for no limit/), JSON.stringify(value));
  // Switched off, the maximum is kept as it is; and it is taken away again.
  assert.deepEqual(of(await settings.set({ fillScreen: false })), [false, 12.5]);
  assert.deepEqual(of(await settings.set({ fillScreenMaxPercent: null })), [false, null]);
  for (const edge of [0, 100]) assert.equal((await settings.set({ fillScreenMaxPercent: edge })).fillScreenMaxPercent, edge);
});

test('a deck does not crop its pictures until that is switched on; it may have a maximum, of a hundred, and has none until one is set', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  const of = ({ crop, cropMaxPercent }) => [crop, cropMaxPercent];
  assert.deepEqual(of(await settings.describe()), [false, null]);
  assert.deepEqual(of(await settings.deck()), [false, null]);
  assert.deepEqual(of(await settings.set({ crop: true, cropMaxPercent: 30 })), [true, 30]);
  assert.deepEqual(written(path), { crop: true, cropMaxPercent: 30 });
  assert.deepEqual(of(await settings.playable()), [true, 30]);
  // It is a setting of its own: whether the screen may be filled is as it was.
  assert.equal((await settings.describe()).fillScreen, false);
  for (const value of ['on', 0, null]) await assert.rejects(settings.set({ crop: value }), correctable(/crop has to be true or false/), String(value));
  for (const value of [-0.5, 101, '30', false, []]) await assert.rejects(settings.set({ cropMaxPercent: value }), correctable(/The maximum of Crop has to be a number of percent from 0 to 100, or nothing for no limit/), JSON.stringify(value));
  assert.deepEqual(of(await settings.set({ crop: false, cropMaxPercent: null })), [false, null]);
});

test('the Ken Burns effect is on until it is switched off; switched off, and on again, the zoom and the speeds are as they were', async () => {
  const { settings, path } = computer(['home/holiday/a.jpg']);
  assert.equal((await settings.describe()).kenBurns, true);
  assert.equal((await settings.deck()).kenBurns, true);
  const numbers = { kenBurnsZoomPercent: 4, kenBurnsHorizontalPixelsPerSecond: 6, kenBurnsVerticalPixelsPerSecond: 6 };
  await settings.set(numbers);
  assert.equal((await settings.set({ kenBurns: false })).kenBurns, false);
  assert.deepEqual(written(path), { ...numbers, kenBurns: false });
  const { pictures, ...how } = await settings.deck();
  assert.deepEqual(how, { secondsPerPicture: 10, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: false, ...numbers });
  assert.equal((await settings.set({ kenBurns: true })).kenBurns, true);
  assert.deepEqual(written(path), { ...numbers, kenBurns: true });
  for (const value of ['on', 1, null]) await assert.rejects(settings.set({ kenBurns: value }), correctable(/kenBurns has to be true or false/), String(value));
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
// The list of the excluded pictures of a folder: the file it is, and what it names.
const listOf = (folder) => join(folder, '.digital-deck-excluded');
const listed = (folder) => JSON.parse(readFileSync(listOf(folder), 'utf8'));

test('until a picture is excluded, none is', async () => {
  assert.deepEqual((await computer().settings.describe()).excluded, []);
});

test('an excluded picture is not of the deck; its file is left alone, and it is listed with where it is, and with the list that names it', async () => {
  const { settings, home, a, b } = await withFolders();
  await settings.exclude(b);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'c.jpg']);
  assert.equal(readFileSync(b, 'utf8'), 'home/holiday/day 2/b.png');
  assert.deepEqual((await settings.describe()).excluded, [{ file: b, folder: 0, path: 'day 2/b.png', lists: [listOf(join(home, 'holiday'))] }]);
  assert.deepEqual(await settings.excluded(), [{ file: b, folder: 0, path: 'day 2/b.png', lists: [listOf(join(home, 'holiday'))] }]);
  // Excluded again, it is excluded once; another one comes after it.
  await settings.exclude(b);
  await settings.exclude(a);
  assert.deepEqual((await settings.excluded()).map((picture) => picture.file), [b, a]);
  assert.deepEqual(await pathsOf(settings), ['c.jpg']);
});

test('the excluded pictures of a picture folder are kept in the folder itself: a list at its top, beside the folder of the deleted, and nothing of it in the settings', async () => {
  const { settings, home, photos, path, a, b, c } = await withFolders();
  await settings.exclude(b);
  await settings.exclude(a);
  await settings.exclude(c);
  // Each as its path in the picture folder, as the deleted are kept under theirs.
  assert.deepEqual(listed(join(home, 'holiday')), ['day 2/b.png', 'a.jpg']);
  assert.deepEqual(listed(join(photos, 'family')), ['c.jpg']);
  assert.equal(existsSync(listOf(join(home, 'holiday', 'day 2'))), false);
  assert.deepEqual(written(path), { pictureDirs: ['~/holiday/**', '$PHOTOS/family'] });
  // The list is hidden: no picture of the folder, and not counted as one.
  assert.deepEqual((await settings.describe()).pictureDirs.map((folder) => folder.pictures), [2, 1]);
  await settings.discard(a);
  assert.deepEqual(readdirSync(join(home, 'holiday')).sort(), ['.digital-deck-deleted', '.digital-deck-excluded', 'day 2']);
});

test('what is excluded goes with the folder: it is excluded for whoever is given the folder, at whatever place', async () => {
  const { root, home, a } = await withFolders();
  writeFileSync(listOf(join(home, 'holiday')), JSON.stringify(['a.jpg']));
  // Another settings file, which names the same folder in another way.
  const other = openDeckSettings({ settings: openSettingsFile(join(root, 'other.json')), baseDir: join(home, 'holiday'), homeDir: home, env: {}, converters: openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') }) });
  await other.set({ pictureDirs: ['./**'] });
  assert.deepEqual(await pathsOf(other), ['day 2/b.png']);
  assert.deepEqual(await other.excluded(), [{ file: a, folder: 0, path: 'a.jpg', lists: [listOf(join(home, 'holiday'))] }]);
});

test('a list in a folder of a picture folder counts too, for the pictures of the folder it is in: one that was written when that folder was a picture folder by itself', async () => {
  const { settings, home, a, b } = await withFolders();
  await settings.set({ pictureDirs: ['~/holiday/day 2'] });
  await settings.exclude(b);
  assert.deepEqual(listed(join(home, 'holiday', 'day 2')), ['b.png']);
  // The folder around it is the picture folder now.
  await settings.set({ pictureDirs: ['~/holiday/**'] });
  assert.deepEqual(await pathsOf(settings), ['a.jpg']);
  assert.deepEqual(await settings.excluded(), [{ file: b, folder: 0, path: 'day 2/b.png', lists: [listOf(join(home, 'holiday', 'day 2'))] }]);
  assert.deepEqual((await settings.pictures([b, a])).map((picture) => picture.excluded), [true, false]);
  // What is excluded from now on is on the list at the top; a picture is included again wherever it was named.
  await settings.exclude(a);
  assert.deepEqual(listed(join(home, 'holiday')), ['a.jpg']);
  await settings.include(b);
  assert.equal(existsSync(listOf(join(home, 'holiday', 'day 2'))), false);
  assert.deepEqual(await pathsOf(settings), ['day 2/b.png']);
});

test('of a folder that is meant alone, the lists of the folders in it do not count: none of their pictures is a picture of it', async () => {
  const { settings, home } = await withFolders();
  writeFileSync(listOf(join(home, 'holiday', 'day 2')), JSON.stringify(['b.png']));
  await settings.set({ pictureDirs: ['~/holiday'] });
  assert.deepEqual(await settings.excluded(), []);
});

test('a picture that two lists name is excluded once, and is included again by being taken off both', async () => {
  const { settings, home, b } = await withFolders();
  writeFileSync(listOf(join(home, 'holiday')), JSON.stringify(['day 2/b.png']));
  writeFileSync(listOf(join(home, 'holiday', 'day 2')), JSON.stringify(['b.png']));
  // (Written one right after the other, the lists may be of the same moment: here each has its own.)
  utimesSync(listOf(join(home, 'holiday')), new Date(2000), new Date(2000));
  utimesSync(listOf(join(home, 'holiday', 'day 2')), new Date(5000), new Date(5000));
  // It is told with both lists, the one that was written last coming last.
  assert.deepEqual(await settings.excluded(), [{ file: b, folder: 0, path: 'day 2/b.png', lists: [listOf(join(home, 'holiday')), listOf(join(home, 'holiday', 'day 2'))] }]);
  await settings.include(b);
  assert.deepEqual([existsSync(listOf(join(home, 'holiday'))), existsSync(listOf(join(home, 'holiday', 'day 2')))], [false, false]);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'day 2/b.png', 'c.jpg']);
});

test('the excluded pictures come in the order they were excluded in: the folders by when their lists were written, the pictures of a folder as its list has them', async () => {
  const { settings, home, photos, a, b, c } = await withFolders();
  await settings.exclude(b);
  await settings.exclude(c);
  await settings.exclude(a);
  // (Written one right after the other, the lists may be of the same moment: here each has its own.)
  utimesSync(listOf(join(photos, 'family')), new Date(2000), new Date(2000));
  utimesSync(listOf(join(home, 'holiday')), new Date(5000), new Date(5000));
  assert.deepEqual((await settings.excluded()).map((picture) => picture.file), [c, b, a]);
  utimesSync(listOf(join(photos, 'family')), new Date(9000), new Date(9000));
  assert.deepEqual((await settings.excluded()).map((picture) => picture.file), [b, a, c]);
});

test('a list that cannot be one is a problem of its picture folder, which names the file, and stops the deck', async () => {
  const { settings, home, a } = await withFolders();
  writeFileSync(listOf(join(home, 'holiday')), '{ "a.jpg": true }');
  const naming = new RegExp(`${listOf(join(home, 'holiday')).replaceAll('.', '\\.')} does not hold a list of pictures`);
  assert.match((await settings.describe()).pictureDirs[0].problem, naming);
  assert.deepEqual((await settings.describe()).pictureDirs[0].pictures, null);
  await assert.rejects(settings.deck(), correctable(naming));
  // (The deck says where the problem is to be seen, not that other folders are to be chosen.)
  await assert.rejects(settings.deck(), correctable(/does not hold a list of pictures.*\. See the picture folders under Settings\.$/));
  // Nothing is excluded, included or deleted past such a list: it is not written over.
  await assert.rejects(settings.exclude(a), correctable(naming));
  await assert.rejects(settings.discard(a), correctable(naming));
  assert.deepEqual([existsSync(a), readFileSync(listOf(join(home, 'holiday')), 'utf8')], [true, '{ "a.jpg": true }']);
  // A folder with such a list is not taken as a picture folder either.
  await assert.rejects(settings.set({ pictureDirs: ['~/holiday'] }), correctable(naming));
});

// (Whoever runs as root can write everywhere.)
test('in a picture folder that cannot be written to, a picture is not excluded, and why is said', { skip: process.getuid?.() === 0 }, async (t) => {
  const { settings, home, a } = await withFolders();
  chmodSync(join(home, 'holiday'), 0o555);
  t.after(() => chmodSync(join(home, 'holiday'), 0o755));
  await assert.rejects(settings.exclude(a), correctable(/a\.jpg could not be excluded.*\.digital-deck-excluded.*(EACCES|EPERM)/));
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'day 2/b.png', 'c.jpg']);
});

test('in a picture folder that cannot be written to, an excluded picture is not included again, and why is said', { skip: process.getuid?.() === 0 }, async (t) => {
  const { settings, home, a } = await withFolders();
  await settings.exclude(a);
  chmodSync(join(home, 'holiday'), 0o555);
  t.after(() => chmodSync(join(home, 'holiday'), 0o755));
  await assert.rejects(settings.include(a), correctable(/a\.jpg could not be taken off the list.*(EACCES|EPERM)/));
  assert.deepEqual(await pathsOf(settings), ['day 2/b.png', 'c.jpg']);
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
  assert.deepEqual(await settings.excluded(), []);
  assert.equal(existsSync(listOf(join(home, 'holiday'))), false);
  assert.deepEqual(written(path), { pictureDirs: ['~/holiday/**', '$PHOTOS/family'] });
});

test('an excluded picture that is included again is of the deck again', async () => {
  const { settings, home, a, b } = await withFolders();
  await settings.exclude(a);
  await settings.exclude(b);
  await settings.include(a);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'c.jpg']);
  assert.deepEqual(listed(join(home, 'holiday')), ['day 2/b.png']);
  await assert.rejects(settings.include(a), correctable(/a\.jpg is not excluded/));
  // The list that names nothing more is taken away: the folder is as it was found.
  await settings.include(b);
  assert.deepEqual(readdirSync(join(home, 'holiday')).sort(), ['a.jpg', 'day 2']);
});

test('an excluded picture that is no longer there stays on the list, as one that is nowhere, until it is taken off', async () => {
  const { settings, home, a } = await withFolders();
  await settings.exclude(a);
  rmSync(a);
  assert.deepEqual((await settings.describe()).excluded, [{ file: a, folder: null, path: null, lists: [listOf(join(home, 'holiday'))] }]);
  // So does one that a list names and that is no picture of the folder: of a folder in it that is not meant, or no picture at all.
  writeFileSync(join(home, 'holiday', 'notes.txt'), 'no picture');
  await settings.set({ pictureDirs: ['~/holiday', '$PHOTOS/family'] });
  writeFileSync(listOf(join(home, 'holiday')), JSON.stringify(['a.jpg', 'day 2/b.png', 'notes.txt']));
  const nowhere = (file) => ({ file, folder: null, path: null, lists: [listOf(join(home, 'holiday'))] });
  assert.deepEqual(await settings.excluded(), [a, join(home, 'holiday', 'day 2', 'b.png'), join(home, 'holiday', 'notes.txt')].map(nowhere));
  await settings.include(a);
  await settings.include(join(home, 'holiday', 'notes.txt'));
  assert.deepEqual(await settings.excluded(), [nowhere(join(home, 'holiday', 'day 2', 'b.png'))]);
  assert.deepEqual(listed(join(home, 'holiday')), ['day 2/b.png']);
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

test('a deleted picture is moved into a hidden folder of its picture folder, under its own path with the time behind its name, and is no longer of the deck', async () => {
  const { settings, home, b } = await withFolders();
  const movedTo = await settings.discard(b);
  assert.equal(movedTo, join(home, 'holiday', '.digital-deck-deleted', 'day 2', `b - ${STAMP}.png`));
  assert.deepEqual([existsSync(b), readFileSync(movedTo, 'utf8')], [false, 'home/holiday/day 2/b.png']);
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'c.jpg']);
  // What is among the deleted is no picture of the folder: it is not listed, not counted, and not found.
  assert.deepEqual((await settings.describe()).pictureDirs.map((folder) => folder.pictures), [1, 1]);
  assert.equal(await settings.fileOf(0, '.digital-deck-deleted/day 2/b.png'), null);
  assert.equal((await settings.describe()).deletedDir, '.digital-deck-deleted');
});

test('a picture that is deleted is taken off the list of the excluded', async () => {
  const { settings, home, a, b } = await withFolders();
  await settings.exclude(a);
  await settings.exclude(b);
  await settings.discard(a);
  assert.deepEqual(listed(join(home, 'holiday')), ['day 2/b.png']);
  assert.deepEqual(await settings.excluded(), [{ file: b, folder: 0, path: 'day 2/b.png', lists: [listOf(join(home, 'holiday'))] }]);
});

test('a picture that is deleted is taken off the list that named it, also when it was the only picture of its folder', async () => {
  const { settings, home, b } = await withFolders();
  writeFileSync(listOf(join(home, 'holiday', 'day 2')), JSON.stringify(['b.png']));
  await settings.discard(b);
  assert.equal(existsSync(listOf(join(home, 'holiday', 'day 2'))), false);
  assert.deepEqual(await settings.excluded(), []);
});

test('a picture of the same name as one that was deleted before is deleted beside it: each has its own time', async () => {
  const { settings, told, home, a } = await withFolders();
  await settings.discard(a);
  writeFileSync(a, 'another picture of the same name');
  told.later = 1;
  await settings.discard(a);
  assert.deepEqual(readdirSync(join(home, 'holiday', '.digital-deck-deleted')), ['a - 2027-01-02 14.30.05.123.jpg', 'a - 2027-01-02 14.30.05.124.jpg']);
});

test('a JPEG that is rotated is turned in its own place, and the file it was is among the deleted; rotated twice, both files that it was are', async () => {
  const { settings, told, home, a } = await withFolders();
  const was = jpeg(turned(1), frame(300, 200));
  writeFileSync(a, was);
  chmodSync(a, 0o640);
  await settings.exclude(a);
  const before = told.times;
  assert.equal(settings.rotatedAt(a), null);
  const { file: still, movedTo: first } = await settings.rotate(a, 'right');
  assert.equal(still, a);
  assert.equal(first, join(home, 'holiday', '.digital-deck-deleted', `a - ${STAMP}.jpg`));
  assert.deepEqual([readFileSync(first), readFileSync(a)], [was, jpeg(turned(6), frame(300, 200))]);
  assert.deepEqual([sizeIn(readFileSync(a)), statSync(a).mode & 0o777, settings.rotatedAt(a), told.times], [{ width: 200, height: 300 }, 0o640, NOW, before + 1]);
  told.later = 1000;
  const { movedTo: second } = await settings.rotate(a, 'right');
  assert.deepEqual([readFileSync(second), readFileSync(a)], [jpeg(turned(6), frame(300, 200)), jpeg(turned(3), frame(300, 200))]);
  assert.equal(readdirSync(join(home, 'holiday', '.digital-deck-deleted')).length, 2);
  // It is the picture it was: excluded, where it was; and nothing is left beside it.
  assert.deepEqual((await settings.excluded()).map((each) => each.file), [a]);
  assert.deepEqual(readdirSync(join(home, 'holiday')).sort(), ['.digital-deck-deleted', '.digital-deck-excluded', 'a.jpg', 'day 2']);
});

test('a picture that is no JPEG is rotated by a tool, and is of the kind it was', async () => {
  for (const tools of [{ sips: FAKES.sips() }, { magick: FAKES.imageMagick() }]) {
    const { settings, copies, b } = await withFolders(tools);
    const { file, movedTo } = await settings.rotate(b, 'left');
    assert.deepEqual([readFileSync(movedTo, 'utf8'), readFileSync(file, 'latin1')], ['home/holiday/day 2/b.png', `\x89PNG rotated by ${Object.keys(tools)[0]}:home/holiday/day 2/b.png`]);
    assert.deepEqual(readdirSync(copies), []);
  }
});

test('a picture that can have lost something when it was rotated says LOSSY in its name from then on, once; the file that is kept has only the time behind its name', async () => {
  const { settings, told, home } = await withFolders({ sips: FAKES.sips() });
  const [phone, lossy] = ['phone.heic', 'phone-LOSSY.heic'].map((name) => join(home, 'holiday', name));
  const deleted = join(home, 'holiday', '.digital-deck-deleted');
  writeFileSync(phone, 'a phone picture');
  const first = await settings.rotate(phone, 'left');
  assert.deepEqual(first, { file: lossy, movedTo: join(deleted, `phone - ${STAMP}.heic`) });
  assert.deepEqual([existsSync(phone), existsSync(lossy), readFileSync(first.movedTo, 'utf8')], [false, true, 'a phone picture']);
  told.later = 1;
  assert.deepEqual(await settings.rotate(lossy, 'left'), { file: lossy, movedTo: join(deleted, 'phone-LOSSY - 2027-01-02 14.30.05.124.heic') });
});

test('an excluded picture that is called LOSSY from now on is excluded as it was, in its place on the list', async () => {
  const { settings, home, a, b } = await withFolders({ sips: FAKES.sips() });
  const phone = join(home, 'holiday', 'day 2', 'phone.heic');
  writeFileSync(phone, 'a phone picture');
  for (const each of [a, phone, b]) await settings.exclude(each);
  const { file } = await settings.rotate(phone, 'left');
  assert.deepEqual(listed(join(home, 'holiday')), ['a.jpg', 'day 2/phone-LOSSY.heic', 'day 2/b.png']);
  assert.equal((await settings.pictures([file]))[0].excluded, true);
});

test('a picture is not rotated over another one that has the name it would have', async () => {
  const { settings, home } = await withFolders({ sips: FAKES.sips() });
  const [phone, lossy] = ['phone.heic', 'phone-LOSSY.heic'].map((name) => join(home, 'holiday', name));
  writeFileSync(phone, 'a phone picture');
  writeFileSync(lossy, 'another one');
  await assert.rejects(settings.rotate(phone, 'left'), correctable(/phone\.heic could not be rotated: it would be called .*phone-LOSSY\.heic, and there is one already/));
  assert.deepEqual([readFileSync(phone, 'utf8'), readFileSync(lossy, 'utf8'), readdirSync(join(home, 'holiday')).sort()], ['a phone picture', 'another one', ['a.jpg', 'day 2', 'phone-LOSSY.heic', 'phone.heic']]);
});

test('a picture that cannot be rotated stays as it is, and why is said', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { settings, home, a, b } = await withFolders();
  await assert.rejects(settings.rotate(a, 'right'), correctable(/a\.jpg could not be rotated: it cannot be read as a JPEG/));
  await assert.rejects(settings.rotate(b, 'right'), correctable(/b\.png cannot be rotated: no tool on this computer rotates \.png/));
  await assert.rejects(settings.rotate(a, 'round'), correctable(/to the left or to the right/));
  await assert.rejects(settings.rotate(join(home, 'elsewhere.jpg'), 'left'), correctable(/is not a picture of the folders/));
  const withTool = await withFolders({ sips: FAKES.sips() });
  writeFileSync(withTool.b, 'cannot be read');
  writeFileSync(join(withTool.home, 'holiday', 'raw.dng'), 'a raw picture');
  await assert.rejects(withTool.settings.rotate(withTool.b, 'right'), correctable(/b\.png could not be rotated: the tool .* failed on it/));
  await assert.rejects(withTool.settings.rotate(join(withTool.home, 'holiday', 'raw.dng'), 'right'), correctable(/no tool on this computer rotates \.dng/));
  for (const each of [home, withTool.home]) assert.equal(existsSync(join(each, 'holiday', '.digital-deck-deleted')), false);
  assert.deepEqual([readFileSync(a, 'utf8'), readdirSync(dirname(withTool.b))], ['home/holiday/a.jpg', ['b.png']]);
});

test('a picture in a folder that may only be read is not rotated, and stays', { skip: process.getuid?.() === 0 }, async (t) => {
  const { settings, home, a } = await withFolders();
  const was = jpeg(frame(3, 2));
  writeFileSync(a, was);
  chmodSync(join(home, 'holiday'), 0o555);
  t.after(() => chmodSync(join(home, 'holiday'), 0o755));
  await assert.rejects(settings.rotate(a, 'left'), correctable(/a\.jpg could not be rotated: .*(EACCES|EPERM)/));
  assert.deepEqual(readFileSync(a), was);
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

test('a settings file that still names excluded pictures, as it did before they were kept in the picture folders, is an error that says how to move them', async () => {
  const { settings, path, a } = await withFolders();
  const stillNaming = (error) => !(error instanceof ValidationError) && error.message.includes(path) && /"excluded"/.test(error.message) && /node src\/move-excluded\.js/.test(error.message);
  for (const excluded of [[a], '/pictures/a.jpg', [7], {}]) {
    writeFileSync(path, JSON.stringify({ pictureDirs: ['~/holiday/**'], excluded }));
    assert.throws(() => settings.values(), stillNaming, JSON.stringify(excluded));
    await assert.rejects(settings.describe(), stillNaming);
    // The pictures it names are not shown as if nothing had been excluded.
    await assert.rejects(settings.deck(), stillNaming);
  }
  // A list that was left behind empty names nothing: there is nothing to move.
  writeFileSync(path, JSON.stringify({ pictureDirs: ['~/holiday/**'], excluded: [] }));
  assert.deepEqual(await pathsOf(settings), ['a.jpg', 'day 2/b.png']);
});

test('the excluded pictures are no setting: they are not set with the others, and not among them', async () => {
  const { settings, a } = await withFolders();
  await assert.rejects(settings.set({ excluded: [a] }), correctable(/excluded is not a setting/));
  assert.equal(Object.hasOwn(settings.values(), 'excluded'), false);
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

// ---- The folders of a server, handed to Digital Deck under a folder of its own ----

// Digital Deck as it runs in a container: the folders of the server that are handed to it
// are under one folder (`prefix`: /TorrentSync/Fotos of the server is there as
// TorrentSync/Fotos), and nothing else of the server is to be seen.
function mappedComputer(files = ['TorrentSync/Fotos/b.png', 'TorrentSync/Fotos/Cool/a.jpg', 'TorrentSync/Other/c.jpg']) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-mapped-')));
  const [prefix, copies] = [join(root, 'mapped-dirs'), join(root, 'copies')];
  mkdirSync(copies);
  for (const file of files) {
    mkdirSync(dirname(join(prefix, file)), { recursive: true });
    writeFileSync(join(prefix, file), file);
  }
  const path = join(root, 'settings.json');
  const settings = openDeckSettings({ settings: openSettingsFile(path), baseDir: '/app', homeDir: '/home/node', env: {}, converters: openConverters({ searchPath: folderOfTools(), directory: copies }), disk: openDisk(prefix), browseFrom: '/' });
  return { root, prefix, path, settings };
}
// Nothing that is said names the folder the pictures are mapped under.
const withoutPrefix = (prefix, said) => assert.equal(JSON.stringify(said).includes(prefix), false, JSON.stringify(said));

test('with the pictures mapped under a folder, a picture folder is written, kept and told as the server has it, and its pictures are found where they really are', async () => {
  const { settings, prefix, path } = mappedComputer();
  const described = await settings.set({ pictureDirs: ['/TorrentSync/Fotos/**'] });
  assert.deepEqual(described.pictureDirs, [{ written: '/TorrentSync/Fotos/**', directory: '/TorrentSync/Fotos', withFoldersIn: true, pictures: 2, problem: null }]);
  assert.deepEqual(written(path), { pictureDirs: ['/TorrentSync/Fotos/**'] });
  assert.deepEqual((await settings.playable()).pictures, [
    { file: '/TorrentSync/Fotos/b.png', folder: 0, path: 'b.png' },
    { file: '/TorrentSync/Fotos/Cool/a.jpg', folder: 0, path: 'Cool/a.jpg' },
  ]);
  assert.equal(await settings.fileOf(0, 'Cool/a.jpg'), '/TorrentSync/Fotos/Cool/a.jpg');
  // The file that is sent for a picture is the one on the disk.
  assert.equal((await settings.picture(0, 'Cool/a.jpg')).path, join(prefix, 'TorrentSync', 'Fotos', 'Cool', 'a.jpg'));
  assert.deepEqual(await settings.pictures(['/TorrentSync/Fotos/Cool/a.jpg', '/TorrentSync/Other/c.jpg']), [
    { file: '/TorrentSync/Fotos/Cool/a.jpg', folder: 0, path: 'Cool/a.jpg', excluded: false },
    { file: '/TorrentSync/Other/c.jpg', folder: null, path: null, excluded: false },
  ]);
  withoutPrefix(prefix, [described, await settings.playable()]);
});

test('what is under the mapped folder is all there is: a folder of the computer itself is not there, by the path it has there', async () => {
  const { settings, prefix, root } = mappedComputer();
  for (const folder of [root, join(prefix, 'TorrentSync', 'Fotos'), '/TorrentSync/Gone']) {
    await assert.rejects(settings.set({ pictureDirs: [folder] }), correctable(/does not exist/), folder);
  }
  // A way out of it that is written with .. leads nowhere but to its top.
  await assert.rejects(settings.set({ pictureDirs: ['/TorrentSync/../../copies'] }), correctable(/The folder \/copies does not exist/));
});

test('with the pictures mapped under a folder, excluding and deleting are done where the pictures really are, and said as the server has them', async () => {
  const { settings, prefix } = mappedComputer();
  await settings.set({ pictureDirs: ['/TorrentSync/Fotos/**'] });
  await settings.exclude('/TorrentSync/Fotos/Cool/a.jpg');
  assert.deepEqual(JSON.parse(readFileSync(join(prefix, 'TorrentSync', 'Fotos', '.digital-deck-excluded'), 'utf8')), ['Cool/a.jpg']);
  assert.deepEqual(await settings.excluded(), [{ file: '/TorrentSync/Fotos/Cool/a.jpg', folder: 0, path: 'Cool/a.jpg', lists: ['/TorrentSync/Fotos/.digital-deck-excluded'] }]);
  assert.deepEqual((await settings.pictures(['/TorrentSync/Fotos/Cool/a.jpg']))[0].excluded, true);
  assert.deepEqual((await settings.deck()).pictures, [{ folder: 0, path: 'b.png' }]);
  await settings.include('/TorrentSync/Fotos/Cool/a.jpg');
  assert.equal(existsSync(join(prefix, 'TorrentSync', 'Fotos', '.digital-deck-excluded')), false);

  writeFileSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool', 'a.jpg'), jpeg(frame(3, 2)));
  assert.match((await settings.rotate('/TorrentSync/Fotos/Cool/a.jpg', 'left')).movedTo, /^\/TorrentSync\/Fotos\/\.digital-deck-deleted\/Cool\/a - [\d-]+ [\d.]+\.jpg$/);
  assert.deepEqual(sizeIn(readFileSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool', 'a.jpg'))), { width: 2, height: 3 });

  const movedTo = await settings.discard('/TorrentSync/Fotos/b.png');
  assert.match(movedTo, /^\/TorrentSync\/Fotos\/\.digital-deck-deleted\/b - [\d-]+ [\d.]+\.png$/);
  assert.deepEqual([existsSync(join(prefix, 'TorrentSync', 'Fotos', 'b.png')), readFileSync(join(prefix, movedTo), 'utf8')], [false, 'TorrentSync/Fotos/b.png']);
  await assert.rejects(settings.discard('/TorrentSync/Other/c.jpg'), correctable(/^\/TorrentSync\/Other\/c\.jpg is not a picture of the folders/));
});

test('with the pictures mapped under a folder, what is the matter with a folder is said with the path the server has for it', { skip: process.getuid?.() === 0 }, async (t) => {
  const { settings, prefix } = mappedComputer();
  await settings.set({ pictureDirs: ['/TorrentSync/Fotos/**', '/TorrentSync/Other'] });
  // A list that cannot be one; a folder that cannot be read; a folder that is gone.
  writeFileSync(join(prefix, 'TorrentSync', 'Other', '.digital-deck-excluded'), '{}');
  chmodSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool'), 0o000);
  t.after(() => chmodSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool'), 0o700));
  const problems = (await settings.describe()).pictureDirs.map((folder) => folder.problem);
  assert.match(problems[0], /^The folder \/TorrentSync\/Fotos cannot be read: .*EACCES.*'\/TorrentSync\/Fotos\/Cool'/);
  assert.match(problems[1], /^The list of excluded pictures \/TorrentSync\/Other\/\.digital-deck-excluded does not hold/);
  withoutPrefix(prefix, problems);
  await assert.rejects(settings.deck(), (error) => correctable(/\/TorrentSync\/Fotos cannot be read/)(error) && !error.message.includes(prefix));
  chmodSync(join(prefix, 'TorrentSync', 'Fotos', 'Cool'), 0o700);
  rmSync(join(prefix, 'TorrentSync', 'Other'), { recursive: true });
  assert.equal((await settings.describe()).pictureDirs[1].problem, 'The folder /TorrentSync/Other does not exist');
  // What cannot be written is said so too.
  chmodSync(join(prefix, 'TorrentSync', 'Fotos'), 0o555);
  t.after(() => chmodSync(join(prefix, 'TorrentSync', 'Fotos'), 0o755));
  await settings.set({ pictureDirs: ['/TorrentSync/Fotos/**'] });
  for (const refused of [settings.exclude('/TorrentSync/Fotos/b.png'), settings.discard('/TorrentSync/Fotos/b.png')]) {
    await assert.rejects(refused, (error) => correctable(/^\/TorrentSync\/Fotos\/b\.png could not be/)(error) && !error.message.includes(prefix));
  }
});

test('with the pictures mapped under a folder, looking for a folder goes through what is mapped, from its top, and no higher', async () => {
  const { settings, prefix } = mappedComputer();
  assert.deepEqual(await settings.foldersIn(''), { directory: '/', parent: null, folders: [{ name: 'TorrentSync', directory: '/TorrentSync' }], pictures: 0 });
  assert.deepEqual(await settings.foldersIn('/TorrentSync'), { directory: '/TorrentSync', parent: '/', folders: [{ name: 'Fotos', directory: '/TorrentSync/Fotos' }, { name: 'Other', directory: '/TorrentSync/Other' }], pictures: 0 });
  assert.deepEqual(await settings.foldersIn('/TorrentSync/Fotos'), { directory: '/TorrentSync/Fotos', parent: '/TorrentSync', folders: [{ name: 'Cool', directory: '/TorrentSync/Fotos/Cool' }], pictures: 1 });
  // What is above the mapped folder is not looked into: a way up from the top leads to the top.
  assert.deepEqual((await settings.foldersIn('/..')).directory, '/');
  await assert.rejects(settings.foldersIn(prefix), (error) => correctable(/does not exist/)(error));
  await assert.rejects(settings.foldersIn('/TorrentSync/Gone'), correctable(/^The folder \/TorrentSync\/Gone does not exist$/));
});

test('what a page that shows a deck is told of its settings is how the deck is shown on a screen: where the pictures are put, how, and how they move there. Nothing else of what is set', async () => {
  const { settings } = computer();
  const { pictures, ...how } = await settings.playable();
  assert.deepEqual(displayOf(how), {
    targetResolution: null, showBorder: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null,
    kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0,
  });
  // As it is set.
  await settings.set({ targetResolution: { width: 2160, height: 3840 }, showBorder: true, sideBySide: true, crop: true, cropMaxPercent: 30, kenBurns: false, secondsPerPicture: 20, lockAfterSeconds: 60 });
  const { pictures: again, ...then } = await settings.playable();
  assert.deepEqual(displayOf(then), {
    targetResolution: { width: 2160, height: 3840 }, showBorder: true, fillScreen: false, fillScreenMaxPercent: null, crop: true, cropMaxPercent: 30,
    kenBurns: false, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0,
  });
});
