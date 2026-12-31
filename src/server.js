// Digital Deck's HTTP server: its two pages, and what they ask for.
import { HttpError, asset, createHttpServer, readJson } from './http.js';
import { invalid } from './validation.js';

const own = (relative) => asset(relative, import.meta.url);

// Every file the browser may fetch.
const STATIC = {
  // The page of the deck: the one page the pictures are shown on. Its address never changes: the
  // pictures are changed in the page, and nothing leads on from it to another address.
  '/': own('../public/index.html'),
  '/deck.js': own('../public/deck.js'),
  '/sequence.js': own('../public/sequence.js'),
  '/settings': own('../public/settings.html'),
  '/settings.js': own('../public/settings.js'),
  // One picture by itself, with the file it is: what Open on the Settings page shows.
  '/view': own('../public/view.html'),
  '/view.js': own('../public/view.js'),
  '/duration.js': own('../public/duration.js'),
  '/ui.js': own('../public/ui.js'),
  '/style.css': own('../public/style.css'),
  '/favicon.svg': own('../public/favicon.svg'),
  // What Digital Deck is as an app on a phone's or a tablet's home screen: one without the browser around it.
  '/manifest.webmanifest': own('../public/manifest.webmanifest'),
};

const PICTURE = '/api/picture';
// The address of a picture of the deck, and the picture an address names: its folder (its
// place among the folders that are set) and its path in that folder.
const addressOf = ({ folder, path }) => `${PICTURE}?${new URLSearchParams({ folder, path })}`;
const namedBy = (url) => {
  const folder = url.searchParams.get('folder') ?? '';
  return { folder: /^\d+$/.test(folder) ? Number(folder) : null, path: url.searchParams.get('path') ?? '' };
};

// A picture as the pages are given it: the file it is, and the address it is to be had at
// (none, when it is not a picture of the folders any more).
const withAddress = ({ file, folder, path }) => ({ file, picture: folder === null ? null : addressOf({ folder, path }) });
// The settings as the Settings page is given them.
const withAddresses = ({ excluded, ...others }) => ({ ...others, excluded: excluded.map(withAddress) });

// `settings` is what is set about the deck (see deck-settings.js); `shown` remembers what
// the screens showed last (see shown.js); `version` is the version that runs.
export function createServer({ settings, shown, version }) {
  // The pictures that are excluded now.
  const excluded = async () => ({ excluded: (await settings.pictures(settings.values().excluded)).map(withAddress) });

  const routes = {
    'GET /api/settings': async () => [200, withAddresses(await settings.describe())],
    'PUT /api/settings': async (req) => [200, withAddresses(await settings.set(await readJson(req)))],
    // The page of the deck asks for it again and again: with another version it loads itself anew.
    'GET /api/version': () => [200, { version }],
    // What there is to show: the address of every picture, and how they are shown.
    'GET /api/deck': async () => {
      const { pictures, ...how } = await settings.deck();
      return [200, { pictures: pictures.map(addressOf), ...how }];
    },
    [`GET ${PICTURE}`]: async (req, url) => {
      const { folder, path } = namedBy(url);
      const file = await settings.picture(folder, path);
      if (!file) throw new HttpError(404, 'No such picture');
      return [200, file];
    },
    // The picture that a file is: the file, and the address to have the picture at.
    'GET /api/picture-of': async (req, url) => {
      const [picture] = await settings.pictures([url.searchParams.get('file') ?? '']);
      if (picture.folder === null) throw new HttpError(404, `${picture.file} is not a picture of the folders that are set`);
      return [200, withAddress(picture)];
    },
    // A page of the deck says which picture it shows now, by the address it had it at.
    'POST /api/showing': async (req) => {
      const said = (await readJson(req))?.picture;
      const url = typeof said === 'string' && URL.canParse(said, 'http://localhost') ? new URL(said, 'http://localhost') : null;
      const { folder, path } = url?.pathname === PICTURE ? namedBy(url) : { folder: null, path: '' };
      const file = await settings.fileOf(folder, path);
      if (file === null) invalid('That is no picture of the deck');
      shown.show(file);
      return [200, {}];
    },
    // The pictures that the screens showed last, the latest first, for the Settings page:
    // those that are still pictures of the deck.
    'GET /api/showing': async () => {
      const pictures = await settings.pictures(shown.recent());
      return [200, { pictures: pictures.filter((picture) => picture.folder !== null && !picture.excluded).map(withAddress) }];
    },
    // Leaves a picture out of the deck, and takes it in again; each answers with the pictures that are excluded then.
    'POST /api/excluded': async (req) => {
      await settings.exclude((await readJson(req))?.file);
      return [200, await excluded()];
    },
    'DELETE /api/excluded': async (req) => {
      await settings.include((await readJson(req))?.file);
      return [200, await excluded()];
    },
    // Deletes a picture, which moves its file out of the way: the answer says where to.
    'POST /api/deleted': async (req) => [200, { movedTo: await settings.discard((await readJson(req))?.file) }],
  };

  return createHttpServer({ statics: STATIC, routes });
}
