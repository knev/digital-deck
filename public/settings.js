// The Settings of a deck: its picture folders, the time per picture and how fast the
// pictures move, and the order of the pictures. The page is at the deck's address (/personal/settings), and what it asks the
// server for is written from there: api/settings is /personal/api/settings.
import { $, el, api, ask, deckName, showNotice, showVersion, editThenSave, mountShell } from '/ui.js';
import { UNITS, asAmount, asSeconds, leftSaid } from '/duration.js';
import { chooseFolder } from '/browse.js';
import { pictureControls } from '/controls.js';
import { fillOf, roundSaid, squareSaid, timesWritten } from '/round.js';

const counted = (pictures) => (pictures === 0 ? 'no pictures' : pictures === 1 ? '1 picture' : `${pictures} pictures`);

// Each part of the page shows its own setting, so that saving one leaves what is being
// typed in another as it is.

// Under the folders, for each: where it is on this computer, with /* after it when it is
// meant alone and /** when the folders in it are meant too, and how many pictures that
// are; or what is wrong with it.
function showFolderStatus({ pictureDirs }) {
  const line = (className, textContent) => el('li', { className, textContent });
  $('folders-where').replaceChildren(...pictureDirs.map((folder) => {
    if (folder.problem === null) return line('hint', `${folder.directory}/${folder.withFoldersIn ? '**' : '*'}: ${counted(folder.pictures)}`);
    // (A problem names the folder, unless where the folder is cannot be told at all.)
    return line('hint error', `${folder.directory === null ? `${folder.written}: ` : ''}${folder.problem}.`);
  }));
  if (pictureDirs.length === 0) $('folders-where').append(line('hint', 'No folder is set yet.'));
}

// The folders as they were written, and what there is to say of each.
function showFolders(settings) {
  $('picture-dirs').value = settings.pictureDirs.map((folder) => folder.written).join('\n');
  $('picture-dirs').rows = Math.max(4, settings.pictureDirs.length + 1);
  showFolderStatus(settings);
}

// ---- Pictures in a list: what the screens showed last, and what is excluded ----

// The name of the folder that deleted pictures are moved into, as the server says it.
let deletedDir = '';

// What a picture looks like, small: the picture itself, drawn small by the browser. One
// that is not a picture of the folders any more has nothing to show.
const thumb = ({ picture }) => (picture === null
  ? el('div', { className: 'thumb gone', textContent: '?' })
  : el('img', { className: 'thumb', src: picture, alt: '', loading: 'lazy' }));

// A file on one line, however long it is: where there is not room for all of it, its
// middle gives way to "…", and the name of the file, at its end, stays. (All of it is
// what shows when the pointer rests on it.)
function onOneLine(file) {
  const name = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return el('span', { className: 'path one-line', title: file }, [
    el('span', { className: 'start', textContent: file.slice(0, name) }),
    el('span', { className: 'end', textContent: file.slice(name) }),
  ]);
}
// A file that is drawn so is two parts, side by side, and a browser that copies what is
// selected puts a new line between two such parts. So what is selected within one file
// is put on the clipboard in one piece, as the file is. (What is selected across more
// than one file, or across anything else of the page, is copied as the browser does it.)
document.addEventListener('copy', (event) => {
  const selection = getSelection();
  if (selection.isCollapsed) return;
  const over = selection.getRangeAt(0).commonAncestorContainer;
  const file = (over.nodeType === Node.ELEMENT_NODE ? over : over.parentElement).closest('.path.one-line');
  if (file === null) return;
  event.clipboardData.setData('text/plain', selection.toString().replace(/\n/g, ''));
  event.preventDefault();
});

// A link that shows a picture by itself, with the file it is in full, in a new tab or
// window of the browser: what is pressed on is as `looks` and `inside` say.
const opens = (picture, looks, inside = []) => el('a', { ...looks, href: `view?${new URLSearchParams({ file: picture.file })}`, target: '_blank' }, inside);
// The word to press that does so (in a list of rows close together, where a button would
// be too high), and what the picture looks like, small, as a thing to press on that does
// the same. (One that is not a picture of the folders any more cannot be opened.)
const openIt = (picture) => opens(picture, { className: 'link', textContent: 'Open' });
const openThumb = (picture) => (picture.picture === null ? thumb(picture) : opens(picture, { className: 'thumb-link', title: 'Open' }, [thumb(picture)]));

