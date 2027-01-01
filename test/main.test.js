import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKES, folderOfTools } from './fake-tools.js';

const main = fileURLToPath(new URL('../src/main.js', import.meta.url));
const dir = () => realpathSync(mkdtempSync(join(tmpdir(), 'deck-main-')));

// A settings file with the decks named, each with what is set of it.
function settingsWith(decks) {
  const path = join(dir(), 'settings.json');
  writeFileSync(path, JSON.stringify({ decks }));
  return path;
}

// Every Digital Deck a test started is stopped when the test ends, also one that failed half-way:
// none is left running. It is told to stop, and not killed, so that it can take away the
// folder it made in the temporary folder.
const started = [];
afterEach(async () => {
  await Promise.all(started.splice(0).map(async ({ child, exited }) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    await exited;
  }));
});

// Starts Digital Deck with a settings file of its own, on a port that is free; resolves with
// its address once it is up, or with null when it has stopped instead.
function start(settingsPath, env = {}) {
  const child = spawn(process.execPath, [main], { env: { ...process.env, DECK_SETTINGS: settingsPath, DECK_HOST: '', PORT: '0', ...env } });
  let output = '';
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  started.push({ child, exited });
  const up = new Promise((resolve) => {
    const read = (chunk) => {
      output += chunk;
      const said = /^Digital Deck: (http:\/\/\S+)/m.exec(output);
      if (said) resolve(said[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => resolve(null));
  });
  return { child, up, exited, output: () => output };
}

test('Digital Deck starts on this computer only, says its name and its address, and stops when it is told to', async () => {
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
  const settingsPath = settingsWith({ personal: { secondsPerPicture: 42 } });
  const address = await start(settingsPath).up;
  assert.equal((await (await fetch(`${address}/personal/api/deck`)).json()).secondsPerPicture, 42);
  // A folder written without a start is seen from the app's folder: "test" is this one.
  const put = await fetch(`${address}/personal/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pictureDirs: ['test'] }) });
  assert.equal(put.status, 200);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), { decks: { personal: { secondsPerPicture: 42, pictureDirs: ['test'] } } });
});

test('a deck that is added on the page of the decks is kept in that file', async () => {
  const settingsPath = join(dir(), 'settings.json');
  const address = await start(settingsPath).up;
  const added = await fetch(`${address}/api/decks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'work' }) });
  assert.deepEqual([added.status, await added.json()], [200, { decks: [{ name: 'work', hasPin: false, locked: false }] }]);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), { decks: { work: {} } });
  assert.equal((await fetch(`${address}/work/`)).status, 200);
});

test('Digital Deck does not start on a settings file that it cannot make sense of, and says why', async () => {
  const deck = start(settingsWith({ personal: {}, work: { secondsPerPicture: 'fast' } }));
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /^Digital Deck did not start\. The deck work in the settings file .*settings\.json has a secondsPerPicture/m);
  assert.doesNotMatch(deck.output(), /at .*\.js:\d+/);
});

test('Digital Deck does not start on a settings file of the time before there were several decks, and says what to do', async () => {
  const settingsPath = join(dir(), 'settings.json');
  writeFileSync(settingsPath, JSON.stringify({ pictureDirs: ['test'], secondsPerPicture: 42 }));
  const deck = start(settingsPath);
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /^Digital Deck did not start\. The settings file .*settings\.json has the settings of one deck at its top \(pictureDirs, secondsPerPicture\).*"decks".*"personal"/m);
  // The file is as it was: nothing is made of it.
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), { pictureDirs: ['test'], secondsPerPicture: 42 });
});

test('Digital Deck does not start on a settings file that still names excluded pictures, as before they were kept in the picture folders, and says how to move them', async () => {
  const settingsPath = settingsWith({ personal: { excluded: ['/pictures/a.jpg'] } });
  const deck = start(settingsPath);
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /^Digital Deck did not start\. The deck personal in the settings file .*settings\.json still names excluded pictures.*node src\/move-excluded\.js/m);
  assert.doesNotMatch(deck.output(), /at .*\.js:\d+/);
  // The file is as it was: nothing is made of it.
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), { decks: { personal: { excluded: ['/pictures/a.jpg'] } } });
});

