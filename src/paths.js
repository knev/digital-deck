// Where a folder that a person entered is on this computer.
import { resolve } from 'node:path';
import { invalid } from './validation.js';

// The folder may be written as a full path, relative to `baseDir`, from the home folder
// with a leading ~, and with $VAR or ${VAR} taken from the environment, so one entry can
// fit several computers.
export function resolveDir(path, { baseDir, homeDir, env }) {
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
