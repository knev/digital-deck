import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openDecks } from '../src/decks.js';
import { openConverters } from '../src/converters.js';
import { ValidationError } from '../src/validation.js';
import { folderOfTools } from './fake-tools.js';

// A computer with some pictures and a settings file that is not there yet (or holds `settings`).
function computer({ files = [], settings = null } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-decks-')));
  mkdirSync(join(root, 'copies'));
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  const path = join(root, 'settings.json');
  if (settings !== null) writeFileSync(path, JSON.stringify(settings));
  const converters = openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') });
  return { root, path, decks: openDecks({ path, baseDir: root, homeDir: root, env: {}, converters }) };
}
const written = (path) => JSON.parse(readFileSync(path, 'utf8'));
const correctable = (what) => (error) => error instanceof ValidationError && what.test(error.message);
// What is wrong with the file itself: not something to correct on a page.
const ofTheFile = (what) => (error) => !(error instanceof ValidationError) && what.test(error.message);

test('there are no decks until one is added', () => {
  const { decks } = computer();
  assert.deepEqual(decks.names(), []);
  assert.equal(decks.get('personal'), null);
});

test('a deck that is added is there by its name, with settings as they are until they are set', async () => {
  const { decks, path } = computer();
  decks.add('personal');
  assert.deepEqual(decks.names(), ['personal']);
  assert.deepEqual(written(path), { decks: { personal: {} } });
  const { name, settings } = decks.get('personal');
  assert.equal(name, 'personal');
  assert.deepEqual(await settings.deck(), { pictures: [], secondsPerPicture: 10, shuffle: true });
});

test('each deck has settings of its own, kept under its name', async () => {
  const { decks, root, path } = computer({ files: ['holiday/a.jpg', 'office/b.jpg'] });
  decks.add('personal');
  decks.add('work');
  await decks.get('personal').settings.set({ pictureDirs: ['holiday'], secondsPerPicture: 30 });
  await decks.get('work').settings.set({ pictureDirs: ['office'], shuffle: false });
  assert.deepEqual(written(path), { decks: {
    personal: { pictureDirs: ['holiday'], secondsPerPicture: 30 },
    work: { pictureDirs: ['office'], shuffle: false },
  } });
  assert.deepEqual(await decks.get('personal').settings.deck(), { pictures: [{ folder: 0, path: 'a.jpg' }], secondsPerPicture: 30, shuffle: true });
  assert.deepEqual(await decks.get('work').settings.deck(), { pictures: [{ folder: 0, path: 'b.jpg' }], secondsPerPicture: 10, shuffle: false });
  // What is excluded in one is still shown in another that has the same folder.
  await decks.get('work').settings.set({ pictureDirs: ['office', 'holiday'] });
  await decks.get('personal').settings.exclude(join(root, 'holiday', 'a.jpg'));
  assert.deepEqual((await decks.get('personal').settings.deck()).pictures, []);
  assert.equal((await decks.get('work').settings.deck()).pictures.length, 2);
});

test('each deck remembers by itself what its screens showed', () => {
  const { decks } = computer();
  decks.add('personal');
  decks.add('work');
  decks.get('personal').shown.show('/pictures/a.jpg');
  assert.deepEqual(decks.get('personal').shown.recent(), ['/pictures/a.jpg']);
  assert.deepEqual(decks.get('work').shown.recent(), []);
});

test('a name is part of an address: small letters, digits and dashes, starting with a letter or a digit', () => {
  const { decks } = computer();
  for (const name of ['', 'Personal', 'my deck', '-x', 'a/b', 'a.b', 'ä', 'x'.repeat(33), 7, null, undefined]) {
    assert.throws(() => decks.add(name), correctable(/name/), String(name));
  }
  for (const name of ['personal', 'work-2', '2026', 'x'.repeat(32)]) decks.add(name);
  assert.deepEqual(decks.names(), ['2026', 'personal', 'work-2', 'x'.repeat(32)].sort());
});

test('a name that is an address of the app itself is not a deck\'s', () => {
  const { decks } = computer();
  assert.throws(() => decks.add('api'), correctable(/api cannot be the name of a deck/));
});

test('a name is taken once', () => {
  const { decks } = computer();
  decks.add('personal');
  assert.throws(() => decks.add('personal'), correctable(/There is a deck called personal already/));
});

test('a deck that is removed is gone with its settings; the others stay, and so do the pictures', async () => {
  const { decks, root, path } = computer({ files: ['holiday/a.jpg'] });
  decks.add('personal');
  decks.add('work');
  await decks.get('personal').settings.set({ pictureDirs: ['holiday'] });
  decks.get('personal').shown.show(join(root, 'holiday', 'a.jpg'));
  decks.remove('personal');
  assert.deepEqual([decks.names(), decks.get('personal')], [['work'], null]);
  assert.deepEqual(written(path), { decks: { work: {} } });
  assert.equal(readFileSync(join(root, 'holiday', 'a.jpg'), 'utf8'), 'holiday/a.jpg');
  assert.throws(() => decks.remove('personal'), correctable(/There is no deck called personal/));
  // One of the same name that is added later starts anew.
  decks.add('personal');
  assert.deepEqual(decks.get('personal').shown.recent(), []);
  assert.deepEqual((await decks.get('personal').settings.describe()).pictureDirs, []);
});

test('a deck that is taken out of the file by hand is gone, also while Digital Deck runs', () => {
  const { decks, path } = computer();
  decks.add('personal');
  decks.get('personal');
  writeFileSync(path, JSON.stringify({ decks: {} }));
  assert.equal(decks.get('personal'), null);
});

test('what else the file holds is left as it is when a deck changes', async () => {
  const { decks, path } = computer({ settings: { decks: { personal: {} }, somethingElse: [1, 2] } });
  decks.add('work');
  await decks.get('personal').settings.set({ shuffle: false });
  assert.deepEqual(written(path), { decks: { personal: { shuffle: false }, work: {} }, somethingElse: [1, 2] });
});

test('a settings file of the time before there were several decks is refused, and what to do is said', () => {
  const { decks } = computer({ settings: { pictureDirs: ['/pictures'], secondsPerPicture: 5 } });
  assert.throws(() => decks.names(), ofTheFile(/pictureDirs, secondsPerPicture.*"decks".*"personal"/s));
  assert.throws(() => decks.get('personal'), ofTheFile(/"decks"/));
  assert.throws(() => decks.add('personal'), ofTheFile(/"decks"/));
});

test('what the file holds under "decks" has to be decks, each by a name that can be one', () => {
  for (const decksWritten of [[], 'personal', { personal: 'the pictures' }, { personal: null }, { 'My Deck': {} }, { api: {} }]) {
    const { decks } = computer({ settings: { decks: decksWritten } });
    assert.throws(() => decks.names(), ofTheFile(/decks/), JSON.stringify(decksWritten));
  }
});

test('the settings of every deck are looked over at once: what cannot be a setting is said with the deck it is of', () => {
  const sound = computer({ settings: { decks: { personal: { secondsPerPicture: 5 }, work: {} } } });
  sound.decks.check();
  const { decks, path } = computer({ settings: { decks: { personal: {}, work: { secondsPerPicture: 'fast' } } } });
  assert.throws(() => decks.check(), (error) => error.message.includes(`The deck work in the settings file ${path} has a secondsPerPicture`));
});