// A picture in a list: the file it is, on one line, with what there is to say of it
// `under` that; and at the right edge the buttons for what can be done with it; before
// them, where `drawn` says so, what the picture looks like, which opens it.
function pictureRow(picture, under, buttons, { drawn }) {
  return el('li', {}, [...(drawn ? [openThumb(picture)] : []), el('div', { className: 'what' }, [onOneLine(picture.file), ...under]), el('div', { className: 'picture-tools' }, buttons)]);
}
// A word about a picture, under its file.
const word = (textContent) => el('span', { className: 'hint small', textContent });
// The list that names an excluded picture (the file it is, at the top of a picture
// folder), under the file of the picture: a path on one line as that is, smaller and
// lighter, being of less weight.
const listPath = (list) => {
  const path = onOneLine(list);
  path.classList.add('of-list');
  return path;
};
const button = (className, textContent, onclick) => el('button', { type: 'button', className, textContent, onclick });

// Does what a button asks for, and says so on the page when it could not be done: at the
// top of the page, or in `where`, for what is asked for in a section that has a place of
// its own to say so (one that is far from the top of the page).
async function act(work, where = $('notice')) {
  $('notice').hidden = true;
  where.hidden = true;
  try {
    await work();
  } catch (error) {
    where.textContent = error.message;
    where.hidden = false;
  }
}

// The excluded pictures, each by its file alone, on a line of text: there may be many, and
// a picture is a press on Open away. One that is not a picture of the folders any more cannot be opened.
function showExcluded({ excluded }) {
  // They are kept in the order they were excluded in: the one excluded last comes first
  // here, at the top of a list that is only a few rows high.
  $('excluded').replaceChildren(...[...excluded].reverse().map((picture) => (picture.picture === null
    ? pictureRow(picture, [...picture.lists.map(listPath), word('This file is not a picture of the folders any more.')], [button('link', 'Take off the list', () => include(picture))], { drawn: false })
    : pictureRow(picture, picture.lists.map(listPath), [openIt(picture), button('link', 'Include', () => include(picture))], { drawn: false }))));
  $('excluded-count').textContent = excluded.length === 1 ? '1 picture is excluded.' : `${excluded.length} pictures are excluded, the one excluded last first.`;
  $('excluded-count').hidden = excluded.length === 0;
  $('excluded-none').hidden = excluded.length > 0;
}

// The pictures that the screens showed last. The page asks for them again and again, and
// draws them anew only when they are others than before: a picture is not loaded twice.
let shownNow = null;
async function showShown() {
  const { pictures } = await api('GET', 'api/showing');
  const asText = JSON.stringify(pictures);
  if (asText === shownNow) return;
  shownNow = asText;
  $('shown').replaceChildren(...pictures.map((picture, place) => pictureRow(picture, place === 0 ? [word('The latest.')] : [], [
    button('secondary', 'Exclude', () => exclude(picture)),
    button('secondary', 'Delete', () => remove(picture)),
  ], { drawn: true })));
  $('shown-none').hidden = pictures.length > 0;
}

// ---- The controls of the pictures, for the screens that show the deck ----