test('when Digital Deck is told to stop, it writes down what its decks have shown: started anew, a deck goes on with the picture that was on screen', async () => {
  const pictures = dir();
  for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) writeFileSync(join(pictures, name), name);
  const settingsPath = settingsWith({ personal: { pictureDirs: [pictures], shuffle: false, secondsPerPicture: 3600 } });
  const kept = settingsPath.replace(/\.json$/, '.playing.personal.json');
  const first = start(settingsPath);
  const address = await first.up;
  const press = async (control) => (await (await fetch(`${address}/personal/api/controls`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ control }) })).json()).picture;
  assert.match((await (await fetch(`${address}/personal/api/playing`)).json()).picture, /path=a\.jpg$/);
  assert.match(await press('next'), /path=b\.jpg$/);
  assert.equal(existsSync(kept), false);
  first.child.kill('SIGTERM');
  assert.equal(await first.exited, 0);
  assert.deepEqual(JSON.parse(readFileSync(kept, 'utf8')), { times: { [join(pictures, 'a.jpg')]: 1, [join(pictures, 'b.jpg')]: 1 }, round: [join(pictures, 'a.jpg'), join(pictures, 'b.jpg')], pairs: [] });

  const second = start(settingsPath);
  assert.match((await (await fetch(`${await second.up}/personal/api/playing`)).json()).picture, /path=b\.jpg$/);
});

test('told to stop twice in a row, as Ctrl+C does where Digital Deck was started with npm, it stops as it does when told once: what its decks have shown is written down, whole', async () => {
  const pictures = dir();
  for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) writeFileSync(join(pictures, name), name);
  const settingsPath = settingsWith({ personal: { pictureDirs: [pictures], shuffle: false, secondsPerPicture: 3600 } });
  const kept = settingsPath.replace(/\.json$/, '.playing.personal.json');
  const first = start(settingsPath);
  const address = await first.up;
  assert.match((await (await fetch(`${address}/personal/api/playing`)).json()).picture, /path=a\.jpg$/);
  // (The terminal tells it, and npm, which was told as well, tells it again, a moment later: while it is stopping. It is
  // told again and again here, for as long as that takes, so that one telling comes in the middle of it.)
  first.child.kill('SIGINT');
  for (let times = 0; times < 20000 && first.child.exitCode === null && first.child.signalCode === null; times += 1) first.child.kill('SIGINT');
  assert.equal(await first.exited, 0);
  // It stopped by itself: it was not ended by the second telling, in the middle of what it was doing.
  assert.equal(first.child.signalCode, null);
  assert.deepEqual(JSON.parse(readFileSync(kept, 'utf8')), { times: { [join(pictures, 'a.jpg')]: 1 }, round: [join(pictures, 'a.jpg')], pairs: [] });
  // Started anew, it goes on.
  const second = start(settingsPath);
  assert.match((await (await fetch(`${await second.up}/personal/api/playing`)).json()).picture, /path=a\.jpg$/);
});

test('Digital Deck does not start on a file of what a deck has shown that cannot be one, and says which', async () => {
  const settingsPath = settingsWith({ personal: {} });
  const kept = settingsPath.replace(/\.json$/, '.playing.personal.json');
  writeFileSync(kept, '{ "times": "many" }');
  const deck = start(settingsPath);
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /^Digital Deck did not start\. The file .*settings\.playing\.personal\.json, which keeps what the deck personal has shown, does not hold what it has to/m);
  assert.doesNotMatch(deck.output(), /at .*\.js:\d+/);
  assert.equal(readFileSync(kept, 'utf8'), '{ "times": "many" }');
});

test('with DECK_MAPPED_PREFIX, the pictures are under that folder, and a deck has them by the paths they have without it', async () => {
  const mapped = dir();
  mkdirSync(join(mapped, 'TorrentSync', 'Fotos'), { recursive: true });
  writeFileSync(join(mapped, 'TorrentSync', 'Fotos', 'a.jpg'), 'the picture a');
  const deck = start(settingsWith({ personal: { pictureDirs: ['/TorrentSync/Fotos'] } }), { DECK_MAPPED_PREFIX: `${mapped}/` });
  const address = await deck.up;
  const { picture } = await (await fetch(`${address}/personal/api/playing`)).json();
  assert.match(picture, /path=a\.jpg$/);
  assert.equal(await (await fetch(address + picture)).text(), 'the picture a');
  const settings = await (await fetch(`${address}/personal/api/settings`)).json();
  assert.deepEqual(settings.pictureDirs.map(({ directory, pictures }) => [directory, pictures]), [['/TorrentSync/Fotos', 1]]);
  assert.equal(JSON.stringify(settings).includes(mapped), false);
});

test('Digital Deck does not start when the folder the pictures are to be mapped under is not there, or is not named by its full path', async () => {
  const gone = start(settingsWith({ personal: {} }), { DECK_MAPPED_PREFIX: join(dir(), 'gone') });
  assert.equal(await gone.exited, 1);
  assert.match(gone.output(), /^Digital Deck did not start\. The folder .*gone, which the pictures are mapped under \(DECK_MAPPED_PREFIX\), does not exist/m);
  const relative = start(settingsWith({ personal: {} }), { DECK_MAPPED_PREFIX: 'mapped-dirs' });
  assert.equal(await relative.exited, 1);
  assert.match(relative.output(), /^Digital Deck did not start\. DECK_MAPPED_PREFIX has to name a folder by its full path/m);
  assert.doesNotMatch(relative.output(), /at .*\.js:\d+/);
});

