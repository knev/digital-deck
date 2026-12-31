// Digital Deck's HTTP server: the page of the decks at /, and for each deck, at the
// address that is its name (/personal/), its pages and what they ask for.
import { HttpError, asset, createHttpServer, readJson } from './http.js';
import { invalid } from './validation.js';

const own = (relative) => asset(relative, import.meta.url);

// The files the browser may fetch, whichever deck they are for.
const STATIC = {
  // The decks: where one is added and one is taken away.
  '/': own('../public/decks.html'),
  '/decks.js': own('../public/decks.js'),
  '/deck.js': own('../public/deck.js'),
  '/sequence.js': own('../public/sequence.js'),
  '/settings.js': own('../public/settings.js'),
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

// The picture that an address names: its folder (its place among the folders that are
// set) and its path in that folder.
const namedBy = (url) => {
  const folder = url.searchParams.get('folder') ?? '';
  return { folder: /^\d+$/.test(folder) ? Number(folder) : null, path: url.searchParams.get('path') ?? '' };
};

// `decks` are the decks, each with its settings and what its screens showed last (see
// decks.js); `version` is the version that runs.
export function createServer({ decks, version }) {
  // The decks, as the page at / lists them.
  const listed = () => ({ decks: decks.names().map((name) => ({ name })) });

  // A route of a deck: its handler is given the deck that the address names, with what
  // there is to say of the addresses of its pictures.
  const ofDeck = (handler) => (req, url, { deck: name }) => {
    const deck = decks.get(name);
    if (deck === null) throw new HttpError(404, `There is no deck called ${name}`);
    // Where the pictures of this deck are to be had, and the address of one of them.
    const pictureAt = `/${name}/api/picture`;
    const addressOf = ({ folder, path }) => `${pictureAt}?${new URLSearchParams({ folder, path })}`;
    // A picture as the pages are given it: the file it is, and the address it is to be
    // had at (none, when it is not a picture of the folders any more).
    const withAddress = ({ file, folder, path }) => ({ file, picture: folder === null ? null : addressOf({ folder, path }) });
    return handler({ ...deck, pictureAt, addressOf, withAddress }, req, url);
  };
  // The settings as the Settings page is given them.
  const described = ({ excluded, ...others }, withAddress) => ({ ...others, excluded: excluded.map(withAddress) });
  // The pictures of a deck that are excluded now.
  const excludedOf = async ({ settings, withAddress }) => ({ excluded: (await settings.pictures(settings.values().excluded)).map(withAddress) });

  const routes = {
    // The pages ask for it again and again: with another version the page of a deck loads itself anew.
    'GET /api/version': () => [200, { version }],
    'GET /api/decks': () => [200, listed()],
    'POST /api/decks': async (req) => {
      decks.add((await readJson(req))?.name);
      return [200, listed()];
    },
    'DELETE /api/decks': async (req) => {
      decks.remove((await readJson(req))?.name);
      return [200, listed()];
    },

    // The address of a deck without the / at its end leads to the one with it: what its
    // page names beside itself (its settings, what it asks for) is found from there.
    'GET /:deck': ofDeck(({ name }, req, url) => [308, {}, { location: `/${name}/${url.search}` }]),
    'GET /:deck/': ofDeck(() => [200, PAGES['']]),
    'GET /:deck/:page': ofDeck((deck, req, url, page = url.pathname.split('/')[2]) => {
      if (!Object.hasOwn(PAGES, page)) throw new HttpError(404, 'Not found');
      return [200, PAGES[page]];
    }),

    'GET /:deck/api/settings': ofDeck(async ({ settings, withAddress }) => [200, described(await settings.describe(), withAddress)]),
    'PUT /:deck/api/settings': ofDeck(async ({ settings, withAddress }, req) => [200, described(await settings.set(await readJson(req)), withAddress)]),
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

  return createHttpServer({ statics: STATIC, routes });
}
