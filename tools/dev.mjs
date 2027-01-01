// Runs Digital Deck for working on it: it is started anew whenever a file of it changes.
// Digital Deck serves its pages as they were when it started (see src/http.js), so that
// a page is of the app that answers it; and a page of a deck that is open loads itself
// anew when the app was started anew. So with this, a file is changed, the app is
// started anew, and the pages that are open are the new ones, by themselves.
//
//   npm run dev                       watches the app's own src, public and package.json
//   node tools/dev.mjs <folder> …     watches these folders instead
//
// It is told how to run as `npm start` is: PORT, DECK_SETTINGS and the rest. (Node has a
// watch mode of its own, but it watches folders on macOS and Windows only.)
import { spawn } from 'node:child_process';
import { statSync, watch } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const watched = process.argv.length > 2 ? process.argv.slice(2) : ['src', 'public', 'package.json'].map((each) => join(root, each));
// How long it waits after a change for more of them: an editor that saves a file, or a
// checkout that changes many, is one change.
const SETTLE_MS = 200;

// Digital Deck as it runs now; null while it does not (it was told to stop, or it did
// not start: its settings cannot be read, say, which it said).
let app = null;
// Whether it is to be started once the one that runs has stopped.
let again = false;
// Whether this was told to stop: then nothing is started any more.
let stopping = false;

function start() {
  app = spawn(process.execPath, [join(root, 'src', 'main.js')], { stdio: 'inherit' });
  app.once('exit', () => {
    app = null;
    if (stopping) process.exit(0);
    if (!again) return;
    again = false;
    start();
  });
}

// A file changed: the one that runs is told to stop, and another is started when it has;
// where none runs, one is started.
let settling = null;
function changed() {
  clearTimeout(settling);
  settling = setTimeout(() => {
    if (stopping) return;
    if (app === null) {
      start();
      return;
    }
    again = true;
    app.kill('SIGTERM');
  }, SETTLE_MS);
}

for (const each of watched) {
  // A folder is watched with all that is in it. A file is watched by its folder, as a
  // file that is saved by putting another in its place is another file from then on.
  if (statSync(each).isDirectory()) watch(each, { recursive: true }, changed);
  else watch(dirname(each), (event, name) => { if (name === basename(each)) changed(); });
}

// Told to stop, it stops Digital Deck, and stops when that has. (It listens for as long
// as it runs: see src/main.js.)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    clearTimeout(settling);
    if (app === null) process.exit(0);
    app.kill('SIGTERM');
  });
}

start();
