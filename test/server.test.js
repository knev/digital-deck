import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createServer } from '../src/server.js';
import { openDecks } from '../src/decks.js';
import { openConverters } from '../src/converters.js';
import { FAKES, folderOfTools } from './fake-tools.js';
import { frame, jpeg, turned } from './fake-pictures.js';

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
  // (The app of these tests was started at a time that is given, to be told by.)
  server = createServer({ decks, version: '1.2.3', started: 1767225600000 });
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

test('where the page of a deck has nothing to show, it says why, and after a hyphen, the way to Settings', async () => {
  assert.match((await get('/personal/'))[2], /<span id="message-text"><\/span> - <a href="settings">Open Settings<\/a>/);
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
  for (const address of ['/decks.js', '/deck.js', '/controls.js', '/settings.js', '/duration.js', '/view.js', '/ui.js', '/style.css', '/favicon.svg']) assert.ok(seen.has(address), address);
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
  assert.deepEqual(await getJson('/personal/api/deck'), [200, { pictures: [], secondsPerPicture: 10, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 }]);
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
// Has a picture come on screen in a deck, as the playing of the deck says it when one does.
const onScreen = (name, file) => decks.get(name).shown.show(file);

test('the pictures that were on screen last are told, the latest first, each once', async () => {
  const [, deck] = await getJson('/personal/api/deck');
  assert.deepEqual(await getJson('/personal/api/showing'), [200, { pictures: [] }]);
  for (const file of [fileOfA, fileOfC, fileOfA]) onScreen('personal', file);
  assert.deepEqual(await getJson('/personal/api/showing'), [200, { pictures: [{ file: fileOfA, picture: A }, { file: fileOfC, picture: deck.pictures[2] }] }]);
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
  assert.deepEqual([status, Object.keys(answer), dirname(answer.movedTo)], [200, ['movedTo'], join(root, 'family', '.digital-deck-deleted')]);
  assert.match(basename(answer.movedTo), /^c - \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.\d{3}\.PNG$/);
  assert.deepEqual([existsSync(fileOfC), readFileSync(answer.movedTo, 'utf8')], [false, 'the picture family/c.PNG']);
  assert.equal((await getJson('/personal/api/deck'))[1].pictures.some((picture) => picture.includes('c.PNG')), false);
  assert.deepEqual((await getJson('/personal/api/showing'))[1].pictures.map((each) => each.file), [fileOfA]);
  // What is among the deleted is not to be had.
  assert.equal((await get(`/personal/api/picture?${new URLSearchParams({ folder: 1, path: `.digital-deck-deleted/${basename(answer.movedTo)}` })}`))[0], 404);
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
  assert.equal(script.match(/href: `view\?\$\{new URLSearchParams\(\{ file: picture\.file \}\)\}`, target: '_blank' \}/g).length, 1);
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
  assert.deepEqual(await getJson('/api/decks'), [200, { decks: [{ name: 'personal', hasPin: false, locked: false }] }]);
});

test('POST /api/decks adds a deck, which has pages and settings of its own at its address', async () => {
  assert.deepEqual(await post('/api/decks', { name: 'work' }), [200, { decks: [{ name: 'personal', hasPin: false, locked: false }, { name: 'work', hasPin: false, locked: false }] }]);
  for (const page of ['/work/', '/work/settings', '/work/view', '/work/manifest.webmanifest']) assert.equal((await get(page))[0], 200, page);
  assert.deepEqual(await getJson('/work/api/deck'), [200, { pictures: [], secondsPerPicture: 10, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 }]);
  // What is set in one deck is not set in the other, and a picture is had at the address of its deck.
  await put('/work/api/settings', { pictureDirs: ['holiday'], secondsPerPicture: 20 });
  assert.deepEqual((await getJson('/work/api/deck'))[1], { pictures: ['/work/api/picture?folder=0&path=a.jpg'], secondsPerPicture: 20, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  assert.deepEqual(await get('/work/api/picture?folder=0&path=a.jpg'), [200, 'image/jpeg', 'the picture holiday/a.jpg']);
  assert.equal((await getJson('/personal/api/deck'))[1].secondsPerPicture, 5);
});

test('what the screens of one deck show is not what those of another show', async () => {
  onScreen('work', fileOfA);
  assert.deepEqual((await getJson('/work/api/showing'))[1].pictures, [{ file: fileOfA, picture: '/work/api/picture?folder=0&path=a.jpg' }]);
  assert.deepEqual((await getJson('/personal/api/showing'))[1].pictures.map((each) => each.picture), [A]);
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
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'work' }), [200, { decks: [{ name: 'personal', hasPin: false, locked: false }] }]);
  for (const address of ['/work/', '/work/settings', '/work/api/deck', '/work/api/settings', '/work/api/picture?folder=0&path=a.jpg']) {
    const [status, , text] = await get(address);
    assert.deepEqual([status, text], [404, '{"error":"There is no deck called \\"work\\""}'], address);
  }
  assert.equal(existsSync(fileOfA), true);
  const [status, { error }] = await send('DELETE', '/api/decks', { name: 'work' });
  assert.deepEqual([status, error], [400, 'There is no deck called "work"']);
});

test('what was at the top before there were decks is no longer there', async () => {
  for (const address of ['/settings', '/view', '/api/deck', '/api/settings', '/manifest.webmanifest']) assert.equal((await get(address))[0], 404, address);
});

// ---- A PIN in front of a deck ----

// What a deck with a PIN answers while it is locked.
// (With it, how many digits the PIN has: the page that asks for the PIN unlocks at the last of them.)
const LOCKED = [401, { error: 'The deck private asks for its PIN', locked: true, pinLength: 4 }];
const UNLOCKED = { hasPin: true, locked: false, left: null };

test('a deck without a PIN is open, and says that it has none: there is nothing to lock or to unlock', async () => {
  assert.equal((await getJson('/personal/api/settings'))[1].hasPin, false);
  assert.deepEqual(await getJson('/personal/api/lock'), [200, { hasPin: false, locked: false, left: null }]);
  assert.deepEqual(await post('/personal/api/unlock', { pin: '4711' }), [400, { error: 'The deck personal has no PIN' }]);
  assert.deepEqual(await post('/personal/api/lock', {}), [400, { error: 'The deck personal has no PIN' }]);
});

test('PUT /:deck/api/pin puts a PIN in front of a deck: the deck is open then, to everyone, until it is locked', async () => {
  await post('/api/decks', { name: 'private' });
  await put('/private/api/settings', { pictureDirs: ['vault'] });
  assert.deepEqual(await put('/private/api/pin', { pin: '47' }), [400, { error: 'A PIN is 4 to 12 digits' }]);
  assert.deepEqual(await put('/private/api/pin', { pin: '4711' }), [200, UNLOCKED]);
  assert.deepEqual((await getJson('/api/decks'))[1].decks, [{ name: 'personal', hasPin: false, locked: false }, { name: 'private', hasPin: true, locked: false }]);
  assert.equal((await getJson('/private/api/deck'))[0], 200);
});

test('POST /:deck/api/lock locks a deck with a PIN, for everyone, and takes no PIN: the deck answers nothing that is asked of it then', async () => {
  assert.deepEqual(await post('/private/api/lock', {}), [200, { hasPin: true, locked: true, left: null }]);
  for (const address of ['/private/api/deck', '/private/api/settings', '/private/api/showing', '/private/api/playing', '/private/api/map', '/private/api/controls', '/private/api/folders', '/private/api/picture?folder=0&path=v.jpg', `/private/api/picture-of?${new URLSearchParams({ file: join(root, 'vault', 'v.jpg') })}`]) {
    assert.deepEqual(await getJson(address), LOCKED, address);
  }
  assert.deepEqual(await put('/private/api/settings', { shuffle: false }), LOCKED);
  assert.deepEqual(await post('/private/api/excluded', { file: join(root, 'vault', 'v.jpg') }), LOCKED);
  assert.deepEqual(await post('/private/api/deleted', { file: join(root, 'vault', 'v.jpg') }), LOCKED);
  assert.deepEqual(await post('/private/api/rotated', { file: join(root, 'vault', 'v.jpg'), degrees: 270 }), LOCKED);
  assert.deepEqual(await post('/private/api/controls', { control: 'next' }), LOCKED);
  // Not even with the PIN is its PIN changed or taken away while it is locked: it is unlocked first.
  assert.deepEqual(await put('/private/api/pin', { pin: '0000', current: '4711' }), LOCKED);
  assert.deepEqual(await send('DELETE', '/private/api/pin', { current: '4711' }), LOCKED);
  // Nothing that is shown with what is asked opens it: there are no keys.
  assert.deepEqual(await getJson('/private/api/picture?folder=0&path=v.jpg&key=anything'), LOCKED);
  const answer = await fetch(`${base}/private/api/deck`, { headers: { 'x-deck-key': 'anything' } });
  assert.deepEqual([answer.status, await answer.json()], LOCKED);
  assert.equal(existsSync(join(root, 'vault', 'v.jpg')), true);
  // Its pages are to be had: they hold nothing of the deck, and ask for the PIN themselves. And how it stands is told to everyone.
  for (const page of ['/private/', '/private/settings', '/private/view']) assert.equal((await get(page))[0], 200, page);
  assert.deepEqual(await getJson('/private/api/lock'), [200, { hasPin: true, locked: true, left: null }]);
  assert.deepEqual((await getJson('/api/decks'))[1].decks[1], { name: 'private', hasPin: true, locked: true });
  // One that is locked already is locked.
  assert.deepEqual(await post('/private/api/lock', {}), [200, { hasPin: true, locked: true, left: null }]);
});

