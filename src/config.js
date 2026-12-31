import { readFileSync } from 'node:fs';
import { homedir, hostname, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const inRepository = (relative) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
// This computer's name as part of a file name.
const machineInFileName = hostname().replace(/[^\w.-]+/g, '_');

export const config = {
  // The version of the app, as it was when the app started.
  version: JSON.parse(readFileSync(inRepository('package.json'), 'utf8')).version,
  // This computer's settings file, and what a folder written in it is resolved with. It
  // holds what is set on the Settings page: the picture folders, the time per picture and
  // the order. Until DECK_SETTINGS names another file, it is one per computer in the
  // app's own folder "data" (`ownFolder`), which is the app's to make.
  settings: {
    path: process.env.DECK_SETTINGS || inRepository(`data/deck.settings.${machineInFileName}.json`),
    ownFolder: !process.env.DECK_SETTINGS,
    baseDir: inRepository(''),
    homeDir: homedir(),
    env: process.env,
    // Where Browse on the Settings page starts looking for a folder: the home folder,
    // until DECK_BROWSE_FROM names another (in a container, where the pictures are).
    browseFrom: process.env.DECK_BROWSE_FROM || homedir(),
    // The folder that the pictures are mapped under, where Digital Deck runs in a
    // container: the folders of the server that are handed to it are there, each by the
    // path it has on the server (see disk.js). Nothing, where Digital Deck runs on the
    // computer itself. (A / at its end is not part of it.)
    mappedPrefix: (process.env.DECK_MAPPED_PREFIX || '').replace(/\/+$/, ''),
  },
  // What converts the pictures that a browser cannot show (see converters.js): where the
  // tools for it are looked for, and the temporary folder in which Digital Deck makes a
  // folder for the copies. (TMPDIR names another temporary folder than the computer's.)
  converters: {
    searchPath: process.env.PATH ?? '',
    temporaryDir: tmpdir(),
  },
  // Digital Deck answers on this computer only. DECK_HOST names another address to listen on
  // (0.0.0.0 for all of them), for when it runs on a server, in a container. It has no
  // login: whoever can reach the address sees the pictures and can change the settings.
  host: process.env.DECK_HOST || '127.0.0.1',
  port: Number(process.env.PORT ?? 3300),
};
