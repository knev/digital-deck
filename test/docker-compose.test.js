import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// docker/compose is what Digital Deck is started with on a server: "docker compose", after
// seeing to what Docker cannot. Here it is run in a folder of its own, with a program
// called docker that only writes down what it was called with.
const script = fileURLToPath(new URL('../docker/compose', import.meta.url));
const me = userInfo();

// A server: a folder "docker" with the script and, where `env` is given, a file .env; a
// home folder; and a docker that writes down its words and what it was told of the deck.
function server({ env = null, asRoot = false } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-compose-')));
  const [docker, home, bin] = [join(root, 'docker'), join(root, 'home'), join(root, 'bin')];
  for (const folder of [docker, home, bin]) mkdirSync(folder);
  copyFileSync(script, join(docker, 'compose'));
  chmodSync(join(docker, 'compose'), 0o755);
  if (env !== null) writeFileSync(join(docker, '.env'), env);
  // Where it is to be as if root ran the script: an id that says so, a list of users that
  // knows root and one other (4321, of the group 8765, at home in "their home"), and a
  // chown that writes down what it was to hand to whom, as only root can hand a folder over.
  if (asRoot) {
    mkdirSync(join(root, 'their home'));
    const fakes = {
      id: '#!/bin/sh\ncase "$1" in -u|-g) echo 0 ;; *) echo "uid=0(root) gid=0(root)" ;; esac\n',
      getent: `#!/bin/sh\n[ "$1" = passwd ] || exit 2\ncase "$2" in\n  4321) echo "them:x:4321:8765:Them:${join(root, 'their home')}:/bin/sh" ;;\n  0) echo "root:x:0:0:root:${home}:/bin/sh" ;;\n  *) exit 2 ;;\nesac\n`,
      chown: `#!/bin/sh\necho "$*" >> ${JSON.stringify(join(root, 'handed-over'))}\n`,
    };
    for (const [name, text] of Object.entries(fakes)) {
      writeFileSync(join(bin, name), text);
      chmodSync(join(bin, name), 0o755);
    }
  }
  // What was handed over to whom, as chown was called: one line for each call.
  const handedOver = () => (existsSync(join(root, 'handed-over')) ? readFileSync(join(root, 'handed-over'), 'utf8').trim().split('\n') : []);
  const said = join(root, 'said.json');
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\nnode -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({ words: process.argv.slice(2), in: process.cwd(), dir: process.env.DECK_DIR ?? null, uid: process.env.DECK_UID ?? null, gid: process.env.DECK_GID ?? null }))' ${JSON.stringify(said)} "$@"\n`);
  chmodSync(join(bin, 'docker'), 0o755);
  // Runs the script with `words`, as one who is at home in `home`; `more` is more of the environment.
  const run = (words, more = {}) => {
    const { status, stdout, stderr } = spawnSync(join(docker, 'compose'), words, { encoding: 'utf8', cwd: root, env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, ...more } });
    return { status, output: stdout + stderr, said: existsSync(said) ? JSON.parse(readFileSync(said, 'utf8')) : null };
  };
  return { root, docker, home, run, handedOver };
}

test('it is docker compose, in its own folder, with the words it was given', () => {
  const { docker, run } = server();
  const { status, said } = run(['logs', '--tail', '5', 'deck']);
  assert.equal(status, 0);
  assert.deepEqual([said.words, said.in], [['compose', 'logs', '--tail', '5', 'deck'], docker]);
});

test('the folder for the settings is where the settings of a user are: digital-deck in the configuration folder of the one who called', () => {
  const { home, run } = server();
  assert.equal(run(['up', '-d', '--build']).said.dir, join(home, '.config', 'digital-deck'));
  // Where the configuration folder is another one, it is in that.
  const elsewhere = server();
  assert.equal(elsewhere.run(['up', '-d'], { XDG_CONFIG_HOME: join(elsewhere.root, 'xdg') }).said.dir, join(elsewhere.root, 'xdg', 'digital-deck'));
});

test('a folder that is not there is made before Digital Deck is started, as the one who called: not by Docker, which would make it root\'s', () => {
  const { home, run } = server();
  const folder = join(home, '.config', 'digital-deck');
  const { status, output } = run(['up', '-d', '--build']);
  assert.equal(status, 0, output);
  assert.equal(statSync(folder).isDirectory(), true);
  assert.equal(statSync(folder).uid, me.uid);
  assert.equal(statSync(join(home, '.config')).uid, me.uid);
  // It says so, once: not when the folder is there.
  assert.match(output, /digital-deck/);
  assert.equal(run(['up', '-d']).output, '');
});

