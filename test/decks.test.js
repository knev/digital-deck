import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { WrongPin, openDecks } from '../src/decks.js';
import { openConverters } from '../src/converters.js';
import { ValidationError } from '../src/validation.js';
import { folderOfTools } from './fake-tools.js';

// A computer with some pictures and a settings file that is not there yet (or holds `settings`).
function computer({ files = [], settings = null, root = null, path = null, keepEveryMs = undefined, now = undefined } = {}) {
  // (A computer that is given is one that was made before: Digital Deck, started anew.)
  if (root !== null) {
    const again = openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') });
    return { root, path, decks: openDecks({ path, baseDir: root, homeDir: root, env: {}, converters: again, refusalMs: 50, keepEveryMs, now }) };
  }
  root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-decks-')));
  mkdirSync(join(root, 'copies'));
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  path = join(root, 'settings.json');
  if (settings !== null) writeFileSync(path, JSON.stringify(settings));
  const converters = openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') });
  // (A wrong PIN is answered after a twentieth of a second here, not a whole one.)
  return { root, path, decks: openDecks({ path, baseDir: root, homeDir: root, env: {}, converters, refusalMs: 50, keepEveryMs, now }) };
}
const written = (path) => JSON.parse(readFileSync(path, 'utf8'));
const correctable = (what) => (error) => error instanceof ValidationError && what.test(error.message);
// What is wrong with the file itself: not something to correct on a page.
const ofTheFile = (what) => (error) => !(error instanceof ValidationError) && what.test(error.message);

test('there are no decks until one is added', () => {
  const { decks } = computer();
  assert.deepEqual(decks.names(), []);
  assert.equal(decks.get('personal'), null);
});

