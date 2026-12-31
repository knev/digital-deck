// Where a folder that a person entered is on this computer.
import { resolve } from 'node:path';
import { invalid } from './validation.js';

// A pair of the same quote around what was written.
const QUOTED = /^(['"])(.*)\1$/s;

// The folder may be written as a full path, relative to `baseDir`, from the home folder
// with a leading ~, and with $VAR or ${VAR} taken from the environment, so one entry can
// fit several computers. It may be in quotes, as a shell wants a path with a space in it:
// the quotes are not part of the path. (A space needs none here.)
export function resolveDir(written, { baseDir, homeDir, env }) {
  const quoted = QUOTED.exec(written);
  if (quoted && quoted[2].trim() === '') invalid('No folder is written between the quotes');
  const path = quoted ? quoted[2] : written;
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
