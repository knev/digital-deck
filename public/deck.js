// The page of a deck: shows its pictures one after the other, on the one page. The
// address of the page stays as it is: a picture is changed in the page. The page does not
// say which picture comes: the deck is played on the server, for all its screens (see
// src/playing.js), and the page follows it. It asks every second what is on screen, and
// shows that. So what is changed under Settings, and what a control says wherever it is
// pressed, reaches a page that is open without it being loaded from anywhere else. The
// page is at the deck's address (/personal/), and what it asks the server for is written
// from there: api/playing is /personal/api/playing.
import { $, api, deckName } from '/ui.js';
import { pictureControls } from '/controls.js';
import { motion } from '/motion.js';
import { stageOf } from '/stage.js';
import { fitOf } from '/fit.js';

// How often the page asks what the deck shows now. That costs the server next to
// nothing to answer: the folders are looked through once a minute, and when something of
// the deck was changed.
const ASK_SECONDS = 1;
// How long the controls and the pointer stay once the pointer was moved.
const CONTROLS_SECONDS = 3;

const layers = [...document.querySelectorAll('.picture')];
// Which of the two layers shows; the next picture is loaded into the other.
let front = 0;
// The address of the picture that shows; null while none does. And the address of the
// picture that the server said is on screen, which is that one, or is being loaded, or
// could not be loaded; null until it has said one.
let showing = null;
let wanted = null;
// The version of the app that this page was loaded from; null until the server has said.
let version = null;
// The count that came with what the server said last (see src/playing.js): what it says
// later has a higher one. Null until it has said.
let moves = null;
// Whether the picture that shows is held.
let paused = false;
// How the pictures are put on the screen (in a space of which size; whole, or stretched
// or cropped to it, and within which maximums: see fit.js) and moved while they show (the
// Ken Burns effect: see motion.js), as the server said it last; null until it has said.
let moving = null;
// The stage: the space the pictures are put in (stage.js). It is the window, until the
// deck has a target resolution: then it has that many pixels, and is shown in the middle
// of the window, as large as fits there whole.
const stage = $('stage');
const stageNow = () => stageOf(moving === null ? null : moving.targetResolution, { width: innerWidth, height: innerHeight });
// Makes the stage what it is to be now: when the server has said the resolution, and
// when the window is another size. (Without a target resolution it is the window by its
// style alone.)
function setStage() {
  const target = moving !== null && moving.targetResolution !== null;
  const { width, height, scale } = stageNow();
  stage.classList.toggle('target', target);
  stage.style.width = target ? `${width}px` : '';
  stage.style.height = target ? `${height}px` : '';
  stage.style.transform = target ? `translate(-50%, -50%) scale(${scale})` : '';
}
addEventListener('resize', setStage);
// Where the stage is the window, and the window is another size, the picture that shows
// is put on it anew: how far its shape is from the window's is another now, and so is
// how far it goes.
addEventListener('resize', () => { if (moving !== null && moving.targetResolution === null && showing !== null) move(layers[front]); });
// The controls of the pictures, on the page: the one before, pause, the next.
const controls = pictureControls({ keys: true });
$('controls').prepend(...controls.all);
// Counts the pictures asked for: one that is still loading when another is asked for is given up.
let asked = 0;
// How the picture in each layer moves while it shows: its movements, across and up and
// down. A layer whose picture stands still has none.
const movements = new Map();
// Whether the person has asked their computer for less movement: pictures then stand
// still, whatever is set.
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

// What is set of that, as one text: the same text is the same movement.
const movingOf = ({ targetResolution, fillScreen, fillScreenMaxPercent, crop, cropMaxPercent, kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond }) => JSON.stringify([targetResolution, fillScreen, fillScreenMaxPercent, crop, cropMaxPercent, kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond]);

// Puts the picture in `layer` on the stage, and sets it moving, as is set for the deck.
// On the stage it is whole, or stretched or cropped to it: which, depends on its shape
// (fit.js), and the page says it of the picture, for its style to go by (style.css).
// Moving, it is larger than it stands still, and goes across the stage and back, for as
// long as it shows.
function move(layer) {
  layer.dataset.fit = fitOf(moving, stageNow(), { width: layer.naturalWidth, height: layer.naturalHeight });
  // (What moved in this layer before, a picture that has gone, moves no more, and the
  // layer is as large as the stage again.)
  for (const movement of movements.get(layer) || []) movement.cancel();
  movements.delete(layer);
  layer.style.transform = '';
  const how = lessMotion.matches ? null : motion({
    on: moving.kenBurns,
    fill: layer.dataset.fit !== 'whole',
    zoomPercent: moving.kenBurnsZoomPercent,
    horizontalPixelsPerSecond: moving.kenBurnsHorizontalPixelsPerSecond,
    verticalPixelsPerSecond: moving.kenBurnsVerticalPixelsPerSecond,
    // (The space it is moved in is the stage, and the pixels it goes by are the stage's.)
    window: stageNow(),
    picture: { width: layer.naturalWidth, height: layer.naturalHeight },
  });
  if (how === null) return;
  const larger = `scale(${how.zoom})`;
  layer.style.transform = larger;
  // Back and forth without end, at one speed all the way, as the speed is what was set.
  const backAndForth = ({ seconds }) => ({ duration: seconds * 1000, iterations: Infinity, direction: 'alternate', easing: 'linear' });
  // Across and up and down are two movements, each with its own time, so each is of a
  // property of its own: "translate" for across, "transform" for up and down. A browser
  // does the first after the second: both are in pixels of the stage.
  const both = [];
  if (how.across) both.push(layer.animate([{ translate: `${how.across.from}px 0px` }, { translate: `${how.across.to}px 0px` }], backAndForth(how.across)));
  if (how.down) both.push(layer.animate([{ transform: `translateY(${how.down.from}px) ${larger}` }, { transform: `translateY(${how.down.to}px) ${larger}` }], backAndForth(how.down)));
  if (paused) for (const movement of both) movement.pause();
  movements.set(layer, both);
}