test('nothing is made for what does not start Digital Deck', () => {
  const { home, run } = server();
  for (const words of [['logs', 'deck'], ['down'], ['ps'], ['config']]) run(words);
  assert.equal(existsSync(join(home, '.config')), false);
});

test('Digital Deck runs as the one who called: the user whose pictures they are, and whose settings', () => {
  const { said } = server().run(['up', '-d']);
  assert.deepEqual([said.uid, said.gid], [String(me.uid), String(me.gid)]);
});

test('called with sudo, the one who called is the one who called sudo: Digital Deck runs as them, and the folder is in their home, not in root\'s', () => {
  const { root, run } = server();
  const theirs = join(root, 'their home');
  mkdirSync(theirs);
  const { status, output, said } = run(['up', '-d'], { SUDO_USER: me.username, SUDO_UID: String(me.uid), SUDO_GID: String(me.gid), SUDO_HOME: theirs, HOME: join(root, 'roots home') });
  assert.equal(status, 0, output);
  assert.deepEqual([said.dir, said.uid, said.gid], [join(theirs, '.config', 'digital-deck'), String(me.uid), String(me.gid)]);
  assert.equal(existsSync(join(root, 'roots home')), false);
});

test('the user that .env names is the one Digital Deck runs as, and it is their folder that is meant', () => {
  // Named as the one calling: the folder is in this home, as it would be.
  const mine = server({ env: `DECK_UID=${me.uid}\nDECK_GID=${me.gid}\n` });
  assert.deepEqual(mine.run(['up']).said, { words: ['compose', 'up'], in: mine.docker, dir: join(mine.home, '.config', 'digital-deck'), uid: String(me.uid), gid: String(me.gid) });
  // Another user, of whom this computer knows nothing: where their home is cannot be told, and it is not taken to be the home of the one calling.
  const other = server({ env: 'DECK_UID=59999\nDECK_GID=59999\n' });
  const { status, output, said } = other.run(['up']);
  assert.notEqual(status, 0);
  assert.match(output, /home folder of the user 59999/);
  assert.match(output, /DECK_DIR=/);
  assert.equal(said, null);
  assert.equal(existsSync(join(other.home, '.config')), false);
});

test('the group is that of the user, where .env names the user alone; of a user this computer does not know, it has to be named too', () => {
  const mine = server({ env: `DECK_UID=${me.uid}\n` });
  assert.deepEqual([mine.run(['up']).said.uid, mine.run(['up']).said.gid], [String(me.uid), String(me.gid)]);
  const other = server();
  mkdirSync(join(other.root, 'settings'));
  writeFileSync(join(other.docker, '.env'), `DECK_UID=59999\nDECK_DIR=${join(other.root, 'settings')}\n`);
  const { status, output, said } = other.run(['up']);
  assert.notEqual(status, 0);
  assert.match(output, /group of the user 59999/);
  assert.match(output, /DECK_GID=/);
  assert.equal(said, null);
});

test('the folder of another user is not made by one who is not root: it says so, and Docker is not called', { skip: me.uid === 0 }, () => {
  const made = server();
  const written = join(made.root, 'settings of another');
  writeFileSync(join(made.docker, '.env'), `DECK_DIR=${written}\nDECK_UID=59999\nDECK_GID=59999\n`);
  const { status, output, said } = made.run(['up', '-d']);
  assert.notEqual(status, 0);
  assert.match(output, /user 59999/);
  assert.equal(said, null);
  assert.equal(existsSync(written), false);
  // A folder that is there is theirs to have been made: it goes on.
  mkdirSync(written);
  assert.deepEqual(made.run(['up', '-d']).said.uid, '59999');
});

test('what .env says of the folder goes before where it would be, and a folder that it names and that is not there is made as well', () => {
  const made = server();
  const written = join(made.root, 'my settings', 'of the deck');
  writeFileSync(join(made.docker, '.env'), `# Digital Deck\nDECK_MAPPED_DIRECTORY_0=/home/you/My Pictures\n#DECK_DIR=/not/this/one\nDECK_DIR=${written}\n`);
  const { status, output, said } = made.run(['up', '-d']);
  assert.equal(status, 0, output);
  assert.deepEqual([said.dir, said.uid], [written, String(me.uid)]);
  assert.equal(statSync(written).isDirectory(), true);
  assert.equal(existsSync(join(made.home, '.config')), false);
});