// The same three buttons as on the page of the deck (controls.js). Pressed here, they are
// for every screen that shows the deck: the deck is played on the server, and the
// screens, which ask it every second, show what it says.
const controls = pictureControls();
for (const each of controls.all) each.className = 'secondary';
$('shown-controls').append(...controls.all);
// Whether the pictures are held, as the server said it last.
const held = () => controls.pause.getAttribute('aria-pressed') === 'true';
function showPlaying({ paused }) {
  controls.pause.setAttribute('aria-pressed', String(paused));
  $('shown-paused').hidden = !paused;
}
// A press is done on the server, where the deck is played: what is on screen is another
// at once, and so are the list of what was shown and the map.
const press = (control) => act(async () => {
  showPlaying(await api('POST', 'api/controls', { control }));
  await showScreens();
});
controls.previous.onclick = () => press('previous');
controls.next.onclick = () => press('next');
controls.pause.onclick = () => press(held() ? 'play' : 'pause');
// The deck as a map, under Order (see round.js): a square for each picture, with how
// often it came up; green once it was shown in the round that is on, and marked while it
// is on screen. A square is pressed to open its picture, as a small picture is. The map
// is drawn anew only when it is another than before.
let roundNow = null;
function showRound({ pictures, time }) {
  const asText = JSON.stringify(pictures);
  if (asText !== roundNow) drawRound(pictures, asText);
  showTimeRunning(time);
}
function drawRound(pictures, asText) {
  roundNow = asText;
  $('round-said').textContent = roundSaid(pictures);
  $('round-map').replaceChildren(...pictures.map((picture) => opens(picture, { className: `square${picture.shown ? ' shown' : ''}${picture.now ? ' now' : ''}`, title: squareSaid(picture), textContent: timesWritten(picture.times) })));
}
// The square of the picture that is on screen (of two that are side by side, both) fills
// with the green of one that was shown, from its top, as the time of the picture runs out (round.js: how far, and how long it
// takes). What fills it is drawn under its number (style.css). It is set going anew each
// time the map is asked for, from where the server says the time is: so it is right
// again within three seconds of the pictures being held or let go, a control being
// pressed on a screen, or the time per picture being changed.
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
let filling = [];
function showTimeRunning(time) {
  for (const each of filling) each.cancel();
  filling = [];
  const fill = fillOf(time, { still: lessMotion.matches });
  if (fill === null) return;
  for (const square of $('round-map').querySelectorAll('.square.now')) {
    filling.push(square.animate([{ transform: `scaleY(${fill.from})` }, { transform: `scaleY(${fill.to})` }], { duration: fill.ms, easing: 'linear', fill: 'forwards', pseudoElement: '::before' }));
  }
}
// What there is to say of the screens: whether their pictures are held (which may have
// been said on a screen itself), how far the round has come, and what they showed last.
// And how the deck stands, where it has a PIN: until when it is unlocked. Asked for again
// and again. The map is asked for before the list: asking for the map
// has the deck take up what was changed, so when the picture that was on screen has
// left the deck, the list has the one that came on screen in its place.
async function showScreens() {
  showPlaying(await api('GET', 'api/controls'));
  showRound(await api('GET', 'api/map'));
  await showShown();
  showPin(await api('GET', 'api/lock'));
}

// (What is on screen, and the map of the deck, are another once a picture has left the
// deck or come back to it: they are asked for at once, not when their turn comes.)
const exclude = (picture) => act(async () => {
  showExcluded(await api('POST', 'api/excluded', { file: picture.file }));
  await showScreens();
});
const include = (picture) => act(async () => {
  showExcluded(await api('DELETE', 'api/excluded', { file: picture.file }));
  await showScreens();
});
// Deleting is asked about first, with the picture in view: the list above may have moved
// on since the button was reached for.
const remove = (picture) => act(async () => {
  const sure = await ask([
    thumb(picture),
    el('span', { className: 'path', textContent: picture.file }),
    el('p', { textContent: `Delete this picture? Its file is moved into the folder ${deletedDir} of its picture folder, out of the deck, with the time behind its name. Nothing is erased: it can be moved back from there.` }),
  ], 'Delete', { danger: true });
  if (!sure) return;
  await api('POST', 'api/deleted', { file: picture.file });
  // One picture fewer in its folder, and none of it among the excluded.
  const settings = await api('GET', 'api/settings');
  showFolderStatus(settings);
  showExcluded(settings);
  await showScreens();
});

// What the server says with commands in it, each between backticks: a command is drawn as
// what is typed, as a path is.
const withCommands = (text) => text.split('`').map((part, place) => (place % 2 === 1 ? el('code', { className: 'path', textContent: part }) : part));

