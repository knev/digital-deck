// Digital Deck's HTTP server: its two pages, and what they ask for.
import { HttpError, asset, createHttpServer } from './http.js';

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

// `settings` is what is set about the deck (see deck-settings.js); `version` is the version that runs.
export function createServer({ settings, version }) {
  const routes = {
    ...settings.routes,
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
  };

  return createHttpServer({ statics: STATIC, routes });
}
