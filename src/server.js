// Digital Deck's HTTP server: the page of the decks at /, and for each deck, at the
// address that is its name (/personal/), its pages and what they ask for.
//
// A deck with a PIN is locked or unlocked, for everyone (see decks.js). Locked, it
// answers nothing that is asked of it, its pictures included. Its pages themselves are
// open: they hold nothing of the deck, and ask for the PIN, which unlocks the deck for
// every page of it, on every device.
import { displayOf } from './deck-settings.js';
import { WrongPin, noDeckCalled } from './decks.js';
import { HttpError, asset, createHttpServer, readJson } from './http.js';
import { invalid } from './validation.js';

const own = (relative) => asset(relative, import.meta.url);

// The files the browser may fetch, whichever deck they are for.
const STATIC = {
  // The decks: where one is added and one is taken away.
  '/': own('../public/decks.html'),
  '/decks.js': own('../public/decks.js'),
  '/missing.js': own('../public/missing.js'),
  '/deck.js': own('../public/deck.js'),
  '/controls.js': own('../public/controls.js'),
  '/motion.js': own('../public/motion.js'),
  '/stage.js': own('../public/stage.js'),
  '/fit.js': own('../public/fit.js'),
  '/settings.js': own('../public/settings.js'),
  '/browse.js': own('../public/browse.js'),
  '/round.js': own('../public/round.js'),
  '/view.js': own('../public/view.js'),
  '/duration.js': own('../public/duration.js'),
  '/ui.js': own('../public/ui.js'),
  '/style.css': own('../public/style.css'),
  '/favicon.svg': own('../public/favicon.svg'),
};

// The pages of a deck, by what follows the deck's name in their address.
const PAGES = {
  // The page of the deck: the one page its pictures are shown on. Its address never
  // changes: the pictures are changed in the page, and nothing leads on from it.
  '': own('../public/index.html'),
  settings: own('../public/settings.html'),
  // One picture by itself, with the file it is: what Open on the Settings page shows.
  view: own('../public/view.html'),
  // What the deck is as an app on a phone's or a tablet's home screen: one without the
  // browser around it. (It starts where it lies, which is the deck's address.)
  'manifest.webmanifest': own('../public/manifest.webmanifest'),
};

// The page for a person who went to an address at which there is nothing: a deck that is
// not there, a page that a deck has not got. It says so, and lists the decks there are.
const NOTHING_HERE = own('../public/missing.html');

// The picture that an address names: its folder (its place among the folders that are
// set) and its path in that folder.
const namedBy = (url) => {
  const folder = url.searchParams.get('folder') ?? '';
  return { folder: /^\d+$/.test(folder) ? Number(folder) : null, path: url.searchParams.get('path') ?? '' };
};

