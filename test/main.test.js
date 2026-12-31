import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const main = fileURLToPath(new URL('../src/main.js', import.meta.url));
const dir = () => mkdtempSync(join(tmpdir(), 'deck-main-'));

// Every deck a test started is stopped when the test ends, also one that failed half-way:
// none is left running.
const started = [];
afterEach(() => {
  for (const child of started.splice(0)) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
});

// Starts the deck with a settings file of its own, on a port that is free; resolves with
// its address once it is up, or with null when it has stopped instead.
function start(settingsPath, env = {}) {
  const child = spawn(process.execPath, [main], { env: { ...process.env, DECK_SETTINGS: settingsPath, DECK_HOST: '', PORT: '0', ...env } });
  started.push(child);
  let output = '';
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const up = new Promise((resolve) => {
    const read = (chunk) => {
      output += chunk;
      const said = /Deck: (http:\/\/\S+)/.exec(output);
      if (said) resolve(said[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => resolve(null));
  });
  return { child, up, exited, output: () => output };
}

test('the deck starts on this computer only, says its address, and stops when it is told to', async () => {
  const deck = start(join(dir(), 'settings.json'));
  const address = await deck.up;
  assert.match(address, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await fetch(`${address}/`)).status, 200);
  deck.child.kill('SIGTERM');
  assert.equal(await deck.exited, 0);
});

test('the version it says is the one of the package', async () => {
  const deck = start(join(dir(), 'settings.json'));
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(await (await fetch(`${await deck.up}/api/version`)).json(), { version });
});

test('the settings are those of the file that DECK_SETTINGS names, and are changed there', async () => {
  const folder = dir();
  const settingsPath = join(folder, 'settings.json');
  writeFileSync(settingsPath, JSON.stringify({ secondsPerPicture: 42 }));
  const address = await start(settingsPath).up;
  assert.equal((await (await fetch(`${address}/api/deck`)).json()).secondsPerPicture, 42);
  // A folder written without a start is seen from the app's folder: "test" is this one.
  const put = await fetch(`${address}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pictureDirs: ['test'] }) });
  assert.equal(put.status, 200);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), { secondsPerPicture: 42, pictureDirs: ['test'] });
});

test('the deck does not start on a settings file that it cannot make sense of, and says why', async () => {
  const settingsPath = join(dir(), 'settings.json');
  writeFileSync(settingsPath, JSON.stringify({ secondsPerPicture: 'fast' }));
  const deck = start(settingsPath);
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /Deck did not start\. The settings file .*settings\.json has a secondsPerPicture/);
  assert.doesNotMatch(deck.output(), /at .*\.js:\d+/);
});

test('the deck does not start when the folder its settings file is to be in is not there', async () => {
  const settingsPath = join(dir(), 'gone', 'settings.json');
  const deck = start(settingsPath);
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /Deck did not start\. .*gone.* does not exist/);
});

// (Whoever runs as root can write everywhere.)
test('the deck does not start when it cannot write where its settings file is', { skip: process.getuid?.() === 0 }, async (t) => {
  const folder = dir();
  chmodSync(folder, 0o555);
  t.after(() => chmodSync(folder, 0o755));
  const deck = start(join(folder, 'settings.json'));
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /Deck did not start\. .*cannot be written/);
});

test('the deck does not start on a port that is taken, and says so', async () => {
  const first = start(join(dir(), 'settings.json'));
  const { port } = new URL(await first.up);
  const second = start(join(dir(), 'settings.json'), { PORT: port });
  assert.equal(await second.exited, 1);
  assert.match(second.output(), /Deck did not start\. .*EADDRINUSE/);
  assert.doesNotMatch(second.output(), /at .*\.js:\d+/);
});
