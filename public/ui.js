// What the pages share: small DOM helpers, the API call, and on the Settings page the
// navigation and the buttons a setting is changed with. The deck may be shown by the
// browser of a television or an old tablet, so the scripts keep to what those know.

export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// The deck that a page is of: the name its address starts with (/personal/settings is of
// personal). Null on the page of the decks, at /.
export function deckName() {
  const [, first] = location.pathname.split('/');
  return first === '' ? null : decodeURIComponent(first);
}

// The key of a deck with a PIN: what the server gives for the right PIN, and the page
// shows with all it asks from then on. It is kept for as long as the window is open, and
// no longer: a window that is opened is asked for the PIN. (Loading the page anew in
// the same window does not ask again.)
const keyPlace = () => `key of the deck ${deckName()}`;
const keyHeld = () => (deckName() === null ? null : sessionStorage.getItem(keyPlace()));
export const holdKey = (key) => sessionStorage.setItem(keyPlace(), key);
export const dropKey = () => sessionStorage.removeItem(keyPlace());

const JSON_BODY = { 'content-type': 'application/json' };

// Says which version of the app is running, where a page says it: in its top right corner.
export async function showVersion() {
  $('version').textContent = `Version ${(await api('GET', '/api/version')).version}`;
}

export async function api(method, path, body) {
  const key = keyHeld();
  const res = await fetch(path, {
    method,
    headers: { ...(body ? JSON_BODY : {}), ...(key ? { 'x-deck-key': key } : {}) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  // The deck has a PIN, and this window has not given it (or the PIN is another one
  // now): it is asked for, and then what was asked is asked again.
  if (res.status === 401 && data.locked) {
    await unlocked();
    return api(method, path, body);
  }
  // The status tells callers what went wrong; an error without one is the server not answering.
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}

// Asks for the PIN of the deck, in a dialog that is not got past without it, and holds
// the key that the right PIN gives. Whatever waits for the key meanwhile waits for the
// one asking.
let asking = null;
function unlocked() {
  if (asking === null) asking = askPin().finally(() => { asking = null; });
  return asking;
}

function askPin() {
  return new Promise((resolve) => {
    // Not a password field: a browser warns about those on a page without HTTPS, and
    // offers to save them. The digits are hidden by the style sheet instead.
    const pin = el('input', { className: 'field pin-field', type: 'text', inputMode: 'numeric', autocomplete: 'off', spellcheck: false, maxLength: 12 });
    const wrong = el('p', { className: 'error', hidden: true });
    wrong.setAttribute('role', 'alert');
    const unlock = el('button', { type: 'submit', className: 'primary', textContent: 'Unlock' });
    const form = el('form', { className: 'ask', noValidate: true }, [
      el('div', { className: 'ask-body' }, [el('label', {}, [`PIN of ${deckName()}`, pin]), wrong]),
      el('div', { className: 'form-foot between' }, [el('a', { className: 'link', href: '/', textContent: 'The decks' }), unlock]),
    ]);
    const dialog = el('dialog', {}, [form]);
    // (Escape does not let one past it.)
    dialog.addEventListener('cancel', (event) => event.preventDefault());
    form.onsubmit = async (event) => {
      event.preventDefault();
      unlock.disabled = true;
      try {
        const res = await fetch('api/unlock', { method: 'POST', headers: JSON_BODY, body: JSON.stringify({ pin: pin.value }) });
        const data = await res.json();
        if (res.ok) {
          holdKey(data.key);
          dialog.close();
          dialog.remove();
          resolve();
          return;
        }
        wrong.textContent = data.error;
        wrong.hidden = false;
        pin.value = '';
        pin.focus();
      } catch (error) {
        wrong.textContent = `Digital Deck did not answer: ${error.message}`;
        wrong.hidden = false;
      } finally {
        unlock.disabled = false;
      }
    };
    document.body.append(dialog);
    dialog.showModal();
    pin.focus();
  });
}

export function showNotice(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
}

// Asks the person to confirm, in a dialog of the app's own, which can show `content` (page
// elements) as it likes, unlike the browser's. Resolves to true for the button labelled
// `okLabel`, false for Cancel, Escape or a click beside the dialog. `danger` colours that
// button as one that takes something away.
//
// Where the content has something to fill in (a name, a PIN), that is where the typing
// starts, and Enter there says yes: Enter in a field presses the first button of its
// form, so the button that says yes comes first, and the style sheet shows it last.
// Where there is nothing to fill in, Cancel is what Enter presses.
export function ask(content, okLabel = 'OK', { danger = false } = {}) {
  return new Promise((resolve) => {
    const ok = el('button', { type: 'submit', className: danger ? 'primary danger' : 'primary', value: 'ok', textContent: okLabel });
    const cancel = el('button', { type: 'submit', className: 'secondary', value: 'cancel', textContent: 'Cancel' });
    const form = el('form', { method: 'dialog', className: 'ask' }, [el('div', { className: 'ask-body' }, content), el('div', { className: 'form-foot ask-foot' }, [ok, cancel])]);
    const dialog = el('dialog', {}, [form]);
    dialog.onclick = (event) => { if (event.target === dialog) dialog.close('cancel'); };
    dialog.onclose = () => { dialog.remove(); resolve(dialog.returnValue === 'ok'); };
    document.body.append(dialog);
    dialog.showModal();
    (form.querySelector('.ask-body input') ?? cancel).focus();
  });
}

// What a field holds: a box to tick, whether it is ticked; any other, what is written in
// it. And a field is given back what it held.
const held = (field) => (field.type === 'checkbox' ? field.checked : field.value);
const putBack = (field, what) => {
  if (field.type === 'checkbox') field.checked = what;
  else field.value = what;
};

// A setting is shown disabled and changed on purpose: Edit, then Cancel or Save, then
// "Saved." The buttons for that, for the fields of one setting. `save` stores what the
// fields hold (and may throw, which is shown).
export function editThenSave(fields, save) {
  const button = (className, textContent, onclick) => el('button', { type: 'button', className, textContent, onclick });
  const said = el('span', { className: 'hint saved-mark' });
  said.setAttribute('role', 'status');
  let before = [];
  const set = (editing) => {
    for (const field of fields) field.disabled = !editing;
    edit.hidden = editing;
    cancel.hidden = !editing;
    store.hidden = !editing;
  };
  const edit = button('secondary', 'Edit', () => {
    before = fields.map(held);
    said.textContent = '';
    set(true);
    fields[0].focus();
  });
  const cancel = button('link', 'Cancel', () => {
    fields.forEach((field, index) => putBack(field, before[index]));
    $('notice').hidden = true;
    set(false);
  });
  const store = button('primary', 'Save', async () => {
    $('notice').hidden = true;
    try {
      await save();
      set(false);
      said.textContent = 'Saved.';
    } catch (error) {
      showNotice(error.message);
    }
  });
  set(false);
  return el('div', { className: 'row-tools start' }, [edit, cancel, store, said]);
}

// The address of a deck, as it is shown where decks are listed: the way to its pictures.
// It opens the deck in a tab of its own, as a deck is to be put on a screen; the tab is
// opened as the page's own, so that it is given what the window holds: the key of a deck
// that was unlocked there.
export const deckAddress = (name) => el('a', { className: 'path', href: `/${name}/`, target: '_blank', rel: 'opener', textContent: `${location.origin}/${name}/` });

// The way to what is not of one deck.
const APP = ['Digital Deck', [['Decks', '/']]];

// Puts the navigation left of <main>: on a page of a deck, that deck's pages by its name,
// and under them the way to the decks. `deck` is the deck that the page is of, where that
// is not what its address says: none, on the page for an address with nothing at it.
export function mountShell({ deck = deckName() } = {}) {
  const nav = deck === null ? [APP] : [[deck, [['Pictures', `/${deck}/`], ['Settings', `/${deck}/settings`]]], APP];
  const menu = el('nav', { className: 'sidebar' }, nav.flatMap(([group, links]) => [
    // (The name of the deck is marked as such: it is shown in small capitals.)
    el('div', { className: group === deck ? 'nav-group deck-name' : 'nav-group', textContent: group }),
    ...links.map(([label, href]) => {
      const link = el('a', { textContent: label, href });
      if (href === location.pathname) link.setAttribute('aria-current', 'page');
      return link;
    }),
  ]));
  menu.setAttribute('aria-label', 'Main');
  document.querySelector('main').before(menu);
}
