// The decks: the page at /, where a deck is added and one is taken away. What a deck
// shows and how is set on the deck's own Settings page.
import { $, el, api, ask, showNotice, mountShell } from '/ui.js';

// Does what was asked for, and says so on the page when it could not be done.
async function act(work) {
  $('notice').hidden = true;
  try {
    await work();
  } catch (error) {
    showNotice(error.message);
  }
}

// Each deck by its address, with the way to its pictures and to its Settings, and Remove.
function show({ decks }) {
  $('decks').replaceChildren(...decks.map(({ name }) => el('li', {}, [
    el('div', { className: 'what' }, [el('a', { className: 'path', href: `/${name}/`, textContent: `${location.origin}/${name}/` })]),
    el('div', { className: 'picture-tools' }, [
      el('a', { className: 'secondary', href: `/${name}/`, textContent: 'Pictures' }),
      el('a', { className: 'secondary', href: `/${name}/settings`, textContent: 'Settings' }),
      el('button', { type: 'button', className: 'secondary', textContent: 'Remove', onclick: () => remove(name) }),
    ]),
  ])));
  $('decks-none').hidden = decks.length > 0;
}

// Removing is asked about first: the settings of the deck are gone with it.
const remove = (name) => act(async () => {
  const sure = await ask([
    el('p', { textContent: `Remove the deck ${name}? Its settings are gone with it: its picture folders, its time per picture and what is excluded in it. The pictures themselves and their folders are not touched.` }),
  ], 'Remove', { danger: true });
  if (sure) show(await api('DELETE', '/api/decks', { name }));
});

mountShell();
$('add-form').onsubmit = (event) => {
  event.preventDefault();
  act(async () => {
    show(await api('POST', '/api/decks', { name: $('deck-name').value.trim() }));
    $('deck-name').value = '';
  });
};

async function start() {
  try {
    $('version').textContent = `Version ${(await api('GET', '/api/version')).version}`;
    show(await api('GET', '/api/decks'));
  } catch (error) {
    showNotice(error.message);
  }
}
start();
