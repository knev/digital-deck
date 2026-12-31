import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { resolveDir, withFoldersIn } from '../src/paths.js';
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

test('a folder written in quotes, as a shell wants one with a space in it, is the folder without them', () => {
  assert.equal(resolveDir(`'${resolve('/pictures/Photos Library.photoslibrary/originals/4')}'`, on), resolve('/pictures/Photos Library.photoslibrary/originals/4'));
  assert.equal(resolveDir('"~/My Pictures"', on), resolve('/home/anna/My Pictures'));
  assert.equal(resolveDir("'$PHOTOS/2026 summer'", on), resolve('/mnt/photos/2026 summer'));
});

test('a quote that has no partner at the other end is part of the name', () => {
  assert.equal(resolveDir("it's", on), resolve("/app/it's"));
  assert.equal(resolveDir("'half", on), resolve("/app/'half"));
  assert.equal(resolveDir(`'one of each"`, on), resolve(`/app/'one of each"`));
  assert.equal(resolveDir("'", on), resolve("/app/'"));
});

test('quotes with nothing between them say no folder, which the person can correct', () => {
  for (const written of ["''", '""', "'  '"]) {
    assert.throws(() => resolveDir(written, on), (error) => error instanceof ValidationError && /between the quotes/.test(error.message), written);
  }
});

test('a folder may end in /* or /**, which is not part of where it is', () => {
  assert.equal(resolveDir('~/Pictures/*', on), resolve('/home/anna/Pictures'));
  assert.equal(resolveDir('~/Pictures/**', on), resolve('/home/anna/Pictures'));
  assert.equal(resolveDir('pictures/*', on), resolve('/app/pictures'));
  assert.equal(resolveDir("'$PHOTOS/2026 summer/**'", on), resolve('/mnt/photos/2026 summer'));
  assert.equal(resolveDir('/**', on), resolve('/'));
});

test('/** after a folder says that the folders in it are meant too; /* says the same as nothing: they are not', () => {
  const written = ['~/Pictures', '~/Pictures/*', '~/Pictures/**', "'~/My Pictures/**'", '"~/My Pictures/*"', '/**', '/*'];
  assert.deepEqual(written.map(withFoldersIn), [false, false, true, true, false, true, false]);
});

test('stars that are not the end of what is written, after a /, are part of the name', () => {
  assert.equal(resolveDir('2026-*', on), resolve('/app/2026-*'));
  assert.equal(resolveDir('**', on), resolve('/app/**'));
  assert.equal(resolveDir('a/**/b', on), resolve('/app/a/**/b'));
  assert.equal(resolveDir('a/***', on), resolve('/app/a/***'));
  assert.deepEqual(['2026-*', '**', 'a/**/b', 'a/***'].map(withFoldersIn), [false, false, false, false]);
});
