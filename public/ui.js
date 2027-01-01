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

const JSON_BODY = { 'content-type': 'application/json' };

// Says which version of the app is running, where a page says it: in its top right corner.
export async function showVersion() {
  $('version').textContent = `Version ${(await api('GET', '/api/version')).version}`;
}

export async function api(method, path, body) {
  const res = await fetch(path, { method, headers: body ? JSON_BODY : {}, body: body && JSON.stringify(body) });
  const data = await res.json();
  // The deck is locked: its PIN is asked for, and once the deck is unlocked (here, or on
  // another device), what was asked is asked again.
  if (res.status === 401 && data.locked) {
    await unlocked(data.pinLength);
    return api(method, path, body);
  }
  // The status tells callers what went wrong; an error without one is the server not answering.
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}

// A deck with a PIN is locked or unlocked for everyone: for every page of it, on every
// device. Where it is locked, the page asks for the PIN, in a dialog that is not got past
// while the deck is locked, and whatever is asked of the server meanwhile waits for the
// one asking. The page says of itself that it is locked, and shows nothing of the deck
// until it is not (style.css): not the picture that was on screen, not what was listed.
// `digits` is how many digits the PIN has, as the server said it with the refusal.
let asking = null;
function unlocked(digits) {
  if (asking === null) {
    document.body.classList.add('locked');
    asking = askPin(digits).finally(() => {
      asking = null;
      document.body.classList.remove('locked');
    });
  }
  return asking;
}

// How often a page that asks for the PIN asks how the deck stands: it may be unlocked on
// another device meanwhile, as a screen that has no keyboard has to be.
const WATCH_SECONDS = 2;

function askPin(digits) {
  return new Promise((resolve) => {
    // Not a password field: a browser warns about those on a page without HTTPS, and
    // offers to save them. The digits are hidden by the style sheet instead.
    const pin = el('input', { className: 'field pin-field', type: 'text', inputMode: 'numeric', autocomplete: 'off', spellcheck: false, maxLength: 12 });
    const wrong = el('p', { className: 'error', hidden: true });
    wrong.setAttribute('role', 'alert');
    const unlock = el('button', { type: 'submit', className: 'primary', textContent: 'Unlock' });
    const form = el('form', { className: 'ask', noValidate: true }, [
      el('div', { className: 'ask-body' }, [
        el('label', {}, [`PIN of ${deckName()}`, pin]),
        wrong,
        el('p', { className: 'muted small', textContent: 'This deck is locked. Its PIN unlocks it for every device: given on another one, on the Settings page of the deck, it opens this page too.' }),
      ]),
      el('div', { className: 'form-foot between' }, [el('a', { className: 'link', href: '/', textContent: 'The decks' }), unlock]),
    ]);
    const dialog = el('dialog', {}, [form]);
    // (Escape does not let one past it.)
    dialog.addEventListener('cancel', (event) => event.preventDefault());
    // The deck is unlocked: the question goes, and the page goes on.
    const done = () => {
      clearInterval(watching);
      dialog.close();
      dialog.remove();
      resolve();
    };
    // Unlocked elsewhere, it is so here. (A server that does not answer is asked again.)
    const watching = setInterval(async () => {
      try {
        const { locked } = await (await fetch('api/lock')).json();
        if (locked === false) done();
      } catch (error) {
        if (!(error instanceof TypeError) && !(error instanceof SyntaxError)) throw error;
      }
    }, WATCH_SECONDS * 1000);
    // The PIN is given at its last digit, as Enter gives it: the page knows how many
    // there are. (Not again while it is being given: a wrong one is answered after a while.)
    pin.oninput = () => {
      if (pin.value.length === digits && !unlock.disabled) form.requestSubmit();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      unlock.disabled = true;
      try {
        const res = await fetch('api/unlock', { method: 'POST', headers: JSON_BODY, body: JSON.stringify({ pin: pin.value }) });
        const data = await res.json();
        if (res.ok) {
          done();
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
// fields hold; when it cannot (it throws), why is said right under the buttons, where the
// person is, and not at the top of the page. `cancelled` is told when Cancel was pressed,
// where who made the buttons has something to do then.
export function editThenSave(fields, save, { cancelled = () => {} } = {}) {
  const button = (className, textContent, onclick) => el('button', { type: 'button', className, textContent, onclick });
  const said = el('span', { className: 'hint saved-mark' });
  said.setAttribute('role', 'status');
  const wrong = el('p', { className: 'error', hidden: true });
  wrong.setAttribute('role', 'alert');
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
    wrong.hidden = true;
    set(true);
    fields[0].focus();
  });
  const cancel = button('link', 'Cancel', () => {
    fields.forEach((field, index) => putBack(field, before[index]));
    wrong.hidden = true;
    set(false);
    cancelled();
  });
  const store = button('primary', 'Save', async () => {
    wrong.hidden = true;
    try {
      await save();
      set(false);
      said.textContent = 'Saved.';
    } catch (error) {
      wrong.textContent = error.message;
      wrong.hidden = false;
    }
  });
  set(false);
  return el('div', { className: 'group' }, [el('div', { className: 'row-tools start' }, [edit, cancel, store, said]), wrong]);
}

// The address of a deck, as it is shown where decks are listed: the way to its pictures.
// It opens the deck in a tab of its own, as a deck is to be put on a screen.
export const deckAddress = (name) => el('a', { className: 'path', href: `/${name}/`, target: '_blank', textContent: `${location.origin}/${name}/` });

// The way to what is not of one deck.
const APP = ['Digital Deck', [['Decks', '/']]];
// What the browser keeps of the menu, under this name: 'hidden' once the person has put
// it away, 'shown' once they have brought it back; nothing until they did either. It is
// of the browser, not of a deck: so on every page of Digital Deck, and the next time.
const MENU_KEPT = 'digital-deck.menu';
// Where the browser keeps things for the pages; null in a browser that is set to keep
// nothing for a page, which says so with an error when it is asked. The menu is then as
// it is made, and the button still puts it away, on the page it is pressed on.
const keeping = () => {
  try {
    return localStorage;
  } catch (error) {
    if (error.name !== 'SecurityError') throw error;
    return null;
  }
};

// Puts the menu left of <main>: on a page of a deck, that deck's pages by its name, and
// under them the way to the decks. `deck` is the deck that the page is of, where that is
// not what its address says: none, on the page for an address with nothing at it. And
// puts a button first in the head of the page, which puts the menu away and brings it
// back: put away, what is beside it has the whole width.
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
  menu.id = 'menu';
  const kept = keeping()?.getItem(MENU_KEPT) ?? null;
  if (![null, 'shown', 'hidden'].includes(kept)) throw new Error(`What this browser keeps of the menu (${MENU_KEPT}) is neither "shown" nor "hidden": ${kept}`);
  const toggle = el('button', { type: 'button', className: 'menu-toggle', title: 'Menu' });
  toggle.setAttribute('aria-label', 'Menu');
  toggle.setAttribute('aria-controls', menu.id);
  // The page says of itself whether the menu is put away, for its style to go by
  // (style.css), and the button says it to who cannot see it.
  const put = (hidden) => {
    document.body.classList.toggle('menu-hidden', hidden);
    toggle.setAttribute('aria-expanded', String(!hidden));
  };
  toggle.onclick = () => {
    const hidden = !document.body.classList.contains('menu-hidden');
    keeping()?.setItem(MENU_KEPT, hidden ? 'hidden' : 'shown');
    put(hidden);
  };
  put(kept === 'hidden');
  document.querySelector('main').before(menu);
  document.querySelector('.page-head').prepend(toggle);
}
