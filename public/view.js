// One picture by itself, with the file that it is written over it in full: what Open on
// the Settings page shows, in a tab of its own. The file is named in the address. And the
// two buttons that rotate it, for good: the server writes the file anew, and keeps the
// one that was among the deleted.
import { $, api } from '/ui.js';

let file = new URLSearchParams(location.search).get('file') ?? '';
function showFile() {
  $('file').textContent = file;
  // The tab is called as the file is.
  if (file !== '') document.title = file;
}
showFile();

function say(message) {
  $('message').textContent = message;
  $('message').hidden = false;
}

function show(address) {
  $('picture').src = address;
  $('picture').hidden = false;
}

// A press on one of the buttons. While the picture is being rotated neither can be
// pressed: each press is one quarter of what the picture is then.
async function rotate(direction) {
  const buttons = [$('rotate-left'), $('rotate-right')];
  for (const button of buttons) button.disabled = true;
  $('message').hidden = true;
  try {
    const rotated = await api('POST', 'api/rotated', { file, direction });
    show(rotated.picture);
    // (A picture that lost something by it has another name from then on: the page is of
    // that file then, also when it is loaded again.)
    if (rotated.file !== file) {
      file = rotated.file;
      showFile();
      history.replaceState(null, '', `?${new URLSearchParams({ file })}`);
    }
  } catch (error) {
    say(error.message);
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}
$('rotate-left').onclick = () => rotate('left');
$('rotate-right').onclick = () => rotate('right');

async function start() {
  try {
    // The server says where the picture of that file is to be had: only a picture of the folders is.
    const { picture } = await api('GET', `api/picture-of?${new URLSearchParams({ file })}`);
    $('picture').onerror = () => say('This picture could not be shown.');
    show(picture);
    $('rotate').hidden = false;
  } catch (error) {
    say(error.message);
  }
}
start();
