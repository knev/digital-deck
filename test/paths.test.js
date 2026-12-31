import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { resolveDir } from '../src/paths.js';
import { ValidationError } from '../src/validation.js';

const on = { baseDir: resolve('/app'), homeDir: resolve('/home/anna'), env: { PHOTOS: resolve('/mnt/photos') } };

test('a folder written as a full path is that path', () => {
  assert.equal(resolveDir(resolve('/pictures/holiday'), on), resolve('/pictures/holiday'));
});

test('a folder written without a start is seen from the base folder', () => {
  assert.equal(resolveDir('pictures', on), resolve('/app/pictures'));
});

test('a leading ~ is the home folder', () => {
  assert.equal(resolveDir('~/Pictures', on), resolve('/home/anna/Pictures'));
  assert.equal(resolveDir('~', on), resolve('/home/anna'));
});

test('$VAR and ${VAR} are taken from the environment', () => {
  assert.equal(resolveDir('$PHOTOS/2026', on), resolve('/mnt/photos/2026'));
  assert.equal(resolveDir('${PHOTOS}/2026', on), resolve('/mnt/photos/2026'));
});

test('a variable that is not set is something the person can correct', () => {
  assert.throws(() => resolveDir('$NOWHERE/2026', on), (error) => error instanceof ValidationError && /NOWHERE is not set/.test(error.message));
});
