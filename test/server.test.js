import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from '../src/server.js';
import { openDeckSettings } from '../src/deck-settings.js';
import { openConverters } from '../src/converters.js';
import { openShown } from '../src/shown.js';
import { FAKES, folderOfTools } from './fake-tools.js';

let server; let base;
// The computer the server runs on: two picture folders, a picture that is in neither, a
// folder with a picture that cannot be converted, and a tool that converts (see fake-tools.js).
const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-server-')));
const AWKWARD = 'day 2/blåbär & 100% #1?.jpg';
for (const file of ['holiday/a.jpg', `holiday/${AWKWARD}`, 'family/c.PNG', 'family/phone.HEIC', 'family/notes.txt', 'secret.jpg', 'spoilt/cannot be read.heic']) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), `the picture ${file}`);
}
// The folder for the copies of what is converted.
mkdirSync(join(root, 'copies'));
const converters = openConverters({ searchPath: folderOfTools({ sips: FAKES.sips() }), directory: join(root, 'copies') });
const settings = openDeckSettings({ path: join(root, 'settings.json'), baseDir: root, homeDir: root, env: {}, converters });

before(async () => {
  server = createServer({ settings, shown: openShown(), version: '1.2.3' });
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
const send = async (method, path, body) => {
  const answer = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return [answer.status, await answer.json()];
};
const put = (path, body) => send('PUT', path, body);
const post = (path, body) => send('POST', path, body);

test('the page at / shows the deck, and the one at /settings is Settings', async () => {
  const [status, type, deck] = await get('/');
  assert.deepEqual([status, type], [200, 'text/html; charset=utf-8']);
  assert.match(deck, /<script type="module" src="\/deck\.js">/);
  const [settingsStatus, , page] = await get('/settings');
  assert.equal(settingsStatus, 200);
  assert.match(page, /<script type="module" src="\/settings\.js">/);
});

test('the app is called Digital Deck: in the title of its pages, in its menu, and on a home screen', async () => {
  assert.match((await get('/'))[2], /<title>Digital Deck<\/title>/);
  assert.match((await get('/settings'))[2], /<title>Settings · Digital Deck<\/title>/);
  assert.match((await get('/ui.js'))[2], /\['Digital Deck', \[\['Pictures', '\/'\]\]\]/);
  const { name, short_name: shortName } = JSON.parse((await get('/manifest.webmanifest'))[2]);
  assert.deepEqual([name, shortName], ['Digital Deck', 'Digital Deck']);
});

test('every file that a page or a script of the app names is served', async () => {
  // What a page names with src or href, and what a script imports: the addresses that start with /.
  const named = (text) => [...text.matchAll(/(?:src|href)="(\/[^"]*)"|from '(\/[^']*)'/g)].map((found) => found[1] ?? found[2]);
  const seen = new Set();
  const toSee = ['/', '/settings', '/view'];
  while (toSee.length > 0) {
    const address = toSee.pop();
    if (seen.has(address)) continue;
    seen.add(address);
    const [status, type, text] = await get(address);
    assert.equal(status, 200, address);
    if (/html|javascript/.test(type)) toSee.push(...named(text));
  }
  for (const address of ['/deck.js', '/sequence.js', '/settings.js', '/duration.js', '/view.js', '/ui.js', '/style.css', '/favicon.svg', '/manifest.webmanifest']) assert.ok(seen.has(address), address);
});

test('GET /api/version says which version runs', async () => {
  assert.deepEqual(await getJson('/api/version'), [200, { version: '1.2.3' }]);
});

test('GET /api/deck is empty until folders are set', async () => {
  assert.deepEqual(await getJson('/api/deck'), [200, { pictures: [], secondsPerPicture: 10, shuffle: true }]);
});

test('PUT /api/settings changes what it is sent, and GET /api/settings shows it', async () => {
  const [status, described] = await put('/api/settings', { pictureDirs: ['holiday/**', 'family'], secondsPerPicture: 5 });
  assert.equal(status, 200);
  const { pictureDirs, secondsPerPicture, shuffle } = described;
  assert.deepEqual({ pictureDirs, secondsPerPicture, shuffle }, {
    pictureDirs: [
      { written: 'holiday/**', directory: join(root, 'holiday'), withFoldersIn: true, pictures: 2, problem: null },
      { written: 'family', directory: join(root, 'family'), withFoldersIn: false, pictures: 2, problem: null },
    ],
    secondsPerPicture: 5,
    shuffle: true,
  });
  assert.deepEqual(await getJson('/api/settings'), [200, described]);
});

test('GET /api/settings says what converts the pictures that a browser cannot show', async () => {
  const [, described] = await getJson('/api/settings');
  assert.deepEqual(described.converters, await converters.status());
  assert.deepEqual(described.converters.kinds.map(({ name, tool }) => [name, tool.endsWith('/sips')]), [['HEIC', true], ['RAW', true]]);
  assert.ok(described.pictureEndings.includes('jpg') && described.pictureEndings.includes('heic'));
});

test('PUT /api/settings answers 400 with the reason for what cannot be set', async () => {
  const [status, { error }] = await put('/api/settings', { pictureDirs: ['holiday/**', 'gone'] });
  assert.equal(status, 400);
  assert.match(error, /gone does not exist/);
  assert.equal((await put('/api/settings', { secondsPerPicture: 0 }))[0], 400);
  assert.equal((await getJson('/api/settings'))[1].pictureDirs.length, 2);
});

test('GET /api/deck gives an address for every picture, at which the picture is', async () => {
  const [status, deck] = await getJson('/api/deck');
  assert.deepEqual([status, deck.pictures.length, deck.secondsPerPicture, deck.shuffle], [200, 4, 5, true]);
  const fetched = await Promise.all(deck.pictures.map(get));
  assert.deepEqual(fetched, [
    [200, 'image/jpeg', 'the picture holiday/a.jpg'],
    [200, 'image/jpeg', `the picture holiday/${AWKWARD}`],
    [200, 'image/png', 'the picture family/c.PNG'],
    // A picture that a browser cannot show is sent as the JPEG that the tool made of it.
    [200, 'image/jpeg', 'JPEG by sips:the picture family/phone.HEIC'],
  ]);
});

test('GET /api/picture answers 500 for a picture that cannot be converted, and the log says which and why', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  assert.equal((await put('/api/settings', { pictureDirs: ['holiday/**', 'family', 'spoilt'] }))[0], 200);
  t.after(() => put('/api/settings', { pictureDirs: ['holiday/**', 'family'] }));
  const [status, , text] = await get(`/api/picture?${new URLSearchParams({ folder: 2, path: 'cannot be read.heic' })}`);
  assert.deepEqual([status, text], [500, '{"error":"Internal error"}']);
  assert.match(logged.mock.calls[0].arguments[0].message, /sips could not convert .*spoilt\/cannot be read\.heic: .*cannot be read/);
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

// ---- What the screens show, and what is excluded or deleted of it ----

const A = '/api/picture?folder=0&path=a.jpg';
const fileOfA = join(root, 'holiday', 'a.jpg');
const fileOfC = join(root, 'family', 'c.PNG');

test('a screen says which picture it shows, and the pictures shown last are told, the latest first', async () => {
  const [, deck] = await getJson('/api/deck');
  assert.deepEqual(await getJson('/api/showing'), [200, { pictures: [] }]);
  for (const picture of [A, deck.pictures[2], A]) assert.deepEqual(await post('/api/showing', { picture }), [200, {}]);
  assert.deepEqual(await getJson('/api/showing'), [200, { pictures: [{ file: fileOfA, picture: A }, { file: fileOfC, picture: deck.pictures[2] }] }]);
});

test('what is no picture of the deck cannot be said to show', async () => {
  for (const picture of ['/api/picture?folder=0&path=gone.jpg', '/api/picture?folder=9&path=a.jpg', '/api/deck?folder=0&path=a.jpg', '/settings', 'http://[', 7, null, undefined]) {
    const [status, { error }] = await post('/api/showing', { picture });
    assert.deepEqual([status, error], [400, 'That is no picture of the deck'], String(picture));
  }
  assert.equal((await getJson('/api/showing'))[1].pictures.length, 2);
});

test('POST /api/excluded leaves a picture out of the deck, and DELETE /api/excluded takes it in again', async () => {
  const [status, { excluded }] = await post('/api/excluded', { file: fileOfA });
  assert.deepEqual([status, excluded], [200, [{ file: fileOfA, picture: A }]]);
  // It is not of the deck, nor among the pictures shown last; it is still to be had, for the Settings page to show.
  assert.equal((await getJson('/api/deck'))[1].pictures.includes(A), false);
  assert.deepEqual((await getJson('/api/showing'))[1].pictures.map((each) => each.file), [fileOfC]);
  assert.deepEqual(await get(A), [200, 'image/jpeg', 'the picture holiday/a.jpg']);
  assert.deepEqual((await getJson('/api/settings'))[1].excluded, excluded);
  assert.deepEqual(await send('DELETE', '/api/excluded', { file: fileOfA }), [200, { excluded: [] }]);
  assert.equal((await getJson('/api/deck'))[1].pictures.includes(A), true);
  assert.deepEqual((await getJson('/api/showing'))[1].pictures.map((each) => each.file), [fileOfA, fileOfC]);
});

test('what cannot be excluded, or is not excluded, answers 400 with the reason', async () => {
  const [status, { error }] = await post('/api/excluded', { file: join(root, 'secret.jpg') });
  assert.deepEqual([status, /secret\.jpg is not a picture of the folders/.test(error)], [400, true]);
  assert.equal((await post('/api/excluded', {}))[0], 400);
  const [included, { error: why }] = await send('DELETE', '/api/excluded', { file: fileOfA });
  assert.deepEqual([included, /a\.jpg is not excluded/.test(why)], [400, true]);
});

test('an excluded picture that is gone is listed without an address to have it at', async () => {
  const file = join(root, 'holiday', 'short-lived.jpg');
  writeFileSync(file, 'a picture');
  await post('/api/excluded', { file });
  renameSync(file, join(root, 'short-lived.jpg'));
  assert.deepEqual((await getJson('/api/settings'))[1].excluded, [{ file, picture: null }]);
  assert.deepEqual(await send('DELETE', '/api/excluded', { file }), [200, { excluded: [] }]);
});

test('POST /api/deleted moves a picture into the hidden folder of its picture folder, out of the deck', async () => {
  const [status, answer] = await post('/api/deleted', { file: fileOfC });
  assert.deepEqual([status, answer], [200, { movedTo: join(root, 'family', '.digital-deck-deleted', 'c.PNG') }]);
  assert.deepEqual([existsSync(fileOfC), readFileSync(answer.movedTo, 'utf8')], [false, 'the picture family/c.PNG']);
  assert.equal((await getJson('/api/deck'))[1].pictures.some((picture) => picture.includes('c.PNG')), false);
  assert.deepEqual((await getJson('/api/showing'))[1].pictures.map((each) => each.file), [fileOfA]);
  // What is among the deleted is not to be had.
  assert.equal((await get(`/api/picture?${new URLSearchParams({ folder: 1, path: '.digital-deck-deleted/c.PNG' })}`))[0], 404);
});

test('what is no picture of the folders cannot be deleted, and stays where it is', async () => {
  const [status, { error }] = await post('/api/deleted', { file: join(root, 'secret.jpg') });
  assert.deepEqual([status, /secret\.jpg is not a picture of the folders/.test(error)], [400, true]);
  assert.equal(existsSync(join(root, 'secret.jpg')), true);
  assert.equal((await post('/api/deleted', {}))[0], 400);
});

test('GET /api/settings names the folder that deleted pictures are moved into', async () => {
  assert.equal((await getJson('/api/settings'))[1].deletedDir, '.digital-deck-deleted');
});

test('the Settings page lists what was shown last under the heading "On screen"', async () => {
  assert.match((await get('/settings'))[2], /<h2>On screen<\/h2>\s*<p class="muted">The pictures that were shown last/);
});

test('the sections of the Settings page: the picture folders, the supported file types right under them, then what was shown last and what is excluded', async () => {
  const page = (await get('/settings'))[2];
  const places = ['Picture folders', 'Supported file types', 'On screen', 'Excluded pictures', 'Time per picture', 'Order'].map((heading) => page.indexOf(`<h2>${heading}</h2>`));
  assert.ok(places.every((place) => place > 0), 'each heading is on the page');
  assert.deepEqual(places, [...places].sort((a, b) => a - b));
});

test('a folder that is set alone gives out none of the pictures of the folders in it', async (t) => {
  await put('/api/settings', { pictureDirs: ['holiday', 'family'] });
  t.after(() => put('/api/settings', { pictureDirs: ['holiday/**', 'family'] }));
  const inside = `/api/picture?${new URLSearchParams({ folder: 0, path: AWKWARD })}`;
  assert.equal((await getJson('/api/deck'))[1].pictures.includes(inside), false);
  assert.equal((await get(inside))[0], 404);
  assert.deepEqual(await post('/api/showing', { picture: inside }), [400, { error: 'That is no picture of the deck' }]);
});

// ---- One picture by itself, as Open on the Settings page shows it ----

test('the page at /view shows one picture by itself', async () => {
  const [status, type, page] = await get('/view');
  assert.deepEqual([status, type], [200, 'text/html; charset=utf-8']);
  assert.match(page, /<script type="module" src="\/view\.js">/);
});

test('GET /api/picture-of tells the picture that a file is: the file, and the address to have it at', async () => {
  const of = (file) => getJson(`/api/picture-of?${new URLSearchParams({ file })}`);
  assert.deepEqual(await of(fileOfA), [200, { file: fileOfA, picture: A }]);
  // Also of a picture that is excluded: it is still a picture of its folder.
  await post('/api/excluded', { file: fileOfA });
  assert.deepEqual(await of(fileOfA), [200, { file: fileOfA, picture: A }]);
  await send('DELETE', '/api/excluded', { file: fileOfA });
});

test('GET /api/picture-of answers 404 for a file that is no picture of the folders', async () => {
  for (const query of [{ file: join(root, 'secret.jpg') }, { file: join(root, 'holiday', 'gone.jpg') }, { file: '' }, {}]) {
    const [status, { error }] = await getJson(`/api/picture-of?${new URLSearchParams(query)}`);
    assert.deepEqual([status, /is not a picture of the folders that are set$/.test(error)], [404, true], JSON.stringify(query));
  }
});

test('the button that takes an excluded picture back into the deck says "Include"', async () => {
  const script = (await get('/settings.js'))[2];
  assert.match(script, /button\('secondary', 'Include', \(\) => include\(picture\)\)/);
});