// `decks` are the decks, each with its settings, its playing, and what was on screen
// last (see decks.js); `version` is the version that runs, and `started` when it was
// started, in milliseconds: a page of a deck that is open is told both, and loads itself
// anew when one of them is another than it was. A page is of the app it was loaded
// from, and an app that was started anew may be another than that one, though its
// version is the same.
export function createServer({ decks, version, started = Date.now() }) {
  // The decks, as the page at / lists them: each by its name, with whether it has a PIN,
  // and whether it is locked.
  const listed = () => ({ decks: decks.names().map((name) => ({ name, hasPin: decks.hasPin(name), locked: decks.locked(name) })) });

  // What is done with a PIN that was given: a wrong one is answered with "401".
  async function withPin(work) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof WrongPin)) throw error;
      return [401, { error: error.message }];
    }
  }

  // A route of a deck: its handler is given the deck that the address names, with what
  // there is to say of the addresses of its pictures. A deck that is locked answers
  // nothing, unless the route is `open` to everyone.
  const ofDeck = (handler, { open = false } = {}) => (req, url, { deck: name }) => {
    const deck = decks.get(name);
    if (deck === null) throw new HttpError(404, noDeckCalled(name));
    // (With how many digits the PIN has: the page that asks for it unlocks at the last
    // of them, without Enter. It is told to whoever asks a deck that is locked.)
    if (!open && decks.locked(name)) return [401, { error: `The deck ${name} asks for its PIN`, locked: true, pinLength: decks.pinLength(name) }];
    // Where the pictures of this deck are to be had, and the address of one of them.
    const pictureAt = `/${name}/api/picture`;
    // (One that was rotated has another address than before, with when that was: a page
    // that shows a picture does not ask for it again at the address it has it from.)
    const addressOf = ({ file, folder, path }) => {
      const rotated = deck.settings.rotatedAt(file);
      return `${pictureAt}?${new URLSearchParams({ folder, path, ...(rotated === null ? {} : { rotated }) })}`;
    };
    // A picture as the pages are given it: the file it is, and the address it is to be
    // had at (none, when it is not a picture of the folders any more).
    const withAddress = ({ file, folder, path }) => ({ file, picture: folder === null ? null : addressOf({ file, folder, path }) });
    return handler({ ...deck, pictureAt, addressOf, withAddress }, req, url);
  };
  // An excluded picture as the Settings page is given it: as any picture, and with the
  // lists that name it, each as the file it is.
  const excludedWith = (withAddress) => (picture) => ({ ...withAddress(picture), lists: picture.lists });
  // The settings as the Settings page is given them: with whether the deck has a PIN, never the PIN.
  const described = ({ excluded, ...others }, { name, withAddress }) => ({ ...others, excluded: excluded.map(excludedWith(withAddress)), hasPin: decks.hasPin(name) });
  // The pictures of a deck that are excluded now.
  const excludedOf = async ({ settings, withAddress }) => ({ excluded: (await settings.excluded()).map(excludedWith(withAddress)) });

  // What there is to play of a deck, as its playing is given it (see playing.js): the
  // pictures, each as the file it is, and what is set of the deck, as it is.
  const playableOf = ({ pictures, how }) => ({ pictures: pictures.map((picture) => picture.file), how });
  // How a deck is played, as a page that shows it is told: `act` is what is done with
  // its playing, and gives how it is played then. The picture that is on screen is told
  // as the address it is to be had at (and so is the one beside it, where two are on
  // screen), with how the deck is shown on a screen, as it is set (`display`: which of
  // the settings that is, the settings say, see deck-settings.js). And the version
  // that runs is told, with when it was started: a page that was loaded from another
  // version, or from the app as it ran before it was started anew, loads itself anew. A
  // deck that has nothing to show for a reason a person can put right says the reason,
  // with "400".
  async function played({ listing, playing, addressOf }, act) {
    const found = await listing.current();
    if (found.problem !== null) invalid(found.problem);
    playing.take(playableOf(found));
    const { picture, pair, ...others } = act(playing);
    return {
      version,
      started,
      picture: picture === null ? null : addressOf(found.byFile.get(picture)),
      pair: pair === null ? null : { ...pair, picture: addressOf(found.byFile.get(pair.picture)) },
      ...others,
      display: displayOf(found.how),
    };
  }

  const routes = {
    // The pages ask for it again and again: with another version the page of a deck loads itself anew.
    'GET /api/version': () => [200, { version }],
    'GET /api/decks': () => [200, listed()],
    'POST /api/decks': async (req) => {
      decks.add((await readJson(req))?.name);
      return [200, listed()];
    },
    // Gives a deck another name, which is another address. (A deck with a PIN is renamed
    // only with its PIN.)
    'PUT /api/decks': async (req) => {
      const { name, newName, pin } = (await readJson(req)) ?? {};
      return withPin(async () => {
        await decks.rename(name, newName, pin);
        return [200, listed()];
      });
    },
    // (A deck with a PIN is taken away only with its PIN.)
    'DELETE /api/decks': async (req) => {
      const { name, pin } = (await readJson(req)) ?? {};
      return withPin(async () => {
        await decks.remove(name, pin);
        return [200, listed()];
      });
    },

    // The address of a deck without the / at its end leads to the one with it: what its
    // page names beside itself (its settings, what it asks for) is found from there.
    'GET /:deck': ofDeck(({ name }, req, url) => [308, {}, { location: `/${name}/${url.search}` }], { open: true }),
    'GET /:deck/': ofDeck(() => [200, PAGES['']], { open: true }),
    'GET /:deck/:page': ofDeck((deck, req, url, page = url.pathname.split('/')[2]) => {
      if (!Object.hasOwn(PAGES, page)) throw new HttpError(404, 'Not found');
      return [200, PAGES[page]];
    }, { open: true }),

    // How a deck stands: whether it has a PIN, whether it is locked, and how long it is
    // until it locks by itself. It is told to everyone: a page that asks for the PIN asks
    // this meanwhile, and goes on by itself once the deck is unlocked elsewhere.
    'GET /:deck/api/lock': ofDeck(({ name }) => [200, decks.lockState(name)], { open: true }),
    // Unlocks a deck with its PIN, and locks it, which takes no PIN: for everyone, for
    // every page of the deck on every device. Each answers with how the deck stands then.
    'POST /:deck/api/unlock': ofDeck(async ({ name }, req) => {
      const pin = (await readJson(req))?.pin;
      return withPin(async () => {
        await decks.unlock(name, pin);
        return [200, decks.lockState(name)];
      });
    }, { open: true }),
    'POST /:deck/api/lock': ofDeck(({ name }) => {
      decks.lock(name);
      return [200, decks.lockState(name)];
    }, { open: true }),
    // Puts a PIN in front of the deck, or another in the place of the one it has, and
    // takes the PIN away: each answers with how the deck stands then. A deck that has a
    // PIN wants it for both (`current`): it is open to everyone while it is unlocked.
    'PUT /:deck/api/pin': ofDeck(async ({ name }, req) => {
      const { pin, current } = (await readJson(req)) ?? {};
      return withPin(async () => {
        await decks.setPin(name, pin, current);
        return [200, decks.lockState(name)];
      });
    }),
    'DELETE /:deck/api/pin': ofDeck(async ({ name }, req) => {
      const current = (await readJson(req))?.current;
      return withPin(async () => {
        await decks.removePin(name, current);
        return [200, decks.lockState(name)];
      });
    }),

    'GET /:deck/api/settings': ofDeck(async (deck) => [200, described(await deck.settings.describe(), deck)]),
    'PUT /:deck/api/settings': ofDeck(async (deck, req) => [200, described(await deck.settings.set(await readJson(req)), deck)]),
    // Looks into a folder of this computer, for the Settings page to choose one by going
    // to it: the folder that `in` names by its full path, or where looking starts.
    'GET /:deck/api/folders': ofDeck(async ({ settings }, req, url) => [200, await settings.foldersIn(url.searchParams.get('in') ?? '')]),
    // What a screen of the deck asks, every second: the picture that is on screen now.
    // The deck is played here, for all its screens (see playing.js), and it is at this
    // asking that the next picture comes when the time of one is up.
    'GET /:deck/api/playing': ofDeck(async (deck) => [200, await played(deck, (playing) => {
      playing.tick();
      return playing.state();
    })]),
    // A press on a control of the pictures (pause, play, previous or next), from a screen
    // of the deck or from its Settings page, for every screen that shows it: the answer
    // is how the deck is played from then. And whether its pictures are held, which the
    // Settings page asks, and which moves nothing on.
    'POST /:deck/api/controls': ofDeck(async (deck, req) => {
      const control = (await readJson(req))?.control;
      return [200, await played(deck, (playing) => playing.press(control))];
    }),
    'GET /:deck/api/controls': ofDeck(({ playing }) => [200, { paused: playing.state().paused }]),
    // The deck as the Settings page draws it, a square for each picture: every picture in
    // its order, as the file it is, with how often it came up, whether it was shown in the
    // round that is on, and whether it is on screen now. (A deck that has nothing to show
    // for a problem with a folder, which the page says where the folders are, has none.)
    // With them, the time of the picture that is on screen, for its square to fill as it
    // runs out: how much of it is left, of how much, in milliseconds. None where no time
    // runs: no picture is on screen, or the pictures are held.
    'GET /:deck/api/map': ofDeck(async ({ listing, playing }) => {
      const found = await listing.current();
      if (found.problem !== null) return [200, { pictures: [], time: null }];
      playing.take(playableOf(found));
      const { left } = playing.state();
      return [200, { pictures: playing.map(), time: left === null ? null : { left, of: found.how.secondsPerPicture * 1000 } }];
    }),
    // What there is to show: the address of every picture, and how they are shown.
    'GET /:deck/api/deck': ofDeck(async ({ settings, addressOf }) => {
      const { pictures, ...how } = await settings.deck();
      return [200, { pictures: pictures.map(addressOf), ...how }];
    }),
    'GET /:deck/api/picture': ofDeck(async ({ settings }, req, url) => {
      const { folder, path } = namedBy(url);
      const file = await settings.picture(folder, path);
      if (!file) throw new HttpError(404, 'No such picture');
      return [200, file];
    }),
    // The picture that a file is: the file, and the address to have the picture at.
    'GET /:deck/api/picture-of': ofDeck(async ({ settings, withAddress }, req, url) => {
      const [picture] = await settings.pictures([url.searchParams.get('file') ?? '']);
      if (picture.folder === null) throw new HttpError(404, `${picture.file} is not a picture of the folders that are set`);
      return [200, withAddress(picture)];
    }),
    // The pictures that were on screen last in the deck, the latest first, for its
    // Settings page: the few latest of those that are still pictures of the deck. One
    // that is not (it was deleted, or excluded) is not listed, and does not count as one
    // of the few (see shown.js).
    'GET /:deck/api/showing': ofDeck(async ({ settings, shown, withAddress }) => {
      const asListed = async (files) => (await settings.pictures(files)).map((picture) => (picture.folder !== null && !picture.excluded ? withAddress(picture) : null));
      return [200, { pictures: await shown.latest(asListed) }];
    }),
    // Leaves a picture out of the deck, and takes it in again; each answers with the pictures that are excluded then.
    'POST /:deck/api/excluded': ofDeck(async (deck, req) => {
      await deck.settings.exclude((await readJson(req))?.file);
      return [200, await excludedOf(deck)];
    }),
    'DELETE /:deck/api/excluded': ofDeck(async (deck, req) => {
      await deck.settings.include((await readJson(req))?.file);
      return [200, await excludedOf(deck)];
    }),
    // Deletes a picture, which moves its file out of the way: the answer says where to.
    'POST /:deck/api/deleted': ofDeck(async ({ settings }, req) => [200, { movedTo: await settings.discard((await readJson(req))?.file) }]),
    // Rotates a picture, to the right by so many `degrees` (90, 180 or 270): the answer is the picture,
    // with the file it is now (another than it was, where it lost something: see
    // deck-settings.js) and the address it is to be had at, and where its file as it was
    // has been moved to.
    'POST /:deck/api/rotated': ofDeck(async ({ settings, withAddress }, req) => {
      const { file, degrees } = (await readJson(req)) ?? {};
      const { file: rotated, movedTo } = await settings.rotate(file, degrees);
      const [picture] = await settings.pictures([rotated]);
      return [200, { ...withAddress(picture), movedTo }];
    }),
  };

  return createHttpServer({ statics: STATIC, routes, notFound: NOTHING_HERE });
}
