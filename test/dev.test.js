import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Digital Deck as it is run for working on it (npm run dev): it is started anew when a
// file of it changes. Here it watches a folder of the test's own, not the files of the app.
const dev = fileURLToPath(new URL('../tools/dev.mjs', import.meta.url));
const dir = () => realpathSync(mkdtempSync(join(tmpdir(), 'deck-dev-')));
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Every one a test started is stopped when the test ends: none is left running.
const started = [];
afterEach(async () => {
  await Promise.all(started.splice(0).map(async ({ child, exited }) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    await exited;
  }));
});

// Starts it watching `folders`, with a settings file of its own, on a port that is free.
function start(folders) {
  const settings = join(dir(), 'settings.json');
  writeFileSync(settings, JSON.stringify({ decks: { personal: {} } }));
  const child = spawn(process.execPath, [dev, ...folders], { env: { ...process.env, DECK_SETTINGS: settings, DECK_HOST: '', PORT: '0' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  const exited = new Promise((resolve) => { child.on('exit', (code) => resolve(code)); });
  started.push({ child, exited });
  // The addresses that Digital Deck said it is at, one for each time it started.
  const addresses = () => [...output.matchAll(/^Digital Deck: (http:\/\/\S+)/gm)].map(([, address]) => address);
  // Waits until it has started so many times.
  const up = async (times) => {
    for (let tries = 0; tries < 100 && addresses().length < times; tries += 1) await pause(100);
    assert.equal(addresses().length, times, output);
    return addresses().at(-1);
  };
  return { child, exited, up, addresses, output: () => output };
}
const startedAt = async (address) => (await (await fetch(`${address}/personal/api/playing`)).json()).started;
const answers = (address) => fetch(`${address}/api/version`).then(() => true, () => false);

test('run for working on it, Digital Deck is started anew when a file in what it watches changes: the pages that are open load themselves anew then', async () => {
  const watched = dir();
  const running = start([watched]);
  const first = await running.up(1);
  const before = await startedAt(first);
  // Nothing changes: it goes on as it is.
  await pause(600);
  assert.equal(running.addresses().length, 1);
  // A file changes: the one that ran is stopped, and another is started, which says another time of starting.
  writeFileSync(join(watched, 'page.js'), 'changed');
  const second = await running.up(2);
  assert.notEqual(await startedAt(second), before);
  assert.equal(await answers(first), false);
  // Several changes in a moment, as an editor makes them, start it once.
  for (const name of ['a.css', 'b.css', 'c.css']) writeFileSync(join(watched, name), 'changed');
  await running.up(3);
  await pause(800);
  assert.equal(running.addresses().length, 3);
});

test('told to stop, it stops Digital Deck with it: none is left running', async () => {
  const running = start([dir()]);
  const address = await running.up(1);
  running.child.kill('SIGTERM');
  assert.equal(await running.exited, 0);
  assert.equal(await answers(address), false);
});

test('Digital Deck that does not start (its settings cannot be read) is not started again and again: it is started when a file changes', async () => {
  const watched = dir();
  const settings = join(dir(), 'settings.json');
  writeFileSync(settings, 'not settings');
  const child = spawn(process.execPath, [dev, watched], { env: { ...process.env, DECK_SETTINGS: settings, DECK_HOST: '', PORT: '0' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  const exited = new Promise((resolve) => { child.on('exit', (code) => resolve(code)); });
  started.push({ child, exited });
  const refusals = () => output.match(/Digital Deck did not start/g)?.length ?? 0;
  for (let tries = 0; tries < 50 && refusals() < 1; tries += 1) await pause(100);
  await pause(800);
  assert.equal(refusals(), 1, output);
  // It is still there, watching: the settings are put right, and a file changes.
  writeFileSync(settings, JSON.stringify({ decks: {} }));
  writeFileSync(join(watched, 'page.js'), 'changed');
  for (let tries = 0; tries < 50 && !/^Digital Deck: http/m.test(output); tries += 1) await pause(100);
  assert.match(output, /^Digital Deck: http/m);
});
