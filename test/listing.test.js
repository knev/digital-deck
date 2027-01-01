import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openChanges } from '../src/changes.js';
import { openListing } from '../src/listing.js';
import { ValidationError } from '../src/validation.js';

// Settings that say what there is to play as they are told to, and count how often they
// were asked; a count of the changes; and a clock that goes on as it is told to.
function deck(playable) {
  const asked = { times: 0 };
  const clock = { at: 5000 };
  const changes = openChanges({ start: 0 });
  const settings = { playable: async () => { asked.times += 1; return playable(asked.times); } };
  // What was found, each time the folders were looked through: as who opened the listing is told it.
  const looks = [];
  return { asked, clock, changes, looks, listing: openListing({ settings, changes, now: () => clock.at, onLook: (found) => looks.push(found) }) };
}
const a = { file: '/pictures/a.jpg', folder: 0, path: 'a.jpg' };
const b = { file: '/pictures/day 2/b.png', folder: 0, path: 'day 2/b.png' };

test('what a deck has to play is looked up when it is asked for: its pictures, each also to be found by its file, and how they are shown', async () => {
  const { listing } = deck(() => ({ pictures: [a, b], secondsPerPicture: 5, shuffle: false }));
  const { pictures, byFile, how, problem } = await listing.current();
  assert.deepEqual(pictures, [a, b]);
  assert.deepEqual([byFile.get(b.file), byFile.get('/pictures/c.jpg')], [b, undefined]);
  assert.deepEqual(how, { secondsPerPicture: 5, shuffle: false });
  assert.equal(problem, null);
});

test('it is not looked up again for a minute: the folders are not gone through at every asking', async () => {
  const { listing, asked, clock } = deck((times) => ({ pictures: times === 1 ? [a] : [a, b], shuffle: true }));
  const first = await listing.current();
  clock.at += 59_000;
  assert.equal(await listing.current(), first);
  assert.equal(asked.times, 1);
  // After a minute it is: a picture that was put into a folder is found.
  clock.at += 1000;
  assert.deepEqual((await listing.current()).pictures, [a, b]);
  assert.equal(asked.times, 2);
});

test('when something of the deck was changed, it is looked up anew at once', async () => {
  const { listing, asked, changes } = deck((times) => ({ pictures: times === 1 ? [a, b] : [a], shuffle: true }));
  await listing.current();
  changes.mark();
  assert.deepEqual((await listing.current()).pictures, [a]);
  assert.equal(asked.times, 2);
  await listing.current();
  assert.equal(asked.times, 2);
});

test('those who ask while it is being looked up are told by the one look', async () => {
  const { listing, asked } = deck(() => ({ pictures: [a], shuffle: true }));
  const [one, two, three] = await Promise.all([listing.current(), listing.current(), listing.current()]);
  assert.equal(asked.times, 1);
  assert.ok(one === two && two === three);
});

test('a deck that has nothing to show for a reason a person can put right is told with the reason, and looked at again as any other', async () => {
  const { listing, asked, changes } = deck((times) => {
    if (times === 1) throw new ValidationError('The folder /pictures does not exist. See the picture folders under Settings.');
    return { pictures: [a], shuffle: true };
  });
  const { pictures, byFile, how, problem } = await listing.current();
  assert.deepEqual([pictures, byFile.size, how, problem], [[], 0, null, 'The folder /pictures does not exist. See the picture folders under Settings.']);
  // It is not asked at every turn either.
  await listing.current();
  assert.equal(asked.times, 1);
  changes.mark();
  assert.equal((await listing.current()).problem, null);
});

test('what else goes wrong is not a state of the deck: it is passed on, and the next one who asks has it looked up again', async () => {
  const { listing, asked } = deck((times) => {
    if (times === 1) throw new Error('the settings file cannot be read');
    return { pictures: [a], shuffle: true };
  });
  await assert.rejects(listing.current(), /settings file cannot be read/);
  assert.deepEqual((await listing.current()).pictures, [a]);
  assert.equal(asked.times, 2);
});

test('who opened the listing is told what was found, each time it was looked up and not when it is told again: the sizes of the pictures are wanted then', async () => {
  const { listing, looks, clock, changes } = deck((times) => ({ pictures: times === 1 ? [a] : [a, b], shuffle: true }));
  const first = await listing.current();
  await listing.current();
  assert.deepEqual(looks, [first]);
  changes.mark();
  const second = await listing.current();
  clock.at += 60_000;
  const third = await listing.current();
  assert.deepEqual(looks, [first, second, third]);
  assert.deepEqual(looks.map((found) => found.pictures.length), [1, 2, 2]);
});
