import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openConverters } from '../src/converters.js';
import { FAKES, addTools, asked, folderOfTools } from './fake-tools.js';

// A computer with the tools named, a folder for the copies that is empty, and a folder of pictures.
function computer({ tools = {}, ...options } = {}) {
  const bin = folderOfTools(tools);
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'deck-converted-')));
  const pictures = realpathSync(mkdtempSync(join(tmpdir(), 'deck-originals-')));
  // A picture of the name given, which holds `content`.
  const picture = (name, content = `the picture ${name}`) => {
    writeFileSync(join(pictures, name), content);
    return join(pictures, name);
  };
  return { bin, directory, pictures, picture, converters: openConverters({ searchPath: bin, directory, ...options }) };
}
// What converts each kind: its name and the tool, as [['HEIC', tool], ['RAW', tool]].
const toolsOf = async (converters) => (await converters.status()).kinds.map(({ name, tool }) => [name, tool]);
// The times a stand-in was asked to convert a picture (and not what it is or what it reads).
const conversions = (bin, name) => asked(bin, name).filter((line) => / --out |-auto-orient/.test(line));

test('where no tool is found nothing is converted, and each kind says what it needs', async () => {
  const { converters } = computer();
  const { kinds } = await converters.status();
  assert.deepEqual(kinds.map(({ name, tool }) => [name, tool]), [['HEIC', null], ['RAW', null]]);
  assert.deepEqual(await converters.endings(), []);
});

test('what a kind needs is said for the system that Digital Deck runs on, and for no other', async () => {
  const says = { darwin: [/sips|brew install/, /apt install|Linux/], linux: [/apt install imagemagick/, /sips|brew|macOS/], freebsd: [/ImageMagick/, /sips|brew|apt/] };
  for (const [platform, [said, unsaid]] of Object.entries(says)) {
    const { converters } = computer({ platform });
    for (const kind of [...(await converters.status()).kinds, ...await converters.rotating()]) {
      assert.match(kind.needs, said, `${platform} ${kind.name}`);
      assert.doesNotMatch(kind.needs, unsaid, `${platform} ${kind.name}`);
    }
  }
});

test('the kinds are HEIC, by its two endings, and RAW, by the endings that cameras write', async () => {
  const { kinds } = await computer().converters.status();
  assert.deepEqual(kinds[0].endings, ['heic', 'heif']);
  for (const ending of ['dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2']) assert.ok(kinds[1].endings.includes(ending), ending);
});

test('sips, where there is one, converts both kinds', async () => {
  const { converters, bin } = computer({ tools: { sips: FAKES.sips() } });
  assert.deepEqual(await toolsOf(converters), [['HEIC', join(bin, 'sips')], ['RAW', join(bin, 'sips')]]);
  assert.deepEqual(await converters.endings(), (await converters.status()).kinds.flatMap((kind) => kind.endings));
});

test('ImageMagick converts both kinds, as magick or, an older one, as convert', async () => {
  for (const name of ['magick', 'convert']) {
    const { converters, bin } = computer({ tools: { [name]: FAKES.imageMagick() } });
    assert.deepEqual(await toolsOf(converters), [['HEIC', join(bin, name)], ['RAW', join(bin, name)]], name);
  }
});

test('a tool that lists HEIC and cannot decode it does not convert HEIC', async () => {
  const { converters, bin } = computer({ tools: { magick: FAKES.imageMagick({ heic: false }) } });
  assert.deepEqual(await toolsOf(converters), [['HEIC', null], ['RAW', join(bin, 'magick')]]);
  assert.deepEqual(await converters.endings(), (await converters.status()).kinds[1].endings);
});

test('an ImageMagick without its RAW part does not convert RAW, whatever it lists', async () => {
  // Built without it, though it lists the formats (as on Ubuntu 22.04); and built with it, without the part that reads them.
  for (const without of [{ delegates: 'bzlib heic jpeg tiff' }, { formats: ['HEIC'] }]) {
    const { converters, bin } = computer({ tools: { magick: FAKES.imageMagick(without) } });
    assert.deepEqual(await toolsOf(converters), [['HEIC', join(bin, 'magick')], ['RAW', null]], JSON.stringify(without));
  }
});

test('a program called convert that is not ImageMagick is left alone', async () => {
  const { converters, bin } = computer({ tools: { convert: FAKES.otherConvert() } });
  assert.deepEqual(await toolsOf(converters), [['HEIC', null], ['RAW', null]]);
  assert.deepEqual(asked(bin, 'convert'), ['-version']);
});

test('of several tools the first that can convert a kind does: sips, then magick, then convert', async () => {
  const all = computer({ tools: { sips: FAKES.sips(), magick: FAKES.imageMagick(), convert: FAKES.imageMagick() } });
  assert.deepEqual(await toolsOf(all.converters), [['HEIC', join(all.bin, 'sips')], ['RAW', join(all.bin, 'sips')]]);
  const split = computer({ tools: { sips: FAKES.sips({ raw: false }), magick: FAKES.imageMagick({ heic: false }), convert: FAKES.imageMagick() } });
  assert.deepEqual(await toolsOf(split.converters), [['HEIC', join(split.bin, 'sips')], ['RAW', join(split.bin, 'magick')]]);
});

