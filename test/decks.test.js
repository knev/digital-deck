import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { WrongPin, openDecks } from '../src/decks.js';
import { openConverters } from '../src/converters.js';
import { ValidationError } from '../src/validation.js';
import { folderOfTools } from './fake-tools.js';

// A computer with some pictures and a settings file that is not there yet (or holds `settings`).
function computer({ files = [], settings = null, root = null, path = null, keepEveryMs = undefined } = {}) {
  // (A computer that is given is one that was made before: Digital Deck, started anew.)
  if (root !== null) {
    const again = openConverters({ searchPath: folderOfTools(), directory: join(root, 'copies') });
    return { root, path, decks: openDecks({ path, baseDir: root, homeDir: root, env: {}, converters: again, refusalMs: 50, keepEveryMs }) };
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
  return { root, path, decks: openDecks({ path, baseDir: root, homeDir: root, env: {}, converters, refusalMs: 50, keepEveryMs }) };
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
  assert.deepEqual(await settings.deck(), { pictures: [], secondsPerPicture: 10, shuffle: true, targetResolution: null, showBorder: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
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
  assert.deepEqual(await decks.get('personal').settings.deck(), { pictures: [{ folder: 0, path: 'a.jpg' }], secondsPerPicture: 30, shuffle: true, targetResolution: null, showBorder: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
  assert.deepEqual(await decks.get('work').settings.deck(), { pictures: [{ folder: 0, path: 'b.jpg' }], secondsPerPicture: 10, shuffle: false, targetResolution: null, showBorder: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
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
  deck.playing.take({ pictures: pictures.map((picture) => picture.file), shuffle: how.shuffle, secondsPerPicture: how.secondsPerPicture });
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
  assert.deepEqual(written(keptAt(path, 'personal')), { times: { [a]: 1, [b]: 1 }, round: [a, b] });
  // (A deck that nobody looked at has nothing kept of it that was not kept before.)
  assert.equal(existsSync(keptAt(path, 'work')), false);

  const again = computer({ root, path }).decks;
  again.check();
  assert.deepEqual(again.get('personal').playing.keep(), { times: { [a]: 1, [b]: 1 }, round: [a, b] });
  // The picture that was on screen is on screen again, and the pictures go on from there.
  assert.equal(await ask(again.get('personal')), b);
  assert.equal(again.get('personal').playing.press('next').picture, a);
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
  for (const held of ['not json', '[]', '{ "times": {} }', '{ "times": { "/a.jpg": "often" }, "round": [] }', '{ "times": { "/a.jpg": -1 }, "round": [] }', '{ "times": {}, "round": [7] }', '{ "times": [], "round": [] }']) {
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
  assert.deepEqual(written(join(root, 'settings.playing.personal.json')), { times: { '/TorrentSync/Fotos/a.jpg': 1 }, round: ['/TorrentSync/Fotos/a.jpg'] });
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
  await assert.rejects(decks.remove('personal'), correctable(/There is no deck called personal/));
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
  // (What is given may be how often what the decks have shown is kept, in the place of settings.)
  const keepEveryMs = settings?.keepEveryMs;
  if (keepEveryMs !== undefined) settings = null;
  const made = computer({ files: ['holiday/a.jpg', 'holiday/day 2/b.jpg', 'office/c.jpg', 'elsewhere/d.jpg'], settings, keepEveryMs });
  if (settings === null) {
    made.decks.add('personal');
    made.decks.add('work');
    await made.decks.get('personal').settings.set({ pictureDirs: ['holiday/**'] });
    await made.decks.get('work').settings.set({ pictureDirs: ['office'] });
  }
  return made;
}

test('a deck has no PIN until one is set: it opens to everyone', async () => {
  const { decks } = await twoDecks();
  assert.deepEqual([decks.locked('personal'), decks.opens('personal', undefined), decks.opens('personal', 'anything')], [false, true, true]);
});

test('a PIN that is set is kept with its deck, and the deck then opens with its key alone', async () => {
  const { decks, path } = await twoDecks();
  const key = decks.setPin('personal', '4711');
  assert.equal(written(path).decks.personal.pin, '4711');
  assert.match(written(path).secret, /^[\w-]{43}$/);
  assert.deepEqual([decks.locked('personal'), decks.locked('work')], [true, false]);
  assert.equal(decks.opens('personal', key), true);
  for (const given of [undefined, null, '', '4711', `${key}x`]) assert.equal(decks.opens('personal', given), false, String(given));
  // The other deck is as open as it was.
  assert.equal(decks.opens('work', undefined), true);
});

test('the right PIN gives the key of the deck; a wrong one is refused, after a while', async () => {
  const { decks } = await twoDecks();
  const key = decks.setPin('personal', '4711');
  assert.equal(await decks.unlock('personal', '4711'), key);
  const started = Date.now();
  for (const pin of ['4712', '471', '', undefined, 4711]) await assert.rejects(decks.unlock('personal', pin), (error) => error instanceof WrongPin && /not the PIN/.test(error.message), String(pin));
  assert.ok(Date.now() - started >= 5 * 45, 'each wrong one waited its turn');
  await assert.rejects(decks.unlock('work', '4711'), correctable(/work has no PIN/));
});

test('another PIN is another key: what was given out before opens nothing', async () => {
  const { decks } = await twoDecks();
  const before = decks.setPin('personal', '4711');
  const after = decks.setPin('personal', '2026');
  assert.notEqual(after, before);
  assert.deepEqual([decks.opens('personal', before), decks.opens('personal', after)], [false, true]);
});

test('the keys of all decks are made with one secret, which is made once and kept', async () => {
  const { decks, path } = await twoDecks();
  const personal = decks.setPin('personal', '4711');
  const { secret } = written(path);
  const work = decks.setPin('work', '4711');
  assert.equal(written(path).secret, secret);
  assert.notEqual(work, personal);
});

test('a PIN is 4 to 12 digits', async () => {
  const { decks, path } = await twoDecks();
  for (const pin of ['471', 'abcd', '', 4711, null, undefined]) assert.throws(() => decks.setPin('personal', pin), correctable(/4 to 12 digits/), String(pin));
  assert.equal(written(path).decks.personal.pin, undefined);
});

test('a PIN that is taken away leaves the deck open to everyone', async () => {
  const { decks, path } = await twoDecks();
  decks.setPin('personal', '4711');
  decks.removePin('personal');
  assert.deepEqual([decks.locked('personal'), decks.opens('personal', undefined), Object.hasOwn(written(path).decks.personal, 'pin')], [false, true, false]);
  assert.throws(() => decks.removePin('personal'), correctable(/personal has no PIN/));
});

test('the settings of a deck do not tell its PIN', async () => {
  const { decks } = await twoDecks();
  decks.setPin('personal', '4711');
  assert.equal(JSON.stringify(await decks.get('personal').settings.describe()).includes('4711'), false);
  assert.equal(JSON.stringify(await decks.get('personal').settings.deck()).includes('4711'), false);
});

test('the pictures of a deck with a PIN are shown by that deck alone: no other deck is given a folder that has some of them', async () => {
  const { decks, root } = await twoDecks();
  decks.setPin('personal', '4711');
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
  decks.setPin('personal', '4711');
  await assert.rejects(decks.get('personal').settings.set({ pictureDirs: ['holiday/**', 'office'] }), correctable(/pictures that the deck work shows too.*take them out of work first/));
  await decks.get('personal').settings.set({ pictureDirs: ['holiday/**', 'elsewhere'] });
});

test('a deck is not given a PIN while another deck shows some of its pictures', async () => {
  const { decks, path } = await twoDecks();
  await decks.get('work').settings.set({ pictureDirs: ['office', 'holiday/day 2'] });
  assert.throws(() => decks.setPin('personal', '4711'), correctable(/holiday has pictures that the deck work shows too.*take them out of work first/));
  assert.equal(written(path).decks.personal.pin, undefined);
  // Without the PIN two decks may show the same pictures, as before.
  await decks.get('work').settings.set({ pictureDirs: ['office', 'holiday/**'] });
});

test('a deck with a PIN is taken away only with its PIN', async () => {
  const { decks } = await twoDecks();
  decks.setPin('personal', '4711');
  for (const pin of [undefined, '0000']) await assert.rejects(decks.remove('personal', pin), (error) => error instanceof WrongPin);
  assert.deepEqual(decks.names(), ['personal', 'work']);
  await decks.remove('personal', '4711');
  await decks.remove('work');
  assert.deepEqual(decks.names(), []);
});

test('a PIN in the file that cannot be one, or one without the secret that keys are made with, is an error', async () => {
  for (const settings of [{ decks: { personal: { pin: 4711 } }, secret: 's' }, { decks: { personal: { pin: '47' } }, secret: 's' }, { decks: { personal: { pin: '4711' } } }, { decks: { personal: { pin: '4711' } }, secret: 7 }]) {
    const { decks } = computer({ settings });
    assert.throws(() => decks.check(), ofTheFile(/personal/), JSON.stringify(settings));
  }
  const { decks } = computer({ settings: { decks: { personal: { pin: '4711' } }, secret: 'made by hand' } });
  decks.check();
  assert.equal(decks.locked('personal'), true);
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
  assert.deepEqual(await decks.get('home').settings.deck(), { pictures: [{ folder: 0, path: 'day 2/b.jpg' }], secondsPerPicture: 30, shuffle: true, targetResolution: null, showBorder: false, fillScreen: false, fillScreenMaxPercent: null, crop: false, cropMaxPercent: null, kenBurns: true, kenBurnsZoomPercent: 15, kenBurnsHorizontalPixelsPerSecond: 0, kenBurnsVerticalPixelsPerSecond: 0 });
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

test('the new name has to be one that a deck can have, and that none has', async () => {
  const { decks } = await twoDecks();
  for (const to of ['', 'My Deck', 'a/b', null, undefined]) await assert.rejects(decks.rename('personal', to), correctable(/name of a deck is part of its address/), String(to));
  await assert.rejects(decks.rename('personal', 'api'), correctable(/api cannot be the name of a deck/));
  await assert.rejects(decks.rename('personal', 'work'), correctable(/There is a deck called work already/));
  await assert.rejects(decks.rename('personal', 'personal'), correctable(/There is a deck called personal already/));
  await assert.rejects(decks.rename('nobody', 'home'), correctable(/There is no deck called nobody/));
  assert.deepEqual(decks.names(), ['personal', 'work']);
});

test('a deck with a PIN is renamed only with its PIN; it keeps the PIN, and its key is another', async () => {
  const { decks, path } = await twoDecks();
  const key = decks.setPin('personal', '4711');
  for (const pin of [undefined, '0000']) await assert.rejects(decks.rename('personal', 'home', pin), (error) => error instanceof WrongPin);
  assert.deepEqual(decks.names(), ['personal', 'work']);
  await decks.rename('personal', 'home', '4711');
  assert.deepEqual([decks.names(), written(path).decks.home.pin, decks.locked('home')], [['home', 'work'], '4711', true]);
  // The name is part of the key: a window that was open on the old name is asked again at the new one.
  assert.equal(decks.opens('home', key), false);
  assert.equal(decks.opens('home', await decks.unlock('home', '4711')), true);
  // Its pictures are still its own.
  await assert.rejects(decks.get('work').settings.set({ pictureDirs: ['office', 'holiday'] }), correctable(/the deck home shows, which has a PIN/));
});
