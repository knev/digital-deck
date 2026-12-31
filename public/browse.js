// Choosing a folder of the computer that Digital Deck runs on, by going to it: a dialog
// that shows the folders in a folder, each a press away. It is for where the path of a
// folder cannot be copied from: the browser is on another computer than Digital Deck.
import { api, el } from '/ui.js';

const count = (number, one, many) => (number === 1 ? `1 ${one}` : `${number} ${many}`);

// Asks which folder. Resolves with the folder as it is to be written among the picture
// folders: its full path, with /** after it when the pictures of the folders in it are
// meant too. Null when none was chosen.
export function chooseFolder() {
  return new Promise((resolve) => {
    const where = el('span', { className: 'path browse-where' });
    const up = el('button', { type: 'button', className: 'secondary', textContent: 'Up', disabled: true });
    const list = el('ul', { className: 'pictures scrolls compact browse-folders' });
    const about = el('p', { className: 'hint small' });
    about.setAttribute('role', 'status');
    const deeper = el('input', { type: 'checkbox' });
    // (There is no folder to choose until the server has told of one.)
    const choose = el('button', { type: 'submit', className: 'primary', value: 'ok', textContent: 'Choose this folder', disabled: true });
    const cancel = el('button', { type: 'submit', className: 'secondary', value: 'cancel', textContent: 'Cancel' });
    const form = el('form', { method: 'dialog', className: 'ask' }, [
      el('div', { className: 'ask-body' }, [
        el('div', { className: 'label', textContent: 'Choose a folder' }),
        el('div', { className: 'browse-at' }, [up, where]),
        list,
        about,
        el('label', { className: 'check browse-deeper' }, [deeper, 'With the pictures of the folders in it']),
      ]),
      el('div', { className: 'form-foot ask-foot' }, [choose, cancel]),
    ]);
    const dialog = el('dialog', {}, [form]);

    // The folder that is looked into, as the server told of it; null until it has.
    let here = null;
    // Looks into the folder at `directory` (the one that looking starts in, when it is
    // ''), and shows what is in it. A folder that cannot be looked into is said to be so,
    // and what showed stays.
    async function lookInto(directory) {
      let said;
      try {
        said = await api('GET', `api/folders?${new URLSearchParams({ in: directory })}`);
      } catch (error) {
        about.textContent = error.message;
        return;
      }
      here = said;
      where.textContent = here.directory;
      up.disabled = here.parent === null;
      choose.disabled = false;
      list.replaceChildren(...here.folders.map((folder) => el('li', {}, [
        el('button', { type: 'button', className: 'link folder', textContent: folder.name, onclick: () => lookInto(folder.directory) }),
        el('span', { className: 'into', textContent: '›', ariaHidden: 'true' }),
      ])));
      list.scrollTop = 0;
      // The folder that was pressed is gone with the list it was in, and with it what the
      // keys act on: that is now the first folder here, or, where there is none, the
      // button that chooses this one.
      if (!form.contains(document.activeElement)) (list.querySelector('button') ?? choose).focus();
      about.textContent = `${here.pictures === 0 ? 'No pictures' : count(here.pictures, 'picture', 'pictures')} in this folder itself. ${here.folders.length === 0 ? 'No folders' : count(here.folders.length, 'folder', 'folders')} in it.`;
    }
    up.onclick = () => lookInto(here.parent);
    dialog.onclick = (event) => { if (event.target === dialog) dialog.close('cancel'); };
    dialog.onclose = () => {
      dialog.remove();
      if (dialog.returnValue !== 'ok' || here === null) {
        resolve(null);
        return;
      }
      // With the folders in it, the folder is written with /** after it. (The top of the
      // file system is written "/" as it is.)
      const withFoldersIn = `${here.directory.endsWith('/') ? here.directory : `${here.directory}/`}**`;
      resolve(deeper.checked ? withFoldersIn : here.directory);
    };
    document.body.append(dialog);
    dialog.showModal();
    // (Not the box to tick, which a browser would pick: a key pressed too soon would tick it.)
    cancel.focus();
    lookInto('');
  });
}
