import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from '../src/server.js';
import { openDecks } from '../src/decks.js';
import { openConverters } from '../src/converters.js';
import { FAKES, folderOfTools } from './fake-tools.js';

let server; let base;
// The computer the server runs on: two picture folders, a picture that is in neither, a
// folder with a picture that cannot be converted, and a tool that converts (see fake-tools.js).
const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-server-')));
const AWKWARD = 'day 2/blåbär & 100% #1?.jpg';
for (const file of ['holiday/a.jpg', `holiday/${AWKWARD}`, 'family/c.PNG', 'family/phone.HEIC', 'family/notes.txt', 'secret.jpg', 'spoilt/cannot be read.heic', 'vault/v.jpg']) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), `the picture ${file}`);
}
// The folder for the copies of what is converted.
mkdirSync(join(root, 'copies'));
const converters = openConverters({ searchPath: folderOfTools({ sips: FAKES.sips() }), directory: join(root, 'copies') });
// The decks: one, called personal, which most of these tests are about.
// (A wrong PIN is answered after a twentieth of a second here, not a whole one.)
const decks = openDecks({ path: join(root, 'settings.json'), baseDir: root, homeDir: root, env: {}, converters, refusalMs: 50 });
decks.add('personal');

before(async () => {
  server = createServer({ decks, version: '1.2.3' });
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

test('the page at /personal/ shows that deck, and the one at /personal/settings is its Settings', async () => {
  const [status, type, deck] = await get('/personal/');
  assert.deepEqual([status, type], [200, 'text/html; charset=utf-8']);
  assert.match(deck, /<script type="module" src="\/deck\.js">/);
  const [settingsStatus, , page] = await get('/personal/settings');
  assert.equal(settingsStatus, 200);
  assert.match(page, /<script type="module" src="\/settings\.js">/);
});

test('the app is called Digital Deck: in the title of its pages, in its menu, and on a home screen', async () => {
  assert.match((await get('/'))[2], /<title>Digital Deck<\/title>/);
  assert.match((await get('/personal/'))[2], /<title>Digital Deck<\/title>/);
  assert.match((await get('/personal/settings'))[2], /<title>Settings · Digital Deck<\/title>/);
  assert.match((await get('/ui.js'))[2], /\['Digital Deck', \[\['Decks', '\/'\]\]\]/);
  const { name, short_name: shortName } = JSON.parse((await get('/personal/manifest.webmanifest'))[2]);
  assert.deepEqual([name, shortName], ['Digital Deck', 'Digital Deck']);
});

test('every file that a page or a script of the app names is served', async () => {
  // What a page names with src or href, and what a script imports: the addresses that start with /.
  const named = (text) => [...text.matchAll(/(?:src|href)="(\/[^"]*)"|from '(\/[^']*)'/g)].map((found) => found[1] ?? found[2]);
  const seen = new Set();
  const toSee = ['/', '/personal/', '/personal/settings', '/personal/view'];
  while (toSee.length > 0) {
    const address = toSee.pop();
    if (seen.has(address)) continue;
    seen.add(address);
    const [status, type, text] = await get(address);
    assert.equal(status, 200, address);
    if (/html|javascript/.test(type)) toSee.push(...named(text));
  }
  for (const address of ['/decks.js', '/deck.js', '/sequence.js', '/settings.js', '/duration.js', '/view.js', '/ui.js', '/style.css', '/favicon.svg']) assert.ok(seen.has(address), address);
});

test('the version that runs is said in the top right corner of the pages that have a head: a Settings page, the page of the decks, and the page for an address at which there is nothing', async () => {
  // (The last is what a person is shown at such an address: a browser says that it is a page it wants.)
  const asPerson = async (address) => (await fetch(base + address, { headers: { accept: 'text/html' } })).text();
  for (const [address, page] of [['/personal/settings', (await get('/personal/settings'))[2]], ['/', (await get('/'))[2]], ['/nowhere/', await asPerson('/nowhere/')]]) {
    // In the head of the page, across from its title.
    assert.match(page, /<header class="page-head">\s*<h1[^>]*>[^<]+<\/h1>\s*<!--[^>]*-->\s*<p id="version" class="muted small version"><\/p>\s*<\/header>/, address);
    // It is there once: not under the page as well.
    assert.equal(page.split('id="version"').length, 2, address);
  }
  const style = (await get('/style.css'))[2];
  // The title at the left of the head, the version at its right.
  assert.match(style, /\.page-head \{[^}]*display: flex;[^}]*justify-content: space-between;/);
  assert.doesNotMatch(style, /main > \.version/);
  // It is asked for and written in one place, for the three pages.
  assert.match((await get('/ui.js'))[2], /export async function showVersion\(\) \{\s*\$\('version'\)\.textContent = `Version \$\{\(await api\('GET', '\/api\/version'\)\)\.version\}`;\s*\}/);
  for (const script of ['/settings.js', '/decks.js', '/missing.js']) {
    const text = (await get(script))[2];
    assert.match(text, /await showVersion\(\);/, script);
    assert.doesNotMatch(text, /\$\('version'\)/, script);
  }
});

test('the page of a deck, which is its pictures and nothing else, does not say the version', async () => {
  assert.doesNotMatch((await get('/personal/'))[2], /id="version"/);
  assert.doesNotMatch((await get('/deck.js'))[2], /\$\('version'\)/);
});

test('GET /api/version says which version runs', async () => {
  assert.deepEqual(await getJson('/api/version'), [200, { version: '1.2.3' }]);
});

test('GET /personal/api/deck is empty until folders are set', async () => {
  assert.deepEqual(await getJson('/personal/api/deck'), [200, { pictures: [], secondsPerPicture: 10, shuffle: true, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 }]);
});

test('PUT /personal/api/settings changes what it is sent, and GET /personal/api/settings shows it', async () => {
  const [status, described] = await put('/personal/api/settings', { pictureDirs: ['holiday/**', 'family'], secondsPerPicture: 5 });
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
  assert.deepEqual(await getJson('/personal/api/settings'), [200, described]);
});

test('GET /personal/api/settings says what converts the pictures that a browser cannot show', async () => {
  const [, described] = await getJson('/personal/api/settings');
  assert.deepEqual(described.converters, await converters.status());
  assert.deepEqual(described.converters.kinds.map(({ name, tool }) => [name, tool.endsWith('/sips')]), [['HEIC', true], ['RAW', true]]);
  assert.ok(described.pictureEndings.includes('jpg') && described.pictureEndings.includes('heic'));
});

test('PUT /personal/api/settings answers 400 with the reason for what cannot be set', async () => {
  const [status, { error }] = await put('/personal/api/settings', { pictureDirs: ['holiday/**', 'gone'] });
  assert.equal(status, 400);
  assert.match(error, /gone does not exist/);
  assert.equal((await put('/personal/api/settings', { secondsPerPicture: 0 }))[0], 400);
  assert.equal((await getJson('/personal/api/settings'))[1].pictureDirs.length, 2);
});

test('GET /personal/api/deck gives an address for every picture, at which the picture is', async () => {
  const [status, deck] = await getJson('/personal/api/deck');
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

test('GET /personal/api/picture answers 500 for a picture that cannot be converted, and the log says which and why', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  assert.equal((await put('/personal/api/settings', { pictureDirs: ['holiday/**', 'family', 'spoilt'] }))[0], 200);
  t.after(() => put('/personal/api/settings', { pictureDirs: ['holiday/**', 'family'] }));
  const [status, , text] = await get(`/personal/api/picture?${new URLSearchParams({ folder: 2, path: 'cannot be read.heic' })}`);
  assert.deepEqual([status, text], [500, '{"error":"Internal error"}']);
  assert.match(logged.mock.calls[0].arguments[0].message, /sips could not convert .*spoilt\/cannot be read\.heic: .*cannot be read/);
});

test('GET /personal/api/picture answers 404 for what is no picture of the deck', async () => {
  const address = (query) => `/personal/api/picture?${new URLSearchParams(query)}`;
  for (const query of [{ folder: 0, path: 'gone.jpg' }, { folder: 2, path: 'a.jpg' }, { folder: 'x', path: 'a.jpg' }, { folder: '0.0', path: 'a.jpg' }, { folder: -1, path: 'a.jpg' },
    { path: 'a.jpg' }, { folder: 0 }, { folder: 1, path: 'notes.txt' }, { folder: 0, path: '../secret.jpg' }, { folder: 0, path: join(root, 'secret.jpg') }]) {
    const [status, , text] = await get(address(query));
    assert.deepEqual([status, text], [404, '{"error":"No such picture"}'], JSON.stringify(query));
  }
});

test('GET /personal/api/deck answers 400 with the reason while a folder that is set is not there', async (t) => {
  renameSync(join(root, 'family'), join(root, 'family-away'));
  t.after(() => renameSync(join(root, 'family-away'), join(root, 'family')));
  const [status, { error }] = await getJson('/personal/api/deck');
  assert.equal(status, 400);
  assert.match(error, /family does not exist.*Settings/);
});

// ---- What the screens show, and what is excluded or deleted of it ----

const A = '/personal/api/picture?folder=0&path=a.jpg';
const fileOfA = join(root, 'holiday', 'a.jpg');
const fileOfC = join(root, 'family', 'c.PNG');

test('a screen says which picture it shows, and the pictures shown last are told, the latest first', async () => {
  const [, deck] = await getJson('/personal/api/deck');
  assert.deepEqual(await getJson('/personal/api/showing'), [200, { pictures: [] }]);
  for (const picture of [A, deck.pictures[2], A]) assert.deepEqual(await post('/personal/api/showing', { picture }), [200, {}]);
  assert.deepEqual(await getJson('/personal/api/showing'), [200, { pictures: [{ file: fileOfA, picture: A }, { file: fileOfC, picture: deck.pictures[2] }] }]);
});

test('what is no picture of the deck cannot be said to show', async () => {
  for (const picture of ['/personal/api/picture?folder=0&path=gone.jpg', '/personal/api/picture?folder=9&path=a.jpg', '/personal/api/deck?folder=0&path=a.jpg', '/settings', 'http://[', 7, null, undefined]) {
    const [status, { error }] = await post('/personal/api/showing', { picture });
    assert.deepEqual([status, error], [400, 'That is no picture of the deck'], String(picture));
  }
  assert.equal((await getJson('/personal/api/showing'))[1].pictures.length, 2);
});

test('POST /personal/api/excluded leaves a picture out of the deck, and DELETE /personal/api/excluded takes it in again', async () => {
  const [status, { excluded }] = await post('/personal/api/excluded', { file: fileOfA });
  // (Each with the list that names it: the file at the top of its picture folder.)
  assert.deepEqual([status, excluded], [200, [{ file: fileOfA, picture: A, lists: [join(root, 'holiday', '.digital-deck-excluded')] }]]);
  // It is not of the deck, nor among the pictures shown last; it is still to be had, for the Settings page to show.
  assert.equal((await getJson('/personal/api/deck'))[1].pictures.includes(A), false);
  assert.deepEqual((await getJson('/personal/api/showing'))[1].pictures.map((each) => each.file), [fileOfC]);
  assert.deepEqual(await get(A), [200, 'image/jpeg', 'the picture holiday/a.jpg']);
  assert.deepEqual((await getJson('/personal/api/settings'))[1].excluded, excluded);
  // It is on the list at the top of its picture folder, and not in the settings file.
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'holiday', '.digital-deck-excluded'), 'utf8')), ['a.jpg']);
  assert.equal(readFileSync(join(root, 'settings.json'), 'utf8').includes('excluded'), false);
  assert.deepEqual(await send('DELETE', '/personal/api/excluded', { file: fileOfA }), [200, { excluded: [] }]);
  assert.equal(existsSync(join(root, 'holiday', '.digital-deck-excluded')), false);
  assert.equal((await getJson('/personal/api/deck'))[1].pictures.includes(A), true);
  assert.deepEqual((await getJson('/personal/api/showing'))[1].pictures.map((each) => each.file), [fileOfA, fileOfC]);
});

