import { accessSync, constants, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { config } from './config.js';
import { openConverters } from './converters.js';
import { openDecks } from './decks.js';
import { createServer } from './server.js';

// Says why Digital Deck cannot start, to the person starting it, and ends.
function refuse(why) {
  console.error(`Digital Deck did not start. ${why}`);
  process.exit(1);
}

// The settings file is written from the Settings page, so Digital Deck has to be able
// to write it. The app's own folder for it is made; a folder that DECK_SETTINGS names has to
// be there: one that is not, is a folder that was not mounted or not synced yet.
const { path, ownFolder } = config.settings;
const folder = dirname(path);
if (ownFolder) mkdirSync(folder, { recursive: true });
else if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) refuse(`The folder ${folder}, which the settings file is to be in (DECK_SETTINGS), does not exist.`);
const toWrite = statSync(path, { throwIfNoEntry: false }) ? path : folder;
try {
  accessSync(toWrite, constants.W_OK);
} catch {
  refuse(`${toWrite} cannot be written to by the user Digital Deck runs as: the settings could not be changed.`);
}

// Where the pictures are mapped under a folder (in a container: see disk.js), the folder
// has to be there: one that is not, is a container that was handed nothing.
const { mappedPrefix } = config.settings;
if (mappedPrefix !== '') {
  if (!isAbsolute(mappedPrefix)) refuse(`DECK_MAPPED_PREFIX has to name a folder by its full path: ${mappedPrefix} is not one.`);
  if (!statSync(mappedPrefix, { throwIfNoEntry: false })?.isDirectory()) refuse(`The folder ${mappedPrefix}, which the pictures are mapped under (DECK_MAPPED_PREFIX), does not exist.`);
}

// The copies of the pictures that are converted are kept in a folder of Digital Deck's
// own in the temporary folder, for as long as it runs: the folder is made now, and taken
// away when Digital Deck ends, however it ends.
const { searchPath, temporaryDir } = config.converters;
let copiesDir;
try {
  copiesDir = mkdtempSync(join(temporaryDir, 'deck-'));
} catch (error) {
  refuse(`A folder for the copies of converted pictures could not be made in the temporary folder ${temporaryDir}: ${error.message}.`);
}
process.once('exit', () => rmSync(copiesDir, { recursive: true, force: true }));
const converters = openConverters({ searchPath, directory: copiesDir });

// The decks and their settings are read at each request, so that they can also be changed
// in the file while Digital Deck runs; what the file holds that cannot be is said now, and
// so is a file of what a deck has shown that cannot be one.
const decks = openDecks({ ...config.settings, converters });
try {
  decks.check();
} catch (error) {
  refuse(error.message);
}

const server = createServer({ decks, version: config.version });
// (The port is taken, or the address is not one of this computer.)
server.once('error', (error) => refuse(`${error.message}.`));
server.listen(config.port, config.host, () => {
  console.log(`Digital Deck: http://${config.host}:${server.address().port}`);
});

let stopping = false;
function stop() {
  // (Told again while it is stopping, it goes on stopping.)
  if (stopping) return;
  stopping = true;
  // What the decks have shown is written down, to go on with when Digital Deck is started anew.
  decks.close();
  server.closeAllConnections();
  server.close(() => process.exit(0));
}
// Ctrl+C, being told to stop, and the closing of the terminal it was started in. It
// listens for as long as it runs, also once it was told: a telling that nobody listens
// for ends a program at once, in the middle of what it is doing, and it is told twice
// where it was started with npm (by the terminal, and by npm, which passes it on).
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
