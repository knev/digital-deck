// Settings: the picture folders, the time per picture, and the order of the pictures.
import { $, el, api, showNotice, editThenSave, mountShell } from '/ui.js';
import { UNITS, asAmount, asSeconds } from '/duration.js';

const counted = (pictures) => (pictures === 0 ? 'no pictures' : pictures === 1 ? '1 picture' : `${pictures} pictures`);

// Each part of the page shows its own setting, so that saving one leaves what is being
// typed in another as it is.

// The folders as they were written, and under them, for each: where it is on this
// computer and how many pictures it holds, or what is wrong with it.
function showFolders({ pictureDirs }) {
  $('picture-dirs').value = pictureDirs.map((folder) => folder.written).join('\n');
  $('picture-dirs').rows = Math.max(4, pictureDirs.length + 1);
  const line = (className, textContent) => el('li', { className, textContent });
  $('folders-where').replaceChildren(...pictureDirs.map((folder) => {
    if (folder.problem === null) return line('hint', `${folder.directory}: ${counted(folder.pictures)}`);
    // (A problem names the folder, unless where the folder is cannot be told at all.)
    return line('hint error', `${folder.directory === null ? `${folder.written}: ` : ''}${folder.problem}.`);
  }));
  if (pictureDirs.length === 0) $('folders-where').append(line('hint', 'No folder is set yet.'));
}

// The kinds of picture that a browser cannot show: each with the tool that converts it on
// this computer, or, where there is none, with what it takes. And where the copies go.
function showConverters({ converters }) {
  $('converters').replaceChildren(...converters.kinds.map((kind) => {
    const kindAndEndings = [el('strong', { textContent: kind.name }), ` (${kind.endings.map((ending) => `.${ending}`).join(', ')}): `];
    if (kind.tool !== null) return el('li', { className: 'hint' }, [...kindAndEndings, 'converted with ', el('span', { className: 'path', textContent: kind.tool })]);
    return el('li', { className: 'hint' }, [
      ...kindAndEndings, 'passed over: no tool that converts them was found on this computer. What it takes:',
      el('ul', {}, kind.needs.map((need) => el('li', { textContent: need }))),
    ]);
  }));
  $('copies').textContent = `The copies are kept in ${converters.directory} while Digital Deck runs: at most ${Math.round(converters.maxBytes / (1024 * 1024))} MB of them, those longest unused going first. A tool that is installed while Digital Deck runs is found within a minute: load this page again then.`;
}

// The time in the unit that suits it: 600 seconds are shown as 10 minutes. (It is kept in seconds.)
function showTime({ secondsPerPicture }) {
  const { amount, unit } = asAmount(secondsPerPicture);
  $('time-amount').value = amount;
  $('time-unit').value = unit;
}
const showShuffle = ({ shuffle }) => { $('shuffle').checked = shuffle; };

const change = (values) => api('PUT', '/api/settings', values);
// The lines of the box that have something on them.
const foldersWritten = () => $('picture-dirs').value.split('\n').map((each) => each.trim()).filter((each) => each !== '');

mountShell('/settings');
// A form is not sent anywhere: its setting is saved with its own button.
for (const form of document.forms) form.onsubmit = (event) => event.preventDefault();
$('folders-buttons').replaceWith(editThenSave([$('picture-dirs')], async () => showFolders(await change({ pictureDirs: foldersWritten() }))));
$('time-unit').append(...UNITS.map(({ name }) => el('option', { value: name, textContent: name })));
$('time-buttons').replaceWith(editThenSave([$('time-amount'), $('time-unit')], async () => showTime(await change({ secondsPerPicture: asSeconds(Number($('time-amount').value), $('time-unit').value) }))));
// The switch is stored as it is flipped, and says so.
$('shuffle').onchange = async () => {
  const asked = $('shuffle').checked;
  $('shuffle-said').textContent = '';
  $('notice').hidden = true;
  try {
    showShuffle(await change({ shuffle: asked }));
    $('shuffle-said').textContent = 'Saved.';
  } catch (error) {
    $('shuffle').checked = !asked;
    showNotice(error.message);
  }
};

async function start() {
  try {
    $('version').textContent = `Version ${(await api('GET', '/api/version')).version}`;
    const settings = await api('GET', '/api/settings');
    showFolders(settings);
    showConverters(settings);
    showTime(settings);
    showShuffle(settings);
    $('counted').textContent = `A picture is a file whose name ends in ${settings.pictureEndings.map((ending) => `.${ending}`).join(', ')}. Hidden files and folders (their names start with a dot) are left out, and links are not followed.`;
  } catch (error) {
    showNotice(error.message);
  }
}
start();