// The kinds of file that are pictures here: those a browser shows as they are; then the
// kinds it cannot show, each with the tool that converts it on this computer, or, where
// there is none, with what it takes. And where the copies go. And the same of rotating:
// what does it for each kind, or what it takes.
function showFileTypes({ converters, rotating, pictureEndings }) {
  const written = (endings) => endings.map((ending) => `.${ending}`).join(', ');
  // What is a picture and is not of a kind that is converted, a browser shows as it is.
  const asTheyAre = pictureEndings.filter((ending) => !converters.kinds.some((kind) => kind.endings.includes(ending)));
  const line = (name, endings, said) => el('li', { className: 'hint' }, [el('strong', { textContent: name }), ` (${written(endings)}): `, ...said]);
  // A kind that takes a tool: `done` is what is said before the tool that there is, `after` behind it, and `missing` where there is none.
  const withTool = (kind, done, missing, after = []) => line(kind.name, kind.endings, kind.tool !== null
    ? [done, el('span', { className: 'path', textContent: kind.tool }), ...after]
    : [missing, el('br'), 'Install: ', ...withCommands(kind.needs)]);
  $('converters').replaceChildren(
    line('Shown as they are', asTheyAre, ['a browser shows these itself.']),
    ...converters.kinds.map((kind) => withTool(kind, 'converted with ', 'passed over: no tool that converts them was found on this computer.')),
  );
  $('rotating').replaceChildren(
    line('JPEG', ['jpg', 'jpeg'], ['rotated by Digital Deck itself', el('br'), 'Lossless? Yes.']),
    ...rotating.map((kind) => withTool(kind, 'rotated with ', 'cannot be rotated: no tool that does it was found on this computer.', [el('br'), `Lossless? ${kind.lossless}`])),
    line('RAW', converters.kinds.find((kind) => kind.name === 'RAW').endings, ['cannot be rotated: no tool writes these.']),
  );
  $('copies').textContent = `The copies are kept in ${converters.directory} while Digital Deck runs: at most ${Math.round(converters.maxBytes / (1024 * 1024))} MB of them, those longest unused going first. A tool that is installed while Digital Deck runs is found within a minute: load this page again then.`;
}

// What a switch of Display said it could not do (Side-by-side, that it takes a target
// resolution) is said no longer: once the section is saved, and once Cancel is pressed there.
const displayUnsaid = () => { $('target-error').hidden = true; };

// Display: the resolution of the screen that the deck is made for, where it has one, and
// whether what is outside the space of that resolution is shown as such, and whether two
// pictures are put side by side in it; and
// whether a picture may be stretched to fill the screen, or cropped, each within which
// maximum (none, where the field is empty).
function showDisplay({ targetResolution, showBorder, sideBySide, fillScreen, fillScreenMaxPercent, crop, cropMaxPercent }) {
  $('target-width').value = targetResolution === null ? '' : targetResolution.width;
  $('target-height').value = targetResolution === null ? '' : targetResolution.height;
  $('show-border').checked = showBorder;
  // (Two pictures are put side by side on the screen of the target resolution: the
  // server switches it off with a target resolution that is taken away, and does not
  // switch it on without one, which the switch says when it is pressed then.)
  $('side-by-side').checked = sideBySide;
  // (What a switch of the section said it could not do is said no longer: the section is
  // shown as it is now, as after Display was saved, which is how a target resolution is set.)
  displayUnsaid();
  $('fill-screen').checked = fillScreen;
  $('fill-screen-max').value = fillScreenMaxPercent ?? '';
  $('crop').checked = crop;
  $('crop-max').value = cropMaxPercent ?? '';
}
// What the two fields of the Target Resolution say now, as the setting it is: a width
// and a height; none where neither is written. (One without the other is not a
// resolution, which the server says.)
function targetWritten() {
  const [width, height] = [$('target-width'), $('target-height')].map((field) => field.value.trim());
  if (width === '' && height === '') return null;
  return { width: Number(width), height: Number(height) };
}