test('Digital Deck does not start when the folder its settings file is to be in is not there', async () => {
  const settingsPath = join(dir(), 'gone', 'settings.json');
  const deck = start(settingsPath);
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /^Digital Deck did not start\. .*gone.* does not exist/m);
});

// (Whoever runs as root can write everywhere.)
test('Digital Deck does not start when it cannot write where its settings file is', { skip: process.getuid?.() === 0 }, async (t) => {
  const folder = dir();
  chmodSync(folder, 0o555);
  t.after(() => chmodSync(folder, 0o755));
  const deck = start(join(folder, 'settings.json'));
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /^Digital Deck did not start\. .*cannot be written/m);
});

test('Digital Deck does not start on a port that is taken, and says so', async () => {
  const first = start(join(dir(), 'settings.json'));
  const { port } = new URL(await first.up);
  const second = start(join(dir(), 'settings.json'), { PORT: port });
  assert.equal(await second.exited, 1);
  assert.match(second.output(), /^Digital Deck did not start\. .*EADDRINUSE/m);
  assert.doesNotMatch(second.output(), /at .*\.js:\d+/);
});

test('the copies of converted pictures are kept in a folder of Digital Deck\'s own in the temporary folder, which is gone when it stops', async () => {
  const temporary = dir();
  const deck = start(settingsWith({ personal: {} }), { TMPDIR: temporary });
  const { converters } = await (await fetch(`${await deck.up}/personal/api/settings`)).json();
  assert.deepEqual(readdirSync(temporary).map((name) => join(temporary, name)), [converters.directory]);
  assert.match(converters.directory, /deck-\w+$/);
  deck.child.kill('SIGTERM');
  assert.equal(await deck.exited, 0);
  assert.deepEqual(readdirSync(temporary), []);
});

test('the tools that convert pictures are looked for where programs are: on the PATH', async () => {
  const tools = folderOfTools({ sips: FAKES.sips() });
  // (The stand-in is a shell script, which needs the system's programs; its folder comes
  // first, so that it is found before a Mac's own sips.)
  const deck = start(settingsWith({ personal: {} }), { PATH: `${tools}:/usr/bin:/bin` });
  const { converters } = await (await fetch(`${await deck.up}/personal/api/settings`)).json();
  assert.deepEqual(converters.kinds.map((kind) => kind.tool), [join(tools, 'sips'), join(tools, 'sips')]);
});

test('Digital Deck does not start when it cannot make its folder in the temporary folder', async () => {
  const deck = start(join(dir(), 'settings.json'), { TMPDIR: join(dir(), 'gone') });
  assert.equal(await deck.exited, 1);
  assert.match(deck.output(), /^Digital Deck did not start\. .*converted pictures.*gone/m);
  assert.doesNotMatch(deck.output(), /at .*\.js:\d+/);
});

test('a Digital Deck that does not start leaves no folder behind in the temporary folder', async () => {
  const first = start(join(dir(), 'settings.json'));
  const { port } = new URL(await first.up);
  const temporary = dir();
  const second = start(join(dir(), 'settings.json'), { PORT: port, TMPDIR: temporary });
  assert.equal(await second.exited, 1);
  assert.equal(existsSync(temporary), true);
  assert.deepEqual(readdirSync(temporary), []);
});

test('Digital Deck remembers what the screens of a deck show, from the start: nothing yet', async () => {
  const deck = start(settingsWith({ personal: {} }));
  const answer = await fetch(`${await deck.up}/personal/api/showing`);
  assert.deepEqual([answer.status, await answer.json()], [200, { pictures: [] }]);
});

test('Digital Deck also stops, and takes its folder away, when the terminal it was started in is closed', async () => {
  const temporary = dir();
  const deck = start(join(dir(), 'settings.json'), { TMPDIR: temporary });
  await deck.up;
  assert.equal(readdirSync(temporary).length, 1);
  deck.child.kill('SIGHUP');
  assert.equal(await deck.exited, 0);
  assert.deepEqual(readdirSync(temporary), []);
});

test('where Browse on the Settings page starts is the folder that DECK_BROWSE_FROM names', async () => {
  const pictures = dir();
  const address = await start(settingsWith({ personal: {} }), { DECK_BROWSE_FROM: pictures }).up;
  assert.equal((await (await fetch(`${address}/personal/api/folders`)).json()).directory, pictures);
});
