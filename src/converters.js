// Pictures of a kind that a browser cannot show (HEIC, a phone's; RAW, a camera's) are
// shown as JPEG copies. A tool of this computer makes the copy when a picture is first
// asked for, in a folder for the copies; the picture itself is only read.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, statSync } from 'node:fs';
import { rm, stat, symlink } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

// How good the JPEG copies are (of 100).
const QUALITY = '90';
// How long a tool may take over one picture, and over saying what it is.
const CONVERT_MS = 120_000;
const ANSWER_MS = 20_000;
// How long what was found of the tools is held to be so, before they are looked for again:
// a tool that is installed while the deck runs is found without starting the deck anew.
const LOOK_AGAIN_MS = 60_000;
// A small HEIC picture: a tool converts HEIC if it converts this one. What a tool lists
// as readable does not say so: ImageMagick lists HEIC also where the decoder is missing.
const HEIC_SAMPLE = fileURLToPath(new URL('./heic-sample.heic', import.meta.url));

// What ImageMagick is told, as magick (version 7) or convert (version 6). It has to be
// told to turn the picture the way it was taken; a RAW picture would lie on its side.
const imageMagick = (command) => ({
  command,
  args: (from, to) => [from, '-auto-orient', '-quality', QUALITY, to],
  // Another program may be called convert.
  isIt: async (ask) => /ImageMagick/.test(await ask(['-version'])),
  // It reads RAW when it was built with LibRaw and has the part that reads the formats.
  // (Each alone says nothing: the formats are listed without LibRaw too.)
  readsRaw: async (ask) => /^Delegates.*\sraw(\s|$)/m.test(await ask(['-version'])) && /^\s*DNG\*?\s+\S+\s+r/m.test(await ask(['-list', 'format'])),
});

// The tools that can make the copies, in the order they are looked for.
const TOOLS = [
  // Part of macOS: nothing to install there.
  {
    command: 'sips',
    args: (from, to) => ['-s', 'format', 'jpeg', '-s', 'formatOptions', QUALITY, from, '--out', to],
    isIt: async () => true,
    // It lists the kinds it reads.
    readsRaw: async (ask) => /raw-image/.test(await ask(['--formats'])),
  },
  imageMagick('magick'),
  imageMagick('convert'),
];

const ON_A_MAC = 'On a Mac: sips, which is part of macOS; there is nothing to install.';
// The kinds that are converted: the endings of their files, what they need where no tool
// converts them, and how a tool is seen to convert them.
const KINDS = [
  {
    name: 'HEIC',
    endings: ['heic', 'heif'],
    needs: [ON_A_MAC, 'On Linux: ImageMagick and the decoder for HEIC: sudo apt install imagemagick libheif-plugin-libde265 (before Ubuntu 24.04 there is no such package for the decoder, and no need of it: leave it out).'],
    convertedBy: (tool, { convertsSample }) => convertsSample(tool),
  },
  {
    name: 'RAW',
    endings: ['dng', 'cr2', 'cr3', 'nef', 'nrw', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw'],
    needs: [ON_A_MAC, 'On Linux: an ImageMagick that was built with LibRaw, as it is from Ubuntu 24.04 and Debian 13 on: sudo apt install imagemagick'],
    convertedBy: (tool, { ask }) => tool.readsRaw(ask(tool)),
  },
];

const endingOf = (name) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase();

// The program called `command` in one of the folders of `searchPath`; null when there is none.
function onPath(command, searchPath) {
  for (const folder of searchPath.split(delimiter)) {
    if (folder === '') continue;
    const candidate = join(folder, command);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not in this folder, or not a program.
    }
  }
  return null;
}

