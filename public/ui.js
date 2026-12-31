// What the pages share: small DOM helpers, the API call, and on the Settings page the
// navigation and the buttons a setting is changed with. The deck may be shown by the
// browser of a television or an old tablet, so the scripts keep to what those know.

export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  // The status tells callers what went wrong; an error without one is the server not answering.
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}

export function showNotice(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
}

// Asks the person to confirm, in a dialog of the app's own, which can show `content` (page
// elements) as it likes, unlike the browser's. Resolves to true for the button labelled
// `okLabel`, false for Cancel, Escape or a click beside the dialog. `danger` colours that
// button as one that takes something away.
export function ask(content, okLabel = 'OK', { danger = false } = {}) {
  return new Promise((resolve) => {
    const ok = el('button', { type: 'submit', className: danger ? 'primary danger' : 'primary', value: 'ok', textContent: okLabel });
    const cancel = el('button', { type: 'submit', className: 'secondary', value: 'cancel', textContent: 'Cancel' });
    const form = el('form', { method: 'dialog', className: 'ask' }, [el('div', { className: 'ask-body' }, content), el('div', { className: 'form-foot' }, [cancel, ok])]);
    const dialog = el('dialog', {}, [form]);
    dialog.onclick = (event) => { if (event.target === dialog) dialog.close('cancel'); };
    dialog.onclose = () => { dialog.remove(); resolve(dialog.returnValue === 'ok'); };
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}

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
    before = fields.map((field) => field.value);
    said.textContent = '';
    set(true);
    fields[0].focus();
  });
  const cancel = button('link', 'Cancel', () => {
    fields.forEach((field, index) => { field.value = before[index]; });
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

// The deck that a page is of: the name its address starts with (/personal/settings is of
// personal). Null on the page of the decks, at /.
export function deckName() {
  const [, first] = location.pathname.split('/');
  return first === '' ? null : decodeURIComponent(first);
}

// The way to what is not of one deck.
const APP = ['Digital Deck', [['Decks', '/']]];

// Puts the navigation left of <main>: on a page of a deck, that deck's pages by its name,
// and under them the way to the decks.
export function mountShell() {
  const deck = deckName();
  const nav = deck === null ? [APP] : [[deck, [['Pictures', `/${deck}/`], ['Settings', `/${deck}/settings`]]], APP];
  const menu = el('nav', { className: 'sidebar' }, nav.flatMap(([group, links]) => [
    el('div', { className: 'nav-group', textContent: group }),
    ...links.map(([label, href]) => {
      const link = el('a', { textContent: label, href });
      if (href === location.pathname) link.setAttribute('aria-current', 'page');
      return link;
    }),
  ]));
  menu.setAttribute('aria-label', 'Main');
  document.querySelector('main').before(menu);
}
