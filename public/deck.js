// The page of a deck: shows its pictures one after the other, on the one page. The
// address of the page stays as it is: a picture is changed in the page, and what is
// changed under Settings reaches a page that is open without it being loaded from
// anywhere else. The page is at the deck's address (/personal/), and what it asks the
// server for is written from there: api/deck is /personal/api/deck.
import { $, api, deckName } from '/ui.js';
import { pictureControls } from '/controls.js';
import { markOf, openSequence } from '/sequence.js';
import { motion } from '/motion.js';

// How often the page asks what there is to show, which has the server look through the
// folders. It is how a screen that nobody touches comes by a picture that was put into a
// folder.
const REFRESH_SECONDS = 60;
// How often the page asks whether something of the deck was changed under Settings: a
// picture excluded or deleted, a setting. That costs the server nothing to answer, and
// when it was, the page asks what there is to show at once: a picture that was excluded
// gives way within seconds. It is told what the controls of the deck say with it: a
// control that is pressed under Settings is on the screen within a second.
const CHANGES_SECONDS = 1;
// How long the controls and the pointer stay once the pointer was moved.
const CONTROLS_SECONDS = 3;

const layers = [...document.querySelectorAll('.picture')];
// Which of the two layers shows; the next picture is loaded into the other.
let front = 0;
// The address of the picture that shows; null while none does.
let showing = null;
// What there is to show, as the server said it last, and the order made of it; null while there is nothing.
let deck = null;
let sequence = null;
// The version of the app that this page was loaded from.
let version = null;
// How often the deck was changed, as the server counted it last; null until it has said.
let changes = null;
// What the controls of the deck said last (see src/playing.js): whether the picture that
// shows is held, how many steps the screens were told to take, and how often a control
// was pressed. The last two are null until the server has said.
let paused = false;
let steps = null;
let presses = null;
// The controls of the pictures, on the page: the one before, pause, the next.
const controls = pictureControls({ keys: true });
$('controls').prepend(...controls.all);
// The wait for the next picture: there is one at a time.
let timer = null;
// Counts the pictures asked for: one that is still loading when another is asked for is given up.
let asked = 0;
// How the picture in each layer moves while it shows (the Ken Burns effect: see
// motion.js): its movements, across and up and down. A layer whose picture stands still
// has none.
const movements = new Map();
// Whether the person has asked their computer for less movement: pictures then stand
// still, whatever is set.
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

// What is set of the effect for a deck, as one text: two decks with the same move their
// pictures in the same way.
const movingOf = ({ kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond }) => JSON.stringify([kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond]);

// Sets the picture in `layer` moving, as is set for the deck: larger than it fits the
// window, and across the window and back, for as long as it shows.
function move(layer) {
  // (What moved in this layer before, a picture that has gone, moves no more, and the
  // layer is as large as the window again.)
  for (const movement of movements.get(layer) || []) movement.cancel();
  movements.delete(layer);
  layer.style.transform = '';
  const how = lessMotion.matches ? null : motion({
    on: deck.kenBurns,
    zoomPercent: deck.kenBurnsZoomPercent,
    horizontalPixelsPerSecond: deck.kenBurnsHorizontalPixelsPerSecond,
    verticalPixelsPerSecond: deck.kenBurnsVerticalPixelsPerSecond,
    window: { width: innerWidth, height: innerHeight },
    picture: { width: layer.naturalWidth, height: layer.naturalHeight },
  });
  if (how === null) return;
  const larger = `scale(${how.zoom})`;
  layer.style.transform = larger;
  // Back and forth without end, at one speed all the way, as the speed is what was set.
  const backAndForth = ({ seconds }) => ({ duration: seconds * 1000, iterations: Infinity, direction: 'alternate', easing: 'linear' });
  // Across and up and down are two movements, each with its own time, so each is of a
  // property of its own: "translate" for across, "transform" for up and down. A browser
  // does the first after the second: both are in pixels of the window.
  const both = [];
  if (how.across) both.push(layer.animate([{ translate: `${how.across.from}px 0px` }, { translate: `${how.across.to}px 0px` }], backAndForth(how.across)));
  if (how.down) both.push(layer.animate([{ transform: `translateY(${how.down.from}px) ${larger}` }, { transform: `translateY(${how.down.to}px) ${larger}` }], backAndForth(how.down)));
  if (paused) for (const movement of both) movement.pause();
  movements.set(layer, both);
}

// ---- The round that is on, as the browser remembers it ----