test('POST /:deck/api/unlock unlocks the deck with its PIN, for everyone who asks from then on; a wrong PIN is refused after a while, and leaves it locked', async () => {
  const started = Date.now();
  assert.deepEqual(await post('/private/api/unlock', { pin: '4712' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await post('/private/api/unlock', {}), [401, { error: 'That is not the PIN' }]);
  assert.ok(Date.now() - started >= 90);
  assert.deepEqual(await getJson('/private/api/deck'), LOCKED);
  assert.deepEqual(await post('/private/api/unlock', { pin: '4711' }), [200, UNLOCKED]);
  // Anyone who asks is answered now, and shows nothing with what is asked: the address of a picture is the picture's alone.
  const [status, deck] = await getJson('/private/api/deck');
  assert.deepEqual([status, deck.pictures], [200, ['/private/api/picture?folder=0&path=v.jpg']]);
  assert.deepEqual(await get(deck.pictures[0]), [200, 'image/jpeg', 'the picture vault/v.jpg']);
  const [, settings] = await getJson('/private/api/settings');
  assert.equal(settings.hasPin, true);
  assert.equal(JSON.stringify(settings).includes('4711'), false);
  onScreen('private', join(root, 'vault', 'v.jpg'));
  assert.deepEqual((await getJson('/private/api/showing'))[1].pictures, [{ file: join(root, 'vault', 'v.jpg'), picture: deck.pictures[0] }]);
});

test('a deck that is unlocked locks by itself when the time that is set for that is up', async () => {
  assert.equal((await getJson('/private/api/settings'))[1].lockAfterSeconds, null);
  for (const wrong of [0, 1.5, '60', 2592001]) {
    const [refused, { error }] = await put('/private/api/settings', { lockAfterSeconds: wrong });
    assert.deepEqual([refused, /The time after which the deck locks by itself has to be a whole number of seconds/.test(error)], [400, true], JSON.stringify(wrong));
  }
  assert.equal((await put('/private/api/settings', { lockAfterSeconds: 1 }))[1].lockAfterSeconds, 1);
  // (The time counts from when it was unlocked.)
  await post('/private/api/unlock', { pin: '4711' });
  const [, { hasPin, locked, left }] = await getJson('/private/api/lock');
  assert.deepEqual([hasPin, locked], [true, false]);
  assert.ok(left > 0 && left <= 1000, String(left));
  await new Promise((resolve) => { setTimeout(resolve, 1100); });
  assert.deepEqual(await getJson('/private/api/lock'), [200, { hasPin: true, locked: true, left: null }]);
  assert.deepEqual(await getJson('/private/api/deck'), LOCKED);
  // Unlocked again, and the time taken away: it stays unlocked.
  await post('/private/api/unlock', { pin: '4711' });
  assert.equal((await put('/private/api/settings', { lockAfterSeconds: null }))[1].lockAfterSeconds, null);
  assert.deepEqual(await getJson('/private/api/lock'), [200, UNLOCKED]);
});

test('a deck that is locked says how many digits its PIN has, and the page that asks for the PIN unlocks at the last of them: Enter need not be pressed', async () => {
  await post('/api/decks', { name: 'digits' });
  await put('/digits/api/pin', { pin: '123456' });
  await post('/digits/api/lock', {});
  assert.deepEqual(await getJson('/digits/api/deck'), [401, { error: 'The deck digits asks for its PIN', locked: true, pinLength: 6 }]);
  // (How the deck stands, which is told to everyone also while it is unlocked, does not say it.)
  assert.deepEqual(await getJson('/digits/api/lock'), [200, { hasPin: true, locked: true, left: null }]);
  await send('DELETE', '/api/decks', { name: 'digits', pin: '123456' });
  const script = (await get('/ui.js'))[2];
  // The page is told the length with what it asked being refused, and asks for a PIN of that many digits.
  assert.match(script, /await unlocked\(data\.pinLength\);/);
  assert.match(script, /function askPin\(digits\) \{/);
  // At the last digit it is given, as Enter gives it: once, not again while it is being given.
  assert.match(script, /pin\.oninput = \(\) => \{\s*if \(pin\.value\.length === digits && !unlock\.disabled\) form\.requestSubmit\(\);\s*\};/);
});

test('the pictures of a deck with a PIN are not given to another deck', async () => {
  const [status, { error }] = await put('/personal/api/settings', { pictureDirs: ['holiday/**', 'family', 'vault'] });
  assert.deepEqual([status, /vault has pictures that the deck private shows, which has a PIN/.test(error)], [400, true]);
});

test('another PIN is set only with the PIN the deck has, though the deck is open to everyone', async () => {
  assert.deepEqual(await put('/private/api/pin', { pin: '2026' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await put('/private/api/pin', { pin: '2026', current: '0000' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await put('/private/api/pin', { pin: '2026', current: '4711' }), [200, UNLOCKED]);
  await post('/private/api/lock', {});
  assert.equal((await post('/private/api/unlock', { pin: '4711' }))[0], 401);
  assert.deepEqual(await post('/private/api/unlock', { pin: '2026' }), [200, UNLOCKED]);
});

test('a deck with a PIN is taken away only with its PIN', async () => {
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'private' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'private', pin: '4711' }), [401, { error: 'That is not the PIN' }]);
  assert.equal((await getJson('/api/decks'))[1].decks.length, 2);
});

test('DELETE /:deck/api/pin takes the PIN away, with the PIN: the deck is open to everyone again', async () => {
  assert.deepEqual(await send('DELETE', '/private/api/pin', {}), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await send('DELETE', '/private/api/pin', { current: '4711' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await send('DELETE', '/private/api/pin', { current: '2026' }), [200, { hasPin: false, locked: false, left: null }]);
  assert.equal((await getJson('/private/api/deck'))[0], 200);
  assert.deepEqual((await getJson('/private/api/deck'))[1].pictures, ['/private/api/picture?folder=0&path=v.jpg']);
  assert.deepEqual((await getJson('/api/decks'))[1].decks, [{ name: 'personal', hasPin: false, locked: false }, { name: 'private', hasPin: false, locked: false }]);
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'private' }), [200, { decks: [{ name: 'personal', hasPin: false, locked: false }] }]);
});

test('the pages ask for the PIN where their deck is locked, and go on by themselves once it is unlocked: there, or on another device', async () => {
  const script = (await get('/ui.js'))[2];
  assert.match(script, /fetch\('api\/unlock', \{ method: 'POST'/);
  // A page shows nothing with what it asks, and keeps nothing of the PIN: the deck is unlocked for everyone, or it is not.
  // (The one thing a browser keeps for the pages is whether the menu is put away, which is of the browser.)
  assert.doesNotMatch(script, /x-deck-key|sessionStorage|holdKey|dropKey/);
  assert.equal(script.split('localStorage').length, 2);
  assert.deepEqual([...script.matchAll(/keeping\(\)\?\.\w+\((\w+)/g)].map(([, name]) => name), ['MENU_KEPT', 'MENU_KEPT']);
  for (const page of ['/settings.js', '/deck.js', '/view.js', '/decks.js']) assert.doesNotMatch((await get(page))[2], /holdKey|dropKey|sessionStorage|rel: 'opener'/, page);
  assert.doesNotMatch(script, /rel: 'opener'/);
  // While it asks for the PIN, the page asks how the deck stands, again and again: unlocked elsewhere, the question goes and the page goes on.
  assert.match(script, /const WATCH_SECONDS = 2;/);
  assert.match(script, /const \{ locked \} = await \(await fetch\('api\/lock'\)\)\.json\(\);\s*if \(locked === false\) done\(\);/);
  // Meanwhile the page says of itself that it is locked, and shows nothing of the deck: not the picture that was on screen, not what was listed.
  assert.match(script, /document\.body\.classList\.add\('locked'\);/);
  assert.match(script, /document\.body\.classList\.remove\('locked'\);/);
  assert.match((await get('/style.css'))[2], /body\.locked main \{ visibility: hidden; \}/);
});

test('under PIN on the Settings page: a deck with a PIN is locked there, for every device; its PIN is changed or taken away only with the PIN it has; and a time can be set after which it locks by itself', async () => {
  const page = (await get('/personal/settings'))[2];
  const pin = page.slice(page.indexOf('<h2>PIN</h2>'));
  // How the deck stands, said shortly, on one line with the button that locks the deck now behind it, at the right: that one only where the deck has a PIN.
  // (The fields are no wider for it than those of the other sections: it is what is said that is short.)
  assert.match(pin, /<div class="fields">\s*(<!--[\s\S]*?-->\s*)?<div class="row-tools apart">\s*<p id="pin-state" class="hint" role="status"><\/p>\s*<button type="button" id="lock-now" class="secondary" hidden>Lock now<\/button>\s*<\/div>/);
  assert.match((await get('/style.css'))[2], /\.row-tools\.apart \{ justify-content: space-between; \}/);
  // The PIN it has, which is asked for where it has one; then the new one.
  assert.match(pin, /<label id="pin-current-label" hidden>Current PIN <input id="pin-current" class="field pin-field" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="12"><\/label>\s*<label>New PIN <input id="pin" class="field pin-field"/);
  // The time after which it locks by itself: an amount and its unit, as the time per picture is written; Edit, then Cancel or Save.
  // What it is stands over the two, not around the amount: the unit is right behind the amount, however long the words over them are.
  assert.match(pin, /<label for="lock-after-amount">Locks by itself after<\/label>\s*<div class="row">\s*<input id="lock-after-amount" class="field amount" type="number" min="0" step="any" inputmode="decimal" disabled>\s*<select id="lock-after-unit" class="field unit" aria-label="Unit of the time" disabled><\/select>\s*<\/div>\s*<\/div>[\s\S]*<div id="lock-after-buttons"><\/div>/);
  assert.doesNotMatch(pin, /id="lock-row"/);
  assert.match((await get('/settings.js'))[2], /\$\('lock-now'\)\.hidden = !hasPin;/);
  const script = (await get('/settings.js'))[2];
  assert.match(script, /await api\('POST', 'api\/lock'\);/);
  assert.match(script, /showPin\(await api\('PUT', 'api\/pin', \{ pin: \$\('pin'\)\.value, current: \$\('pin-current'\)\.value \}\)\);/);
  assert.match(script, /showPin\(await api\('DELETE', 'api\/pin', \{ current: \$\('pin-current'\)\.value \}\)\);/);
  // Nothing written is no time; what is written is kept in seconds.
  assert.match(script, /const lockAfterWritten = \(\) => \(\$\('lock-after-amount'\)\.value\.trim\(\) === '' \? null : asSeconds\(Number\(\$\('lock-after-amount'\)\.value\), \$\('lock-after-unit'\)\.value\)\);/);
  assert.match(script, /\$\('lock-after-buttons'\)\.replaceWith\(editThenSave\(\[\$\('lock-after-amount'\), \$\('lock-after-unit'\)\], async \(\) => showLockAfter\(await change\(\{ lockAfterSeconds: lockAfterWritten\(\) \}\)\)\)\);/);
  // How the deck stands is asked for with what else changes by itself, and said with how long it is until it locks.
  assert.match(script, /showPin\(await api\('GET', 'api\/lock'\)\);/);
  assert.match(script, /: left === null \? 'Unlocked, until it is locked\.'\s*: `Unlocked\. Locks by itself in \$\{leftSaid\(left\)\}\.`;/);
  assert.match(script, /!hasPin \? 'No PIN: the deck is open to everyone who can reach it\.'/);
});

test('what could not be done is said where it was asked for: under the buttons of PIN for what is done there, and under Edit, Cancel and Save for a setting that could not be saved', async () => {
  const page = (await get('/personal/settings'))[2];
  const pin = page.slice(page.indexOf('<h2>PIN</h2>'));
  // Right under Change the PIN and Remove the PIN: the section is at the foot of the page, far from its top.
  assert.match(pin, /<button type="button" id="pin-remove" class="link" hidden>Remove the PIN<\/button>\s*<span id="pin-said" class="hint saved-mark" role="status"><\/span>\s*<\/div>\s*<p id="pin-error" class="error" role="alert" hidden><\/p>/);
  const script = (await get('/settings.js'))[2];
  assert.match(script, /async function act\(work, where = \$\('notice'\)\) \{/);
  // The PIN is set or changed, taken away, and the deck locked: each says there what went wrong.
  assert.equal(script.match(/\}, \$\('pin-error'\)\);/g).length, 3);
  // A setting that could not be saved says so under its own buttons, in every section, and not at the top of the page.
  const shell = (await get('/ui.js'))[2];
  const buttons = shell.slice(shell.indexOf('export function editThenSave'), shell.indexOf('// The address of a deck'));
  assert.match(buttons, /const wrong = el\('p', \{ className: 'error', hidden: true \}\);\s*wrong\.setAttribute\('role', 'alert'\);/);
  assert.match(buttons, /\} catch \(error\) \{\s*wrong\.textContent = error\.message;\s*wrong\.hidden = false;\s*\}/);
  assert.match(buttons, /return el\('div', \{ className: 'group' \}, \[el\('div', \{ className: 'row-tools start' \}, \[edit, cancel, store, said\]\), wrong\]\);/);
  assert.doesNotMatch(buttons, /showNotice|\$\('notice'\)/);
});

test('on the page of the decks, a deck with a PIN says whether it is locked, and one that is unlocked can be locked there', async () => {
  const script = (await get('/decks.js'))[2];
  assert.match(script, /deck\.hasPin && !deck\.locked \? \[el\('button', \{ type: 'button', className: 'secondary', textContent: 'Lock', onclick: \(\) => lock\(deck\) \}\)\] : \[\]/);
  assert.match(script, /await api\('POST', `\/\$\{name\}\/api\/lock`\);\s*show\(await api\('GET', '\/api\/decks'\)\);/);
  // Renaming and removing ask for the PIN of a deck that has one, locked or not.
  assert.match(script, /const rename = \(\{ name, hasPin \}\) =>/);
  assert.match(script, /const remove = \(\{ name, hasPin \}\) =>/);
});

// ---- Another name for a deck, and the way to a deck from the page of the decks ----

test('PUT /api/decks gives a deck another name: it is at the new address, and no longer at the old one', async () => {
  await post('/api/decks', { name: 'guests' });
  await put('/guests/api/settings', { pictureDirs: ['vault'], secondsPerPicture: 7 });
  assert.deepEqual(await put('/api/decks', { name: 'guests', newName: 'visitors' }), [200, { decks: [{ name: 'personal', hasPin: false, locked: false }, { name: 'visitors', hasPin: false, locked: false }] }]);
  assert.deepEqual((await getJson('/visitors/api/deck'))[1], { pictures: ['/visitors/api/picture?folder=0&path=v.jpg'], secondsPerPicture: 7, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  assert.deepEqual(await getJson('/guests/api/deck'), [404, { error: 'There is no deck called "guests"' }]);
  assert.equal((await get('/guests/'))[0], 404);
});

test('a name that the deck cannot have, or a deck that is not there, answers 400 with the reason', async () => {
  for (const [body, why] of [[{ name: 'visitors', newName: 'personal' }, /There is a deck called personal already/], [{ name: 'visitors', newName: 'Our Visitors' }, /name of a deck is part of its address/], [{ name: 'nobody', newName: 'somebody' }, /There is no deck called "nobody"/], [{}, /There is no deck called "undefined"/]]) {
    const [status, { error }] = await put('/api/decks', body);
    assert.deepEqual([status, why.test(error)], [400, true], JSON.stringify(body));
  }
});

test('a deck with a PIN is renamed only with its PIN, and is as open at its new name as it was', async () => {
  await put('/visitors/api/pin', { pin: '4711' });
  assert.deepEqual(await put('/api/decks', { name: 'visitors', newName: 'callers' }), [401, { error: 'That is not the PIN' }]);
  assert.deepEqual(await put('/api/decks', { name: 'visitors', newName: 'callers', pin: '4711' }), [200, { decks: [{ name: 'personal', hasPin: false, locked: false }, { name: 'callers', hasPin: true, locked: false }] }]);
  assert.equal((await getJson('/callers/api/deck'))[0], 200);
  assert.deepEqual(await send('DELETE', '/api/decks', { name: 'callers', pin: '4711' }), [200, { decks: [{ name: 'personal', hasPin: false, locked: false }] }]);
});

test('on the page of the decks the address of a deck opens the deck in a tab of its own, and a deck can be renamed there', async () => {
  const script = (await get('/decks.js'))[2];
  assert.match(script, /deckAddress\(deck\.name\)/);
  // (How the address of a deck is shown is said once, for every page that lists decks.)
  assert.match((await get('/ui.js'))[2], /className: 'path', href: `\/\$\{name\}\/`, target: '_blank', textContent:/);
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
  assert.deepEqual(await getJson('/settings'), [404, { error: 'There is no deck called "settings"' }]);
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

test('the menu is no wider than what is in it needs, and can be put away: a button at the start of the head of a page hides it and brings it back, and the browser keeps which', async () => {
  const [script, style] = [(await get('/ui.js'))[2], (await get('/style.css'))[2]];
  // Narrow: the names of the pages are short. (A long name of a deck goes over more lines.)
  assert.match(style, /\.sidebar \{ flex: 1 1 150px;/);
  assert.match(style, /\.nav-group \{[^}]*overflow-wrap: anywhere;/);
  // The button is made with the menu, for the three pages that have one, and put first in the head of the page.
  assert.match(script, /const toggle = el\('button', \{ type: 'button', className: 'menu-toggle', title: 'Menu' \}\);/);
  assert.match(script, /document\.querySelector\('\.page-head'\)\.prepend\(toggle\);/);
  // It says what it is of, and whether that shows, to who cannot see it.
  assert.match(script, /toggle\.setAttribute\('aria-controls', menu\.id\);/);
  assert.match(script, /toggle\.setAttribute\('aria-expanded', String\(!hidden\)\);/);
  // The page says of itself that the menu is put away, and its style takes it away: what is beside it then has the whole width.
  assert.match(script, /document\.body\.classList\.toggle\('menu-hidden', hidden\);/);
  assert.match(style, /body\.menu-hidden \.sidebar \{ display: none; \}/);
  // What the person chose is kept by the browser, for every page of Digital Deck and for the next time. What is kept
  // and cannot be that is an error: it is not made do with.
  assert.match(script, /const MENU_KEPT = 'digital-deck\.menu';/);
  assert.match(script, /keeping\(\)\?\.setItem\(MENU_KEPT, hidden \? 'hidden' : 'shown'\);/);
  assert.match(script, /const kept = keeping\(\)\?\.getItem\(MENU_KEPT\) \?\? null;/);
  // A browser that is set to keep nothing for a page says so with an error, when it is asked for what it keeps: the
  // menu is then as it is made, and the button still puts it away, on the page it is pressed on. Any other error is one.
  assert.match(script, /const keeping = \(\) => \{\s*try \{\s*return localStorage;\s*\} catch \(error\) \{\s*if \(error\.name !== 'SecurityError'\) throw error;\s*return null;\s*\}\s*\};/);
  assert.match(script, /if \(!\[null, 'shown', 'hidden'\]\.includes\(kept\)\) throw new Error\(/);
  // The title stays beside the button, and the version in the corner.
  assert.match(style, /\.page-head h1 \{ flex: 1 1 auto; min-width: 0; \}/);
  assert.match(style, /\.menu-toggle \{[^}]*align-self: center;/);
});

test('in the menu of a deck\'s pages the name of the deck is in small capitals', async () => {
  assert.match((await get('/ui.js'))[2], /className: group === deck \? 'nav-group deck-name' : 'nav-group'/);
  assert.match((await get('/style.css'))[2], /\.nav-group\.deck-name \{[^}]*font-variant-caps: small-caps/);
});

test('under Display, above Timing, are two checkboxes, one under the other, each with a box for its maximum behind it: Fill Screen and Crop; Edit opens them with the rest of Display, and nothing of it is stored before Save', async () => {
  const page = (await get('/personal/settings'))[2];
  assert.match(page, /<h2>Excluded pictures<\/h2>[\s\S]*<h2>Display<\/h2>[\s\S]*<h2>Timing<\/h2>/);
  const display = page.slice(page.indexOf('<h2>Display</h2>'), page.indexOf('<h2>Timing</h2>'));
  // On a line each: the checkbox with its name, and behind it the box of its maximum with what that is a number of. Neither is to be changed until Edit is pressed. Under the two, what they do.
  const line = (id, name) => `<div class="row one-line">\\s*<label class="check named"><input id="${id}" type="checkbox" disabled> ${name}<\\/label>\\s*<label class="beside"><input id="${id}-max" class="field short" type="number" min="0" max="100" step="any" inputmode="decimal" disabled> <span class="wrapped">max<br>%<\\/span><\\/label>\\s*<\\/div>`;
  assert.match(display, new RegExp(`${line('fill-screen', 'Fill Screen')}\\s*${line('crop', 'Crop')}\\s*<\\/div>\\s*<div class="hints">`));
  // They are checkboxes, not switches (the one switch of the section is Show Border); and it is called Fill Screen.
  assert.deepEqual(display.match(/<input id="[a-z-]+" class="switch"/g), ['<input id="show-border" class="switch"', '<input id="side-by-side" class="switch"']);
  assert.doesNotMatch(display, /Fill the screen/);
  const script = (await get('/settings.js'))[2];
  // They are not stored as they are ticked: there is nowhere for them to say so, and nothing that does it.
  assert.doesNotMatch(display, /id="(fill-screen|crop)-said"/);
  assert.doesNotMatch(script, /storedAsFlipped\(\$\('(fill-screen|crop)'\)/);
  assert.match(script, /\$\('fill-screen'\)\.checked = fillScreen;/);
  assert.match(script, /\$\('crop'\)\.checked = crop;/);
  // A maximum is shown as it is set, and as nothing where there is none; written, it is a number, and nothing written is none.
  assert.match(script, /\$\('fill-screen-max'\)\.value = fillScreenMaxPercent \?\? '';/);
  assert.match(script, /\$\('crop-max'\)\.value = cropMaxPercent \?\? '';/);
  assert.match(script, /const percentWritten = \(field\) => \(field\.value\.trim\(\) === '' \? null : Number\(field\.value\)\);/);
  const sent = /const displayWritten = \(\) => \(\{[\s\S]*?\}\);/.exec(script)[0];
  assert.match(sent, /fillScreenMaxPercent: percentWritten\(\$\('fill-screen-max'\)\),/);
  assert.match(sent, /cropMaxPercent: percentWritten\(\$\('crop-max'\)\),/);
  // The checkboxes are sent with them, as they are ticked.
  assert.match(sent, /fillScreen: \$\('fill-screen'\)\.checked,/);
  assert.match(sent, /crop: \$\('crop'\)\.checked,/);
  // What Edit opens can be a box to tick: Cancel puts back the tick it had, as it puts back what a field held.
  const shell = (await get('/ui.js'))[2];
  assert.match(shell, /const held = \(field\) => \(field\.type === 'checkbox' \? field\.checked : field\.value\);/);
  assert.match(shell, /before = fields\.map\(held\);/);
  assert.match(shell, /fields\.forEach\(\(field, index\) => putBack\(field, before\[index\]\)\);/);

  // Until they are ticked, a picture is shown whole; and there is no maximum until one is written.
  const of = ({ fillScreen, fillScreenMaxPercent, crop, cropMaxPercent }) => [fillScreen, fillScreenMaxPercent, crop, cropMaxPercent];
  assert.deepEqual(of((await getJson('/personal/api/settings'))[1]), [false, null, false, null]);
  const [status, set] = await put('/personal/api/settings', { fillScreen: true, fillScreenMaxPercent: 10, crop: true, cropMaxPercent: 30 });
  assert.deepEqual([status, of(set)], [200, [true, 10, true, 30]]);
  assert.deepEqual(of((await getJson('/personal/api/deck'))[1]), [true, 10, true, 30]);
  assert.equal((await put('/personal/api/settings', { fillScreen: 'yes' }))[0], 400);
  assert.equal((await put('/personal/api/settings', { crop: 'no' }))[0], 400);
  const [refused, { error }] = await put('/personal/api/settings', { fillScreenMaxPercent: 101 });
  assert.deepEqual([refused, /The maximum of Fill Screen has to be a number of percent from 0 to 100/.test(error)], [400, true]);
  assert.match((await put('/personal/api/settings', { cropMaxPercent: '30' }))[1].error, /The maximum of Crop has to be a number of percent from 0 to 100/);
  assert.deepEqual(of((await put('/personal/api/settings', { fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null }))[1]), [false, null, false, null]);
});

test('a file that is copied from a list of pictures is the file as it is: the two parts it is drawn in, side by side, are copied without a new line between them', async () => {
  const script = (await get('/settings.js'))[2];
  // (A file is drawn in two parts, so that its middle can give way: a browser copies two such parts with a new line between them.)
  assert.match(script, /el\('span', \{ className: 'start', textContent: file\.slice\(0, name\) \}\),\s*el\('span', \{ className: 'end', textContent: file\.slice\(name\) \}\),/);
  const copying = /document\.addEventListener\('copy', \(event\) => \{[\s\S]*?\n\}\);/.exec(script)[0];
  // What is selected is within one file: then it is put on the clipboard in one piece, in place of what the browser would put there.
  assert.match(copying, /\.closest\('\.path\.one-line'\)/);
  assert.match(copying, /event\.clipboardData\.setData\('text\/plain', selection\.toString\(\)\.replace\(\/\\n\/g, ''\)\);/);
  assert.match(copying, /event\.preventDefault\(\);/);
});

test('under Display, over the two checkboxes, is the Target Resolution: two numbers with an x between them, so many pixels wide and high, which Edit opens', async () => {
  const page = (await get('/personal/settings'))[2];
  const display = page.slice(page.indexOf('<h2>Display</h2>'), page.indexOf('<h2>Timing</h2>'));
  // What it is, then on one line: the width, an x, the height, and what they are numbers of; and behind them the switch that shows the border, with where it says that it was saved.
  assert.match(display, /<span class="label">Target Resolution<\/span>\s*<div class="row close">\s*<input id="target-width" class="field pixels" type="number" min="1" max="16384" step="1" inputmode="numeric" aria-label="Target Resolution: width, in pixels" disabled>\s*<span>x<\/span>\s*<input id="target-height" class="field pixels" type="number" min="1" max="16384" step="1" inputmode="numeric" aria-label="Target Resolution: height, in pixels" disabled>\s*<span>px<\/span>\s*<label class="check"><input id="show-border" class="switch" type="checkbox" role="switch"> Show Border<\/label>\s*<span id="show-border-said" class="hint saved-mark" role="status"><\/span>\s*<label class="check"><input id="side-by-side" class="switch" type="checkbox" role="switch"> Side-by-side<\/label>\s*<span id="side-by-side-said" class="hint saved-mark" role="status"><\/span>\s*<\/div>\s*<p id="target-error" class="error" role="alert" hidden><\/p>\s*<\/div>\s*<div class="hints">[\s\S]*id="fill-screen"/);
  // (The line is as long as it is: where there is no room for all of it, the switches are under the numbers.)
  assert.match((await get('/style.css'))[2], /\.row\.close \{ align-items: center; gap: 8px; \}/);
  // Edit is at the foot of the section, as it is in the others: under the two checkboxes and what is said of them, and the only one there.
  assert.equal(display.match(/id="[a-z-]*-buttons"/g).length, 1);
  assert.match(display, /id="crop"[\s\S]*<div class="hints">[\s\S]*?<\/div>\s*<div id="display-buttons"><\/div>\s*<\/div>\s*<\/section>/);
  const script = (await get('/settings.js'))[2];
  // The two are edited and saved as one: both, or neither. Edit opens them with the two checkboxes and their maximums under them, and all of it is saved as one.
  assert.match(script, /\$\('display-buttons'\)\.replaceWith\(editThenSave\(\['target-width', 'target-height', 'fill-screen', 'fill-screen-max', 'crop', 'crop-max'\]\.map\(\$\), async \(\) => showDisplay\(await change\(displayWritten\(\)\)\), \{ cancelled: displayUnsaid \}\)\);/);
  const sent = /const displayWritten = \(\) => \(\{[\s\S]*?\}\);/.exec(script)[0];
  assert.match(sent, /targetResolution: targetWritten\(\),/);
  assert.match(script, /if \(width === '' && height === ''\) return null;/);
  // A deck has none until it is set.
  assert.equal((await getJson('/personal/api/settings'))[1].targetResolution, null);
  const upright = { width: 2160, height: 3840 };
  const [status, set] = await put('/personal/api/settings', { targetResolution: upright });
  assert.deepEqual([status, set.targetResolution], [200, upright]);
  assert.deepEqual((await getJson('/personal/api/deck'))[1].targetResolution, upright);
  for (const wrong of [{ width: 2160 }, { width: 0, height: 3840 }, { width: 2160.5, height: 3840 }, '2160x3840']) {
    const [refused, { error }] = await put('/personal/api/settings', { targetResolution: wrong });
    assert.deepEqual([refused, /The Target Resolution has to be a width and a height/.test(error)], [400, true], JSON.stringify(wrong));
  }
  assert.equal((await put('/personal/api/settings', { targetResolution: null }))[1].targetResolution, null);
  // The switch behind the two numbers is stored as it is flipped, as Shuffle is: it is not among what Edit opens, and Save does not send it.
  assert.match(script, /storedAsFlipped\(\$\('show-border'\), \$\('show-border-said'\), 'showBorder', \$\('target-error'\)\);/);
  assert.match(script, /\$\('show-border'\)\.checked = showBorder;/);
  assert.doesNotMatch(sent, /showBorder/);
  assert.doesNotMatch(script, /editThenSave\(\[[^\]]*'show-border'/);
  assert.equal((await getJson('/personal/api/settings'))[1].showBorder, false);
  const [flipped, shown] = await put('/personal/api/settings', { showBorder: true });
  assert.deepEqual([flipped, shown.showBorder], [200, true]);
  assert.equal((await getJson('/personal/api/deck'))[1].showBorder, true);
  assert.equal((await put('/personal/api/settings', { showBorder: 'yes' }))[0], 400);
  assert.equal((await put('/personal/api/settings', { showBorder: false }))[1].showBorder, false);
});

test('behind Show Border is the switch Side-by-side: stored as it is flipped, and to be flipped only where the deck has a target resolution; what it does is said under it, with what it comes to for photos of 4 by 3', async () => {
  const page = (await get('/personal/settings'))[2];
  const display = page.slice(page.indexOf('<h2>Display</h2>'), page.indexOf('<h2>Timing</h2>'));
  const script = (await get('/settings.js'))[2];
  assert.match(script, /storedAsFlipped\(\$\('side-by-side'\), \$\('side-by-side-said'\), 'sideBySide', \$\('target-error'\)\);/);
  assert.match(script, /\$\('side-by-side'\)\.checked = sideBySide;/);
  // Two pictures are put on the screen of the target resolution. The switch can be pressed without one all the same: it is
  // then not switched on, and what it takes is said right under it, where the person is, and not at the top of the page.
  assert.doesNotMatch(script, /\$\('side-by-side'\)\.disabled/);
  assert.match(script, /function storedAsFlipped\(flip, said, name, wrong = \$\('notice'\)\) \{/);
  assert.match(script, /\} catch \(error\) \{\s*flip\.checked = !asked;\s*wrong\.textContent = error\.message;\s*wrong\.hidden = false;\s*\}/);
  // (What the other switch of that line could not do is said there as well.)
  assert.match(script, /storedAsFlipped\(\$\('show-border'\), \$\('show-border-said'\), 'showBorder', \$\('target-error'\)\);/);
  const [refused, { error }] = await put('/personal/api/settings', { sideBySide: true });
  assert.deepEqual([refused, error], [400, 'Side-by-side takes a Target Resolution: set that first']);
  // What was said so is said no longer once Display is saved, which is how a target resolution is set: the section is shown as
  // it is then. Nor once Cancel is pressed there: the section is as it was, and the person has moved on.
  assert.match(script, /const displayUnsaid = \(\) => \{ \$\('target-error'\)\.hidden = true; \};/);
  const shown = /function showDisplay\(\{[^}]*\}\) \{[\s\S]*?\n\}/.exec(script)[0];
  assert.match(shown, /displayUnsaid\(\);/);
  assert.match(script, /async \(\) => showDisplay\(await change\(displayWritten\(\)\)\), \{ cancelled: displayUnsaid \}\)\);/);
  // (The buttons of a section tell who made them that Cancel was pressed.)
  const shell = (await get('/ui.js'))[2];
  assert.match(shell, /export function editThenSave\(fields, save, \{ cancelled = \(\) => \{\} \} = \{\}\) \{/);
  assert.match(shell, /wrong\.hidden = true;\s*set\(false\);\s*cancelled\(\);/);
  // Three pairs of photos on a screen of 2160 x 3840, each with how long the two are together, and what comes of it.
  const rows = [...display.matchAll(/<tr><td>([^<]*)<\/td><td>([^<]*)<\/td><td>([^<]*)<\/td><\/tr>/g)].map(([, ...cells]) => cells);
  assert.deepEqual(rows, [
    ['Two landscape 4:3', '3240 of 3840', 'fits, 15.6 % black left; stretched if Fill max ≥ 16'],
    ['Portrait 3:4 + landscape 4:3', '4500 of 3840', '14.7 % too long; paired only if Crop max ≥ 15'],
    ['Two portraits 3:4', '5760 of 3840', '33 % too long; no pair unless Crop max ≥ 34'],
  ]);
  // It is a setting of the deck, off until it is switched on.
  assert.equal((await getJson('/personal/api/settings'))[1].sideBySide, false);
  assert.equal((await put('/personal/api/settings', { targetResolution: { width: 2160, height: 3840 }, sideBySide: true }))[1].sideBySide, true);
  assert.equal((await put('/personal/api/settings', { sideBySide: 'yes' }))[0], 400);
  // The target resolution taken away, as Save does with its two numbers erased: the switch is off, as the page is told with what was saved.
  assert.deepEqual((({ targetResolution, sideBySide }) => [targetResolution, sideBySide])((await put('/personal/api/settings', { targetResolution: null }))[1]), [null, false]);
  // Under Order, both of two that are on screen are outlined, and fill as their time runs out.
  assert.match(script, /for \(const square of \$\('round-map'\)\.querySelectorAll\('\.square\.now'\)\)/);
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
  const { pictures, secondsPerPicture, shuffle, lockAfterSeconds, targetResolution, showBorder, sideBySide, fillScreen, fillScreenMaxPercent, crop, cropMaxPercent, ...moving } = (await getJson('/personal/api/deck'))[1];
  assert.deepEqual(moving, { kenBurns: false, ...numbers });
  assert.equal((await put('/personal/api/settings', { kenBurns: 'off' }))[0], 400);
  await put('/personal/api/settings', { kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  // The page of the deck moves its pictures only while the effect is on.
  const deckScript = (await get('/deck.js'))[2];
  assert.match(deckScript, /on: moving\.display\.kenBurns,/);
  // The picture that shows is not left as it was until the next one comes: when what is set
  // of the effect is another now (switched on or off, another zoom or speed), or the deck may fill
  // the screen or crop now, or may not any more, or within another maximum, or has another target
  // resolution, it is put on the stage anew, and set moving anew, or still.
  // (All that the deck says of how it is shown, but whether the border shows: that is of the page, not of the pictures.)
  assert.match(deckScript, /const movingOf = \(\{ pair, display: \{ showBorder, \.\.\.placing \} \}\) => JSON\.stringify\(\[pair, placing\]\);/);
  assert.match(deckScript, /if \(moved !== null && moved !== movingOf\(moving\) && showing === shownOf\(moving\)\) put\(frames\[front\]\);/);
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

// A deck of its own for what follows: three pictures in the order of their names, ten seconds each.
const SCREENS = ['x1.jpg', 'x2.jpg', 'x3.jpg'];
const screensPicture = (name) => `/screens/api/picture?folder=0&path=${name}`;

test('GET /:deck/api/playing is what a screen of the deck asks, again and again: the picture that is on screen now, as the address to have it at, and how it is shown', async () => {
  mkdirSync(join(root, 'screens'));
  for (const name of SCREENS) writeFileSync(join(root, 'screens', name), `the picture ${name}`);
  await post('/api/decks', { name: 'screens' });
  await put('/screens/api/settings', { pictureDirs: ['screens'], shuffle: false, kenBurnsZoomPercent: 4, kenBurnsHorizontalPixelsPerSecond: 6 });
  const [status, said] = await getJson('/screens/api/playing');
  const { moves, left, ...others } = said;
  assert.deepEqual([status, others], [200, {
    version: '1.2.3', started: 1767225600000, picture: screensPicture('x1.jpg'), pair: null, paused: false,
    display: {
      targetResolution: null, showBorder: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null,
      kenBurns: true, kenBurnsZoomPercent: 4, kenBurnsHorizontalPixelsPerSecond: 6, kenBurnsVerticalPixelsPerSecond: 0,
    },
  }]);
  // It has its ten seconds, of which hardly any has gone; asked again, it is the same picture, nothing having changed.
  assert.ok(left > 9000 && left <= 10000, String(left));
  const [, again] = await getJson('/screens/api/playing');
  assert.deepEqual([again.picture, again.moves], [said.picture, moves]);
});

test('what a deck tells its screens of its settings is one thing in what it says of its playing: how it is shown on a screen, as it is set', async () => {
  const [, said] = await getJson('/screens/api/playing');
  assert.deepEqual(Object.keys(said).sort(), ['display', 'left', 'moves', 'pair', 'paused', 'picture', 'started', 'version']);
  const [, set] = await getJson('/screens/api/settings');
  const told = ['targetResolution', 'showBorder', 'fillScreen', 'fillScreenMaxPercent', 'crop', 'cropMaxPercent', 'kenBurns', 'kenBurnsZoomPercent', 'kenBurnsHorizontalPixelsPerSecond', 'kenBurnsVerticalPixelsPerSecond'];
  assert.deepEqual(said.display, Object.fromEntries(told.map((name) => [name, set[name]])));
  // The server does not name them one by one on the way: the settings say which of them a screen is told
  // (deck-settings.js), and the playing of the deck is given what is set as it is.
  const server = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /display: displayOf\(found\.how\),/);
  assert.match(server, /const playableOf = \(\{ pictures, how \}\) => \(\{ pictures: pictures\.map\(\(picture\) => picture\.file\), how \}\);/);
  for (const name of told) assert.doesNotMatch(server, new RegExp(`\\b${name}\\b`), name);
});

test('a deck that may fill the screen or crop tells its screens, with the maximums; the page of the deck puts each picture on the stage as that says: whole, stretched to it, or cropped to it', async () => {
  const of = ({ fillScreen, fillScreenMaxPercent, crop, cropMaxPercent }) => [fillScreen, fillScreenMaxPercent, crop, cropMaxPercent];
  assert.deepEqual(of((await getJson('/screens/api/playing'))[1].display), [false, null, false, null]);
  await put('/screens/api/settings', { fillScreen: true, fillScreenMaxPercent: 10, crop: true, cropMaxPercent: 30 });
  assert.deepEqual(of((await getJson('/screens/api/playing'))[1].display), [true, 10, true, 30]);
  await put('/screens/api/settings', { fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null });
  // Which of the three it is depends on the picture, and is worked out in one place (fit.js): the page says it of the
  // picture itself, for its style to go by, before it sets the picture moving; and a picture that fills the stage is moved behind it.
  const script = (await get('/deck.js'))[2];
  assert.match(script, /import \{ fitOf \} from '\/fit\.js';/);
  assert.equal((await get('/fit.js'))[0], 200);
  // (Of two that are side by side it is the server that says how they are put: it is the one that found the second.)
  assert.match(script, /picture\.dataset\.fit = pair === null \? fitOf\(moving\.display, space, \{ width: picture\.naturalWidth, height: picture\.naturalHeight \}\) : pair\.fit;/);
  assert.match(script, /fill: picture\.dataset\.fit !== 'whole',/);
  assert.doesNotMatch(script, /classList\.toggle\('(fill|crop)'/);
  // Where the stage is the window, and the window is another size, the picture that shows is put on it anew.
  assert.match(script, /addEventListener\('resize', \(\) => \{ if \(moving !== null && moving\.display\.targetResolution === null && showing === shownOf\(moving\)\) put\(frames\[front\]\); \}\);/);
  const style = (await get('/style.css'))[2];
  assert.match(style, /\.picture\[data-fit='stretched'\] \{ object-fit: fill; \}/);
  assert.match(style, /\.picture\[data-fit='cropped'\] \{ object-fit: cover; \}/);
  assert.doesNotMatch(style, /body\.deck\.fill/);
});

test('a deck with a target resolution tells its screens, which put the pictures in a space of that many pixels, shown as large as fits the window', async () => {
  assert.equal((await getJson('/screens/api/playing'))[1].display.targetResolution, null);
  await put('/screens/api/settings', { targetResolution: { width: 2160, height: 3840 } });
  assert.deepEqual((await getJson('/screens/api/playing'))[1].display.targetResolution, { width: 2160, height: 3840 });
  await put('/screens/api/settings', { targetResolution: null });
  // What the page shows is in that space, the stage: two frames, one over the other, of which one shows; in each, two places with a picture each, for one picture or for two side by side.
  const frame = '<div class="frame">\\s*<div class="place"><img class="picture" alt=""><\\/div>\\s*<div class="place"><img class="picture" alt=""><\\/div>\\s*<\\/div>';
  assert.match((await get('/screens/'))[2], new RegExp(`<div id="stage" class="stage">\\s*(<!--[\\s\\S]*?-->\\s*)?${frame}\\s*${frame}\\s*<\\/div>`));
  const style = (await get('/style.css'))[2];
  assert.match(style, /\.stage \{ position: fixed; inset: 0; overflow: hidden; background: #000; \}/);
  // With a target resolution it is in the middle of the window, as large as the page makes it there.
  assert.match(style, /\.stage\.target \{ inset: auto; top: 50%; left: 50%; \}/);
  assert.match(style, /\.frame \{ position: absolute; inset: 0; opacity: 0; transition: opacity 1s; \}/);
  assert.match(style, /\.frame\.showing \{ opacity: 1; \}/);
  assert.match(style, /\.place \{ position: absolute; overflow: hidden; \}/);
  assert.match(style, /\.picture \{ position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: contain;/);
  // How large the stage is, and how much larger or smaller it is shown, is worked out in one place, for the page to go by:
  // when the server says the resolution, and when the window is another size. A picture is moved by the pixels of the stage.
  const script = (await get('/deck.js'))[2];
  assert.match(script, /import \{ placesOf, stageOf \} from '\/stage\.js';/);
  assert.equal((await get('/stage.js'))[0], 200);
  assert.match(script, /const stageNow = \(\) => stageOf\(moving === null \? null : moving\.display\.targetResolution, \{ width: innerWidth, height: innerHeight \}\);/);
  assert.match(script, /stage\.style\.transform = target \? `translate\(-50%, -50%\) scale\(\$\{scale\}\)` : '';/);
  // A picture is moved in its place: the whole of the stage, or its share of it.
  assert.match(script, /const room = \{ width: space\.width \* at\.width, height: space\.height \* at\.height \};/);
  assert.match(script, /window: room,/);
  assert.match(script, /addEventListener\('resize', setStage\);/);
  // A deck that shows the border tells its screens: what is outside the stage is then grey, in stripes, where it is dark otherwise;
  // the stage itself is dark where a picture does not reach, as the screen of that resolution is.
  assert.equal((await getJson('/screens/api/playing'))[1].display.showBorder, false);
  await put('/screens/api/settings', { showBorder: true });
  assert.equal((await getJson('/screens/api/playing'))[1].display.showBorder, true);
  await put('/screens/api/settings', { showBorder: false });
  // (The page is of the app that answers it, see http.js: what it asks for is said.)
  assert.match(script, /document\.body\.classList\.toggle\('border', said\.display\.showBorder\);/);
  assert.match(style, /body\.deck\.border \{ background: repeating-linear-gradient\(/);
});

test('POST /:deck/api/controls presses a control of the deck, for all its screens: the answer is what they show from then on', async () => {
  const [, before] = await getJson('/screens/api/playing');
  const [status, next] = await post('/screens/api/controls', { control: 'next' });
  assert.deepEqual([status, next.picture, next.paused, next.version], [200, screensPicture('x2.jpg'), false, '1.2.3']);
  assert.ok(next.moves > before.moves);
  // What is said later has the higher count: an answer that comes late is told from one that came after it.
  const [, paused] = await post('/screens/api/controls', { control: 'pause' });
  assert.deepEqual([paused.picture, paused.paused, paused.left], [screensPicture('x2.jpg'), true, null]);
  assert.ok(paused.moves > next.moves);
  assert.equal((await post('/screens/api/controls', { control: 'next' }))[1].picture, screensPicture('x3.jpg'));
  assert.equal((await post('/screens/api/controls', { control: 'previous' }))[1].picture, screensPicture('x2.jpg'));
  // A screen that asks is told the same.
  assert.deepEqual([(await getJson('/screens/api/playing'))[1].picture, (await getJson('/screens/api/playing'))[1].paused], [screensPicture('x2.jpg'), true]);
  // The Settings page asks whether the pictures are held, which does not move them on.
  assert.deepEqual(await getJson('/screens/api/controls'), [200, { paused: true }]);
  assert.equal((await post('/screens/api/controls', { control: 'play' }))[1].paused, false);
  assert.deepEqual(await getJson('/screens/api/controls'), [200, { paused: false }]);
  // What came on screen is what the Settings page lists as shown last; and the controls of one deck are not those of another.
  assert.deepEqual((await getJson('/screens/api/showing'))[1].pictures.map((each) => each.picture), [screensPicture('x2.jpg'), screensPicture('x3.jpg'), screensPicture('x1.jpg')]);
  assert.deepEqual(await getJson('/personal/api/controls'), [200, { paused: false }]);
});

test('a picture that is on screen and is excluded gives way at once, to the one that came after it; and what was changed under Settings is so at the next asking', async () => {
  assert.equal((await getJson('/screens/api/playing'))[1].picture, screensPicture('x2.jpg'));
  await post('/screens/api/excluded', { file: join(root, 'screens', 'x2.jpg') });
  // (The folder now has x1 and x3: x3 is the second of them.)
  const [, said] = await getJson('/screens/api/playing');
  assert.equal(said.picture, '/screens/api/picture?folder=0&path=x3.jpg');
  await put('/screens/api/settings', { kenBurns: false, secondsPerPicture: 3600 });
  const [, then] = await getJson('/screens/api/playing');
  assert.deepEqual([then.display.kenBurns, then.picture], [false, said.picture]);
  assert.ok(then.left > 3590 * 1000, String(then.left));
  await send('DELETE', '/screens/api/excluded', { file: join(root, 'screens', 'x2.jpg') });
});

test('a deck that has nothing to show says so to a screen that asks: without pictures there is none, and a folder with a problem is told as the reason', async () => {
  await post('/api/decks', { name: 'bare' });
  const [status, said] = await getJson('/bare/api/playing');
  assert.deepEqual([status, said.picture, said.left], [200, null, null]);
  // (What there is to play is looked up again when the deck was changed: here, by hand in the file, it was not, so a folder is set and taken away as a person would.)
  mkdirSync(join(root, 'short-lived'));
  await put('/bare/api/settings', { pictureDirs: ['short-lived'] });
  rmSync(join(root, 'short-lived'), { recursive: true });
  await put('/bare/api/settings', { secondsPerPicture: 11 });
  const [gone, { error }] = await getJson('/bare/api/playing');
  assert.deepEqual([gone, /short-lived does not exist.*Settings/.test(error)], [400, true], error);
  // Neither can a control be pressed for it; the Settings page is still told whether its pictures are held.
  assert.equal((await post('/bare/api/controls', { control: 'next' }))[0], 400);
  assert.deepEqual(await getJson('/bare/api/controls'), [200, { paused: false }]);
  await send('DELETE', '/api/decks', { name: 'bare' });
});

test('GET /:deck/api/map is the deck as the Settings page draws it: every picture in its order, with how often it came up, whether it was shown in the round that is on, and whether it is on screen now', async () => {
  const [status, { pictures, time }] = await getJson('/screens/api/map');
  assert.equal(status, 200);
  assert.deepEqual(pictures.map((each) => each.file), SCREENS.map((name) => join(root, 'screens', name)));
  // x3 is on screen; in their own order, the pictures up to it are those shown in the round.
  assert.deepEqual(pictures.map((each) => each.now), [false, false, true]);
  assert.deepEqual(pictures.map((each) => each.shown), [true, true, true]);
  // x1 and x3 came up. So did x2, which was excluded since and taken in again: a picture that leaves the deck is counted anew.
  for (const each of pictures) assert.ok(Number.isInteger(each.times), JSON.stringify(each));
  assert.deepEqual(pictures.map((each) => each.times >= 1), [true, false, true]);
  // With them, the time of the picture that is on screen: how much of it is left, of how much, in milliseconds.
  assert.equal(time.of, 3600 * 1000);
  assert.ok(time.left > 3590 * 1000 && time.left <= time.of, String(time.left));
  // No time runs while the pictures are held; let go, the picture has its time again.
  await post('/screens/api/controls', { control: 'pause' });
  assert.equal((await getJson('/screens/api/map'))[1].time, null);
  await post('/screens/api/controls', { control: 'play' });
  assert.equal((await getJson('/screens/api/map'))[1].time.of, 3600 * 1000);
  // Looking at the map moves nothing on, and a deck that nobody has shown yet has its pictures, none of them shown, and no time that runs.
  assert.equal((await getJson('/screens/api/playing'))[1].picture, screensPicture('x3.jpg'));
  await post('/api/decks', { name: 'unseen' });
  await put('/unseen/api/settings', { pictureDirs: ['screens'] });
  const [, unseen] = await getJson('/unseen/api/map');
  assert.deepEqual(unseen.pictures.map(({ times, shown, now }) => [times, shown, now]), SCREENS.map(() => [0, false, false]));
  assert.equal(unseen.time, null);
  await send('DELETE', '/api/decks', { name: 'unseen' });
});

test('the pictures that were on screen last are the six latest that are still pictures of the deck: one that was deleted or excluded does not count, and no other goes for it', async () => {
  mkdirSync(join(root, 'seen'));
  for (let number = 1; number <= 8; number += 1) writeFileSync(join(root, 'seen', `s${number}.jpg`), `the picture s${number}`);
  await post('/api/decks', { name: 'seen' });
  await put('/seen/api/settings', { pictureDirs: ['seen'], shuffle: false, secondsPerPicture: 3600 });
  const file = (number) => join(root, 'seen', `s${number}.jpg`);
  // The pictures that are listed, each by its number.
  const listed = async () => (await getJson('/seen/api/showing'))[1].pictures.map((each) => Number(/s(\d)\.jpg$/.exec(each.file)[1]));
  // Seven come on screen, one after the other: the six latest are listed.
  await getJson('/seen/api/playing');
  for (let times = 0; times < 6; times += 1) await post('/seen/api/controls', { control: 'next' });
  assert.deepEqual(await listed(), [7, 6, 5, 4, 3, 2]);
  // One of them is deleted: it is not listed, and the one that was on screen before the six is, in its place.
  await post('/seen/api/deleted', { file: file(5) });
  assert.deepEqual(await listed(), [7, 6, 4, 3, 2, 1]);
  // One is excluded: there is none from before to list in its place.
  await post('/seen/api/excluded', { file: file(6) });
  assert.deepEqual(await listed(), [7, 4, 3, 2, 1]);
  // The next picture comes on screen: it is listed over the five, and none of them goes for it.
  assert.equal((await post('/seen/api/controls', { control: 'next' }))[1].picture, '/seen/api/picture?folder=0&path=s8.jpg');
  assert.deepEqual(await listed(), [8, 7, 4, 3, 2, 1]);
  // Included again, the picture is listed where it was, and the one shown longest ago goes for it.
  await send('DELETE', '/seen/api/excluded', { file: file(6) });
  assert.deepEqual(await listed(), [8, 7, 6, 4, 3, 2]);
  // The Settings page asks for the map before the list: asking for the map has the deck take up what was changed (a picture
  // that left it, say), so the list has the picture that came on screen in its place, and not one from before for a moment.
  assert.match((await get('/settings.js'))[2], /async function showScreens\(\) \{\s*showPlaying\(await api\('GET', 'api\/controls'\)\);\s*showRound\(await api\('GET', 'api\/map'\)\);\s*await showShown\(\);\s*showPin\(await api\('GET', 'api\/lock'\)\);\s*\}/);
});

// A PNG, as far as its size is read from it: so many pixels wide and high.
const pngOf = (width, height) => {
  const four = (n) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), four(13), Buffer.from('IHDR'), four(width), four(height), Buffer.from([8, 2, 0, 0, 0, 0, 0, 0, 0])]);
};

test('a deck that is set to put two pictures side by side, and has a target resolution, says the two that are on screen and how they are put; the second has had its turn, and is listed and marked with the first', async () => {
  mkdirSync(join(root, 'sides'));
  // Four photos that lie (4 by 3), for a screen that stands upright.
  for (const name of ['p1', 'p2', 'p3', 'p4']) writeFileSync(join(root, 'sides', `${name}.png`), pngOf(1600, 1200));
  await post('/api/decks', { name: 'sides' });
  const upright = { width: 2160, height: 3840 };
  const [, set] = await put('/sides/api/settings', { pictureDirs: ['sides'], shuffle: false, secondsPerPicture: 3600, targetResolution: upright, sideBySide: true });
  assert.equal(set.sideBySide, true);
  const at = (name) => `/sides/api/picture?folder=0&path=${name}.png`;
  // The sizes of the pictures are read while the deck plays: the first picture comes before they are known, by itself.
  const [, first] = await getJson('/sides/api/playing');
  assert.deepEqual([first.picture, first.pair], [at('p1'), null]);
  await decks.sizes.settled();
  // From then on a picture that leaves the screen dark has the next beside it, under it here: each 1620 of the 3840 high, whole.
  const [, second] = await post('/sides/api/controls', { control: 'next' });
  assert.deepEqual([second.picture, second.pair], [at('p2'), { picture: at('p3'), along: 'down', fit: 'whole', shares: [0.421875, 0.421875] }]);
  assert.deepEqual((await getJson('/sides/api/playing'))[1].pair, second.pair);
  // Both are on screen: in the map, and in the list of what was on screen, the first of the two first.
  assert.deepEqual((await getJson('/sides/api/map'))[1].pictures.map(({ times, shown, now }) => [times, shown, now]), [[1, true, false], [1, true, true], [1, true, true], [0, false, false]]);
  assert.deepEqual((await getJson('/sides/api/showing'))[1].pictures.map((each) => each.picture), [at('p2'), at('p3'), at('p1')]);
  // How they are put follows what the deck may do: stretched to the screen, where what is left dark (15.6 of a hundred) is within the maximum.
  await put('/sides/api/settings', { fillScreen: true, fillScreenMaxPercent: 16 });
  assert.deepEqual((await getJson('/sides/api/playing'))[1].pair, { picture: at('p3'), along: 'down', fit: 'stretched', shares: [0.5, 0.5] });
  // Switched off, the first of the two is on screen by itself; and so it is without a target resolution.
  await put('/sides/api/settings', { sideBySide: false });
  assert.deepEqual([(await getJson('/sides/api/playing'))[1].picture, (await getJson('/sides/api/playing'))[1].pair], [at('p2'), null]);
  // The target resolution taken away: Side-by-side is off with it, and is not switched on without one.
  await put('/sides/api/settings', { sideBySide: true });
  const [, erased] = await put('/sides/api/settings', { targetResolution: null });
  assert.deepEqual([erased.targetResolution, erased.sideBySide], [null, false]);
  assert.equal((await getJson('/sides/api/playing'))[1].pair, null);
  const [refused, { error }] = await put('/sides/api/settings', { sideBySide: true });
  assert.deepEqual([refused, /Side-by-side takes a Target Resolution: set that first/.test(error)], [400, true]);
  await send('DELETE', '/api/decks', { name: 'sides' });
  // The page of a deck shows what the server says is on screen: the picture, and the one beside it where there is one. The two are
  // loaded together, and come on screen together; what shows is known by both.
  const script = (await get('/deck.js'))[2];
  assert.match(script, /const shownOf = \(said\) => JSON\.stringify\(\[said\.picture, said\.pair === null \? null : said\.pair\.picture\]\);/);
  assert.match(script, /const addresses = said\.pair === null \? \[said\.picture\] : \[said\.picture, said\.pair\.picture\];/);
  assert.match(script, /const loaded = await Promise\.allSettled\(addresses\.map\(\(address, place\) => back\.pictures\[place\]\.decode\(\)\)\);/);
  // One of two that cannot be shown (it is not there any more, its file is broken) does not take the other with it: the
  // other is on screen by itself, put as one picture is. Where none can be shown, what shows stays as it is.
  assert.match(script, /back\.there = loaded\.flatMap\(\(\{ status \}, place\) => \(status === 'fulfilled' \? \[place\] : \[\]\)\);/);
  assert.match(script, /if \(back\.there\.length === 0\) throw new Error\(/);
  assert.match(script, /const pair = there\.length === 2 \? moving\.pair : null;/);
  assert.match(script, /if \(shownOf\(said\) !== wanted\) \{\s*wanted = shownOf\(said\);/);
  // Where each is put is the server's to say; the page makes the places of it (stage.js).
  assert.match(script, /const laid = placesOf\(pair\);/);
  // A picture is where its place says it is: in the middle of it, or, of two whole ones, nearer to the other, so that what is dark is in three parts of one size.
  assert.match(script, /picture\.style\.objectPosition = pair !== null && pair\.along === 'down' \? `50% \$\{at\.position \* 100\}%` : `\$\{at\.position \* 100\}% 50%`;/);
  assert.match(script, /for \(const side of \['left', 'top', 'width', 'height'\]\) place\.style\[side\] = `\$\{at\[side\] \* 100\}%`;/);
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

test('the page of a deck follows the deck as the server plays it: it asks every second what is on screen, and shows that', async () => {
  const deck = (await get('/deck.js'))[2];
  assert.match(deck, /const ASK_SECONDS = 1;/);
  assert.match(deck, /const said = await api\('GET', 'api\/playing'\);/);
  assert.match(deck, /follow\(said\);/);
  // It asks again right when the time of the picture is up, where that is sooner than a second.
  assert.match(deck, /Math\.min\(wait, Math\.max\(50, said\.left\)\)/);
  // What was said before something that it already knows is not gone back to.
  assert.match(deck, /if \(moves !== null && said\.moves < moves\) return;/);
  // Another version of the app, or the app started anew: the page loads itself anew. A page that is open is of the app it was
  // loaded from, and an app that was started anew may be another than that one, though its version is the same: the page
  // would go on as it was, and show what the new app says as the old one did.
  assert.match(deck, /if \(\(version !== null && said\.version !== version\) \|\| \(started !== null && said\.started !== started\)\) \{\s*location\.reload\(\);/);
  assert.match(deck, /version = said\.version;\s*started = said\.started;/);
  // Its controls are pressed at the server, for every screen of the deck: the answer is followed at once.
  assert.match(deck, /const press = \(control\) => api\('POST', 'api\/controls', \{ control \}\)\.then\(follow\)/);
  for (const control of ['previous', 'next']) assert.match(deck, new RegExp(`controls\\.${control}\\.onclick = \\(\\) => press\\('${control}'\\);`), control);
  assert.match(deck, /press\(paused \? 'play' : 'pause'\)/);
  // The order is not the page's any more, and nothing of it is kept in the browser.
  for (const gone of [/sequence/, /localStorage/, /api\/showing/, /api\/changes/, /api\/deck'/]) assert.doesNotMatch(deck, gone, String(gone));
  assert.equal((await get('/sequence.js'))[0], 404);
});

test('under Order, below the switch for shuffling, is the deck as a map: a square for each picture, all of one size, with how often the picture came up; green once it was shown in the round that is on, and marked while it is on screen', async () => {
  const page = (await get('/personal/settings'))[2];
  const order = page.slice(page.indexOf('<h2>Order</h2>'), page.indexOf('<h2>PIN</h2>'));
  assert.match(order, /id="shuffle"[\s\S]*<p id="round-said" class="hint small" role="status"><\/p>\s*<div id="round-map" class="round-map"><\/div>/);
  // The map is as wide as there is room.
  assert.match(order, /<div class="fields wide">/);
  const script = (await get('/settings.js'))[2];
  assert.match(script, /import \{ fillOf, roundSaid, squareSaid, timesWritten \} from '\/round\.js';/);
  assert.equal((await get('/round.js'))[0], 200);
  // It is asked for with what else there is to say of the screens, again and again.
  assert.match(script, /showRound\(await api\('GET', 'api\/map'\)\);/);
  // A picture that is excluded, taken in again or deleted on this page has its square go, or come, at once: not when the map is asked for next.
  for (const done of ['exclude', 'include', 'remove']) {
    const body = new RegExp(`const ${done} = \\(picture\\) => act\\(async \\(\\) => \\{[\\s\\S]*?\\n\\}\\);`).exec(script)[0];
    assert.match(body, /await showScreens\(\);/, done);
  }
  // A square is pressed to open its picture, as a small picture is; what it is, is said where the pointer rests on it.
  assert.match(script, /opens\(picture, \{ className: `square\$\{picture\.shown \? ' shown' : ''\}\$\{picture\.now \? ' now' : ''\}`, title: squareSaid\(picture\), textContent: timesWritten\(picture\.times\) \}\)/);
  const style = (await get('/style.css'))[2];
  // The squares are of one size whatever their number, and the map is as high as they make it: nothing is made smaller, and nothing is scrolled to.
  const [, wide, high] = /\.round-map \.square \{[^}]*width: (\d+)px;[^}]*height: (\d+)px;/.exec(style);
  assert.equal(wide, high);
  const map = /\.round-map \{[^}]*\}/.exec(style)[0];
  assert.match(map, /flex-wrap: wrap;/);
  assert.doesNotMatch(map, /max-height|overflow/);
  assert.match(style, /\.round-map \.square\.shown \{[^}]*background:/);
  assert.match(style, /\.round-map \.square\.now \{[^}]*outline:/);
  // The square of the picture that is on screen fills with the green of one that was shown, from its top, as the time of the
  // picture runs out: what fills it is drawn under the number, and the page sets it going from where the server says the time is.
  const [, shownGreen] = /\.round-map \.square\.shown \{[^}]*background: (#[0-9a-f]+);/.exec(style);
  const filling = /\.round-map \.square\.now::before \{[^}]*\}/.exec(style)[0];
  assert.match(filling, new RegExp(`background: ${shownGreen};`));
  assert.match(filling, /transform-origin: top;[^}]*transform: scaleY\(0\);/);
  assert.match(script, /fillOf\(time, \{ still: lessMotion\.matches \}\)/);
  assert.match(script, /\.animate\(\[\{ transform: `scaleY\(\$\{fill\.from\}\)` \}, \{ transform: `scaleY\(\$\{fill\.to\}\)` \}\], \{ duration: fill\.ms, easing: 'linear', fill: 'forwards', pseudoElement: '::before' \}\)/);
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
  // The answer to a press is how the deck is played then: whether its pictures are held is taken from it.
  assert.match(script, /showPlaying\(await api\('POST', 'api\/controls', \{ control \}\)\);/);
  const style = (await get('/style.css'))[2];
  assert.match(style, /\.deck-controls svg, \.picture-controls svg \{/);
});

test('POST /:deck/api/rotated rotates a picture: it has another address from then on, in every deck that shows it, so that no page shows it as it was', async () => {
  const file = join(root, 'turning', 't.jpg');
  mkdirSync(dirname(file));
  writeFileSync(file, jpeg(turned(1), frame(300, 200)));
  for (const name of ['turning', 'turning-too']) {
    decks.add(name);
    await put(`/${name}/api/settings`, { pictureDirs: [dirname(file)] });
  }
  const plain = '/turning/api/picture?folder=0&path=t.jpg';
  assert.equal((await getJson('/turning/api/playing'))[1].picture, plain);
  const [status, answer] = await post('/turning/api/rotated', { file, degrees: 90 });
  assert.deepEqual([status, answer.file, answer.picture.startsWith(`${plain}&rotated=`)], [200, file, true]);
  assert.deepEqual([readFileSync(answer.movedTo), readFileSync(file)], [jpeg(turned(1), frame(300, 200)), jpeg(turned(6), frame(300, 200))]);
  assert.equal((await get(answer.picture))[0], 200);
  assert.equal((await getJson('/turning/api/playing'))[1].picture, answer.picture);
  assert.equal((await getJson('/turning-too/api/playing'))[1].picture, answer.picture.replace('/turning/', '/turning-too/'));
  assert.equal((await getJson('/turning/api/showing'))[1].pictures[0].picture, answer.picture);
  assert.equal((await post('/turning/api/rotated', { file, degrees: 45 }))[0], 400);
  assert.equal((await post('/turning/api/rotated', { file: join(root, 'secret.jpg'), degrees: 270 }))[0], 400);
});

test('a picture that is called LOSSY once it was rotated is the picture it was to every deck: it stays on screen, with how often it came up, and is listed as shown last', async () => {
  const folder = join(root, 'losing');
  mkdirSync(folder);
  for (const name of ['a.heic', 'b.heic', 'c.heic']) writeFileSync(join(folder, name), `the picture ${name}`);
  for (const name of ['losing', 'losing-too']) {
    decks.add(name);
    await put(`/${name}/api/settings`, { pictureDirs: [folder], shuffle: false });
    await getJson(`/${name}/api/playing`);
    await post(`/${name}/api/controls`, { control: 'next' });
  }
  const [status, { file, picture }] = await post('/losing/api/rotated', { file: join(folder, 'b.heic'), degrees: 270 });
  assert.deepEqual([status, file], [200, join(folder, 'b-LOSSY.heic')]);
  assert.equal((await get(picture))[0], 200);
  for (const name of ['losing', 'losing-too']) {
    assert.equal((await getJson(`/${name}/api/playing`))[1].picture, picture.replace('/losing/', `/${name}/`), name);
    assert.deepEqual((await getJson(`/${name}/api/map`))[1].pictures.map((each) => [basename(each.file), each.times, each.now]), [['a.heic', 1, false], ['b-LOSSY.heic', 1, true], ['c.heic', 0, false]], name);
    assert.deepEqual((await getJson(`/${name}/api/showing`))[1].pictures.map((each) => basename(each.file)), ['b-LOSSY.heic', 'a.heic'], name);
    // The order goes on from it, and back to what was before it.
    assert.match((await post(`/${name}/api/controls`, { control: 'next' }))[1].picture, /c\.heic$/);
    assert.match((await post(`/${name}/api/controls`, { control: 'previous' }))[1].picture, /b-LOSSY\.heic/);
  }
});

test('the page of one picture has a button for each way to rotate it, in its head, and one to save it so, which is not there until there is something to save', async () => {
  const page = (await get('/personal/view'))[2];
  assert.match(page, /class="view-head">[\s\S]*id="file"[\s\S]*id="save"[^>]* hidden>Save<[\s\S]*id="rotate-left"[\s\S]*id="rotate-right"/);
});
