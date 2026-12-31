// Digital Deck's HTTP server: the page of the decks at /, and for each deck, at the
// address that is its name (/personal/), its pages and what they ask for.
//
// A deck with a PIN answers what is asked of it only to one who shows its key: in the
// header x-deck-key, as its pages do, or as key= in the address, as the pictures are
// asked for (a browser asks for a picture by its address alone). Its pages themselves
// are open: they hold nothing of the deck, and ask for the PIN.
import { WrongPin } from './decks.js';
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
  '/sequence.js': own('../public/sequence.js'),
  '/motion.js': own('../public/motion.js'),
  '/settings.js': own('../public/settings.js'),
  '/browse.js': own('../public/browse.js'),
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

// `decks` are the decks, each with its settings and what its screens showed last (see
// decks.js); `version` is the version that runs.
export function createServer({ decks, version }) {
  // The decks, as the page at / lists them: each by its name, and whether it has a PIN.
  const listed = () => ({ decks: decks.names().map((name) => ({ name, locked: decks.locked(name) })) });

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
  // there is to say of the addresses of its pictures. A deck with a PIN answers only to
  // its key, unless the route is `open` to everyone.
  const ofDeck = (handler, { open = false } = {}) => (req, url, { deck: name }) => {
    const deck = decks.get(name);
    if (deck === null) throw new HttpError(404, `There is no deck called ${name}`);
    const key = req.headers['x-deck-key'] ?? url.searchParams.get('key');
    if (!open && !decks.opens(name, key)) return [401, { error: `The deck ${name} asks for its PIN`, locked: true }];
    // Where the pictures of this deck are to be had, and the address of one of them: with
    // the key in it, where the deck has a PIN.
    const pictureAt = `/${name}/api/picture`;
    const addressOf = ({ folder, path }) => `${pictureAt}?${new URLSearchParams({ folder, path, ...(decks.locked(name) ? { key } : {}) })}`;
    // A picture as the pages are given it: the file it is, and the address it is to be
    // had at (none, when it is not a picture of the folders any more).
    const withAddress = ({ file, folder, path }) => ({ file, picture: folder === null ? null : addressOf({ folder, path }) });
    return handler({ ...deck, pictureAt, addressOf, withAddress }, req, url);
  };
  // An excluded picture as the Settings page is given it: as any picture, and with the
  // lists that name it, each as the file it is.
  const excludedWith = (withAddress) => (picture) => ({ ...withAddress(picture), lists: picture.lists });
  // The settings as the Settings page is given them: with whether the deck has a PIN, never the PIN.
  const described = ({ excluded, ...others }, { name, withAddress }) => ({ ...others, excluded: excluded.map(excludedWith(withAddress)), hasPin: decks.locked(name) });
  // The pictures of a deck that are excluded now.
  const excludedOf = async ({ settings, withAddress }) => ({ excluded: (await settings.excluded()).map(excludedWith(withAddress)) });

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

    // The key of a deck, for its PIN: what a page asks for once in every window.
    'POST /:deck/api/unlock': ofDeck(async ({ name }, req) => {
      const pin = (await readJson(req))?.pin;
      return withPin(async () => [200, { key: await decks.unlock(name, pin) }]);
    }, { open: true }),
    // Puts a PIN in front of the deck, or another in the place of the one it has, and
    // answers with the key that opens it from now on; and takes the PIN away.
    'PUT /:deck/api/pin': ofDeck(async ({ name }, req) => [200, { key: decks.setPin(name, (await readJson(req))?.pin) }]),
    'DELETE /:deck/api/pin': ofDeck(({ name }) => {
      decks.removePin(name);
      return [200, {}];
    }),

    'GET /:deck/api/settings': ofDeck(async (deck) => [200, described(await deck.settings.describe(), deck)]),
    'PUT /:deck/api/settings': ofDeck(async (deck, req) => [200, described(await deck.settings.set(await readJson(req)), deck)]),
    // Looks into a folder of this computer, for the Settings page to choose one by going
    // to it: the folder that `in` names by its full path, or where looking starts.
    'GET /:deck/api/folders': ofDeck(async ({ settings }, req, url) => [200, await settings.foldersIn(url.searchParams.get('in') ?? '')]),
    // How often the deck was changed: a page of the deck asks every second, and asks what
    // there is to show when the count is not the one it knew. With it comes what the
    // controls of the deck say (see playing.js), which the page follows: one request for both.
    'GET /:deck/api/changes': ofDeck(({ changes, playing }) => [200, { changes: changes.count(), ...playing.state() }]),
    // What the controls of the deck say: whether its pictures are held, and how many steps
    // its screens were told to take. And a press on one of them: pause, play, previous or
    // next, from the page of the deck or from its Settings, for every screen that shows it.
    'GET /:deck/api/controls': ofDeck(({ playing }) => [200, playing.state()]),
    'POST /:deck/api/controls': ofDeck(async ({ playing }, req) => [200, playing.press((await readJson(req))?.control)]),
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
    // A page of the deck says which picture it shows now, by the address it had it at.
    'POST /:deck/api/showing': ofDeck(async ({ settings, shown, pictureAt }, req) => {
      const said = (await readJson(req))?.picture;
      const url = typeof said === 'string' && URL.canParse(said, 'http://localhost') ? new URL(said, 'http://localhost') : null;
      const { folder, path } = url?.pathname === pictureAt ? namedBy(url) : { folder: null, path: '' };
      const file = await settings.fileOf(folder, path);
      if (file === null) invalid('That is no picture of the deck');
      shown.show(file);
      return [200, {}];
    }),
    // The pictures that the screens of the deck showed last, the latest first, for its
    // Settings page: those that are still pictures of the deck.
    'GET /:deck/api/showing': ofDeck(async ({ settings, shown, withAddress }) => {
      const pictures = await settings.pictures(shown.recent());
      return [200, { pictures: pictures.filter((picture) => picture.folder !== null && !picture.excluded).map(withAddress) }];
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
  };

  return createHttpServer({ statics: STATIC, routes, notFound: NOTHING_HERE });
}
