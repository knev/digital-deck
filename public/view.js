// One picture by itself, with the file that it is written over it in full: what Open on
// the Settings page shows, in a tab of its own. The file is named in the address.
import { $, api } from '/ui.js';

const file = new URLSearchParams(location.search).get('file') ?? '';
$('file').textContent = file;
// The tab is called as the file is.
if (file !== '') document.title = file;

function say(message) {
  $('message').textContent = message;
  $('message').hidden = false;
}

async function start() {
  try {
    // The server says where the picture of that file is to be had: only a picture of the folders is.
    const { picture } = await api('GET', `/api/picture-of?${new URLSearchParams({ file })}`);
    $('picture').onerror = () => say('This picture could not be shown.');
    $('picture').src = picture;
    $('picture').hidden = false;
  } catch (error) {
    say(error.message);
  }
}
start();