test('a deck that is added is there by its name, with settings as they are until they are set', async () => {
  const { decks, path } = computer();
  decks.add('personal');
  assert.deepEqual(decks.names(), ['personal']);
  assert.deepEqual(written(path), { decks: { personal: {} } });
  const { name, settings } = decks.get('personal');
  assert.equal(name, 'personal');
  assert.deepEqual(await settings.deck(), { pictures: [], secondsPerPicture: 10, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
});

test('each deck has settings of its own, kept under its name', async () => {
  const { decks, root, path } = computer({ files: ['holiday/a.jpg', 'office/b.jpg'] });
  decks.add('personal');
  decks.add('work');
  await decks.get('personal').settings.set({ pictureDirs: ['holiday'], secondsPerPicture: 30 });
  await decks.get('work').settings.set({ pictureDirs: ['office'], shuffle: false });
  assert.deepEqual(written(path), { decks: {
    personal: { pictureDirs: ['holiday'], secondsPerPicture: 30 },
    work: { pictureDirs: ['office'], shuffle: false },
  } });
  assert.deepEqual(await decks.get('personal').settings.deck(), { pictures: [{ folder: 0, path: 'a.jpg' }], secondsPerPicture: 30, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  assert.deepEqual(await decks.get('work').settings.deck(), { pictures: [{ folder: 0, path: 'b.jpg' }], secondsPerPicture: 10, shuffle: false, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
});

test('what is excluded is kept in the picture folder, not with a deck: it is excluded in every deck that shows the folder, and included again in all of them', async () => {
  const { decks, root, path } = computer({ files: ['holiday/a.jpg', 'office/b.jpg'] });
  decks.add('personal');
  decks.add('work');
  await decks.get('personal').settings.set({ pictureDirs: ['holiday'] });
  await decks.get('work').settings.set({ pictureDirs: ['office', 'holiday'] });
  await decks.get('personal').settings.exclude(join(root, 'holiday', 'a.jpg'));
  assert.deepEqual((await decks.get('personal').settings.deck()).pictures, []);
  assert.deepEqual((await decks.get('work').settings.deck()).pictures, [{ folder: 0, path: 'b.jpg' }]);
  assert.deepEqual(await decks.get('work').settings.excluded(), [{ file: join(root, 'holiday', 'a.jpg'), folder: 1, path: 'a.jpg', lists: [join(root, 'holiday', '.digital-deck-excluded')] }]);
  assert.deepEqual(written(path), { decks: { personal: { pictureDirs: ['holiday'] }, work: { pictureDirs: ['office', 'holiday'] } } });
  await decks.get('work').settings.include(join(root, 'holiday', 'a.jpg'));
  assert.deepEqual((await decks.get('personal').settings.deck()).pictures, [{ folder: 0, path: 'a.jpg' }]);
});

// Has a screen ask what the deck shows: what there is to play is looked up and given to
// the playing of the deck, as the server does it.
async function ask(deck) {
  const { pictures, how } = await deck.listing.current();
  deck.playing.take({ pictures: pictures.map((picture) => picture.file), how });
  deck.playing.tick();
  return deck.playing.state().picture;
}
// Where what a deck has shown is kept: beside the settings file, by the name of the deck.
const keptAt = (path, name) => path.replace(/\.json$/, `.playing.${name}.json`);

test('each deck is played by itself: what is on screen in one, and what is pressed for it, is nothing to another', async () => {
  const { decks, root } = await twoDecks();
  await decks.get('personal').settings.set({ shuffle: false });
  assert.equal(await ask(decks.get('personal')), join(root, 'holiday', 'a.jpg'));
  decks.get('personal').playing.press('pause');
  assert.equal(decks.get('personal').playing.press('next').picture, join(root, 'holiday', 'day 2', 'b.jpg'));
  assert.deepEqual([decks.get('work').playing.state().picture, decks.get('work').playing.state().paused], [null, false]);
  assert.equal(await ask(decks.get('work')), join(root, 'office', 'c.jpg'));
  // What comes on screen in a deck is what its Settings page lists as shown last.
  assert.deepEqual(decks.get('personal').shown.recent(), [join(root, 'holiday', 'day 2', 'b.jpg'), join(root, 'holiday', 'a.jpg')]);
  assert.deepEqual(decks.get('work').shown.recent(), [join(root, 'office', 'c.jpg')]);
});

test('what a deck has shown is kept in a file beside the settings file, by the name of the deck, when Digital Deck stops; started anew, the deck goes on with it', async () => {
  const { decks, root, path } = await twoDecks();
  await decks.get('personal').settings.set({ shuffle: false });
  await ask(decks.get('personal'));
  decks.get('personal').playing.press('next');
  assert.equal(existsSync(keptAt(path, 'personal')), false);
  decks.close();
  const [a, b] = [join(root, 'holiday', 'a.jpg'), join(root, 'holiday', 'day 2', 'b.jpg')];
  assert.deepEqual(written(keptAt(path, 'personal')), { times: { [a]: 1, [b]: 1 }, round: [a, b], pairs: [] });
  // (A deck that nobody looked at has nothing kept of it that was not kept before.)
  assert.equal(existsSync(keptAt(path, 'work')), false);

  const again = computer({ root, path }).decks;
  again.check();
  assert.deepEqual(again.get('personal').playing.keep(), { times: { [a]: 1, [b]: 1 }, round: [a, b], pairs: [] });
  // The picture that was on screen is on screen again, and the pictures go on from there.
  assert.equal(await ask(again.get('personal')), b);
  assert.equal(again.get('personal').playing.press('next').picture, a);
});

test('what a deck has shown is written whole: where it cannot be written, the file is as it was, and is what the deck goes on with', async (t) => {
  const { decks, root, path } = await twoDecks();
  await decks.get('personal').settings.set({ shuffle: false });
  await ask(decks.get('personal'));
  decks.close();
  const a = join(root, 'holiday', 'a.jpg');
  assert.deepEqual(written(keptAt(path, 'personal')), { times: { [a]: 1 }, round: [a], pairs: [] });
  // Nothing is left beside it: it was written beside the file, and put in its place in one go.
  assert.deepEqual(readdirSync(root).filter((name) => name.includes('playing')), ['settings.playing.personal.json']);
  // (The place beside the file is taken by a folder: what the deck has shown since cannot be written. That is said, and passed over.)
  mkdirSync(`${keptAt(path, 'personal')}.writing`);
  const said = t.mock.method(console, 'error', () => {});
  decks.get('personal').playing.press('next');
  decks.close();
  assert.match(said.mock.calls[0].arguments[0], /What the deck personal has shown could not be kept/);
  assert.deepEqual(written(keptAt(path, 'personal')), { times: { [a]: 1 }, round: [a], pairs: [] });
});

test('while Digital Deck runs, what a deck has shown is written down a while after it changed, not at every picture', async () => {
  const { decks, path } = await twoDecks({ keepEveryMs: 40 });
  await ask(decks.get('personal'));
  assert.equal(existsSync(keptAt(path, 'personal')), false);
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  assert.equal(Object.keys(written(keptAt(path, 'personal')).times).length, 1);
});

test('a file of what a deck has shown that cannot be one is an error that names it: it is not made do with', async () => {
  const { root, path } = await twoDecks();
  for (const held of ['not json', '[]', '{ "times": {} }', '{ "times": { "/a.jpg": "often" }, "round": [] }', '{ "times": { "/a.jpg": -1 }, "round": [] }', '{ "times": {}, "round": [7] }', '{ "times": {}, "round": ["/a.jpg", "/b.jpg"], "pairs": "none" }', '{ "times": {}, "round": ["/a.jpg", "/b.jpg"], "pairs": [["/a.jpg"]] }', '{ "times": {}, "round": ["/a.jpg", "/b.jpg", "/c.jpg"], "pairs": [["/a.jpg", "/c.jpg"]] }', '{ "times": {}, "round": ["/a.jpg", "/b.jpg"], "pairs": [["/b.jpg", "/a.jpg"]] }', '{ "times": {}, "round": ["/a.jpg", "/b.jpg", "/c.jpg"], "pairs": [["/a.jpg", "/b.jpg"], ["/b.jpg", "/c.jpg"]] }', '{ "times": {}, "round": ["/a.jpg"], "pairs": [["/a.jpg", "/z.jpg"]] }', '{ "times": [], "round": [] }']) {
    writeFileSync(keptAt(path, 'personal'), held);
    const naming = ofTheFile(new RegExp(`${keptAt(path, 'personal').replaceAll('.', '\\.')}.*deck personal`));
    assert.throws(() => computer({ root, path }).decks.check(), naming, held);
    assert.equal(readFileSync(keptAt(path, 'personal'), 'utf8'), held);
  }
});

test('a deck that is renamed takes what it has shown with it, and of a deck that is taken away nothing is kept', async () => {
  const { decks, root, path } = await twoDecks();
  await decks.get('personal').settings.set({ shuffle: false });
  await ask(decks.get('personal'));
  await decks.rename('personal', 'home');
  assert.deepEqual([existsSync(keptAt(path, 'personal')), Object.keys(written(keptAt(path, 'home')).times)], [false, [join(root, 'holiday', 'a.jpg')]]);
  // It goes on at its new name, with the picture that was on screen.
  assert.equal(await ask(decks.get('home')), join(root, 'holiday', 'a.jpg'));
  assert.equal(decks.get('home').playing.press('next').picture, join(root, 'holiday', 'day 2', 'b.jpg'));
  decks.close();
  await decks.remove('home');
  assert.equal(existsSync(keptAt(path, 'home')), false);
  // (It is not written again by a deck that is gone.)
  decks.close();
  assert.equal(existsSync(keptAt(path, 'home')), false);
});

test('where the folders of a server are mapped under a folder, every deck has its picture folders by the paths of the server', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-decks-mapped-')));
  for (const file of ['mapped-dirs/TorrentSync/Fotos/a.jpg', 'mapped-dirs/srv/office/b.jpg']) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  mkdirSync(join(root, 'copies'));
  const decks = openDecks({ path: join(root, 'settings.json'), baseDir: '/app', homeDir: '/home/node', env: {}, converters: openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') }), mappedPrefix: join(root, 'mapped-dirs'), browseFrom: '/' });
  decks.add('personal');
  decks.add('work');
  await decks.get('personal').settings.set({ pictureDirs: ['/TorrentSync/Fotos'] });
  await decks.get('work').settings.set({ pictureDirs: ['/srv/office'] });
  assert.deepEqual((await decks.get('personal').settings.playable()).pictures, [{ file: '/TorrentSync/Fotos/a.jpg', folder: 0, path: 'a.jpg' }]);
  assert.deepEqual((await decks.get('work').settings.playable()).pictures, [{ file: '/srv/office/b.jpg', folder: 0, path: 'b.jpg' }]);
  assert.deepEqual((await decks.get('work').settings.foldersIn('')).folders.map((folder) => folder.directory), ['/srv', '/TorrentSync']);
  // What a deck has shown is kept by those paths too.
  assert.equal(await ask(decks.get('personal')), '/TorrentSync/Fotos/a.jpg');
  decks.close();
  assert.deepEqual(written(join(root, 'settings.playing.personal.json')), { times: { '/TorrentSync/Fotos/a.jpg': 1 }, round: ['/TorrentSync/Fotos/a.jpg'], pairs: [] });
});

test('each deck counts by itself what is set of it', async () => {
  const { decks } = computer({ files: ['holiday/a.jpg'] });
  decks.add('personal');
  decks.add('work');
  const [personal, work] = [decks.get('personal').changes.count(), decks.get('work').changes.count()];
  await decks.get('personal').settings.set({ pictureDirs: ['holiday'] });
  assert.equal(decks.get('personal').changes.count(), personal + 1);
  assert.equal(decks.get('work').changes.count(), work);
});

test('a picture that is excluded, included again or deleted is so in every deck that shows it: each deck counts it as a change', async () => {
  const { root, decks } = computer({ files: ['holiday/a.jpg'] });
  decks.add('personal');
  decks.add('work');
  await decks.get('personal').settings.set({ pictureDirs: ['holiday'] });
  await decks.get('work').settings.set({ pictureDirs: ['holiday'] });
  const counts = () => [decks.get('personal').changes.count(), decks.get('work').changes.count()];
  const [personal, work] = counts();
  await decks.get('personal').settings.exclude(join(root, 'holiday', 'a.jpg'));
  assert.deepEqual(counts(), [personal + 1, work + 1]);
  await decks.get('work').settings.include(join(root, 'holiday', 'a.jpg'));
  assert.deepEqual(counts(), [personal + 2, work + 2]);
  await decks.get('work').settings.discard(join(root, 'holiday', 'a.jpg'));
  assert.deepEqual(counts(), [personal + 3, work + 3]);
  // What was refused is no change, for none of them.
  await assert.rejects(decks.get('work').settings.include(join(root, 'holiday', 'a.jpg')));
  assert.deepEqual(counts(), [personal + 3, work + 3]);
});

test('every deck looks into the folders from the same place: the home folder, or the one that is named', async () => {
  const { root, path } = computer({ files: ['home/Pictures/a.jpg', 'pictures/2024/b.jpg'] });
  const converters = openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') });
  const fromHome = openDecks({ path, baseDir: root, homeDir: join(root, 'home'), env: {}, converters });
  fromHome.add('personal');
  assert.deepEqual((await fromHome.get('personal').settings.foldersIn('')).folders.map((each) => each.name), ['Pictures']);
  const named = openDecks({ path, baseDir: root, homeDir: join(root, 'home'), env: {}, converters, browseFrom: join(root, 'pictures') });
  assert.deepEqual((await named.get('personal').settings.foldersIn('')).folders.map((each) => each.name), ['2024']);
});

test('each deck remembers by itself what its screens showed', () => {
  const { decks } = computer();
  decks.add('personal');
  decks.add('work');
  decks.get('personal').shown.show('/pictures/a.jpg');
  assert.deepEqual(decks.get('personal').shown.recent(), ['/pictures/a.jpg']);
  assert.deepEqual(decks.get('work').shown.recent(), []);
});

test('a name is part of an address: small letters, digits and dashes, starting with a letter or a digit', () => {
  const { decks } = computer();
  for (const name of ['', 'Personal', 'my deck', '-x', 'a/b', 'a.b', 'ä', 'x'.repeat(33), 7, null, undefined]) {
    assert.throws(() => decks.add(name), correctable(/name/), String(name));
  }
  for (const name of ['personal', 'work-2', '2026', 'x'.repeat(32)]) decks.add(name);
  assert.deepEqual(decks.names(), ['2026', 'personal', 'work-2', 'x'.repeat(32)].sort());
});

test('a name that is an address of the app itself is not a deck\'s', () => {
  const { decks } = computer();
  assert.throws(() => decks.add('api'), correctable(/api cannot be the name of a deck/));
});

test('a name is taken once', () => {
  const { decks } = computer();
  decks.add('personal');
  assert.throws(() => decks.add('personal'), correctable(/There is a deck called personal already/));
});

test('a deck that is removed is gone with its settings; the others stay, and so do the pictures', async () => {
  const { decks, root, path } = computer({ files: ['holiday/a.jpg'] });
  decks.add('personal');
  decks.add('work');
  await decks.get('personal').settings.set({ pictureDirs: ['holiday'] });
  decks.get('personal').shown.show(join(root, 'holiday', 'a.jpg'));
  await decks.remove('personal');
  assert.deepEqual([decks.names(), decks.get('personal')], [['work'], null]);
  assert.deepEqual(written(path), { decks: { work: {} } });
  assert.equal(readFileSync(join(root, 'holiday', 'a.jpg'), 'utf8'), 'holiday/a.jpg');
  await assert.rejects(decks.remove('personal'), correctable(/There is no deck called "personal"/));
  // One of the same name that is added later starts anew.
  decks.add('personal');
  assert.deepEqual(decks.get('personal').shown.recent(), []);
  assert.deepEqual((await decks.get('personal').settings.describe()).pictureDirs, []);
});

test('a deck that is taken out of the file by hand is gone, also while Digital Deck runs', () => {
  const { decks, path } = computer();
  decks.add('personal');
  decks.get('personal');
  writeFileSync(path, JSON.stringify({ decks: {} }));
  assert.equal(decks.get('personal'), null);
});

test('what else the file holds is left as it is when a deck changes', async () => {
  const { decks, path } = computer({ settings: { decks: { personal: {} }, somethingElse: [1, 2] } });
  decks.add('work');
  await decks.get('personal').settings.set({ shuffle: false });
  assert.deepEqual(written(path), { decks: { personal: { shuffle: false }, work: {} }, somethingElse: [1, 2] });
});

test('a settings file of the time before there were several decks is refused, and what to do is said', () => {
  const { decks } = computer({ settings: { pictureDirs: ['/pictures'], secondsPerPicture: 5 } });
  assert.throws(() => decks.names(), ofTheFile(/pictureDirs, secondsPerPicture.*"decks".*"personal"/s));
  assert.throws(() => decks.get('personal'), ofTheFile(/"decks"/));
  assert.throws(() => decks.add('personal'), ofTheFile(/"decks"/));
});

test('what the file holds under "decks" has to be decks, each by a name that can be one', () => {
  for (const decksWritten of [[], 'personal', { personal: 'the pictures' }, { personal: null }, { 'My Deck': {} }, { api: {} }]) {
    const { decks } = computer({ settings: { decks: decksWritten } });
    assert.throws(() => decks.names(), ofTheFile(/decks/), JSON.stringify(decksWritten));
  }
});

test('the settings of every deck are looked over at once: what cannot be a setting is said with the deck it is of', () => {
  const sound = computer({ settings: { decks: { personal: { secondsPerPicture: 5 }, work: {} } } });
  sound.decks.check();
  const { decks, path } = computer({ settings: { decks: { personal: {}, work: { secondsPerPicture: 'fast' } } } });
  assert.throws(() => decks.check(), (error) => error.message.includes(`The deck work in the settings file ${path} has a secondsPerPicture`));
});

// ---- A PIN in front of a deck ----

// A computer with two decks: personal shows holiday with the folders in it, work shows office.
async function twoDecks(settings = null) {
  // (What is given may be how often what the decks have shown is kept, or what tells the time, in the place of settings.)
  const keepEveryMs = settings?.keepEveryMs;
  const now = settings?.now;
  if (keepEveryMs !== undefined || now !== undefined) settings = null;
  const made = computer({ files: ['holiday/a.jpg', 'holiday/day 2/b.jpg', 'office/c.jpg', 'elsewhere/d.jpg'], settings, keepEveryMs, now });
  if (settings === null) {
    made.decks.add('personal');
    made.decks.add('work');
    await made.decks.get('personal').settings.set({ pictureDirs: ['holiday/**'] });
    await made.decks.get('work').settings.set({ pictureDirs: ['office'] });
  }
  return made;
}

test('a deck has no PIN until one is set: it is open to everyone, and there is nothing to lock or to unlock', async () => {
  const { decks } = await twoDecks();
  assert.deepEqual(decks.lockState('personal'), { hasPin: false, locked: false, left: null });
  assert.deepEqual([decks.hasPin('personal'), decks.locked('personal')], [false, false]);
  assert.throws(() => decks.lock('personal'), correctable(/personal has no PIN/));
  await assert.rejects(decks.unlock('personal', '4711'), correctable(/personal has no PIN/));
});

test('a PIN that is set is kept with its deck; the deck is open then, to everyone, until it is locked: locked, it is so for everyone', async () => {
  const { decks, path } = await twoDecks();
  await decks.setPin('personal', '4711');
  assert.equal(written(path).decks.personal.pin, '4711');
  assert.deepEqual(decks.lockState('personal'), { hasPin: true, locked: false, left: null });
  decks.lock('personal');
  assert.deepEqual(decks.lockState('personal'), { hasPin: true, locked: true, left: null });
  assert.equal(decks.locked('personal'), true);
  // The other deck is as open as it was.
  assert.deepEqual([decks.hasPin('work'), decks.locked('work')], [false, false]);
  // Nothing but the PIN is written for it: no window is given anything to show.
  assert.deepEqual(Object.keys(written(path)), ['decks']);
});

test('the right PIN unlocks the deck, for everyone; a wrong one is refused, after a while, and leaves it locked', async () => {
  const { decks } = await twoDecks();
  await decks.setPin('personal', '4711');
  decks.lock('personal');
  const started = Date.now();
  for (const pin of ['4712', '471', '', undefined, 4711]) await assert.rejects(decks.unlock('personal', pin), (error) => error instanceof WrongPin && /not the PIN/.test(error.message), String(pin));
  assert.ok(Date.now() - started >= 5 * 45, 'each wrong one waited its turn');
  assert.equal(decks.locked('personal'), true);
  await decks.unlock('personal', '4711');
  assert.equal(decks.locked('personal'), false);
  // One that is unlocked already is unlocked; one that is locked already is locked.
  await decks.unlock('personal', '4711');
  assert.equal(decks.locked('personal'), false);
  decks.lock('personal');
  decks.lock('personal');
  assert.equal(decks.locked('personal'), true);
});

test('a deck that is unlocked locks by itself when the time that is set for that is up, counted from when it was unlocked; with none set it stays unlocked', async () => {
  let clock = 1_000_000;
  const { decks } = await twoDecks({ now: () => clock });
  await decks.setPin('personal', '4711');
  const settings = decks.get('personal').settings;
  assert.equal((await settings.describe()).lockAfterSeconds, null);
  clock += 400 * 24 * 3600 * 1000;
  assert.equal(decks.locked('personal'), false);
  // Eight hours are set: the deck was unlocked long before that.
  await settings.set({ lockAfterSeconds: 8 * 3600 });
  assert.equal(decks.locked('personal'), true);
  await decks.unlock('personal', '4711');
  assert.deepEqual(decks.lockState('personal'), { hasPin: true, locked: false, left: 8 * 3600 * 1000 });
  clock += 8 * 3600 * 1000 - 1;
  assert.deepEqual(decks.lockState('personal'), { hasPin: true, locked: false, left: 1 });
  clock += 1;
  assert.deepEqual(decks.lockState('personal'), { hasPin: true, locked: true, left: null });
  // Unlocked again, it has its time again; and with the time taken away it stays unlocked.
  await decks.unlock('personal', '4711');
  assert.equal(decks.lockState('personal').left, 8 * 3600 * 1000);
  await settings.set({ lockAfterSeconds: null });
  clock += 10 ** 10;
  assert.deepEqual(decks.lockState('personal'), { hasPin: true, locked: false, left: null });
});

test('when Digital Deck is started anew, every deck with a PIN is locked', async () => {
  const first = await twoDecks();
  await first.decks.setPin('personal', '4711');
  assert.equal(first.decks.locked('personal'), false);
  const again = computer({ root: first.root, path: first.path });
  assert.deepEqual(again.decks.lockState('personal'), { hasPin: true, locked: true, left: null });
  assert.equal(again.decks.locked('work'), false);
});

test('how many digits the PIN of a deck has is told: for a page that asks for it to know the last of them', async () => {
  const { decks } = await twoDecks();
  assert.equal(decks.pinLength('personal'), null);
  await decks.setPin('personal', '4711');
  assert.equal(decks.pinLength('personal'), 4);
  await decks.setPin('personal', '123456789012', '4711');
  assert.equal(decks.pinLength('personal'), 12);
  assert.equal(decks.pinLength('work'), null);
});

test('another PIN is set only with the PIN the deck has; the deck stays as open as it was', async () => {
  const { decks, path } = await twoDecks();
  await decks.setPin('personal', '4711');
  for (const current of [undefined, '0000', '2026']) await assert.rejects(decks.setPin('personal', '2026', current), (error) => error instanceof WrongPin, String(current));
  assert.equal(written(path).decks.personal.pin, '4711');
  await decks.setPin('personal', '2026', '4711');
  assert.equal(written(path).decks.personal.pin, '2026');
  assert.equal(decks.locked('personal'), false);
  decks.lock('personal');
  await assert.rejects(decks.unlock('personal', '4711'), (error) => error instanceof WrongPin);
  await decks.unlock('personal', '2026');
  assert.equal(decks.locked('personal'), false);
});

test('a PIN is 4 to 12 digits', async () => {
  const { decks, path } = await twoDecks();
  for (const pin of ['471', 'abcd', '', 4711, null, undefined]) await assert.rejects(decks.setPin('personal', pin), correctable(/4 to 12 digits/), String(pin));
  assert.equal(written(path).decks.personal.pin, undefined);
});

test('a PIN is taken away only with the PIN; the deck is open to everyone then', async () => {
  const { decks, path } = await twoDecks();
  await decks.setPin('personal', '4711');
  for (const current of [undefined, '0000']) await assert.rejects(decks.removePin('personal', current), (error) => error instanceof WrongPin, String(current));
  assert.equal(written(path).decks.personal.pin, '4711');
  await decks.removePin('personal', '4711');
  assert.deepEqual([decks.lockState('personal'), Object.hasOwn(written(path).decks.personal, 'pin')], [{ hasPin: false, locked: false, left: null }, false]);
  await assert.rejects(decks.removePin('personal', '4711'), correctable(/personal has no PIN/));
});

test('the settings of a deck do not tell its PIN', async () => {
  const { decks } = await twoDecks();
  await decks.setPin('personal', '4711');
  assert.equal(JSON.stringify(await decks.get('personal').settings.describe()).includes('4711'), false);
  assert.equal(JSON.stringify(await decks.get('personal').settings.deck()).includes('4711'), false);
});

test('the pictures of a deck with a PIN are shown by that deck alone: no other deck is given a folder that has some of them', async () => {
  const { decks, root } = await twoDecks();
  await decks.setPin('personal', '4711');
  const work = decks.get('work').settings;
  // The folder itself, and one in it.
  for (const folder of ['holiday', 'holiday/**', 'holiday/day 2']) {
    await assert.rejects(work.set({ pictureDirs: ['office', folder] }), correctable(/pictures that the deck personal shows, which has a PIN/), folder);
  }
  // And one that it is in, and that is meant with the folders in it.
  await assert.rejects(work.set({ pictureDirs: [`${root}/**`] }), correctable(/pictures that the deck personal shows, which has a PIN/));
  assert.deepEqual((await work.describe()).pictureDirs.map((each) => each.written), ['office']);
  // A folder that has none of its pictures is fine: beside it, or around it and meant alone.
  await work.set({ pictureDirs: ['office', 'elsewhere', root] });
});

test('a deck with a PIN is not given a folder with pictures that another deck shows', async () => {
  const { decks } = await twoDecks();
  await decks.setPin('personal', '4711');
  await assert.rejects(decks.get('personal').settings.set({ pictureDirs: ['holiday/**', 'office'] }), correctable(/pictures that the deck work shows too.*take them out of work first/));
  await decks.get('personal').settings.set({ pictureDirs: ['holiday/**', 'elsewhere'] });
});

test('a deck is not given a PIN while another deck shows some of its pictures', async () => {
  const { decks, path } = await twoDecks();
  await decks.get('work').settings.set({ pictureDirs: ['office', 'holiday/day 2'] });
  await assert.rejects(decks.setPin('personal', '4711'), correctable(/holiday has pictures that the deck work shows too.*take them out of work first/));
  assert.equal(written(path).decks.personal.pin, undefined);
  // Without the PIN two decks may show the same pictures, as before.
  await decks.get('work').settings.set({ pictureDirs: ['office', 'holiday/**'] });
});

test('a deck with a PIN is taken away only with its PIN', async () => {
  const { decks } = await twoDecks();
  await decks.setPin('personal', '4711');
  for (const pin of [undefined, '0000']) await assert.rejects(decks.remove('personal', pin), (error) => error instanceof WrongPin);
  assert.deepEqual(decks.names(), ['personal', 'work']);
  await decks.remove('personal', '4711');
  await decks.remove('work');
  assert.deepEqual(decks.names(), []);
});

test('a PIN in the file that cannot be one is an error; one that can is the PIN of its deck, which is locked when Digital Deck starts', async () => {
  for (const settings of [{ decks: { personal: { pin: 4711 } } }, { decks: { personal: { pin: '47' } } }]) {
    const { decks } = computer({ settings });
    assert.throws(() => decks.check(), ofTheFile(/personal/), JSON.stringify(settings));
  }
  const { decks } = computer({ settings: { decks: { personal: { pin: '4711' } } } });
  decks.check();
  assert.deepEqual([decks.hasPin('personal'), decks.locked('personal')], [true, true]);
  // (What the keys of the windows were made with, while a deck was unlocked window by window, may still be in the file: it is left there, and is not missed.)
  const before = computer({ settings: { decks: { personal: { pin: '4711' } }, secret: 'as it was made then' } });
  before.decks.check();
  assert.equal(before.decks.locked('personal'), true);
});

// ---- Another name for a deck ----

test('a deck that is renamed is at its new name with all that was set of it, in the place it had among the decks', async () => {
  const { decks, root, path } = await twoDecks();
  decks.add('guests');
  await decks.get('personal').settings.set({ secondsPerPicture: 30 });
  await decks.get('personal').settings.exclude(join(root, 'holiday', 'a.jpg'));
  await decks.rename('personal', 'home');
  assert.deepEqual(decks.names(), ['home', 'work', 'guests']);
  assert.equal(decks.get('personal'), null);
  assert.deepEqual(written(path).decks.home, { pictureDirs: ['holiday/**'], secondsPerPicture: 30 });
  assert.deepEqual(await decks.get('home').settings.deck(), { pictures: [{ folder: 0, path: 'day 2/b.jpg' }], secondsPerPicture: 30, shuffle: true, lockAfterSeconds: null, targetResolution: null, showBorder: false, sideBySide: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  // The other decks are as they were, and what is set from now on is set of the deck at its new name.
  assert.deepEqual(written(path).decks.work, { pictureDirs: ['office'] });
  await decks.get('home').settings.set({ shuffle: false });
  assert.equal(written(path).decks.home.shuffle, false);
});

test('a deck that is renamed remembers what its screens showed', async () => {
  const { decks } = await twoDecks();
  decks.get('personal').shown.show('/pictures/a.jpg');
  await decks.rename('personal', 'home');
  assert.deepEqual(decks.get('home').shown.recent(), ['/pictures/a.jpg']);
});

test('what comes on screen in a deck that was renamed is remembered as shown last, before what its screens showed until then', async () => {
  const { decks, root } = await twoDecks();
  await decks.get('personal').settings.set({ shuffle: false });
  decks.get('personal').shown.show('/pictures/before.jpg');
  await decks.rename('personal', 'home');
  const [a, b] = [join(root, 'holiday', 'a.jpg'), join(root, 'holiday', 'day 2', 'b.jpg')];
  assert.equal(await ask(decks.get('home')), a);
  assert.deepEqual(decks.get('home').shown.recent(), [a, '/pictures/before.jpg']);
  decks.get('home').playing.press('next');
  assert.deepEqual(decks.get('home').shown.recent(), [b, a, '/pictures/before.jpg']);
});

test('the new name has to be one that a deck can have, and that none has', async () => {
  const { decks } = await twoDecks();
  for (const to of ['', 'My Deck', 'a/b', null, undefined]) await assert.rejects(decks.rename('personal', to), correctable(/name of a deck is part of its address/), String(to));
  await assert.rejects(decks.rename('personal', 'api'), correctable(/api cannot be the name of a deck/));
  await assert.rejects(decks.rename('personal', 'work'), correctable(/There is a deck called work already/));
  await assert.rejects(decks.rename('personal', 'personal'), correctable(/There is a deck called personal already/));
  await assert.rejects(decks.rename('nobody', 'home'), correctable(/There is no deck called "nobody"/));
  assert.deepEqual(decks.names(), ['personal', 'work']);
});

test('a deck with a PIN is renamed only with its PIN; it keeps the PIN, and is as open as it was', async () => {
  const { decks, path } = await twoDecks();
  await decks.setPin('personal', '4711');
  for (const pin of [undefined, '0000']) await assert.rejects(decks.rename('personal', 'home', pin), (error) => error instanceof WrongPin);
  assert.deepEqual(decks.names(), ['personal', 'work']);
  await decks.rename('personal', 'home', '4711');
  assert.deepEqual([decks.names(), written(path).decks.home.pin, decks.hasPin('home'), decks.locked('home')], [['home', 'work'], '4711', true, false]);
  // Locked, it is locked at its new name too: the PIN that renames it does not unlock it.
  decks.lock('home');
  await decks.rename('home', 'house', '4711');
  assert.equal(decks.locked('house'), true);
  // Its pictures are still its own.
  await assert.rejects(decks.get('work').settings.set({ pictureDirs: ['office', 'holiday'] }), correctable(/the deck house shows, which has a PIN/));
});