// Shuffled, each picture comes once before any comes again: a round. A page that is
// loaded anew goes on with the round that was on, and does not start one: the browser
// remembers the pictures that were shown in it, each by a short mark (see sequence.js),
// for each deck by itself. (A browser that keeps nothing for a page, as a private window
// may not, has every load start a round.)
const roundPlace = `digital-deck.round.${deckName()}`;
// The mark of a picture: of its address without the key of the deck, which is not the
// picture's, and is another once the PIN is.
function markOfPicture(address) {
  const url = new URL(address, location.href);
  url.searchParams.delete('key');
  return markOf(url.pathname + url.search);
}
// Those of `pictures` that the browser remembers as shown in the round that is on.
function remembered(pictures) {
  let written;
  try {
    written = localStorage.getItem(roundPlace);
  } catch (error) {
    // The browser keeps nothing for this page.
    return [];
  }
  if (written === null) return [];
  // What is there is what this page wrote: a list of marks. What is anything else is not
  // made do with (see where this is asked for).
  const marks = JSON.parse(written);
  if (!Array.isArray(marks) || marks.some((mark) => typeof mark !== 'string')) throw new Error('it is not a list of marks');
  const shown = new Set(marks);
  return pictures.filter((picture) => shown.has(markOfPicture(picture)));
}
// Has the browser remember `pictures` as those shown in the round that is on.
function remember(pictures) {
  try {
    localStorage.setItem(roundPlace, JSON.stringify(pictures.map(markOfPicture)));
  } catch (error) {
    // The browser keeps nothing for this page, or has no room: the round is this page's alone.
  }
}

// Lets the picture that shows have its time, and then shows the next; while the deck is
// paused, it stays.
function giveTime() {
  clearTimeout(timer);
  if (!paused) timer = setTimeout(() => go('next'), deck.secondsPerPicture * 1000);
}

// Shows the picture at `address`: it is loaded into the layer that does not show, and
// once all of it is there, that layer shows in the other's place. Says whether it shows:
// it does not when another picture was asked for meanwhile.
async function show(address) {
  asked += 1;
  const mine = asked;
  const layer = layers[1 - front];
  layer.src = address;
  try {
    await layer.decode();
  } catch (error) {
    // (Given up for the picture asked for after it: no fault of this one.)
    if (mine !== asked) return false;
    throw error;
  }
  if (mine !== asked) return false;
  move(layer);
  layers[front].classList.remove('showing');
  layer.classList.add('showing');
  front = 1 - front;
  showing = address;
  // The browser is told how far the round has come, for a page that is loaded anew.
  if (sequence !== null) remember(sequence.shown());
  // The server is told, for the Settings page to list what the screens show. (The page
  // goes on showing pictures whether that was heard or not.)
  api('POST', 'api/showing', { picture: address }).catch(() => {});
  return true;
}

// Shows the next picture, or the one before, and gives it its time.
async function go(direction) {
  if (sequence === null) return;
  clearTimeout(timer);
  let shown;
  try {
    shown = await show(sequence[direction]());
  } catch (error) {
    // The picture is not there any more, is not one this browser can show, or the server
    // does not answer. What shows stays for another turn, after which the next picture is
    // tried (not at once: a server that is down would be asked without end), and what
    // there is to show is asked for anew.
    giveTime();
    refresh();
    return;
  }
  if (shown) giveTime();
}

// There is nothing to show: the pictures go, and the page says why.
function stop(message) {
  clearTimeout(timer);
  // (A picture that is still loading is given up.)
  asked += 1;
  sequence = null;
  showing = null;
  for (const layer of layers) layer.classList.remove('showing');
  $('message-text').textContent = message;
  $('message').hidden = false;
}

// Asks the server what there is to show, and takes it up where it is not what the page has.
async function refresh() {
  let said;
  try {
    const running = (await api('GET', '/api/version')).version;
    // Another version of the app runs now: the page loads itself anew, from the address it has.
    if (version !== null && running !== version) {
      location.reload();
      return;
    }
    version = running;
    said = await api('GET', 'api/deck');
  } catch (error) {
    // The server answered, and said why there is nothing to show (a folder that is not
    // there). When it did not answer at all (it is being started anew, say), the page
    // stays as it is and asks again later.
    if (error.status !== undefined) {
      deck = null;
      stop(error.message);
    }
    return;
  }
  if (deck !== null && JSON.stringify(said) === JSON.stringify(deck)) return;
  // The pictures as they were: a picture that shows and has gone had its place there.
  const were = deck === null ? [] : deck.pictures;
  // How the pictures moved until now.
  const moved = deck === null ? null : movingOf(deck);
  deck = said;
  if (deck.pictures.length === 0) {
    stop('There are no pictures to show. Choose the picture folders under Settings.');
    return;
  }
  // The round that is on is gone on with, and not started anew: with what this page
  // showed in it, or, where the page has no order yet (it was just loaded), with what the
  // browser remembers of it.
  let shown;
  try {
    shown = sequence === null ? remembered(deck.pictures) : sequence.shown();
  } catch (error) {
    // What the browser holds is not what this page wrote there. It is not made do with:
    // the page says so, and asks again later.
    deck = null;
    stop(`What this browser remembers of the pictures that were shown is not what Digital Deck wrote there (${error.message}). Clear what the browser keeps for this address, and load the page again.`);
    return;
  }
  $('message').hidden = true;
  sequence = openSequence({ pictures: deck.pictures, shuffle: deck.shuffle, after: showing, were, shown });
  // The picture that shows stays for its time, as long as it is still one of the deck.
  // One that is not (it was excluded, or deleted) gives way at once.
  if (showing !== null && deck.pictures.includes(showing)) {
    // It is set moving anew, or still, when the effect was switched on or off, or was
    // given another zoom or speed: that is seen at once, not only with the next picture.
    if (moved !== null && moved !== movingOf(deck)) move(layers[front]);
    giveTime();
  } else go('next');
}

