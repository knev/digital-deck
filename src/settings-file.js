// The app's settings on this computer: a small JSON file. What each setting is and what it
// may hold is looked after by deck-settings.js; changing one leaves the others as they are.
import { readFileSync, statSync, writeFileSync } from 'node:fs';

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
    // What is written under `name`, as it is; undefined when nothing is.
    value: (name) => read()[name],
    change: (values) => writeFileSync(path, `${JSON.stringify({ ...read(), ...values }, null, 2)}\n`),
  };
}