test('GET /personal/api/changes counts what was changed of the deck: the same until something is, another once a picture is excluded, taken in again, or a setting is changed', async () => {
  const count = async () => { const [status, { changes }] = await getJson('/personal/api/changes'); assert.equal(status, 200); return changes; };
  const first = await count();
  assert.equal(typeof first, 'number');
  // Looking does not change it, and neither does a screen saying what it shows, nor what is refused.
  await getJson('/personal/api/deck');
  await getJson('/personal/api/settings');
  await post('/personal/api/showing', { picture: A });
  await post('/personal/api/excluded', { file: join(root, 'secret.jpg') });
  await put('/personal/api/settings', { secondsPerPicture: 0 });
  assert.equal(await count(), first);
  await post('/personal/api/excluded', { file: fileOfA });
  const excluded = await count();
  assert.notEqual(excluded, first);
  await send('DELETE', '/personal/api/excluded', { file: fileOfA });
  const included = await count();
  assert.notEqual(included, excluded);
  const { secondsPerPicture } = (await getJson('/personal/api/settings'))[1];
  await put('/personal/api/settings', { secondsPerPicture });
  assert.notEqual(await count(), included);
  // The count of one deck is not that of another.
  assert.equal((await getJson('/nowhere/api/changes'))[0], 404);
});

test('the page of a deck asks every few seconds whether something of the deck was changed, and then asks what there is to show; a picture that has gone gives way to the one that came after it', async () => {
  const script = (await get('/deck.js'))[2];
  const [, seconds] = /const CHANGES_SECONDS = (\d+);/.exec(script);
  assert.ok(Number(seconds) >= 1 && Number(seconds) <= 5);
  assert.match(script, /api\('GET', 'api\/changes'\)/);
  assert.match(script, /openSequence\(\{ pictures: deck\.pictures, shuffle: deck\.shuffle, after: showing, were, shown \}\)/);
});

