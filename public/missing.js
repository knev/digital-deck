// The page for an address at which there is nothing: it says what is not there, and
// lists the decks there are, to go on from. The server shows it to a person who went to
// such an address (a deck that is not there, a page that a deck has not got, or what was
// at the top before there were decks: /settings).
import { $, el, api, showNotice, mountShell } from '/ui.js';

// What the address names: the deck it starts with, and what follows it.
const [, first = '', ...rest] = location.pathname.split('/');
const name = decodeURIComponent(first);
const after = rest.join('/');

// The navigation of the app, not that of a deck: there is none here.
mountShell({ deck: null });

async function start() {
  try {
    const { decks } = await api('GET', '/api/decks');
    const isDeck = decks.some((deck) => deck.name === name);
    $('what').textContent = isDeck ? `The deck ${name} has nothing at ${after}` : `There is no deck called ${name}`;
    $('decks').replaceChildren(...decks.map((deck) => el('li', {}, [
      el('div', { className: 'what' }, [el('a', { className: 'path', href: `/${deck.name}/`, textContent: `${location.origin}/${deck.name}/` })]),
      el('div', { className: 'picture-tools' }, [
        el('a', { className: 'secondary', href: `/${deck.name}/`, textContent: 'Pictures' }),
        el('a', { className: 'secondary', href: `/${deck.name}/settings`, textContent: 'Settings' }),
      ]),
    ])));
    $('decks-none').hidden = decks.length > 0;
  } catch (error) {
    showNotice(error.message);
  }
}
start();
