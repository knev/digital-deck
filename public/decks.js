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

// Each deck by its address, with a word when it has a PIN, the way to its pictures and to
// its Settings, and Remove.
function show({ decks }) {
  $('decks').replaceChildren(...decks.map((deck) => el('li', {}, [
    el('div', { className: 'what' }, [
      el('a', { className: 'path', href: `/${deck.name}/`, textContent: `${location.origin}/${deck.name}/` }),
      ...(deck.locked ? [el('span', { className: 'hint small', textContent: 'Has a PIN: it is asked for when the deck or its Settings are opened.' })] : []),
    ]),
    el('div', { className: 'picture-tools' }, [
      el('a', { className: 'secondary', href: `/${deck.name}/`, textContent: 'Pictures' }),
      el('a', { className: 'secondary', href: `/${deck.name}/settings`, textContent: 'Settings' }),
      el('button', { type: 'button', className: 'secondary', textContent: 'Remove', onclick: () => remove(deck) }),
    ]),
  ])));
  $('decks-none').hidden = decks.length > 0;
}

// Removing is asked about first: the settings of the deck are gone with it. A deck with
// a PIN is removed only with its PIN, which is asked for with the question.
const remove = ({ name, locked }) => act(async () => {
  const pin = el('input', { className: 'field pin-field', type: 'text', inputMode: 'numeric', autocomplete: 'off', spellcheck: false, maxLength: 12 });
  const sure = await ask([
    el('p', { textContent: `Remove the deck ${name}? Its settings are gone with it: its picture folders, its time per picture and what is excluded in it. The pictures themselves and their folders are not touched.` }),
    ...(locked ? [el('label', {}, [`PIN of ${name}`, pin])] : []),
  ], 'Remove', { danger: true });
  if (sure) show(await api('DELETE', '/api/decks', locked ? { name, pin: pin.value } : { name }));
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
