// Where a folder that a person entered is on this computer.
import { resolve } from 'node:path';
import { invalid } from './validation.js';

// A pair of the same quote around what was written.
const QUOTED = /^(['"])(.*)\1$/s;
// One star or two at the end of what was written, after a / (or a backslash).
const STARS = /[/\\](\*\*?)$/;

// What was written, taken apart: the path of the folder, without quotes around it and
// without stars at its end; and those stars.
function read(written) {
  const quoted = QUOTED.exec(written);
  if (quoted && quoted[2].trim() === '') invalid('No folder is written between the quotes');
  const unquoted = quoted ? quoted[2] : written;
  const stars = STARS.exec(unquoted)?.[1] ?? '';
  // (Stars after nothing but a / are those of the topmost folder.)
  const path = stars === '' ? unquoted : unquoted.slice(0, -stars.length - 1) || unquoted[0];
  return { path, stars };
}

// Whether what was written means the folders in the folder too: it ends in /**. A folder
// that ends in /*, or in neither, is meant alone: the pictures that are in it itself.
export const withFoldersIn = (written) => read(written).stars === '**';

// The folder may be written as a full path, relative to `baseDir`, from the home folder
// with a leading ~, and with $VAR or ${VAR} taken from the environment, so one entry can
// fit several computers. It may be in quotes, as a shell wants a path with a space in it:
// the quotes are not part of the path. (A space needs none here.) Neither are the stars
// it may end in (see withFoldersIn).
export function resolveDir(written, { baseDir, homeDir, env }) {
  const { path } = read(written);
  const fromHome = path === '~' || path.startsWith('~/') || path.startsWith('~\\')
    ? homeDir + path.slice(1)
    : path;
  const expanded = fromHome.replace(/\$\{(\w+)\}|\$(\w+)/g, (match, braced, bare) => {
    const name = braced ?? bare;
    if (env[name] === undefined) invalid(`The environment variable ${name} is not set on this computer`);
    return env[name];
  });
  return resolve(baseDir, expanded);
}