test('the page of a deck goes on with the round that is on: with what it showed, when the deck is changed, and with what the browser remembers of it, when the page is loaded anew', async () => {
  const script = (await get('/deck.js'))[2];
  assert.match(script, /import \{ markOf, openSequence \} from '\/sequence\.js';/);
  // What this page showed in the round, where it has an order; what the browser remembers, where it has none yet.
  assert.match(script, /shown = sequence === null \? remembered\(deck\.pictures\) : sequence\.shown\(\);/);
  // Kept in the browser, for each deck by itself, at each picture that is shown.
  assert.match(script, /localStorage\.getItem\(roundPlace\)/);
  assert.match(script, /localStorage\.setItem\(roundPlace, /);
  assert.match(script, /const roundPlace = `digital-deck\.round\.\$\{deckName\(\)\}`;/);
  // A picture is remembered without the key of the deck, which is not the picture's.
  assert.match(script, /searchParams\.delete\('key'\)/);
});

test('what cannot be excluded, or is not excluded, answers 400 with the reason', async () => {
  const [status, { error }] = await post('/personal/api/excluded', { file: join(root, 'secret.jpg') });
  assert.deepEqual([status, /secret\.jpg is not a picture of the folders/.test(error)], [400, true]);
  assert.equal((await post('/personal/api/excluded', {}))[0], 400);
  const [included, { error: why }] = await send('DELETE', '/personal/api/excluded', { file: fileOfA });
  assert.deepEqual([included, /a\.jpg is not excluded/.test(why)], [400, true]);
});

test('an excluded picture that is gone is listed without an address to have it at', async () => {
  const file = join(root, 'holiday', 'short-lived.jpg');
  writeFileSync(file, 'a picture');
  await post('/personal/api/excluded', { file });
  renameSync(file, join(root, 'short-lived.jpg'));
  assert.deepEqual((await getJson('/personal/api/settings'))[1].excluded, [{ file, picture: null, lists: [join(root, 'holiday', '.digital-deck-excluded')] }]);
  assert.deepEqual(await send('DELETE', '/personal/api/excluded', { file }), [200, { excluded: [] }]);
});

test('POST /personal/api/deleted moves a picture into the hidden folder of its picture folder, out of the deck', async () => {
  const [status, answer] = await post('/personal/api/deleted', { file: fileOfC });
  assert.deepEqual([status, answer], [200, { movedTo: join(root, 'family', '.digital-deck-deleted', 'c.PNG') }]);
  assert.deepEqual([existsSync(fileOfC), readFileSync(answer.movedTo, 'utf8')], [false, 'the picture family/c.PNG']);
  assert.equal((await getJson('/personal/api/deck'))[1].pictures.some((picture) => picture.includes('c.PNG')), false);
  assert.deepEqual((await getJson('/personal/api/showing'))[1].pictures.map((each) => each.file), [fileOfA]);
  // What is among the deleted is not to be had.
  assert.equal((await get(`/personal/api/picture?${new URLSearchParams({ folder: 1, path: '.digital-deck-deleted/c.PNG' })}`))[0], 404);
});

test('what is no picture of the folders cannot be deleted, and stays where it is', async () => {
  const [status, { error }] = await post('/personal/api/deleted', { file: join(root, 'secret.jpg') });
  assert.deepEqual([status, /secret\.jpg is not a picture of the folders/.test(error)], [400, true]);
  assert.equal(existsSync(join(root, 'secret.jpg')), true);
  assert.equal((await post('/personal/api/deleted', {}))[0], 400);
});

test('GET /personal/api/settings names the folder that deleted pictures are moved into', async () => {
  assert.equal((await getJson('/personal/api/settings'))[1].deletedDir, '.digital-deck-deleted');
});

test('the Settings page lists what was shown last under the heading "On screen"', async () => {
  assert.match((await get('/personal/settings'))[2], /<h2>On screen<\/h2>\s*<p class="muted">The pictures that were shown last/);
});

test('the sections of the Settings page: the picture folders, the supported file types right under them, then what was shown last and what is excluded', async () => {
  const page = (await get('/personal/settings'))[2];
  const places = ['Picture folders', 'Supported file types', 'On screen', 'Excluded pictures', 'Timing', 'Order', 'PIN'].map((heading) => page.indexOf(`<h2>${heading}</h2>`));
  assert.ok(places.every((place) => place > 0), 'each heading is on the page');
  assert.deepEqual(places, [...places].sort((a, b) => a - b));
});

test('a folder that is set alone gives out none of the pictures of the folders in it', async (t) => {
  await put('/personal/api/settings', { pictureDirs: ['holiday', 'family'] });
  t.after(() => put('/personal/api/settings', { pictureDirs: ['holiday/**', 'family'] }));
  const inside = `/personal/api/picture?${new URLSearchParams({ folder: 0, path: AWKWARD })}`;
  assert.equal((await getJson('/personal/api/deck'))[1].pictures.includes(inside), false);
  assert.equal((await get(inside))[0], 404);
  assert.deepEqual(await post('/personal/api/showing', { picture: inside }), [400, { error: 'That is no picture of the deck' }]);
});

// ---- One picture by itself, as Open on the Settings page shows it ----

test('the page at /personal/view shows one picture of that deck by itself', async () => {
  const [status, type, page] = await get('/personal/view');
  assert.deepEqual([status, type], [200, 'text/html; charset=utf-8']);
  assert.match(page, /<script type="module" src="\/view\.js">/);
});

test('GET /personal/api/picture-of tells the picture that a file is: the file, and the address to have it at', async () => {
  const of = (file) => getJson(`/personal/api/picture-of?${new URLSearchParams({ file })}`);
  assert.deepEqual(await of(fileOfA), [200, { file: fileOfA, picture: A }]);
  // Also of a picture that is excluded: it is still a picture of its folder.
  await post('/personal/api/excluded', { file: fileOfA });
  assert.deepEqual(await of(fileOfA), [200, { file: fileOfA, picture: A }]);
  await send('DELETE', '/personal/api/excluded', { file: fileOfA });
});

test('GET /personal/api/picture-of answers 404 for a file that is no picture of the folders', async () => {
  for (const query of [{ file: join(root, 'secret.jpg') }, { file: join(root, 'holiday', 'gone.jpg') }, { file: '' }, {}]) {
    const [status, { error }] = await getJson(`/personal/api/picture-of?${new URLSearchParams(query)}`);
    assert.deepEqual([status, /is not a picture of the folders that are set$/.test(error)], [404, true], JSON.stringify(query));
  }
});

test('the button that takes an excluded picture back into the deck says "Include"', async () => {
  const script = (await get('/settings.js'))[2];
  assert.match(script, /button\('link', 'Include', \(\) => include\(picture\)\)/);
});

test('a picture under On screen is opened by a press on what it looks like: the same page, in the same way, as Open on an excluded picture', async () => {
  const script = (await get('/settings.js'))[2];
  // One place says where a picture is opened, and how: Open and the small picture both go by it.
  assert.equal(script.match(/href: `view\?\$\{new URLSearchParams\(\{ file: picture\.file \}\)\}`, target: '_blank', rel: 'opener'/g).length, 1);
  assert.equal(script.match(/target: '_blank'/g).length, 1);
  assert.match(script, /const openIt = \(picture\) => opens\(picture, \{ className: 'link', textContent: 'Open' \}\);/);
  assert.match(script, /opens\(picture, \{ className: 'thumb-link', title: 'Open' \}, \[thumb\(picture\)\]\)/);
  assert.match((await get('/style.css'))[2], /\.thumb-link \{/);
});

test('under On screen a picture is listed as an excluded one is: its file on one line, and its buttons at the right edge', async () => {
  const page = (await get('/personal/settings'))[2];
  // Both lists are as wide as there is room, which puts the buttons at the right edge.
  // (Over the list of the excluded is how many there are; over what was shown, the controls of the pictures.)
  const over = { shown: '<!--[^>]*-->\\s*<div class="row-tools start">\\s*<div id="shown-controls"[^>]*></div>\\s*<span [^>]*>[^<]*</span>\\s*</div>', excluded: '<p [^>]*></p>' };
  for (const list of ['shown', 'excluded']) assert.match(page, new RegExp(`<div class="fields wide">\\s*${over[list]}\\s*<ul id="${list}" class="pictures[^"]*"></ul>`), list);
  // A file is on one line in a list, its middle giving way where there is no room: there is no other way to list one.
  const script = (await get('/settings.js'))[2];
  assert.match(script, /el\('div', \{ className: 'what' \}, \[onOneLine\(picture\.file\), \.\.\.under\]\)/);
  assert.doesNotMatch(script, /wrapped/);
});

test('the list of the excluded pictures is no higher than a few rows, however many there are: the rest is scrolled to, the one excluded last comes first, and how many there are is said', async () => {
  const page = (await get('/personal/settings'))[2];
  assert.match(page, /<p id="excluded-count" class="hint small" hidden><\/p>\s*<ul id="excluded" class="pictures scrolls compact"><\/ul>/);
  // What the screens showed last is a few pictures at the most: that list is as high as it is.
  assert.match(page, /<ul id="shown" class="pictures"><\/ul>/);
  assert.match((await get('/style.css'))[2], /\.pictures\.scrolls \{[^}]*max-height: \d+px;[^}]*overflow-y: auto;/);
  const script = (await get('/settings.js'))[2];
  assert.match(script, /\[\.\.\.excluded\]\.reverse\(\)/);
  assert.match(script, /\$\('excluded-count'\)\.textContent = /);
});

test('under the file of each excluded picture is the list that names it, smaller and in a lighter grey: the file .digital-deck-excluded of its picture folder', async () => {
  const script = (await get('/settings.js'))[2];
  // Each list that names the picture, as a path on one line, as the file is.
  assert.match(script, /picture\.lists\.map\(listPath\)/);
  assert.match(script, /const listPath = \(list\) => \{\s*const path = onOneLine\(list\);\s*path\.classList\.add\('of-list'\);\s*return path;\s*\};/);
  const style = (await get('/style.css'))[2];
  const [, size, colour] = /\.path\.of-list \{[^}]*font-size: (\d+)px;[^}]*color: (#[0-9a-f]{6});/.exec(style);
  // Smaller than the file over it (13), and lighter than what is said in grey elsewhere on the page.
  assert.ok(Number(size) < 13, size);
  const [, muted] = /--muted: (#[0-9a-f]{6});/.exec(style);
  const light = (hex) => [1, 3, 5].reduce((sum, at) => sum + parseInt(hex.slice(at, at + 2), 16), 0);
  assert.ok(light(colour) > light(muted), `${colour} is not lighter than ${muted}`);
});

test('the excluded pictures are listed close together, the file and under it the list that names it: what can be done with one is a word to press, not a button', async () => {
  const page = (await get('/personal/settings'))[2];
  assert.match(page, /<ul id="excluded" class="pictures scrolls compact"><\/ul>/);
  const style = (await get('/style.css'))[2];
  // No room between the rows, and a row no higher than a line of text and a little.
  assert.match(style, /\.pictures\.compact \{[^}]*gap: 0;/);
  const [, high] = /\.pictures\.compact > li \{[^}]*min-height: (\d+)px;/.exec(style);
  assert.ok(Number(high) <= 28, high);
  // A file and the list under it are one: they are closer to each other than to the rows above and below.
  const [, between, around] = /\.pictures\.compact \.what \{[^}]*gap: (\d+)px;[^}]*padding: (\d+)px 0;/.exec(style);
  assert.ok(Number(between) < 2 * Number(around), `${between} between, ${around} above and below`);
  // The words are of the colour that the words on the buttons are.
  assert.match(style, /\.pictures\.compact \.link \{[^}]*color: var\(--ink\);/);
  // The row under the pointer is marked: its words are far from its file.
  assert.match(style, /\.pictures\.compact > li:hover \{[^}]*background:/);
  const script = (await get('/settings.js'))[2];
  for (const word of ['Include', 'Take off the list']) assert.match(script, new RegExp(`button\\('link', '${word}'`), word);
  // Under On screen, beside a picture drawn small, they are buttons as before.
  for (const word of ['Exclude', 'Delete']) assert.match(script, new RegExp(`button\\('secondary', '${word}'`), word);
});

test('GET /personal/api/folders looks into a folder of this computer: the folders in it, the one it is in, and how many pictures it has', async () => {
  // Where nothing is named: the home folder, which is the folder of these tests here.
  const [status, start] = await getJson('/personal/api/folders');
  assert.equal(status, 200);
  assert.equal(start.directory, root);
  assert.ok(start.folders.some((each) => each.name === 'holiday' && each.directory === join(root, 'holiday')));
  const [, holiday] = await getJson(`/personal/api/folders?${new URLSearchParams({ in: join(root, 'holiday') })}`);
  assert.deepEqual([holiday.directory, holiday.parent], [join(root, 'holiday'), root]);
  assert.equal(typeof holiday.pictures, 'number');
  const [missing, { error }] = await getJson(`/personal/api/folders?${new URLSearchParams({ in: join(root, 'none') })}`);
  assert.deepEqual([missing, /none does not exist/.test(error)], [400, true]);
  assert.equal((await getJson('/personal/api/folders?in=holiday'))[0], 400);
});

test('the Settings page has a button to browse for a folder, which is for when Folders is being edited; the folder that is chosen is written under those that are there', async () => {
  const page = (await get('/personal/settings'))[2];
  const folders = page.slice(page.indexOf('<h2>Picture folders</h2>'), page.indexOf('<h2>Supported file types</h2>'));
  assert.match(folders, /<textarea id="picture-dirs"[^>]*disabled><\/textarea>[\s\S]*<button type="button" id="browse" class="secondary" disabled>Browse…<\/button>[\s\S]*<div id="folders-buttons">/);
  const script = (await get('/settings.js'))[2];
  assert.match(script, /import \{ chooseFolder \} from '\/browse\.js';/);
  assert.match(script, /editThenSave\(\[\$\('picture-dirs'\), \$\('browse'\)\]/);
  const [status, type, browse] = await get('/browse.js');
  assert.deepEqual([status, type], [200, 'text/javascript; charset=utf-8']);
  assert.match(browse, /api\('GET', `api\/folders\?\$\{new URLSearchParams\(\{ in: /);
  // With the folders in it, the folder is written with /** after it.
  assert.match(browse, /\/\*\*/);
  // The list of the folders keeps its height where there are none, so that the dialog keeps its size.
  assert.match((await get('/style.css'))[2], /\.pictures\.browse-folders:empty \{[^}]*display: flex;/);
});

test('the button to browse for a folder is to the right of the box of the folders, at the right edge, as the buttons of the lists are', async () => {
  const page = (await get('/personal/settings'))[2];
  const folders = page.slice(page.indexOf('<h2>Picture folders</h2>'), page.indexOf('<h2>Supported file types</h2>'));
  // As wide as there is room, as the lists are; the box and the button in one row, under what the box is called.
  assert.match(folders, /<div class="fields wide">\s*<div class="group">\s*<label for="picture-dirs">Folders<\/label>\s*<div class="with-tool">\s*<textarea id="picture-dirs"[^>]*><\/textarea>\s*(<!--[\s\S]*?-->\s*)?<button type="button" id="browse" class="secondary" disabled>Browse…<\/button>\s*<\/div>/);
  const style = (await get('/style.css'))[2];
  assert.match(style, /\.with-tool \{[^}]*display: flex;/);
  // The box takes the room there is, which puts the button at the right edge.
  assert.match(style, /\.with-tool > \.field \{[^}]*flex: 1 1 0;/);
  // What is said under the box stays as wide as it is easy to read.
  assert.match(style, /\.fields\.wide > \.hints \{[^}]*max-width: 620px;/);
});

// ---- Several decks, each at its own address ----

const names = async () => (await getJson('/api/decks'))[1].decks.map((deck) => deck.name);

test('the page at / is where decks are added and taken away', async () => {
  const [status, type, page] = await get('/');
  assert.deepEqual([status, type], [200, 'text/html; charset=utf-8']);
  assert.match(page, /<script type="module" src="\/decks\.js">/);
});

test('GET /api/decks lists the decks by their names', async () => {
  assert.deepEqual(await getJson('/api/decks'), [200, { decks: [{ name: 'personal', locked: false }] }]);
});

test('POST /api/decks adds a deck, which has pages and settings of its own at its address', async () => {
  assert.deepEqual(await post('/api/decks', { name: 'work' }), [200, { decks: [{ name: 'personal', locked: false }, { name: 'work', locked: false }] }]);
  for (const page of ['/work/', '/work/settings', '/work/view', '/work/manifest.webmanifest']) assert.equal((await get(page))[0], 200, page);
  assert.deepEqual(await getJson('/work/api/deck'), [200, { pictures: [], secondsPerPicture: 10, shuffle: true, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 }]);
  // What is set in one deck is not set in the other, and a picture is had at the address of its deck.
  await put('/work/api/settings', { pictureDirs: ['holiday'], secondsPerPicture: 20 });
  assert.deepEqual((await getJson('/work/api/deck'))[1], { pictures: ['/work/api/picture?folder=0&path=a.jpg'], secondsPerPicture: 20, shuffle: true, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  assert.deepEqual(await get('/work/api/picture?folder=0&path=a.jpg'), [200, 'image/jpeg', 'the picture holiday/a.jpg']);
  assert.equal((await getJson('/personal/api/deck'))[1].secondsPerPicture, 5);
});

test('what the screens of one deck show is not what those of another show', async () => {
  await post('/work/api/showing', { picture: '/work/api/picture?folder=0&path=a.jpg' });
  assert.deepEqual((await getJson('/work/api/showing'))[1].pictures, [{ file: fileOfA, picture: '/work/api/picture?folder=0&path=a.jpg' }]);
  assert.deepEqual((await getJson('/personal/api/showing'))[1].pictures.map((each) => each.picture), [A]);
  // A picture is said to show at the address of the deck that shows it.
  assert.equal((await post('/work/api/showing', { picture: A }))[0], 400);
});

test('a name that cannot be a deck\'s, or is taken, answers 400 with the reason', async () => {
  for (const [name, why] of [['My Deck', /name of a deck is part of its address/], ['api', /api cannot be the name of a deck/], ['work', /There is a deck called work already/], [undefined, /name/]]) {
    const [status, { error }] = await post('/api/decks', { name });
    assert.deepEqual([status, why.test(error)], [400, true], String(name));
  }
  assert.deepEqual(await names(), ['personal', 'work']);
});

test('the address of a deck without the / at its end leads to the one with it', async () => {
  const answer = await fetch(`${base}/personal`, { redirect: 'manual' });
  assert.deepEqual([answer.status, answer.headers.get('location')], [308, '/personal/']);
  assert.equal((await fetch(`${base}/nowhere`, { redirect: 'manual' })).status, 404);
});

test('DELETE /api/decks takes a deck away: its addresses are gone, the pictures are not', async () => {
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'work' }), [200, { decks: [{ name: 'personal', locked: false }] }]);
  for (const address of ['/work/', '/work/settings', '/work/api/deck', '/work/api/settings', '/work/api/picture?folder=0&path=a.jpg']) {
    const [status, , text] = await get(address);
    assert.deepEqual([status, text], [404, '{"error":"There is no deck called work"}'], address);
  }
  assert.equal(existsSync(fileOfA), true);
  const [status, { error }] = await send('DELETE', '/api/decks', { name: 'work' });
  assert.deepEqual([status, error], [400, 'There is no deck called work']);
});

test('what was at the top before there were decks is no longer there', async () => {
  for (const address of ['/settings', '/view', '/api/deck', '/api/settings', '/manifest.webmanifest']) assert.equal((await get(address))[0], 404, address);
});

// ---- A PIN in front of a deck ----

// What a deck with a PIN answers to one who has not got its key.
const LOCKED = [401, { error: 'The deck private asks for its PIN', locked: true }];
// Asks with the key of a deck, as a page that was unlocked does.
const withKey = async (key, method, path, body) => {
  const answer = await fetch(base + path, { method, headers: { 'x-deck-key': key, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return [answer.status, await answer.json()];
};
let key;

test('a deck without a PIN is open, and says that it has none', async () => {
  assert.equal((await getJson('/personal/api/settings'))[1].hasPin, false);
  assert.deepEqual(await post('/personal/api/unlock', { pin: '4711' }), [400, { error: 'The deck personal has no PIN' }]);
});

test('PUT /:deck/api/pin puts a PIN in front of a deck, and answers with the key that opens it', async () => {
  await post('/api/decks', { name: 'private' });
  await put('/private/api/settings', { pictureDirs: ['vault'] });
  assert.deepEqual(await put('/private/api/pin', { pin: '47' }), [400, { error: 'A PIN is 4 to 12 digits' }]);
  const [status, answer] = await put('/private/api/pin', { pin: '4711' });
  assert.deepEqual([status, Object.keys(answer)], [200, ['key']]);
  key = answer.key;
  assert.deepEqual((await getJson('/api/decks'))[1].decks, [{ name: 'personal', locked: false }, { name: 'private', locked: true }]);
});

test('a deck with a PIN answers nothing that is asked of it without its key', async () => {
  for (const address of ['/private/api/deck', '/private/api/settings', '/private/api/showing', '/private/api/changes', '/private/api/controls', '/private/api/folders', '/private/api/picture?folder=0&path=v.jpg', `/private/api/picture-of?${new URLSearchParams({ file: join(root, 'vault', 'v.jpg') })}`]) {
    assert.deepEqual(await getJson(address), LOCKED, address);
  }
  assert.deepEqual(await put('/private/api/settings', { shuffle: false }), LOCKED);
  assert.deepEqual(await post('/private/api/showing', { picture: '/private/api/picture?folder=0&path=v.jpg' }), LOCKED);
  assert.deepEqual(await post('/private/api/excluded', { file: join(root, 'vault', 'v.jpg') }), LOCKED);
  assert.deepEqual(await post('/private/api/deleted', { file: join(root, 'vault', 'v.jpg') }), LOCKED);
  assert.deepEqual(await post('/private/api/controls', { control: 'next' }), LOCKED);
  assert.deepEqual(await put('/private/api/pin', { pin: '0000' }), LOCKED);
  assert.deepEqual(await send('DELETE', '/private/api/pin', {}), LOCKED);
  assert.deepEqual(await withKey('not the key', 'GET', '/private/api/deck'), LOCKED);
  assert.equal(existsSync(join(root, 'vault', 'v.jpg')), true);
  // Its pages are to be had: they hold nothing of the deck, and ask for the PIN themselves.
  for (const page of ['/private/', '/private/settings', '/private/view']) assert.equal((await get(page))[0], 200, page);
});

test('POST /:deck/api/unlock gives the key for the PIN, and refuses a wrong one after a while', async () => {
  assert.deepEqual(await post('/private/api/unlock', { pin: '4711' }), [200, { key }]);
  const started = Date.now();
  assert.deepEqual(await post('/private/api/unlock', { pin: '4712' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await post('/private/api/unlock', {}), [401, { error: 'That is not the PIN' }]);
  assert.ok(Date.now() - started >= 90);
});

test('with its key a deck answers, and the addresses of its pictures carry the key', async () => {
  const [status, deck] = await withKey(key, 'GET', '/private/api/deck');
  assert.deepEqual([status, deck.pictures], [200, [`/private/api/picture?folder=0&path=v.jpg&key=${key}`]]);
  assert.deepEqual(await get(deck.pictures[0]), [200, 'image/jpeg', 'the picture vault/v.jpg']);
  const [, settings] = await withKey(key, 'GET', '/private/api/settings');
  assert.equal(settings.hasPin, true);
  assert.equal(JSON.stringify(settings).includes('4711'), false);
  // What a screen shows is told at the address it had the picture at, key and all.
  assert.deepEqual(await withKey(key, 'POST', '/private/api/showing', { picture: deck.pictures[0] }), [200, {}]);
  assert.deepEqual((await withKey(key, 'GET', '/private/api/showing'))[1].pictures, [{ file: join(root, 'vault', 'v.jpg'), picture: deck.pictures[0] }]);
});

test('the pictures of a deck with a PIN are not given to another deck', async () => {
  const [status, { error }] = await put('/personal/api/settings', { pictureDirs: ['holiday/**', 'family', 'vault'] });
  assert.deepEqual([status, /vault has pictures that the deck private shows, which has a PIN/.test(error)], [400, true]);
});

test('another PIN is set with the key, and makes another key: the one before opens nothing', async () => {
  const [status, answer] = await withKey(key, 'PUT', '/private/api/pin', { pin: '2026' });
  assert.equal(status, 200);
  assert.notEqual(answer.key, key);
  assert.deepEqual(await withKey(key, 'GET', '/private/api/deck'), LOCKED);
  assert.equal((await withKey(answer.key, 'GET', '/private/api/deck'))[0], 200);
  key = answer.key;
});

test('a deck with a PIN is taken away only with its PIN', async () => {
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'private' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'private', pin: '4711' }), [401, { error: 'That is not the PIN' }]);
  assert.equal((await getJson('/api/decks'))[1].decks.length, 2);
});

test('DELETE /:deck/api/pin takes the PIN away, with the key: the deck is open again', async () => {
  assert.deepEqual(await withKey(key, 'DELETE', '/private/api/pin'), [200, {}]);
  assert.equal((await getJson('/private/api/deck'))[0], 200);
  assert.deepEqual((await getJson('/private/api/deck'))[1].pictures, ['/private/api/picture?folder=0&path=v.jpg']);
  assert.deepEqual((await getJson('/api/decks'))[1].decks, [{ name: 'personal', locked: false }, { name: 'private', locked: false }]);
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'private' }), [200, { decks: [{ name: 'personal', locked: false }] }]);
});

test('the pages show the key of their deck with what they ask, and ask for the PIN where the deck wants it', async () => {
  const script = (await get('/ui.js'))[2];
  assert.match(script, /'x-deck-key'/);
  assert.match(script, /api\/unlock/);
});

test('a tab that the Settings page opens itself, for one picture, is opened as its own: it is given what the page holds, the key with it', async () => {
  const script = (await get('/settings.js'))[2];
  assert.match(script, /target: '_blank', rel: 'opener'/);
  assert.doesNotMatch(script, /noopener/);
});

// ---- Another name for a deck, and the way to a deck from the page of the decks ----

test('PUT /api/decks gives a deck another name: it is at the new address, and no longer at the old one', async () => {
  await post('/api/decks', { name: 'guests' });
  await put('/guests/api/settings', { pictureDirs: ['vault'], secondsPerPicture: 7 });
  assert.deepEqual(await put('/api/decks', { name: 'guests', newName: 'visitors' }), [200, { decks: [{ name: 'personal', locked: false }, { name: 'visitors', locked: false }] }]);
  assert.deepEqual((await getJson('/visitors/api/deck'))[1], { pictures: ['/visitors/api/picture?folder=0&path=v.jpg'], secondsPerPicture: 7, shuffle: true, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  assert.deepEqual(await getJson('/guests/api/deck'), [404, { error: 'There is no deck called guests' }]);
  assert.equal((await get('/guests/'))[0], 404);
});

test('a name that the deck cannot have, or a deck that is not there, answers 400 with the reason', async () => {
  for (const [body, why] of [[{ name: 'visitors', newName: 'personal' }, /There is a deck called personal already/], [{ name: 'visitors', newName: 'Our Visitors' }, /name of a deck is part of its address/], [{ name: 'nobody', newName: 'somebody' }, /There is no deck called nobody/], [{}, /There is no deck called undefined/]]) {
    const [status, { error }] = await put('/api/decks', body);
    assert.deepEqual([status, why.test(error)], [400, true], JSON.stringify(body));
  }
});

test('a deck with a PIN is renamed only with its PIN', async () => {
  const { key: itsKey } = (await put('/visitors/api/pin', { pin: '4711' }))[1];
  assert.deepEqual(await put('/api/decks', { name: 'visitors', newName: 'callers' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await put('/api/decks', { name: 'visitors', newName: 'callers', pin: '4711' }), [200, { decks: [{ name: 'personal', locked: false }, { name: 'callers', locked: true }] }]);
  // The key that was given at the old name opens nothing at the new one.
  assert.equal((await withKey(itsKey, 'GET', '/callers/api/deck'))[0], 401);
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'callers', pin: '4711' }), [200, { decks: [{ name: 'personal', locked: false }] }]);
});

test('on the page of the decks the address of a deck opens the deck in a tab of its own, and a deck can be renamed there', async () => {
  const script = (await get('/decks.js'))[2];
  assert.match(script, /deckAddress\(deck\.name\)/);
  // (How the address of a deck is shown is said once, for every page that lists decks.)
  assert.match((await get('/ui.js'))[2], /className: 'path', href: `\/\$\{name\}\/`, target: '_blank', rel: 'opener'/);
  assert.match(script, /api\('PUT', '\/api\/decks'/);
});

test('in a question that has something to fill in, Enter says yes: the button for it comes first, and is shown last', async () => {
  const script = (await get('/ui.js'))[2];
  assert.match(script, /className: 'form-foot ask-foot' \}, \[ok, cancel\]/);
  assert.match((await get('/style.css'))[2], /\.ask-foot \{[^}]*flex-direction: row-reverse/);
});

// ---- An address at which there is nothing ----

test('a person who goes to an address at which there is nothing is shown a page that says so; a script is told in JSON', async () => {
  const asPerson = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
  // What was at the top before there were decks, a deck that is not there, a page that a deck has not got, and something deeper.
  for (const address of ['/settings', '/view', '/nowhere/', '/nowhere/settings', '/personal/nothing', '/personal/api/nothing', '/a/b/c/d']) {
    const answer = await fetch(base + address, { headers: asPerson });
    const page = await answer.text();
    assert.deepEqual([answer.status, answer.headers.get('content-type')], [404, 'text/html; charset=utf-8'], address);
    assert.match(page, /<script type="module" src="\/missing\.js">/, address);
  }
  assert.deepEqual(await getJson('/settings'), [404, { error: 'There is no deck called settings' }]);
  assert.equal((await get('/missing.js'))[0], 200);
});

test('on the page of the decks the way to a deck\'s pictures is its address: there is no button for it beside Settings, Rename and Remove', async () => {
  const script = (await get('/decks.js'))[2];
  assert.doesNotMatch(script, /textContent: 'Pictures'/);
  for (const label of ['Settings', 'Rename', 'Remove']) assert.match(script, new RegExp(`textContent: '${label}'`), label);
});

test('the page for an address with nothing at it lists the decks as the page of the decks does: the address opens the deck in a tab of its own, and there is no button for its pictures', async () => {
  const script = (await get('/missing.js'))[2];
  assert.match(script, /deckAddress\(deck\.name\)/);
  assert.doesNotMatch(script, /textContent: 'Pictures'/);
  assert.match(script, /textContent: 'Settings'/);
});

test('the page for an address with nothing at it says what is not there in its heading, short and on one line', async () => {
  const script = (await get('/missing.js'))[2];
  assert.match(script, /`No deck called: "\$\{name\}"`/);
  assert.match(script, /`No page called: "\$\{after\}" in the deck "\$\{name\}"`/);
  assert.doesNotMatch(script, /There is no deck called/);
  const page = await (await fetch(`${base}/settings`, { headers: { accept: 'text/html' } })).text();
  assert.match(page, /<h1 id="what" class="one-line">/);
  assert.match((await get('/style.css'))[2], /h1\.one-line \{[^}]*white-space: nowrap/);
});

test('in the menu of a deck\'s pages the name of the deck is in small capitals', async () => {
  assert.match((await get('/ui.js'))[2], /className: group === deck \? 'nav-group deck-name' : 'nav-group'/);
  assert.match((await get('/style.css'))[2], /\.nav-group\.deck-name \{[^}]*font-variant-caps: small-caps/);
});

test('under Timing a deck is given its time per picture and its Ken Burns timing: how much larger its pictures are shown, and how fast they move across and up and down', async () => {
  const page = (await get('/personal/settings'))[2];
  assert.match(page, /<h2>Timing<\/h2>[\s\S]*id="time-amount"[\s\S]*id="ken-burns-zoom"[\s\S]*id="ken-burns-horizontal"[\s\S]*id="ken-burns-vertical"[\s\S]*<h2>Order<\/h2>/);
  assert.doesNotMatch(page, /<h2>Time per picture<\/h2>/);
  assert.match((await get('/deck.js'))[2], /from '\/motion\.js'/);
  assert.equal((await get('/motion.js'))[0], 200);
  const moving = { kenBurnsZoomPercent: 20, kenBurnsHorizontalPixelsPerSecond: 12, kenBurnsVerticalPixelsPerSecond: 4 };
  const [, described] = await put('/personal/api/settings', moving);
  assert.deepEqual([described.kenBurnsZoomPercent, described.kenBurnsHorizontalPixelsPerSecond, described.kenBurnsVerticalPixelsPerSecond], [20, 12, 4]);
  const [, deck] = await getJson('/personal/api/deck');
  assert.deepEqual([deck.kenBurnsZoomPercent, deck.kenBurnsHorizontalPixelsPerSecond, deck.kenBurnsVerticalPixelsPerSecond], [20, 12, 4]);
  await put('/personal/api/settings', { kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
});

test('Timing is changed as a whole: one place to edit it, at its foot, and all of it is taken or none', async () => {
  const page = (await get('/personal/settings'))[2];
  const timing = page.slice(page.indexOf('<h2>Timing</h2>'), page.indexOf('<h2>Order</h2>'));
  assert.equal(timing.match(/id="[a-z-]*-buttons"/g).length, 1);
  assert.match(timing, /id="ken-burns-vertical"[\s\S]*id="timing-buttons"/);
  // One of what is sent cannot be: nothing of it is kept.
  const before = (await getJson('/personal/api/settings'))[1];
  assert.equal((await put('/personal/api/settings', { secondsPerPicture: 45, kenBurnsZoomPercent: 20, kenBurnsHorizontalPixelsPerSecond: -3 }))[0], 400);
  const after = (await getJson('/personal/api/settings'))[1];
  assert.deepEqual([after.secondsPerPicture, after.kenBurnsZoomPercent], [before.secondsPerPicture, before.kenBurnsZoomPercent]);
});

test('under Timing, after "Ken Burns", is a switch that turns the effect on and off: it is stored as it is flipped, as Shuffle is, and the numbers are left as they are', async () => {
  const page = (await get('/personal/settings'))[2];
  const timing = page.slice(page.indexOf('<h2>Timing</h2>'), page.indexOf('<h2>Order</h2>'));
  // The name, the switch after it, and where it says that it was saved; under them the line of the numbers.
  assert.match(timing, /<label class="check label">Ken Burns <input id="ken-burns" class="switch" type="checkbox" role="switch"><\/label>\s*<span id="ken-burns-said" class="hint saved-mark" role="status"><\/span>\s*<\/div>\s*<div class="row one-line">/);
  const script = (await get('/settings.js'))[2];
  // The two switches of the page are stored in one way.
  assert.match(script, /storedAsFlipped\(\$\('shuffle'\), \$\('shuffle-said'\), 'shuffle'\);/);
  assert.match(script, /storedAsFlipped\(\$\('ken-burns'\), \$\('ken-burns-said'\), 'kenBurns'\);/);
  assert.match(script, /\$\('ken-burns'\)\.checked = kenBurns;/);
  // It is not among the fields that Edit opens, and Save does not send it: what is being written there stays as it is.
  assert.doesNotMatch(script, /editThenSave\(\[[^\]]*'ken-burns'[,\]]/);
  assert.doesNotMatch(/const timingWritten = \(\) => \(\{[\s\S]*?\}\);/.exec(script)[0], /kenBurns:/);

  // Switched off, the deck says so, with the numbers it had.
  const numbers = { kenBurnsZoomPercent: 4, kenBurnsHorizontalPixelsPerSecond: 6, kenBurnsVerticalPixelsPerSecond: 6 };
  await put('/personal/api/settings', numbers);
  const [status, off] = await put('/personal/api/settings', { kenBurns: false });
  assert.deepEqual([status, off.kenBurns], [200, false]);
  const { pictures, secondsPerPicture, shuffle, ...moving } = (await getJson('/personal/api/deck'))[1];
  assert.deepEqual(moving, { kenBurns: false, ...numbers });
  assert.equal((await put('/personal/api/settings', { kenBurns: 'off' }))[0], 400);
  await put('/personal/api/settings', { kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  // The page of the deck moves its pictures only while the effect is on.
  const deckScript = (await get('/deck.js'))[2];
  assert.match(deckScript, /on: deck\.kenBurns,/);
  // The picture that shows is not left as it was until the next one comes: when what is set
  // of the effect is another now (switched on or off, another zoom or speed), it is set moving anew, or still.
  assert.match(deckScript, /const movingOf = \(\{ kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond \}\) => JSON\.stringify\(\[kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond\]\);/);
  assert.match(deckScript, /if \(moved !== null && moved !== movingOf\(deck\)\) move\(layers\[front\]\);/);
});

test('under Timing the Ken Burns effect is on one line: a field for the zoom, for horizontal and for vertical, each with what it is beside it on two lines; then what it does, then Edit', async () => {
  const page = (await get('/personal/settings'))[2];
  const timing = page.slice(page.indexOf('<h2>Timing</h2>'), page.indexOf('<h2>Order</h2>'));
  const line = /<div class="row one-line">([\s\S]*?)<\/div>/.exec(timing)[1];
  // The field comes first, and after it its name over what it is a number of.
  const fields = [...line.matchAll(/<label class="beside"><input id="([a-z-]+)"[^>]*> <span class="wrapped">([^<]+)<br>([^<]+)<\/span><\/label>/g)].map(([, id, name, unit]) => [id, name, unit]);
  assert.deepEqual(fields, [['ken-burns-zoom', 'zoom', '%'], ['ken-burns-horizontal', 'horizontal', 'px/s'], ['ken-burns-vertical', 'vertical', 'px/s']]);
  assert.match(timing, /Ken Burns <input id="ken-burns"[\s\S]*?<\/div>\s*<div class="row one-line">[\s\S]*<div class="hints">[\s\S]*<div id="timing-buttons">/);
  const style = (await get('/style.css'))[2];
  assert.match(style, /\.row\.one-line \{[^}]*flex-wrap: nowrap/);
  assert.match(style, /\.wrapped \{/);
});

// ---- The controls of the pictures: on the page of a deck, and under its Settings ----

test('POST /:deck/api/controls presses a control of the deck: pause holds its pictures and play lets them go on, next and previous are steps for its screens to take', async () => {
  await post('/api/decks', { name: 'screens' });
  assert.deepEqual(await getJson('/screens/api/controls'), [200, { paused: false, steps: 0, presses: 0 }]);
  assert.deepEqual(await post('/screens/api/controls', { control: 'pause' }), [200, { paused: true, steps: 0, presses: 1 }]);
  assert.deepEqual(await post('/screens/api/controls', { control: 'next' }), [200, { paused: true, steps: 1, presses: 2 }]);
  assert.deepEqual(await post('/screens/api/controls', { control: 'previous' }), [200, { paused: true, steps: 0, presses: 3 }]);
  assert.deepEqual(await post('/screens/api/controls', { control: 'previous' }), [200, { paused: true, steps: -1, presses: 4 }]);
  assert.deepEqual(await post('/screens/api/controls', { control: 'play' }), [200, { paused: false, steps: -1, presses: 5 }]);
  assert.deepEqual(await getJson('/screens/api/controls'), [200, { paused: false, steps: -1, presses: 5 }]);
  // The controls of one deck are not those of another.
  assert.deepEqual((await getJson('/personal/api/controls'))[1], { paused: false, steps: 0, presses: 0 });
});

test('a page of a deck is told what its controls say with the count of the changes, which it asks for anyway: a press is no change of the deck', async () => {
  const [, before] = await getJson('/screens/api/changes');
  assert.deepEqual([typeof before.changes, before.paused, before.steps, before.presses], ['number', false, -1, 5]);
  await post('/screens/api/controls', { control: 'pause' });
  assert.deepEqual((await getJson('/screens/api/changes'))[1], { changes: before.changes, paused: true, steps: -1, presses: 6 });
  await post('/screens/api/controls', { control: 'play' });
});

test('what is no control answers 400, with the controls there are', async () => {
  for (const control of ['stop', '', 7, null, undefined]) {
    const [status, { error }] = await post('/screens/api/controls', { control });
    assert.deepEqual([status, /previous, next, pause or play/.test(error)], [400, true], String(control));
  }
  assert.equal((await post('/screens/api/controls', null))[0], 400);
  assert.equal((await post('/nowhere/api/controls', { control: 'next' }))[0], 404);
});

test('the three controls of the pictures are made in one place, for the page of a deck and for its Settings', async () => {
  const [status, type, controls] = await get('/controls.js');
  assert.deepEqual([status, type], [200, 'text/javascript; charset=utf-8']);
  assert.match(controls, /export function pictureControls\(\{ keys = false \} = \{\}\)/);
  for (const label of ['Previous picture', 'Pause', 'Next picture']) assert.ok(controls.includes(`'${label}'`), label);
  // The page of a deck has them from there, before its own two: the whole screen, and the way to Settings.
  const page = (await get('/personal/'))[2];
  const bar = page.slice(page.indexOf('<div id="controls"'), page.indexOf('</main>'));
  assert.deepEqual([...bar.matchAll(/<(button|a) [^>]*(?:id|href)="([a-z-]+)"/g)].map(([, , name]) => name), ['full-screen', 'settings']);
  const deck = (await get('/deck.js'))[2];
  assert.match(deck, /import \{ pictureControls \} from '\/controls\.js';/);
  assert.match(deck, /const controls = pictureControls\(\{ keys: true \}\);\n\$\('controls'\)\.prepend\(\.\.\.controls\.all\);/);
});

test('the page of a deck follows the controls of the deck: it holds its picture and lets it go as they say, and takes the steps it was not yet told of', async () => {
  const deck = (await get('/deck.js'))[2];
  // It asks every second: a press under Settings is on the screen within that.
  assert.match(deck, /const CHANGES_SECONDS = 1;/);
  assert.match(deck, /const said = await api\('GET', 'api\/changes'\);/);
  assert.match(deck, /follow\(said\);/);
  // What was said before something that it already knows is not gone back to.
  assert.match(deck, /if \(presses !== null && said\.presses < presses\) return;/);
  // The steps that were asked for before the page was opened are not its to take.
  assert.match(deck, /const ahead = steps === null \? 0 : said\.steps - steps;/);
  // Its own pause is the deck's: it is pressed at the server, and every screen of the deck follows.
  assert.match(deck, /api\('POST', 'api\/controls', \{ control: paused \? 'play' : 'pause' \}\)\.then\(follow\)/);
  // The one before and the next, pressed on the page itself, are this screen's alone.
  assert.match(deck, /controls\.previous\.onclick = \(\) => go\('previous'\);/);
  assert.match(deck, /controls\.next\.onclick = \(\) => go\('next'\);/);
});

test('under On screen, the title is on a row with the controls of the pictures, what is said of the section starts where the first picture does, and pause is over the middle of that picture', async () => {
  const page = (await get('/personal/settings'))[2];
  // The section says that its title is level with the first row of its fields.
  assert.match(page, /<section class="split level">\s*<div class="about">\s*<h2>On screen<\/h2>/);
  const style = (await get('/style.css'))[2];
  // The title is as high as that row, and as far from what is under it as the row is from the pictures: each measure is said once.
  assert.match(style, /\.split\.level \.about h2 \{[^}]*min-height: var\(--tools-high\);[^}]*margin-bottom: var\(--fields-gap\);/);
  assert.match(style, /\.fields \{[^}]*gap: var\(--fields-gap\);/);
  assert.match(style, /\.row-tools \.secondary \{[^}]*height: var\(--tools-high\);/);
  // It is the letters that start there, not the room over the first line: that room is taken off, down to the top of a capital.
  assert.match(style, /\.split\.level \.about h2 \+ p \{[^}]*text-box: trim-start cap alphabetic;/);
  // The three buttons are moved to the left by half of what they are wider than a small picture: the middle one is over its middle.
  assert.match(style, /\.picture-controls \{[^}]*gap: var\(--control-gap\);[^}]*margin-left: calc\(\(var\(--thumb-wide\) - 3 \* var\(--control-wide\) - 2 \* var\(--control-gap\)\) \/ 2\);/);
  assert.match(style, /\.picture-controls \.secondary \{[^}]*width: var\(--control-wide\);/);
  assert.match(style, /\.thumb \{[^}]*width: var\(--thumb-wide\);/);
});

test('under On screen, the Settings page has the controls of the pictures, over the pictures that were shown last: they are pressed for the screens that show the deck', async () => {
  const page = (await get('/personal/settings'))[2];
  const section = page.slice(page.indexOf('<h2>On screen</h2>'), page.indexOf('<h2>Excluded pictures</h2>'));
  assert.match(section, /<div id="shown-controls" class="picture-controls"><\/div>\s*<span id="shown-paused" class="hint saved-mark" role="status" hidden>[^<]+<\/span>\s*<\/div>\s*<ul id="shown" class="pictures"><\/ul>/);
  const script = (await get('/settings.js'))[2];
  assert.match(script, /import \{ pictureControls \} from '\/controls\.js';/);
  assert.match(script, /\$\('shown-controls'\)\.append\(\.\.\.controls\.all\);/);
  assert.match(script, /api\('POST', 'api\/controls', \{ control \}\)/);
  // Whether the pictures are held is asked for with what the screens show, again and again: a screen may have been told so on the screen itself.
  assert.match(script, /api\('GET', 'api\/controls'\)/);
  for (const control of ['previous', 'next']) assert.match(script, new RegExp(`controls\\.${control}\\.onclick = \\(\\) => press\\('${control}'\\);`), control);
  assert.match(script, /press\(held\(\) \? 'play' : 'pause'\)/);
  const style = (await get('/style.css'))[2];
  assert.match(style, /\.deck-controls svg, \.picture-controls svg \{/);
});