test('looking for the tools leaves nothing in the folder of the copies', async () => {
  const { converters, directory } = computer({ tools: { sips: FAKES.sips(), magick: FAKES.imageMagick() } });
  await converters.status();
  assert.deepEqual(readdirSync(directory), []);
});

test('the tools are looked for again after a minute, not at every question', async () => {
  let time = 1000;
  const { converters, bin } = computer({ now: () => time });
  assert.deepEqual(await toolsOf(converters), [['HEIC', null], ['RAW', null]]);
  addTools(bin, { sips: FAKES.sips() });
  time += 59_000;
  assert.deepEqual(await toolsOf(converters), [['HEIC', null], ['RAW', null]]);
  time += 2_000;
  assert.deepEqual(await toolsOf(converters), [['HEIC', join(bin, 'sips')], ['RAW', join(bin, 'sips')]]);
});

test('a picture is converted to a JPEG in the folder of the copies, and not again while the copy is kept', async () => {
  const { converters, bin, directory, picture } = computer({ tools: { sips: FAKES.sips() } });
  const original = picture('beach.HEIC');
  const copy = await converters.converted(original);
  assert.deepEqual([dirname(copy), copy.endsWith('.jpg')], [directory, true]);
  assert.equal(readFileSync(copy, 'utf8'), 'JPEG by sips:the picture beach.HEIC');
  assert.equal(await converters.converted(original), copy);
  assert.equal(conversions(bin, 'sips').length, 2, 'the picture of the test for HEIC, and this one once');
  // Nothing but the copy is in the folder, and the picture itself is as it was.
  assert.deepEqual(readdirSync(directory), [copy.slice(directory.length + 1)]);
  assert.equal(readFileSync(original, 'utf8'), 'the picture beach.HEIC');
});

test('ImageMagick is told to turn a picture the way it was taken', async () => {
  const { converters, bin, picture } = computer({ tools: { magick: FAKES.imageMagick() } });
  const copy = await converters.converted(picture('boat.nef'));
  assert.equal(readFileSync(copy, 'utf8'), 'JPEG by magick:the picture boat.nef');
  assert.match(conversions(bin, 'magick').at(-1), /^\S+\.nef -auto-orient -quality 90 \S+\.jpg$/);
});

test('a picture whose name a tool would read as something else is handed over under a plain name', async () => {
  const { converters, bin, picture } = computer({ tools: { magick: FAKES.imageMagick() } });
  const copy = await converters.converted(picture('all of *?[0] @home %d.CR2'));
  assert.equal(readFileSync(copy, 'utf8'), 'JPEG by magick:the picture all of *?[0] @home %d.CR2');
  assert.match(conversions(bin, 'magick').at(-1), /^[\w/.-]+\.cr2 -auto-orient -quality 90 [\w/.-]+\.jpg$/);
});

test('a picture that has changed is converted again', async () => {
  const { converters, bin, picture } = computer({ tools: { sips: FAKES.sips() } });
  const original = picture('beach.heic', 'as it was');
  const before = await converters.converted(original);
  writeFileSync(original, 'as it is now');
  utimesSync(original, new Date(), new Date(Date.now() + 5000));
  const after = await converters.converted(original);
  assert.notEqual(after, before);
  assert.equal(readFileSync(after, 'utf8'), 'JPEG by sips:as it is now');
  assert.equal(conversions(bin, 'sips').length, 3);
});

test('a picture that cannot be converted is an error that names it and says what the tool said, and leaves nothing behind', async () => {
  const { converters, directory, picture } = computer({ tools: { sips: FAKES.sips() } });
  const original = picture('broken.heic', 'this cannot be read');
  await assert.rejects(converters.converted(original), (error) => error.message.includes(original) && /sips.*cannot be read/s.test(error.message));
  assert.deepEqual(readdirSync(directory), []);
  // It is tried again when it is asked for again: it may have been put right.
  writeFileSync(original, 'put right');
  assert.equal(readFileSync(await converters.converted(original), 'utf8'), 'JPEG by sips:put right');
});

test('a picture of a kind that no tool here converts is an error', async () => {
  const { converters, picture } = computer({ tools: { magick: FAKES.imageMagick({ heic: false }) } });
  await assert.rejects(converters.converted(picture('beach.heic')), /no tool/i);
  await assert.rejects(converters.converted(picture('notes.txt')), /no tool/i);
});

