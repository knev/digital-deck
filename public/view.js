// One picture by itself, with the file that it is written over it in full: what Open on
// the Settings page shows, in a tab of its own. The file is named in the address. And the
// two buttons that rotate it, here on the page only, until Save is pressed: the server
// then writes the file anew, once, however it was turned, and keeps the one that was
// among the deleted.
import { $, api } from '/ui.js';

let file = new URLSearchParams(location.search).get('file') ?? '';
function showFile() {
  $('file').textContent = file;
  // The tab is called as the file is.
  if (file !== '') document.title = file;
}
showFile();

// How far the picture is turned on the page, to the right in degrees: what there is to save.
let turned = 0;

// Puts the picture in the space under the head, as large as fits, turned as it is. (On its
// side it is as wide as the space is high.)
function put() {
  const { clientWidth, clientHeight } = $('stage');
  const onItsSide = turned % 180 !== 0;
  $('picture').style.width = `${onItsSide ? clientHeight : clientWidth}px`;
  $('picture').style.height = `${onItsSide ? clientWidth : clientHeight}px`;
  $('picture').style.transform = `translate(-50%, -50%) rotate(${turned}deg)`;
  $('save').hidden = turned === 0;
}
addEventListener('resize', put);

// Says something under the picture; nothing, where there is nothing to say.
function say(message) {
  $('message').textContent = message;
  $('message').hidden = message === '';
  put();
}

function show(address) {
  $('picture').src = address;
  $('picture').hidden = false;
  put();
}

function turn(degrees) {
  turned = (turned + degrees) % 360;
  say('');
}
$('rotate-left').onclick = () => turn(270);
$('rotate-right').onclick = () => turn(90);

// Saves the picture as it is turned. Nothing can be pressed meanwhile.
$('save').onclick = async () => {
  const buttons = [$('save'), $('rotate-left'), $('rotate-right')];
  for (const button of buttons) button.disabled = true;
  say('');
  try {
    const rotated = await api('POST', 'api/rotated', { file, degrees: turned });
    // (A picture that lost something by it has another name from then on: the page is of
    // that file then, also when it is loaded again.)
    if (rotated.file !== file) {
      file = rotated.file;
      showFile();
      history.replaceState(null, '', `?${new URLSearchParams({ file })}`);
    }
    // The picture as it was saved takes the place of the one that is turned here, once it
    // is there: so it is not seen to turn back and forth. (One that cannot be shown says so.)
    const saved = new Image();
    saved.src = rotated.picture;
    await saved.decode().catch(() => {});
    turned = 0;
    show(rotated.picture);
  } catch (error) {
    say(error.message);
  } finally {
    for (const button of buttons) button.disabled = false;
  }
};
// Who leaves the page with something that is not saved is asked first, by the browser.
addEventListener('beforeunload', (event) => {
  if (turned !== 0) event.preventDefault();
});

async function start() {
  try {
    // The server says where the picture of that file is to be had: only a picture of the folders is.
    const { picture } = await api('GET', `api/picture-of?${new URLSearchParams({ file })}`);
    $('picture').onerror = () => say('This picture could not be shown.');
    // (The buttons first: the head is higher with them, and the space for the picture is what it leaves.)
    $('rotate').hidden = false;
    show(picture);
  } catch (error) {
    say(error.message);
  }
}
start();
