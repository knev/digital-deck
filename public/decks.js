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
// its Settings, and Rename and Remove. The address opens the deck in a tab of its own, as
// a deck is to be put on a screen; the tab is opened as this page's own, so that it is
// given what this window holds: the key of a deck that was unlocked here.
function show({ decks }) {
  $('decks').replaceChildren(...decks.map((deck) => el('li', {}, [
    el('div', { className: 'what' }, [
      el('a', { className: 'path', href: `/${deck.name}/`, target: '_blank', rel: 'opener', textContent: `${location.origin}/${deck.name}/` }),
      ...(deck.locked ? [el('span', { className: 'hint small', textContent: 'Has a PIN: it is asked for when the deck or its Settings are opened.' })] : []),
    ]),
    el('div', { className: 'picture-tools' }, [
      el('a', { className: 'secondary', href: `/${deck.name}/`, textContent: 'Pictures' }),
      el('a', { className: 'secondary', href: `/${deck.name}/settings`, textContent: 'Settings' }),
      el('button', { type: 'button', className: 'secondary', textContent: 'Rename', onclick: () => rename(deck) }),
      el('button', { type: 'button', className: 'secondary', textContent: 'Remove', onclick: () => remove(deck) }),
    ]),
  ])));
  $('decks-none').hidden = decks.length > 0;
}

// A PIN as it is typed, for a deck that has one.
const pinField = () => el('input', { className: 'field pin-field', type: 'text', inputMode: 'numeric', autocomplete: 'off', spellcheck: false, maxLength: 12 });

// Another name for a deck, which is another address: asked for in a dialog, with the
// PIN of a deck that has one.
const rename = ({ name, locked }) => act(async () => {
  const newName = el('input', { className: 'field', type: 'text', value: name, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, maxLength: 32 });
  const pin = pinField();
  const sure = await ask([
    el('label', {}, [`New name of ${name}`, newName]),
    el('p', { className: 'muted', textContent: `The address of a deck is its name: a screen that shows ${name} has to be given the new address. All that is set of the deck stays.` }),
    ...(locked ? [el('label', {}, [`PIN of ${name}`, pin])] : []),
  ], 'Rename');
  if (sure) show(await api('PUT', '/api/decks', locked ? { name, newName: newName.value.trim(), pin: pin.value } : { name, newName: newName.value.trim() }));
});

// Removing is asked about first: the settings of the deck are gone with it. A deck with
// a PIN is removed only with its PIN, which is asked for with the question.
const remove = ({ name, locked }) => act(async () => {
  const pin = pinField();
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