test('a folder that .env names in quotes is that folder, without them; one that is commented out is not named', () => {
  for (const quote of ['"', "'"]) {
    const made = server();
    const written = join(made.root, 'in quotes');
    writeFileSync(join(made.docker, '.env'), `DECK_DIR=${quote}${written}${quote}\n`);
    assert.equal(made.run(['up']).said.dir, written);
  }
  const commented = server({ env: '#DECK_DIR=/home/you/.config/digital-deck\n  # DECK_UID=7\n' });
  const { said } = commented.run(['up']);
  assert.deepEqual([said.dir, said.uid], [join(commented.home, '.config', 'digital-deck'), String(me.uid)]);
});

test('a folder that cannot be made stops it, and Docker is not called: it would make the folder itself, as root', { skip: me.uid === 0 }, () => {
  const made = server();
  const closed = join(made.root, 'closed');
  mkdirSync(closed, { mode: 0o555 });
  writeFileSync(join(made.docker, '.env'), `DECK_DIR=${join(closed, 'settings')}\n`);
  const { status, said } = made.run(['up', '-d']);
  assert.notEqual(status, 0);
  assert.equal(said, null);
});

// ---- As root: with sudo, where docker needs it, or root itself ----

test('root, called through sudo, makes the folder for the one who called sudo: in their home, which the list of users tells, and handed over to them', () => {
  const { root, home, run, handedOver } = server({ asRoot: true });
  // (A sudo from before it said whose home it was called from: HOME is root's.)
  const { status, output, said } = run(['up', '-d', '--build'], { SUDO_USER: 'them', SUDO_UID: '4321', SUDO_GID: '8765' });
  assert.equal(status, 0, output);
  const theirs = join(root, 'their home', '.config', 'digital-deck');
  assert.deepEqual([said.dir, said.uid, said.gid], [theirs, '4321', '8765']);
  assert.equal(statSync(theirs).isDirectory(), true);
  // What was made on the way is theirs as well: their configuration folder was not there.
  assert.deepEqual(handedOver(), [`-R 4321:8765 ${join(root, 'their home', '.config')}`]);
  assert.equal(existsSync(join(home, '.config')), false);
  // The folder being there, nothing is made or handed over again.
  run(['up', '-d']);
  assert.equal(handedOver().length, 1);
});

test('root itself is who Digital Deck runs as when it is root who calls, with its settings in root\'s home', () => {
  const { home, run, handedOver } = server({ asRoot: true });
  const { status, output, said } = run(['up', '-d']);
  assert.equal(status, 0, output);
  assert.deepEqual([said.dir, said.uid, said.gid], [join(home, '.config', 'digital-deck'), '0', '0']);
  assert.equal(statSync(join(home, '.config', 'digital-deck')).isDirectory(), true);
  assert.deepEqual(handedOver(), []);
});

test('root, with a user named in .env, makes that user\'s folder: their group and their home are what the list of users says', () => {
  const made = server({ asRoot: true, env: 'DECK_UID=4321\n' });
  const { status, output, said } = made.run(['up']);
  assert.equal(status, 0, output);
  assert.deepEqual([said.dir, said.uid, said.gid], [join(made.root, 'their home', '.config', 'digital-deck'), '4321', '8765']);
  assert.deepEqual(made.handedOver(), [`-R 4321:8765 ${join(made.root, 'their home', '.config')}`]);
});

test('of a folder that .env names, root hands over what it made: from the first folder on the way that was not there', () => {
  const made = server({ asRoot: true });
  writeFileSync(join(made.docker, '.env'), `DECK_UID=4321\nDECK_DIR=${join(made.root, 'srv', 'decks', 'the settings')}\n`);
  const { status, output } = made.run(['up']);
  assert.equal(status, 0, output);
  assert.equal(statSync(join(made.root, 'srv', 'decks', 'the settings')).isDirectory(), true);
  assert.deepEqual(made.handedOver(), [`-R 4321:8765 ${join(made.root, 'srv')}`]);
});

test('root does not make do with a user it knows nothing of: it says what to write, and Docker is not called', () => {
  const made = server({ asRoot: true, env: 'DECK_UID=59999\n' });
  const { status, output, said } = made.run(['up']);
  assert.notEqual(status, 0);
  assert.match(output, /user 59999/);
  assert.equal(said, null);
});