// Timing: how long a picture is shown, in the unit that suits it (600 seconds are shown as
// 10 minutes; it is kept in seconds), and how it moves meanwhile: whether it does at all,
// how much larger it is shown, and how fast it goes across and up and down.
function showTiming({ secondsPerPicture, kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond }) {
  const { amount, unit } = asAmount(secondsPerPicture);
  $('time-amount').value = amount;
  $('time-unit').value = unit;
  $('ken-burns').checked = kenBurns;
  $('ken-burns-zoom').value = kenBurnsZoomPercent;
  $('ken-burns-horizontal').value = kenBurnsHorizontalPixelsPerSecond;
  $('ken-burns-vertical').value = kenBurnsVerticalPixelsPerSecond;
}
// What the fields of Timing say now, as the settings they are. (The switch of the Ken
// Burns effect is not one of them: it is stored by itself, as it is flipped.)
const timingWritten = () => ({
  secondsPerPicture: asSeconds(Number($('time-amount').value), $('time-unit').value),
  kenBurnsZoomPercent: Number($('ken-burns-zoom').value),
  kenBurnsHorizontalPixelsPerSecond: Number($('ken-burns-horizontal').value),
  kenBurnsVerticalPixelsPerSecond: Number($('ken-burns-vertical').value),
});
const showShuffle = ({ shuffle }) => { $('shuffle').checked = shuffle; };

const change = (values) => api('PUT', 'api/settings', values);
// The lines of the box that have something on them.
const foldersWritten = () => $('picture-dirs').value.split('\n').map((each) => each.trim()).filter((each) => each !== '');

mountShell();
// The tab is called as the deck is.
document.title = `Settings · ${deckName()} · Digital Deck`;
// A form is not sent anywhere: its setting is saved with its own button.
for (const form of document.forms) form.onsubmit = (event) => event.preventDefault();
// (Browse is for when the folders are being edited, as the field is.)
$('folders-buttons').replaceWith(editThenSave([$('picture-dirs'), $('browse')], async () => showFolders(await change({ pictureDirs: foldersWritten() }))));
// A folder that is chosen by going to it is written under those that are there. It is a
// folder of the deck once that is saved.
$('browse').onclick = async () => {
  const folder = await chooseFolder();
  if (folder === null) return;
  $('picture-dirs').value = [...foldersWritten(), folder].join('\n');
  $('picture-dirs').rows = Math.max(4, foldersWritten().length + 1);
};
$('time-unit').append(...UNITS.map(({ name }) => el('option', { value: name, textContent: name })));
// A maximum as it is written in its field: a number of percent; none where nothing is written.
const percentWritten = (field) => (field.value.trim() === '' ? null : Number(field.value));
// What the fields of Display say now, as the settings they are.
const displayWritten = () => ({
  targetResolution: targetWritten(),
  fillScreen: $('fill-screen').checked,
  fillScreenMaxPercent: percentWritten($('fill-screen-max')),
  crop: $('crop').checked,
  cropMaxPercent: percentWritten($('crop-max')),
});
// The fields of Display are edited and saved as one, with the buttons at its foot: the
// two numbers of the Target Resolution, and the two boxes to tick, each with its maximum.
// All of it is taken, or none.
$('display-buttons').replaceWith(editThenSave(['target-width', 'target-height', 'fill-screen', 'fill-screen-max', 'crop', 'crop-max'].map($), async () => showDisplay(await change(displayWritten())), { cancelled: displayUnsaid }));
// All of Timing is changed in one go, and all of it is taken or none.
$('timing-buttons').replaceWith(editThenSave(['time-amount', 'time-unit', 'ken-burns-zoom', 'ken-burns-horizontal', 'ken-burns-vertical'].map($), async () => showTiming(await change(timingWritten()))));
// A switch is stored as it is flipped, and says so: `flip` is the switch, `said` where it
// says so, and `name` the setting it is. What could not be stored is said in `wrong`: at
// the top of the page, or where the switch has a place of its own for that. Nothing else of the page is touched: what is
// being written in a field stays as it is.
function storedAsFlipped(flip, said, name, wrong = $('notice')) {
  flip.onchange = async () => {
    const asked = flip.checked;
    said.textContent = '';
    $('notice').hidden = true;
    wrong.hidden = true;
    try {
      flip.checked = (await change({ [name]: asked }))[name];
      said.textContent = 'Saved.';
    } catch (error) {
      flip.checked = !asked;
      wrong.textContent = error.message;
      wrong.hidden = false;
    }
  };
}
storedAsFlipped($('shuffle'), $('shuffle-said'), 'shuffle');
// What is outside the space of the Target Resolution is shown, or not, without Edit; and
// so are two pictures put side by side, or not.
// (What one of the two could not do is said under their line: Side-by-side, pressed
// without a target resolution, says there that it takes one.)
storedAsFlipped($('show-border'), $('show-border-said'), 'showBorder', $('target-error'));
storedAsFlipped($('side-by-side'), $('side-by-side-said'), 'sideBySide', $('target-error'));
// The Ken Burns effect is turned on and off without Edit, and without a number being changed.
storedAsFlipped($('ken-burns'), $('ken-burns-said'), 'kenBurns');

