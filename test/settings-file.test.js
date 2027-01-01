import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSettingsFile } from '../src/settings-file.js';

const fileIn = () => join(mkdtempSync(join(tmpdir(), 'deck-settings-file-')), 'settings.json');

test('nothing is set while there is no file', () => {
  assert.equal(openSettingsFile(fileIn()).value('pictureDirs'), undefined);
});

test('a change is written to the file and leaves the other settings as they are', () => {
  const path = fileIn();
  const file = openSettingsFile(path);
  file.change({ pictureDirs: ['/pictures'] });
  file.change({ shuffle: false });
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { pictureDirs: ['/pictures'], shuffle: false });
  assert.deepEqual(file.value('pictureDirs'), ['/pictures']);
});

test('a file that is not JSON is an error that names the file', () => {
  const path = fileIn();
  writeFileSync(path, '{ "pictureDirs": [');
  assert.throws(() => openSettingsFile(path).value('pictureDirs'), (error) => error.message.includes(path) && /cannot be read/.test(error.message));
});

test('a file that holds something else than settings is an error', () => {
  const path = fileIn();
  writeFileSync(path, '["/pictures"]');
  assert.throws(() => openSettingsFile(path).value('pictureDirs'), /does not hold settings/);
});

test('all that the file holds can be had at once', () => {
  const path = fileIn();
  const file = openSettingsFile(path);
  assert.deepEqual(file.values(), {});
  file.change({ decks: { personal: {} }, other: 1 });
  assert.deepEqual(file.values(), { decks: { personal: {} }, other: 1 });
});

test('the file says what it is, for saying where something wrong was found', () => {
  const path = fileIn();
  assert.equal(openSettingsFile(path).where, `The settings file ${path}`);
});

test('the file is written whole: what could not be written leaves it as it was, and nothing is left beside it', () => {
  const path = fileIn();
  const file = openSettingsFile(path);
  file.change({ secondsPerPicture: 30 });
  assert.deepEqual(readdirSync(dirname(path)), ['settings.json']);
  // (The place beside the file, where what is to be in it is written first, is taken by a folder.)
  mkdirSync(`${path}.writing`);
  assert.throws(() => file.change({ secondsPerPicture: 45 }), (error) => error.code === 'EISDIR');
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { secondsPerPicture: 30 });
});