// Shows the picture at `address`: it is loaded into the layer that does not show, and
// once all of it is there, that layer shows in the other's place. (A picture that is
// still loading when another is asked for is given up.)
async function show(address) {
  asked += 1;
  const mine = asked;
  const layer = layers[1 - front];
  layer.src = address;
  await layer.decode();
  if (mine !== asked) return;
  move(layer);
  layers[front].classList.remove('showing');
  layer.classList.add('showing');
  front = 1 - front;
  showing = address;
}

// There is nothing to show: the pictures go, and the page says why.
function stop(message) {
  // (A picture that is still loading is given up.)
  asked += 1;
  showing = null;
  wanted = null;
  for (const layer of layers) layer.classList.remove('showing');
  $('message-text').textContent = message;
  $('message').hidden = false;
}

// Holds the picture that shows, as it is: it does not move. Or lets it move again.
// (That it does not give way meanwhile is the server's to see to.)
function hold(held) {
  if (held === paused) return;
  paused = held;
  controls.pause.setAttribute('aria-pressed', String(paused));
  for (const movement of movements.get(layers[front]) || []) {
    if (paused) movement.pause();
    else movement.play();
  }
}

// Does as the server says the deck is played (`said`: see src/playing.js and the answer
// to api/playing): shows the picture that is on screen, where the page does not show it
// yet, holds it or lets it go, and moves it as is set.
function follow(said) {
  // Another version of the app runs now: the page loads itself anew, from the address it has.
  if (version !== null && said.version !== version) {
    location.reload();
    return;
  }
  version = said.version;
  // (What was said before something the page knows already came late: it is passed over.)
  if (moves !== null && said.moves < moves) return;
  moves = said.moves;
  const moved = moving === null ? null : movingOf(moving);
  moving = said;
  setStage();
  // A deck that shows the border has what is outside the stage drawn as such (style.css):
  // the page says so of itself, where the server says so, and only there. (A Digital Deck
  // that was started before there was a border to show does not say: told nothing, the
  // page would turn the border on and off, every time it asked.)
  document.body.classList.toggle('border', said.showBorder === true);
  hold(said.paused);
  if (said.picture === null) {
    stop('There are no pictures to show. Choose the picture folders under Settings.');
    return;
  }
  $('message').hidden = true;
  if (said.picture !== wanted) {
    wanted = said.picture;
    // A picture that cannot be shown (it is not there any more, is not one this browser
    // can show, the server does not answer) leaves what shows as it is, until the server
    // says another.
    show(wanted).catch(() => {});
    return;
  }
  // The picture that shows is put on the stage anew, and set moving anew, or still, when
  // the effect was switched on or off, or was given another zoom or speed, or when the
  // deck may fill the screen or crop now, or may not any more, or within another maximum,
  // or has another target resolution: that is seen at once, not only with the next picture.
  if (moved !== null && moved !== movingOf(moving) && showing !== null) move(layers[front]);
}

// Asks what the deck shows now, again and again, for as long as the page is open: every
// second, and right when the time of the picture that shows is up, where that is sooner.
async function ask() {
  let wait = ASK_SECONDS * 1000;
  try {
    const said = await api('GET', 'api/playing');
    follow(said);
    if (said.left !== null) wait = Math.min(wait, Math.max(50, said.left));
  } catch (error) {
    // The server answered, and said why there is nothing to show (a folder that is not
    // there). When it did not answer at all (it is being started anew, say), the page
    // stays as it is.
    if (error.status !== undefined) stop(error.message);
  } finally {
    setTimeout(ask, wait);
  }
}

// A control of the pictures is pressed at the server, for every screen that shows the
// deck: how the deck is played then is the answer, which the page follows at once. (When
// the server does not answer, the page stays as it is.)
const press = (control) => api('POST', 'api/controls', { control }).then(follow).catch(() => {});
const togglePause = () => press(paused ? 'play' : 'pause');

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
  ['ArrowRight', () => press('next')],
  ['ArrowLeft', () => press('previous')],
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

controls.previous.onclick = () => press('previous');
controls.next.onclick = () => press('next');
controls.pause.onclick = togglePause;
$('full-screen').onclick = toggleFullScreen;
// A double click on the picture does the same as the full screen button.
for (const layer of layers) layer.ondblclick = toggleFullScreen;

// The tab is called as the deck is.
document.title = `${deckName()} · Digital Deck`;
wake();
ask();