test('the copies that are kept are limited: those longest unused go first, the last one made always stays', async () => {
  // Each copy is the 13 letters "JPEG by sips:" and its picture: 1013 bytes. Two fit, three do not.
  const { converters, bin, picture } = computer({ tools: { sips: FAKES.sips() }, maxBytes: 2100 });
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => picture(`${name}.heic`, name.repeat(1000)));
  const copyOfA = await converters.converted(a);
  const copyOfB = await converters.converted(b);
  const copyOfC = await converters.converted(c);
  assert.deepEqual([copyOfA, copyOfB, copyOfC].map(existsSync), [false, true, true]);
  // B is used, so C is now the one longest unused.
  await converters.converted(b);
  const copyOfD = await converters.converted(d);
  assert.deepEqual([copyOfB, copyOfC, copyOfD].map(existsSync), [true, false, true]);
  // A copy that is gone is made again when its picture is asked for.
  const made = conversions(bin, 'sips').length;
  assert.equal(readFileSync(await converters.converted(a), 'utf8'), `JPEG by sips:${'a'.repeat(1000)}`);
  assert.equal(conversions(bin, 'sips').length, made + 1);
  // One copy that is larger than all that may be kept still stays, for as long as it is the last.
  const large = await converters.converted(picture('large.heic', 'L'.repeat(5000)));
  assert.equal(existsSync(large), true);
});

test('pictures are converted one at a time', async () => {
  const { converters, bin, picture } = computer({ tools: { sips: FAKES.sips() } });
  await Promise.all(['a', 'b', 'c', 'd'].map((name) => converters.converted(picture(`${name}.heic`))));
  assert.equal(conversions(bin, 'sips').length, 5);
  assert.equal(asked(bin, 'sips').includes('TWO AT ONCE'), false);
});

test('a picture asked for twice at once is converted once', async () => {
  const { converters, bin, picture } = computer({ tools: { sips: FAKES.sips() } });
  const original = picture('beach.heic');
  const [first, second] = await Promise.all([converters.converted(original), converters.converted(original)]);
  assert.equal(first, second);
  assert.equal(conversions(bin, 'sips').length, 2);
});

test('with the tools comes where the copies are kept and how much of them', async () => {
  const { converters, directory } = computer({ maxBytes: 5000 });
  const { directory: said, maxBytes } = await converters.status();
  assert.deepEqual([said, maxBytes], [directory, 5000]);
  // A folder for the copies that is not there is an error, not a place to make.
  rmSync(directory, { recursive: true });
  const { converters: without, picture } = computer({ tools: { sips: FAKES.sips() } });
  rmSync((await without.status()).directory, { recursive: true });
  await assert.rejects(without.converted(picture('beach.heic')));
});

// ---- Rotating a picture that has to be written anew for it ----

const rotatingOf = async (converters) => Object.fromEntries((await converters.rotating()).map(({ name, tool }) => [name, tool]));

test('what rotates each kind is said as it was seen: sips rotates PNG and HEIC, ImageMagick the kinds that it writes, and for the others is said what it takes', async () => {
  const mac = computer({ tools: { sips: FAKES.sips() } });
  const sips = join(mac.bin, 'sips');
  assert.deepEqual(await rotatingOf(mac.converters), { PNG: sips, HEIC: sips, GIF: null, WebP: null, AVIF: null });
  // Both: what sips does not rotate, ImageMagick does, and PNG, which it does better.
  const both = computer({ tools: { sips: FAKES.sips(), magick: FAKES.imageMagick() } });
  const [first, second] = [join(both.bin, 'sips'), join(both.bin, 'magick')];
  assert.deepEqual(await rotatingOf(both.converters), { PNG: second, HEIC: first, GIF: second, WebP: second, AVIF: second });
  assert.deepEqual(await rotatingOf(computer().converters), { PNG: null, HEIC: null, GIF: null, WebP: null, AVIF: null });
});

test('a tool that writes another kind under the name of one, or that fails on it, is not taken to rotate that kind', async () => {
  const { bin, converters } = computer({ tools: { magick: FAKES.imageMagick({ writes: ['png', 'gif', 'heic'], heic: false }) } });
  const magick = join(bin, 'magick');
  assert.deepEqual(await rotatingOf(converters), { PNG: magick, HEIC: null, GIF: magick, WebP: null, AVIF: null });
});

test('trying the tools leaves nothing in the folder of the copies', async () => {
  const { converters } = computer({ tools: { magick: FAKES.imageMagick({ writes: ['png', 'gif'] }) } });
  const { directory } = await converters.status();
  await converters.rotating();
  assert.deepEqual(readdirSync(directory), []);
});

test('whether rotating loses anything of a picture is said of the tool that does it, and of none where there is none', async () => {
  const losslessOf = async (tools) => Object.fromEntries((await computer({ tools }).converters.rotating()).map(({ name, lossless }) => [name, lossless]));
  const again = 'No, it is saved again at quality 90.';
  const sips = await losslessOf({ sips: FAKES.sips() });
  assert.match(sips.PNG, /^Yes, for normal PNGs/);
  assert.deepEqual([sips.HEIC, sips.GIF, sips.WebP, sips.AVIF], [again, null, null, null]);
  const magick = await losslessOf({ magick: FAKES.imageMagick() });
  assert.match(magick.PNG, /^Yes, except for animated/);
  assert.match(magick.GIF, /^Yes, except/);
  assert.deepEqual([magick.HEIC, magick.WebP, magick.AVIF], [again, again, again]);
});
