import { accessSync, constants, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from './config.js';
import { openConverters } from './converters.js';
import { openDeckSettings } from './deck-settings.js';
import { createServer } from './server.js';
import { openShown } from './shown.js';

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

// The settings are read at each request, so that they can also be changed in the file
// while Digital Deck runs; what the file holds that cannot be a setting is said now.
const settings = openDeckSettings({ ...config.settings, converters });
try {
  settings.values();
} catch (error) {
  refuse(error.message);
}

const server = createServer({ settings, shown: openShown(), version: config.version });
// (The port is taken, or the address is not one of this computer.)
server.once('error', (error) => refuse(`${error.message}.`));
server.listen(config.port, config.host, () => {
  console.log(`Digital Deck: http://${config.host}:${server.address().port}`);
});

function stop() {
  server.closeAllConnections();
  server.close(() => process.exit(0));
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
