import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from '../src/server.js';
import { openDeckSettings } from '../src/deck-settings.js';

let server; let base;
// The computer the server runs on: two picture folders, and a picture that is in neither.
const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-server-')));
const AWKWARD = 'day 2/blåbär & 100% #1?.jpg';
for (const file of ['holiday/a.jpg', `holiday/${AWKWARD}`, 'family/c.PNG', 'family/notes.txt', 'secret.jpg']) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), `the picture ${file}`);
}
const settings = openDeckSettings({ path: join(root, 'settings.json'), baseDir: root, homeDir: root, env: {} });

before(async () => {
  server = createServer({ settings, version: '1.2.3' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

const get = async (path) => {
  const answer = await fetch(base + path, { redirect: 'manual' });
  return [answer.status, answer.headers.get('content-type'), await answer.text()];
};
const getJson = async (path) => {
  const answer = await fetch(base + path);
  return [answer.status, await answer.json()];
};
const put = async (path, body) => {
  const answer = await fetch(base + path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return [answer.status, await answer.json()];
};

test('the deck is the page at /, and Settings the one at /settings', async () => {
  const [status, type, deck] = await get('/');
  assert.deepEqual([status, type], [200, 'text/html; charset=utf-8']);
  assert.match(deck, /<script type="module" src="\/deck\.js">/);
  const [settingsStatus, , page] = await get('/settings');
  assert.equal(settingsStatus, 200);
  assert.match(page, /<script type="module" src="\/settings\.js">/);
});

test('every file that a page or a script of the app names is served', async () => {
  // What a page names with src or href, and what a script imports: the addresses that start with /.
  const named = (text) => [...text.matchAll(/(?:src|href)="(\/[^"]*)"|from '(\/[^']*)'/g)].map((found) => found[1] ?? found[2]);
  const seen = new Set();
  const toSee = ['/', '/settings'];
  while (toSee.length > 0) {
    const address = toSee.pop();
    if (seen.has(address)) continue;
    seen.add(address);
    const [status, type, text] = await get(address);
    assert.equal(status, 200, address);
    if (/html|javascript/.test(type)) toSee.push(...named(text));
  }
  for (const address of ['/deck.js', '/sequence.js', '/settings.js', '/duration.js', '/ui.js', '/style.css', '/favicon.svg', '/manifest.webmanifest']) assert.ok(seen.has(address), address);
});

test('GET /api/version says which version runs', async () => {
  assert.deepEqual(await getJson('/api/version'), [200, { version: '1.2.3' }]);
});

test('GET /api/deck is empty until folders are set', async () => {
  assert.deepEqual(await getJson('/api/deck'), [200, { pictures: [], secondsPerPicture: 10, shuffle: true }]);
});

test('PUT /api/settings changes what it is sent, and GET /api/settings shows it', async () => {
  const [status, described] = await put('/api/settings', { pictureDirs: ['holiday', 'family'], secondsPerPicture: 5 });
  assert.equal(status, 200);
  assert.deepEqual(described, {
    pictureDirs: [
      { written: 'holiday', directory: join(root, 'holiday'), pictures: 2, problem: null },
      { written: 'family', directory: join(root, 'family'), pictures: 1, problem: null },
    ],
    secondsPerPicture: 5,
    shuffle: true,
    pictureEndings: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'],
  });
  assert.deepEqual(await getJson('/api/settings'), [200, described]);
});

test('PUT /api/settings answers 400 with the reason for what cannot be set', async () => {
  const [status, { error }] = await put('/api/settings', { pictureDirs: ['holiday', 'gone'] });
  assert.equal(status, 400);
  assert.match(error, /gone does not exist/);
  assert.equal((await put('/api/settings', { secondsPerPicture: 0 }))[0], 400);
  assert.equal((await getJson('/api/settings'))[1].pictureDirs.length, 2);
});

test('GET /api/deck gives an address for every picture, at which the picture is', async () => {
  const [status, deck] = await getJson('/api/deck');
  assert.deepEqual([status, deck.pictures.length, deck.secondsPerPicture, deck.shuffle], [200, 3, 5, true]);
  const fetched = await Promise.all(deck.pictures.map(get));
  assert.deepEqual(fetched, [
    [200, 'image/jpeg', 'the picture holiday/a.jpg'],
    [200, 'image/jpeg', `the picture holiday/${AWKWARD}`],
    [200, 'image/png', 'the picture family/c.PNG'],
  ]);
});

test('GET /api/picture answers 404 for what is no picture of the deck', async () => {
  const address = (query) => `/api/picture?${new URLSearchParams(query)}`;
  for (const query of [{ folder: 0, path: 'gone.jpg' }, { folder: 2, path: 'a.jpg' }, { folder: 'x', path: 'a.jpg' }, { folder: '0.0', path: 'a.jpg' }, { folder: -1, path: 'a.jpg' },
    { path: 'a.jpg' }, { folder: 0 }, { folder: 1, path: 'notes.txt' }, { folder: 0, path: '../secret.jpg' }, { folder: 0, path: join(root, 'secret.jpg') }]) {
    const [status, , text] = await get(address(query));
    assert.deepEqual([status, text], [404, '{"error":"No such picture"}'], JSON.stringify(query));
  }
});

test('GET /api/deck answers 400 with the reason while a folder that is set is not there', async (t) => {
  renameSync(join(root, 'family'), join(root, 'family-away'));
  t.after(() => renameSync(join(root, 'family-away'), join(root, 'family')));
  const [status, { error }] = await getJson('/api/deck');
  assert.equal(status, 400);
  assert.match(error, /family does not exist.*Settings/);
});
