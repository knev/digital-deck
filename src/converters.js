// Pictures of a kind that a browser cannot show (HEIC, a phone's; RAW, a camera's) are
// shown as JPEG copies. A tool of this computer makes the copy when a picture is first
// asked for, in a folder for the copies; the picture itself is only read. The same tools
// turn a picture that is to be rotated, where its file has to be written anew for that.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, statSync } from 'node:fs';
import { readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { isAnimatedGif, isAnimatedPng, isSpecialPng } from './can-lose.js';

const run = promisify(execFile);

// A tool that was run did not do what it was to do: the picture is damaged, or is of a
// kind that the tool reads or writes only as it was built elsewhere.
export class ToolFailed extends Error {}

// How good the JPEG copies are (of 100).
const QUALITY = '90';
// How long a tool may take over one picture, and over saying what it is.
const CONVERT_MS = 120_000;
const ANSWER_MS = 20_000;
// How long what was found of the tools is held to be so, before they are looked for again:
// a tool that is installed while Digital Deck runs is found without starting it anew.
const LOOK_AGAIN_MS = 60_000;
// A small HEIC picture: a tool converts HEIC if it converts this one. What a tool lists
// as readable does not say so: ImageMagick lists HEIC also where the decoder is missing.
const HEIC_SAMPLE = fileURLToPath(new URL('./heic-sample.heic', import.meta.url));
// And a small PNG: a tool rotates a kind of picture if it rotates a small one of it.
const PNG_SAMPLE = fileURLToPath(new URL('./png-sample.png', import.meta.url));

// What is said of a kind that loses something each time it is written.
const WRITTEN_AGAIN = { says: `No, it is saved again at quality ${QUALITY}.`, canLose: () => true };

// What ImageMagick is told, as magick (version 7) or convert (version 6). It has to be
// told to turn the picture the way it was taken; a RAW picture would lie on its side.
const imageMagick = (command) => ({
  command,
  args: (from, to) => [from, '-auto-orient', '-quality', QUALITY, to],
  // (A GIF that moves may have only what changes in each of its pictures: they are made
  // whole first. And its colours are to be the ones it has, not a mix of them. A quality is of the kinds that lose something as they are written.)
  rotates: ['png', 'gif', 'webp', 'avif', 'heic', 'heif'],
  rotateArgs: (from, to, degrees, ending) => [from, ...(ending === 'gif' ? ['-coalesce', '+dither'] : []), '-auto-orient', '-rotate', degrees, ...(['png', 'gif'].includes(ending) ? [] : ['-quality', QUALITY]), to],
  // Whether a picture that it rotated has lost anything, by the kind: as that was seen,
  // the picture compared with what it was. That is what is said of the kind (`says`), and
  // whether a picture, by what is in its file, can lose something (`canLose`).
  lossless: {
    PNG: { says: 'Yes, except for animated PNGs.', canLose: isAnimatedPng },
    HEIC: WRITTEN_AGAIN,
    GIF: { says: 'Yes, except that the colours of animated GIFs can change slightly.', canLose: isAnimatedGif },
    WebP: WRITTEN_AGAIN,
    AVIF: WRITTEN_AGAIN,
  },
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
    // (Not a GIF: of one that moves it would keep the first picture alone. And it does not
    // write WebP or AVIF.)
    rotates: ['png', 'heic', 'heif'],
    rotateArgs: (from, to, degrees, ending) => ['-r', degrees, ...(ending === 'png' ? [] : ['-s', 'formatOptions', QUALITY]), from, '--out', to],
    lossless: {
      PNG: { says: 'Yes, for normal PNGs (not for animated, 16-bit or partly transparent ones).', canLose: isSpecialPng },
      HEIC: WRITTEN_AGAIN,
    },
    isIt: async () => true,
    // It lists the kinds it reads.
    readsRaw: async (ask) => /raw-image/.test(await ask(['--formats'])),
  },
  imageMagick('magick'),
  imageMagick('convert'),
];

// What a kind needs is said for the system that Digital Deck runs on: by the name that
// Node.js has for it, and for any system that is none of those (`other`). A command in it
// is between backticks, for the page to show it as one.
const PART_OF_MACOS = 'sips, which is part of macOS: there is nothing to install.';
const needsOn = (platform, needs) => (Object.hasOwn(needs, platform) ? needs[platform] : needs.other);
// The kinds that are converted: the endings of their files, what they need where no tool
// converts them (by the system), and how a tool is seen to convert them.
const KINDS = [
  {
    name: 'HEIC',
    endings: ['heic', 'heif'],
    needs: {
      darwin: PART_OF_MACOS,
      linux: 'ImageMagick and the decoder for HEIC: `sudo apt install imagemagick libheif-plugin-libde265` (before Ubuntu 24.04 there is no such package for the decoder, and no need of it: leave it out).',
      other: 'ImageMagick, built with what reads HEIC.',
    },
    convertedBy: (tool, { convertsSample }) => convertsSample(tool),
  },
  {
    name: 'RAW',
    endings: ['dng', 'cr2', 'cr3', 'nef', 'nrw', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw'],
    needs: {
      darwin: PART_OF_MACOS,
      linux: 'an ImageMagick that was built with LibRaw, as it is from Ubuntu 24.04 and Debian 13 on: `sudo apt install imagemagick`',
      other: 'ImageMagick, built with LibRaw.',
    },
    convertedBy: (tool, { ask }) => tool.readsRaw(ask(tool)),
  },
];

// The kinds that a tool writes anew to rotate them: the endings of their files, how the
// bytes of such a file are seen to be one, a small one to try a tool with (where there is
// none, the tool makes one), and what it takes where no tool does it. (A JPEG takes no
// tool: see turn-jpeg.js. And RAW no tool writes.) `best` names the tools that do it better
// than the others: they are tried first. A PNG is so with ImageMagick, which keeps its 16
// bits and what is partly transparent in it as they are, and sips does not.
const starts = (from, ...words) => (bytes) => words.includes(bytes.toString('latin1', from, from + words[0].length));
const IMAGEMAGICK = {
  darwin: 'ImageMagick: `brew install imagemagick` (sips, which is part of macOS, does not do it).',
  linux: 'ImageMagick: `sudo apt install imagemagick`',
  other: 'ImageMagick.',
};
const ROTATED = [
  { name: 'PNG', endings: ['png'], best: ['magick', 'convert'], isOne: starts(1, 'PNG'), sample: PNG_SAMPLE, needs: { ...IMAGEMAGICK, darwin: PART_OF_MACOS } },
  {
    name: 'HEIC',
    endings: ['heic', 'heif'],
    isOne: starts(4, 'ftyp'),
    sample: HEIC_SAMPLE,
    needs: {
      darwin: PART_OF_MACOS,
      linux: 'ImageMagick with what reads HEIC and what writes it: `sudo apt install imagemagick libheif-plugin-libde265 libheif-plugin-x265` (from Ubuntu 24.04 and Debian 13 on).',
      other: 'ImageMagick, built with what reads and writes HEIC.',
    },
  },
  { name: 'GIF', endings: ['gif'], isOne: starts(0, 'GIF8'), needs: IMAGEMAGICK },
  { name: 'WebP', endings: ['webp'], isOne: starts(8, 'WEBP'), needs: IMAGEMAGICK },
  {
    name: 'AVIF',
    endings: ['avif'],
    isOne: starts(4, 'ftypavif', 'ftypavis'),
    needs: {
      ...IMAGEMAGICK,
      linux: 'ImageMagick with what reads AVIF and what writes it: `sudo apt install imagemagick libheif-plugin-aomdec libheif-plugin-aomenc` (from Ubuntu 24.04 and Debian 13 on).',
      other: 'ImageMagick, built with what reads and writes AVIF.',
    },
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
// are kept. `now` gives the time, in milliseconds. `platform` is the system that Digital
// Deck runs on, by the name that Node.js has for it: what a kind needs is said for that one.
export function openConverters({ searchPath, directory, maxBytes = 256 * 1024 * 1024, now = Date.now, platform = process.platform }) {
  // One at a time: converting a RAW picture takes much of a computer's memory, and the
  // pages of several screens may ask at once.
  let last = Promise.resolve();
  function inTurn(work) {
    const turn = last.then(work);
    last = turn.catch(() => {});
    return turn;
  }

  // Has a tool write what it makes of the picture `from` into the folder of the copies,
  // as `to`, and gives where that is: `args` is what the tool is told, given the picture
  // and what to write, and `doing` is what that is, for saying that it failed. `name` is
  // a name that nothing else there has. The tool is handed the picture under a plain name, as a link beside the copy:
  // to some tools a name is more than a name (ImageMagick reads * and ? in one as "every
  // file such as", and what is in brackets as a choice of what to read).
  async function make(tool, from, name, to, args, doing) {
    const link = join(directory, `${name}.${endingOf(from)}`);
    const copy = join(directory, to);
    try {
      await symlink(from, link);
      await run(tool.path, args(link, copy), { timeout: CONVERT_MS });
      if (!((await stat(copy)).size > 0)) throw new Error('it wrote an empty file');
      return copy;
    } catch (error) {
      await rm(copy, { force: true });
      throw new ToolFailed(`${tool.path} could not ${doing} ${from}: ${(error.stderr || error.message).trim()}`);
    } finally {
      await rm(link, { force: true });
    }
  }

  // Makes the JPEG copy called `name` of the picture `from` with a tool, and gives where it is.
  const convert = (tool, from, name) => make(tool, from, name, `${name}.jpg`, tool.args, 'convert');

  // Looks for the tools, and gives those that are on this computer, in their order
  // (`there`), and what converts each kind: the tool by the name of the kind (`byKind`).
  // Of several tools the first that is seen to convert a kind does.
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
    const there = [];
    for (const { command, ...how } of TOOLS) {
      const path = onPath(command, searchPath);
      if (path === null) continue;
      const tool = { ...how, command, path };
      if (!(await tool.isIt(ask(tool)))) continue;
      there.push(tool);
      for (const kind of KINDS) {
        if (!byKind.has(kind.name) && await kind.convertedBy(tool, { ask, convertsSample })) byKind.set(kind.name, tool);
      }
    }
    return { there, byKind };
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
    const { byKind } = await found();
    return {
      kinds: KINDS.map(({ name, endings, needs }) => ({ name, endings, tool: byKind.get(name)?.path ?? null, needs: needsOn(platform, needs) })),
      directory,
      maxBytes,
    };
  }

  // The endings of the pictures that are converted here now.
  async function endings() {
    const { byKind } = await found();
    return KINDS.filter((kind) => byKind.has(kind.name)).flatMap((kind) => kind.endings);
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
    const tool = kind && (await found()).byKind.get(kind.name);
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

  // The picture `from`, of the kind `kind`, turned by a tool: what its file is to hold
  // then. `name` is a name that nothing else in the folder of the copies has; nothing is
  // kept there. (What was written is looked at: a tool that does not know a kind may
  // write another one under its name.)
  async function rotateWith(tool, kind, from, name, degrees, ending = endingOf(from)) {
    const made = await make(tool, from, name, `${name}-done.${ending}`, (link, to) => tool.rotateArgs(link, to, degrees, ending), 'rotate');
    try {
      const bytes = await readFile(made);
      if (!kind.isOne(bytes)) throw new ToolFailed(`${tool.path} could not rotate ${from}: what it wrote is no ${kind.name}`);
      return bytes;
    } finally {
      await rm(made, { force: true });
    }
  }

  // Whether a tool turns pictures of a kind, seen by having it turn one: the sample of the
  // kind, or, where there is none, the PNG one, written as that kind and then turned.
  async function rotatesSample(tool, kind) {
    if (!tool.rotates.includes(kind.endings[0])) return false;
    const [ending] = kind.endings;
    const written = join(directory, `rotated-sample.${ending}`);
    try {
      if (kind.sample !== undefined) {
        await rotateWith(tool, kind, kind.sample, 'sample', '90');
      } else {
        await writeFile(written, await rotateWith(tool, kind, PNG_SAMPLE, 'sample', '90', ending));
        await rotateWith(tool, kind, written, 'sample-again', '90');
      }
      return true;
    } catch (error) {
      if (!(error instanceof ToolFailed)) throw error;
      return false;
    } finally {
      await rm(written, { force: true });
    }
  }

  // The tool that rotates each kind, by the name of the kind: the first that is seen to,
  // those that do it best before the others.
  // It is looked for when it is asked for, and again after a while, as the tools are.
  let lookedForRotating = null;
  function rotatingFound() {
    if (lookedForRotating === null || now() - lookedForRotating.at >= LOOK_AGAIN_MS) {
      const look = async () => {
        const { there } = await found();
        return inTurn(async () => {
          const byKind = new Map();
          for (const kind of ROTATED) {
            const isBest = ({ command }) => kind.best?.includes(command) ?? false;
            for (const tool of [...there.filter(isBest), ...there.filter((each) => !isBest(each))]) {
              if (!byKind.has(kind.name) && await rotatesSample(tool, kind)) byKind.set(kind.name, tool);
            }
          }
          return byKind;
        });
      };
      lookedForRotating = { at: now(), tools: look() };
    }
    return lookedForRotating.tools;
  }

  // The kinds that take a tool to be rotated, each with the one that does it here (null
  // when none does), whether that loses nothing of the picture (null likewise), and what it
  // needs, for the Settings page.
  async function rotating() {
    const byKind = await rotatingFound();
    return ROTATED.map(({ name, endings, needs }) => ({ name, endings, tool: byKind.get(name)?.path ?? null, lossless: byKind.get(name)?.lossless[name].says ?? null, needs: needsOn(platform, needs) }));
  }

  // The picture at `file`, turned a quarter in `direction` ('left' or 'right') and of the
  // kind it was: what its file is to hold then (`bytes`), and whether it can have lost
  // something by it (`lossy`). Null where no tool of this computer
  // rotates pictures of that kind (none writes RAW).
  let turns = 0;
  async function rotated(file, direction) {
    const kind = ROTATED.find((each) => each.endings.includes(endingOf(file)));
    const tool = kind && (await rotatingFound()).get(kind.name);
    if (!tool) return null;
    turns += 1;
    const name = `rotated-${turns}`;
    const lossy = tool.lossless[kind.name].canLose(await readFile(file));
    return { bytes: await inTurn(() => rotateWith(tool, kind, file, name, direction === 'right' ? '90' : '270')), lossy };
  }

  return { status, endings, converted, rotating, rotated };
}