// Asks what there is to show again and again, for as long as the page is open.
async function keepFresh() {
  try {
    await refresh();
  } finally {
    setTimeout(keepFresh, REFRESH_SECONDS * 1000);
  }
}

// Asks every few seconds how often the deck was changed, and asks what there is to show
// when that is not the count the page knew: at first it knows none, so this is also how
// the page comes by its pictures when it is opened. (The count is asked for before the
// pictures: what is changed after that makes it another count.)
async function watchChanges() {
  try {
    const said = await api('GET', 'api/changes');
    if (said.changes !== changes) {
      changes = said.changes;
      await refresh();
    }
    follow(said);
  } catch (error) {
    // The server does not answer, or the deck is not there any more: the page stays as
    // it is. Asking what there is to show, which goes on, says what is the matter.
  } finally {
    setTimeout(watchChanges, CHANGES_SECONDS * 1000);
  }
}

// Holds the picture that shows, as it is: it does not give way, and does not move. Or
// lets the pictures go on again.
function hold(held) {
  if (held === paused) return;
  paused = held;
  controls.pause.setAttribute('aria-pressed', String(paused));
  for (const movement of movements.get(layers[front]) || []) {
    if (paused) movement.pause();
    else movement.play();
  }
  if (sequence !== null) giveTime();
}

// Does what the controls of the deck say (`said`: see src/playing.js), as far as this
// page has not done it yet: holds the picture or lets it go, and takes the steps that
// were asked for since it last heard, forward or back.
function follow(said) {
  // (What was said before something the page knows already came late: it is passed over.)
  if (presses !== null && said.presses < presses) return;
  presses = said.presses;
  hold(said.paused);
  // The steps that were asked for before the page was opened are not its to take.
  const ahead = steps === null ? 0 : said.steps - steps;
  steps = said.steps;
  if (ahead === 0 || sequence === null) return;
  // Of several steps, the pictures on the way are passed, and the last one is shown.
  const direction = ahead > 0 ? 'next' : 'previous';
  for (let passed = 1; passed < Math.abs(ahead); passed += 1) sequence[direction]();
  go(direction);
}

// Pause is of the deck, not of this page alone: it is pressed at the server, and every
// screen that shows the deck holds its picture, or lets it go. (When the server does not
// answer, the page stays as it is.)
function togglePause() {
  api('POST', 'api/controls', { control: paused ? 'play' : 'pause' }).then(follow).catch(() => {});
}

// The page takes the whole screen, or gives it back. A browser allows that only at a
// click or a key, never by itself; where it does not allow it at all, there is no button.
function toggleFullScreen() {
  if (!document.fullscreenEnabled) return;
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen();
}
$('full-screen').hidden = !document.fullscreenEnabled;
document.addEventListener('fullscreenchange', () => {
  $('full-screen').setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
});

// The controls and the pointer show while the page is used, and go when it is left alone.
let hiding = null;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(hiding);
  hiding = setTimeout(() => document.body.classList.add('idle'), CONTROLS_SECONDS * 1000);
}
// (A browser may say the pointer moved when only the page under it changed: that is not a person.)
let pointerAt = null;
addEventListener('pointermove', (event) => {
  const at = `${event.clientX},${event.clientY}`;
  if (at !== pointerAt) wake();
  pointerAt = at;
});
addEventListener('pointerdown', wake);

const KEYS = new Map([
  ['ArrowRight', () => go('next')],
  ['ArrowLeft', () => go('previous')],
  [' ', togglePause],
  ['f', toggleFullScreen],
]);
addEventListener('keydown', (event) => {
  wake();
  const act = KEYS.get(event.key);
  // (Space on a button or a link that has the focus presses that one.)
  if (!act || event.metaKey || event.ctrlKey || event.altKey || (event.key === ' ' && event.target.closest('button, a'))) return;
  event.preventDefault();
  act();
});

// The picture before and the next one, pressed here, are for this screen alone.
controls.previous.onclick = () => go('previous');
controls.next.onclick = () => go('next');
controls.pause.onclick = togglePause;
$('full-screen').onclick = toggleFullScreen;
// A double click on the picture does the same as the full screen button.
for (const layer of layers) layer.ondblclick = toggleFullScreen;

// The tab is called as the deck is.
document.title = `${deckName()} · Digital Deck`;
wake();
// The pictures come with the first count of the changes; what there is to show is asked
// for again after a while, and then again and again.
watchChanges();
setTimeout(keepFresh, REFRESH_SECONDS * 1000);