// ---- What compose.yaml hands the container ----

const composeFile = readFileSync(fileURLToPath(new URL('../docker/compose.yaml', import.meta.url)), 'utf8');

test('up to four folders of the server are handed to the container, named in .env as DECK_MAPPED_DIRECTORY_0 to _3: each is there by the path it has on the server, under the one folder that DECK_MAPPED_PREFIX names', () => {
  const mounts = composeFile.split('\n').filter((line) => /^\s*- "\$\{DECK_MAPPED_DIRECTORY_\d[:}]/.test(line));
  assert.equal(mounts.length, 4, mounts.join('\n'));
  // Under /mapped-dirs, where .env names no other folder, and from there on as on the server: /TorrentSync/Fotos is /mapped-dirs/TorrentSync/Fotos.
  assert.match(mounts[0], /^\s*- "\$\{DECK_MAPPED_DIRECTORY_0:\?[^}]*DECK_MAPPED_DIRECTORY_0=[^}]*\}:\$\{DECK_MAPPED_PREFIX:-\/mapped-dirs\}\$\{DECK_MAPPED_DIRECTORY_0\}"$/);
  // One of the others that is not named is an empty folder, hidden there: Browse does not show it.
  for (const number of [1, 2, 3]) {
    assert.equal(mounts[number].trim(), `- "\${DECK_MAPPED_DIRECTORY_${number}:-./no-pictures}:\${DECK_MAPPED_PREFIX:-/mapped-dirs}\${DECK_MAPPED_DIRECTORY_${number}:-/.not-mapped-${number}}"`);
  }
  // They are handed over to be written to: Exclude keeps its list in the picture folder, and Delete moves the file there.
  for (const mount of mounts) assert.doesNotMatch(mount, /:ro"$/, mount);
  // Digital Deck is told the folder they are under, which it leaves out of what it says and keeps.
  assert.match(composeFile, /^\s*DECK_MAPPED_PREFIX: "\$\{DECK_MAPPED_PREFIX:-\/mapped-dirs\}"$/m);
  // Browse on a Settings page starts where the pictures are: in the folder numbered 0, by its path on the server. (Not at the top of what is handed over, which is some folders above it, each with one folder in it.)
  assert.match(composeFile, /^\s*DECK_BROWSE_FROM: "\$\{DECK_MAPPED_DIRECTORY_0\}"$/m);
  // Nothing is called as it was before.
  assert.doesNotMatch(composeFile, /DECK_PICTURES|\/pictures|mapped-dir-\d/);
});

test('the example of .env names the folder numbered 0, the three others as lines to take the # off, and the folder of the container they are under, beside the port', () => {
  const example = readFileSync(fileURLToPath(new URL('../docker/.env.example', import.meta.url)), 'utf8');
  assert.match(example, /^DECK_MAPPED_DIRECTORY_0=\/\S+$/m);
  for (const number of [1, 2, 3]) assert.match(example, new RegExp(`^#DECK_MAPPED_DIRECTORY_${number}=`, 'm'), String(number));
  assert.match(example, /^#DECK_PORT=3300\n(#[^\n]*\n)*#DECK_MAPPED_PREFIX=\/mapped-dirs$/m);
  assert.doesNotMatch(example, /DECK_PICTURES|\/pictures|mapped-dir-\d/);
});

test('a folder is named by its full path on the server, which is also the path it has in Digital Deck: one that is not is said, and Docker is not called', () => {
  for (const [name, value] of [['DECK_MAPPED_DIRECTORY_0', 'Pictures'], ['DECK_MAPPED_DIRECTORY_0', '~/Pictures'], ['DECK_MAPPED_DIRECTORY_2', './Scans'], ['DECK_MAPPED_DIRECTORY_3', '$HOME/Scans']]) {
    const made = server({ env: `DECK_MAPPED_DIRECTORY_0=/home/you/Pictures\n${name}=${value}\n` });
    const { status, output, said } = made.run(['up', '-d']);
    assert.notEqual(status, 0, value);
    assert.ok(output.includes(`${name} `) && /full path/.test(output), output);
    assert.equal(said, null, value);
  }
  // So is the folder of the container they are under; one that is named by its full path goes on.
  const relative = server({ env: 'DECK_MAPPED_DIRECTORY_0=/home/you/Pictures\nDECK_MAPPED_PREFIX=mapped\n' }).run(['up', '-d']);
  assert.notEqual(relative.status, 0);
  assert.match(relative.output, /DECK_MAPPED_PREFIX .*full path/);
  assert.equal(server({ env: 'DECK_MAPPED_DIRECTORY_0=/home/you/My Pictures\nDECK_MAPPED_DIRECTORY_1="/mnt/disk 2/Scans"\nDECK_MAPPED_PREFIX=/srv-folders\n' }).run(['up', '-d']).status, 0);
});

test('a file .env that still names a folder as it was called before (DECK_PICTURES, DECK_PICTURES_1 to _3) is not made do with: what it is called now is said, and Docker is not called', () => {
  // (With what it was in Digital Deck: a picture folder is written there by its path on the server now.)
  for (const [before, now, was] of [['DECK_PICTURES', 'DECK_MAPPED_DIRECTORY_0', '/pictures'], ['DECK_PICTURES_1', 'DECK_MAPPED_DIRECTORY_1', '/pictures-1'], ['DECK_PICTURES_2', 'DECK_MAPPED_DIRECTORY_2', '/pictures-2'], ['DECK_PICTURES_3', 'DECK_MAPPED_DIRECTORY_3', '/pictures-3']]) {
    const made = server({ env: `DECK_MAPPED_DIRECTORY_0=/home/you/Pictures\n${before}=/mnt/disk2/Scans\n` });
    const { status, output, said } = made.run(['up', '-d']);
    assert.notEqual(status, 0, before);
    assert.ok(output.includes(`${before} `) && output.includes(`${now} `) && output.includes(`${was} `) && /path it has on the server/.test(output) && !/mapped-dir-\d/.test(output), output);
    assert.equal(said, null, before);
    assert.equal(existsSync(join(made.home, '.config')), false);
  }
  // A line that is commented out names nothing; neither does a name that only starts as one of them does.
  const fine = server({ env: 'DECK_MAPPED_DIRECTORY_0=/home/you/Pictures\n#DECK_PICTURES_1=/mnt/disk2/Scans\nDECK_PICTURES_OF_MINE=1\n' });
  assert.equal(fine.run(['up', '-d']).status, 0);
  // What is so called in the environment that Docker is called in is not made do with either.
  const { status, output } = server().run(['up', '-d'], { DECK_PICTURES: '/home/you/Pictures' });
  assert.notEqual(status, 0);
  assert.match(output, /DECK_PICTURES .*DECK_MAPPED_DIRECTORY_0/);
});

test('there are four folders, numbered 0 to 3: one that is named with another number would not be handed to the container, which is said, and Docker is not called', () => {
  for (const name of ['DECK_MAPPED_DIRECTORY_4', 'DECK_MAPPED_DIRECTORY_10', 'DECK_MAPPED_DIRECTORY_', 'DECK_MAPPED_DIRECTORY_A']) {
    const made = server({ env: `DECK_MAPPED_DIRECTORY_0=/home/you/Pictures\n${name}=/mnt/disk2/Scans\n` });
    const { status, output, said } = made.run(['up', '-d']);
    assert.notEqual(status, 0, name);
    assert.ok(output.includes(`${name} `) && /DECK_MAPPED_DIRECTORY_0 to DECK_MAPPED_DIRECTORY_3/.test(output) && /compose\.override\.yaml/.test(output), output);
    assert.equal(said, null, name);
  }
  // The four that there are, all named, go on; and so does a line of another that is commented out.
  const all = server({ env: 'DECK_MAPPED_DIRECTORY_0=/a\nDECK_MAPPED_DIRECTORY_1=/b\nDECK_MAPPED_DIRECTORY_2=/c\n  DECK_MAPPED_DIRECTORY_3=/d\n#DECK_MAPPED_DIRECTORY_4=/e\n' });
  assert.equal(all.run(['up', '-d']).status, 0);
  // One that is named in the environment that Docker is called in is said as well.
  const { status, output } = server().run(['up', '-d'], { DECK_MAPPED_DIRECTORY_7: '/home/you/Pictures' });
  assert.notEqual(status, 0);
  assert.match(output, /DECK_MAPPED_DIRECTORY_7 /);
});

test('all else of the container may only be read, but for the settings folder and the temporary folder', () => {
  assert.match(composeFile, /^\s*read_only: true$/m);
  assert.match(composeFile, /:\/data"$/m);
});
