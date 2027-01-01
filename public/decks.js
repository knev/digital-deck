// The decks: the page at /, where a deck is added and one is taken away. What a deck
// shows and how is set on the deck's own Settings page.
import { $, el, api, ask, deckAddress, showNotice, showVersion, mountShell } from '/ui.js';

// Does what was asked for, and says so on the page when it could not be done.
async function act(work) {
  $('notice').hidden = true;
  try {
    await work();
  } catch (error) {
    showNotice(error.message);
  }
}

// Each deck by its address, which is the way to its pictures, with a word when it has a
// PIN: whether it is locked, which it is for every device. Then the way to its Settings,
// Rename and Remove, and, for one that is unlocked, Lock.
function show({ decks }) {
  $('decks').replaceChildren(...decks.map((deck) => el('li', {}, [
    el('div', { className: 'what' }, [
      deckAddress(deck.name),
      ...(deck.hasPin ? [el('span', { className: 'hint small', textContent: deck.locked ? 'Has a PIN, and is locked: the PIN is asked for when the deck or its Settings are opened.' : 'Has a PIN, and is unlocked, for every device.' })] : []),
    ]),
    el('div', { className: 'picture-tools' }, [
      ...(deck.hasPin && !deck.locked ? [el('button', { type: 'button', className: 'secondary', textContent: 'Lock', onclick: () => lock(deck) })] : []),
      el('a', { className: 'secondary', href: `/${deck.name}/settings`, textContent: 'Settings' }),
      el('button', { type: 'button', className: 'secondary', textContent: 'Rename', onclick: () => rename(deck) }),
      el('button', { type: 'button', className: 'secondary', textContent: 'Remove', onclick: () => remove(deck) }),
    ]),
  ])));
  $('decks-none').hidden = decks.length > 0;
}

// Locks a deck that is unlocked, for every device: that takes no PIN.
const lock = ({ name }) => act(async () => {
  await api('POST', `/${name}/api/lock`);
  show(await api('GET', '/api/decks'));
});

// A PIN as it is typed, for a deck that has one.
const pinField = () => el('input', { className: 'field pin-field', type: 'text', inputMode: 'numeric', autocomplete: 'off', spellcheck: false, maxLength: 12 });

// Another name for a deck, which is another address: asked for in a dialog, with the
// PIN of a deck that has one.
const rename = ({ name, hasPin }) => act(async () => {
  const newName = el('input', { className: 'field', type: 'text', value: name, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, maxLength: 32 });
  const pin = pinField();
  const sure = await ask([
    el('label', {}, [`New name of ${name}`, newName]),
    el('p', { className: 'muted', textContent: `The address of a deck is its name: a screen that shows ${name} has to be given the new address. All that is set of the deck stays.` }),
    ...(hasPin ? [el('label', {}, [`PIN of ${name}`, pin])] : []),
  ], 'Rename');
  if (sure) show(await api('PUT', '/api/decks', hasPin ? { name, newName: newName.value.trim(), pin: pin.value } : { name, newName: newName.value.trim() }));
});

// Removing is asked about first: the settings of the deck are gone with it. A deck with
// a PIN is removed only with its PIN, which is asked for with the question.
const remove = ({ name, hasPin }) => act(async () => {
  const pin = pinField();
  const sure = await ask([
    el('p', { textContent: `Remove the deck ${name}? Its settings are gone with it: its picture folders, its time per picture and what is excluded in it. The pictures themselves and their folders are not touched.` }),
    ...(hasPin ? [el('label', {}, [`PIN of ${name}`, pin])] : []),
  ], 'Remove', { danger: true });
  if (sure) show(await api('DELETE', '/api/decks', hasPin ? { name, pin: pin.value } : { name }));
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
    await showVersion();
    show(await api('GET', '/api/decks'));
  } catch (error) {
    showNotice(error.message);
  }
}
start();