// `searchPath` is where programs are looked for (the PATH); `directory` is the folder of
// the copies, which has to be there and be empty. Of the copies no more than `maxBytes`
// are kept. `now` gives the time, in milliseconds.
export function openConverters({ searchPath, directory, maxBytes = 256 * 1024 * 1024, now = Date.now }) {
  // One at a time: converting a RAW picture takes much of a computer's memory, and the
  // pages of several screens may ask at once.
  let last = Promise.resolve();
  function inTurn(work) {
    const turn = last.then(work);
    last = turn.catch(() => {});
    return turn;
  }

  // Makes the JPEG copy called `name` of the picture `from` with a tool, and gives where
  // it is. The tool is handed the picture under a plain name, as a link beside the copy:
  // to some tools a name is more than a name (ImageMagick reads * and ? in one as "every
  // file such as", and what is in brackets as a choice of what to read).
  async function convert(tool, from, name) {
    const link = join(directory, `${name}.${endingOf(from)}`);
    const copy = join(directory, `${name}.jpg`);
    try {
      await symlink(from, link);
      await run(tool.path, tool.args(link, copy), { timeout: CONVERT_MS });
      if (!((await stat(copy)).size > 0)) throw new Error('it wrote an empty file');
      return copy;
    } catch (error) {
      await rm(copy, { force: true });
      throw new Error(`${tool.path} could not convert ${from}: ${(error.stderr || error.message).trim()}`);
    } finally {
      await rm(link, { force: true });
    }
  }

  // Looks for the tools, and gives what converts each kind on this computer: the tool by
  // the name of the kind. Of several tools the first that is seen to convert a kind does.
  async function look() {
    // What a tool answers when it is asked about itself; nothing when it fails.
    const ask = (tool) => (args) => run(tool.path, args, { timeout: ANSWER_MS }).then(({ stdout }) => stdout, () => '');
    const convertsSample = async (tool) => {
      try {
        await rm(await convert(tool, HEIC_SAMPLE, 'heic-sample'));
        return true;
      } catch {
        return false;
      }
    };
    const byKind = new Map();
    for (const { command, ...how } of TOOLS) {
      const path = onPath(command, searchPath);
      if (path === null) continue;
      const tool = { ...how, path };
      if (!(await tool.isIt(ask(tool)))) continue;
      for (const kind of KINDS) {
        if (!byKind.has(kind.name) && await kind.convertedBy(tool, { ask, convertsSample })) byKind.set(kind.name, tool);
      }
    }
    return byKind;
  }

  // What was found when the tools were last looked for, which is done again after a while.
  let looked = null;
  function found() {
    if (looked === null || now() - looked.at >= LOOK_AGAIN_MS) looked = { at: now(), tools: inTurn(look) };
    return looked.tools;
  }

  // The kinds, each with the tool that converts it here (null when none does) and what it
  // needs, for the Settings page; and where the copies are kept, and how much of them.
  async function status() {
    const tools = await found();
    return {
      kinds: KINDS.map(({ name, endings, needs }) => ({ name, endings, tool: tools.get(name)?.path ?? null, needs })),
      directory,
      maxBytes,
    };
  }

  // The endings of the pictures that are converted here now.
  async function endings() {
    const tools = await found();
    return KINDS.filter((kind) => tools.has(kind.name)).flatMap((kind) => kind.endings);
  }

  // The copies that are kept, each by the picture it is of as that was when it was made
  // (a picture that changes gets a new copy). The one longest unused comes first.
  const copies = new Map();
  let keptBytes = 0;

  // Lets go of the copies longest unused, until what is kept is no more than may be; the
  // one used last always stays. (Which ones go is settled before any file is removed, so
  // that a copy asked for meanwhile is not among them.)
  function letGoOfOld() {
    const gone = [];
    for (const [key, copy] of copies) {
      if (keptBytes <= maxBytes || copies.size === 1) break;
      // (One that is still being made is not there to remove.)
      if (copy.path === null) continue;
      copies.delete(key);
      keptBytes -= copy.bytes;
      gone.push(copy.path);
    }
    return Promise.all(gone.map((path) => rm(path, { force: true })));
  }

  // Where the JPEG copy of the picture at `file` is. It is made now when there is none of
  // the picture as it is; asked for by two at once, it is made once.
  async function converted(file) {
    const kind = KINDS.find((each) => each.endings.includes(endingOf(file)));
    const tool = kind && (await found()).get(kind.name);
    if (!tool) throw new Error(`There is no tool on this computer that converts ${file}`);
    const { mtimeMs, size } = await stat(file);
    const key = createHash('sha256').update(`${file}\n${mtimeMs}\n${size}`).digest('hex');
    let copy = copies.get(key);
    if (copy) {
      copies.delete(key);
    } else {
      copy = { path: null, bytes: 0 };
      copy.made = inTurn(() => convert(tool, file, key)).then(async (path) => {
        copy.bytes = (await stat(path)).size;
        copy.path = path;
        keptBytes += copy.bytes;
      });
    }
    // Used now: the last to go.
    copies.set(key, copy);
    try {
      await copy.made;
    } catch (error) {
      // It is tried again when the picture is asked for again.
      if (copies.get(key) === copy) copies.delete(key);
      throw error;
    }
    await letGoOfOld();
    return copy.path;
  }

  return { status, endings, converted };
}