// The PIN of the deck, never the PIN itself: whether it has one, and how it stands (as the
// server tells it: see decks.js). A deck with a PIN is unlocked while this page shows,
// for every device: it is said until when, and it can be locked. The PIN it has is asked
// for where it has one: it is changed and taken away only with it.
function showPin({ hasPin, left }) {
  // (Said shortly: it is on one line, with the button that locks the deck behind it. That
  // it is so for every device is said beside the section.)
  $('pin-state').textContent = !hasPin ? 'No PIN: the deck is open to everyone who can reach it.'
    : left === null ? 'Unlocked, until it is locked.'
      : `Unlocked. Locks by itself in ${leftSaid(left)}.`;
  $('lock-now').hidden = !hasPin;
  $('pin-current-label').hidden = !hasPin;
  $('pin-set').textContent = hasPin ? 'Change the PIN' : 'Set PIN';
  $('pin-remove').hidden = !hasPin;
}
// A deck that is given its first PIN is unlocked, until it is locked. (A wrong PIN, where
// the deck has one, is said under the buttons of the section, as all that could not be
// done there is.)
$('pin-form').onsubmit = (event) => {
  event.preventDefault();
  $('pin-said').textContent = '';
  act(async () => {
    showPin(await api('PUT', 'api/pin', { pin: $('pin').value, current: $('pin-current').value }));
    $('pin').value = '';
    $('pin-current').value = '';
    $('pin-said').textContent = 'Saved.';
  }, $('pin-error'));
};
$('pin-remove').onclick = () => {
  $('pin-said').textContent = '';
  act(async () => {
    showPin(await api('DELETE', 'api/pin', { current: $('pin-current').value }));
    $('pin-current').value = '';
    $('pin-said').textContent = 'Saved.';
  }, $('pin-error'));
};
// The deck is locked for every device, and for this page with them: what the page asks
// next is answered with the question for the PIN.
$('lock-now').onclick = () => act(async () => {
  await api('POST', 'api/lock');
  await showScreens();
}, $('pin-error'));

// The time after which the deck locks by itself, in the unit that suits it; nothing where
// there is none, which is as it is written: nothing written is no time.
function showLockAfter({ lockAfterSeconds }) {
  const { amount, unit } = lockAfterSeconds === null ? { amount: '', unit: 'hours' } : asAmount(lockAfterSeconds);
  $('lock-after-amount').value = amount;
  $('lock-after-unit').value = unit;
}
const lockAfterWritten = () => ($('lock-after-amount').value.trim() === '' ? null : asSeconds(Number($('lock-after-amount').value), $('lock-after-unit').value));
$('lock-after-unit').append(...UNITS.map(({ name }) => el('option', { value: name, textContent: name })));
$('lock-after-buttons').replaceWith(editThenSave([$('lock-after-amount'), $('lock-after-unit')], async () => showLockAfter(await change({ lockAfterSeconds: lockAfterWritten() }))));

async function start() {
  try {
    await showVersion();
    const settings = await api('GET', 'api/settings');
    deletedDir = settings.deletedDir;
    showFolders(settings);
    showExcluded(settings);
    showFileTypes(settings);
    showDisplay(settings);
    showTiming(settings);
    showShuffle(settings);
    showLockAfter(settings);
    await showScreens();
    // What the screens show changes all the time.
    setInterval(() => showScreens().catch((error) => showNotice(error.message)), 3000);
  } catch (error) {
    showNotice(error.message);
  }
}
start();
