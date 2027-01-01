// The app's settings on this computer: a small JSON file. What it holds is looked after by
// others: the decks by decks.js, the settings of a deck by deck-settings.js. Changing one
// thing leaves the others as they are.
import { readFileSync, statSync } from 'node:fs';
import { PLAIN_DISK } from './disk.js';

export function openSettingsFile(path) {
  // What the file holds; nothing while there is no file.
  function read() {
    if (!statSync(path, { throwIfNoEntry: false })) return {};
    let settings;
    try {
      settings = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new Error(`The settings file ${path} cannot be read: ${error.message}`);
    }
    if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) throw new Error(`The settings file ${path} does not hold settings`);
    return settings;
  }

  return {
    path,
    // What this is, for saying where something wrong was found.
    where: `The settings file ${path}`,
    // All that is written.
    values: read,
    // What is written under `name`, as it is; undefined when nothing is.
    value: (name) => read()[name],
    // (Written whole: see disk.js. A settings file that was cut short would hold nothing.)
    change: (values) => PLAIN_DISK.writeWholeSync(path, `${JSON.stringify({ ...read(), ...values }, null, 2)}\n`),
  };
}
