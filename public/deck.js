// The page of a deck: shows its pictures one after the other, on the one page. The
// address of the page stays as it is: a picture is changed in the page. The page does not
// say which picture comes: the deck is played on the server, for all its screens (see
// src/playing.js), and the page follows it. It asks every second what is on screen, and
// shows that: one picture, or two side by side, where the server found a second for one
// that leaves the screen dark (src/pairing.js). So what is changed under Settings, and
// what a control says wherever it is pressed, reaches a page that is open without it
// being loaded from anywhere else. The page is at the deck's address (/personal/), and what it asks the server for is written
// from there: api/playing is /personal/api/playing.
import { $, api, deckName } from '/ui.js';
import { pictureControls } from '/controls.js';
import { motion } from '/motion.js';
import { placesOf, stageOf } from '/stage.js';
import { fitOf } from '/fit.js';

// How often the page asks what the deck shows now. That costs the server next to
// nothing to answer: the folders are looked through once a minute, and when something of
// the deck was changed.
const ASK_SECONDS = 1;
// How long the controls and the pointer stay once the pointer was moved.
const CONTROLS_SECONDS = 3;

// The two frames, each with its two places and the picture in each (index.html); and
// which of its pictures are there to be shown (`there`: their places, none until it has
// shown something).
const frames = [...document.querySelectorAll('.frame')].map((frame) => ({ frame, places: [...frame.querySelectorAll('.place')], pictures: [...frame.querySelectorAll('.picture')], there: [] }));
// Which of the two frames shows; what comes next is loaded into the other.
let front = 0;
// What is on screen, as the server says it (`said`), as one text: the picture, and the
// one beside it where two are side by side.
const shownOf = (said) => JSON.stringify([said.picture, said.pair === null ? null : said.pair.picture]);
// What shows, so told; null while nothing does. And what the server said is on screen,
// which is that, or is being loaded, or could not be loaded; null until it has said.
let showing = null;
let wanted = null;
// The version of the app that this page was loaded from, and when that app was started;
// null until the server has said.
let version = null;
let started = null;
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
// Where the stage is the window, and the window is another size, what shows is put on it
// anew: how far the shape of a picture is from the window's is another now, and so is
// how far it goes.
addEventListener('resize', () => { if (moving !== null && moving.targetResolution === null && showing === shownOf(moving)) put(frames[front]); });
// The controls of the pictures, on the page: the one before, pause, the next.
const controls = pictureControls({ keys: true });
$('controls').prepend(...controls.all);
// Counts the pictures asked for: one that is still loading when another is asked for is given up.
let asked = 0;
// How each picture moves while it shows: its movements, across and up and down. One that
// stands still has none.
const movements = new Map();
// Whether the person has asked their computer for less movement: pictures then stand
// still, whatever is set.
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

// What is set of that, as one text: the same text is the same movement.
const movingOf = ({ pair, targetResolution, fillScreen, fillScreenMaxPercent, crop, cropMaxPercent, kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond }) => JSON.stringify([pair, targetResolution, fillScreen, fillScreenMaxPercent, crop, cropMaxPercent, kenBurns, kenBurnsZoomPercent, kenBurnsHorizontalPixelsPerSecond, kenBurnsVerticalPixelsPerSecond]);

// Sets `picture` moving in its place, which is `room` wide and high, as is set for the
// deck: larger than it stands still, and across its place and back, for as long as it
// shows. (What of it goes beyond its place is not shown.)
function move(picture, room) {
  // (What moved here before, a picture that has gone, moves no more, and the picture is
  // as large as its place again.)
  for (const movement of movements.get(picture) || []) movement.cancel();
  movements.delete(picture);
  picture.style.transform = '';
  const how = lessMotion.matches ? null : motion({
    on: moving.kenBurns,
    fill: picture.dataset.fit !== 'whole',
    zoomPercent: moving.kenBurnsZoomPercent,
    horizontalPixelsPerSecond: moving.kenBurnsHorizontalPixelsPerSecond,
    verticalPixelsPerSecond: moving.kenBurnsVerticalPixelsPerSecond,
    // (The space it is moved in is its place, and the pixels it goes by are the stage's.)
    window: room,
    picture: { width: picture.naturalWidth, height: picture.naturalHeight },
  });
  if (how === null) return;
  const larger = `scale(${how.zoom})`;
  picture.style.transform = larger;
  // Back and forth without end, at one speed all the way, as the speed is what was set.
  const backAndForth = ({ seconds }) => ({ duration: seconds * 1000, iterations: Infinity, direction: 'alternate', easing: 'linear' });
  // Across and up and down are two movements, each with its own time, so each is of a
  // property of its own: "translate" for across, "transform" for up and down. A browser
  // does the first after the second: both are in pixels of the stage.
  const both = [];
  if (how.across) both.push(picture.animate([{ translate: `${how.across.from}px 0px` }, { translate: `${how.across.to}px 0px` }], backAndForth(how.across)));
  if (how.down) both.push(picture.animate([{ transform: `translateY(${how.down.from}px) ${larger}` }, { transform: `translateY(${how.down.to}px) ${larger}` }], backAndForth(how.down)));
  if (paused) for (const movement of both) movement.pause();
  movements.set(picture, both);
}

// Puts what a frame holds on the stage, as the server said it last, and sets it moving:
// one picture in the whole of the stage, or two side by side, each in its place. How a
// picture is put in its place (whole, or stretched or cropped to it) the page says of the
// picture, for its style to go by (style.css). For one picture it depends on its shape,
// and is worked out here (fit.js); of two, the server says it, as it is the one that
// found the second. Of two of which one could not be shown, the other is put by itself,
// as one picture is.
function put({ places, pictures, there }) {
  const pair = there.length === 2 ? moving.pair : null;
  const space = stageNow();
  const laid = placesOf(pair);
  places.forEach((place, index) => {
    const at = pair === null ? (index === there[0] ? laid[0] : undefined) : laid[index];
    place.hidden = at === undefined;
    if (at === undefined) return;
    for (const side of ['left', 'top', 'width', 'height']) place.style[side] = `${at[side] * 100}%`;
    const picture = pictures[index];
    // (Where the picture is in its place: in the middle of it, or, of two whole ones,
    // nearer to the other.)
    picture.style.objectPosition = pair !== null && pair.along === 'down' ? `50% ${at.position * 100}%` : `${at.position * 100}% 50%`;
    picture.dataset.fit = pair === null ? fitOf(moving, space, { width: picture.naturalWidth, height: picture.naturalHeight }) : pair.fit;
    const room = { width: space.width * at.width, height: space.height * at.height };
    move(picture, room);
  });
}

// Shows what the server says is on screen (`said`): it is loaded into the frame that
// does not show, and once all of it is there (of two pictures, both), that frame shows
// in the other's place. (What is still loading when something else is asked for is
// given up.) A picture that cannot be shown (it is not there any more, its file is
// broken, it is not one this browser can show) does not take the other of two with it:
// that one is on screen by itself. Where nothing of it can be shown, what shows stays.
async function show(said) {
  asked += 1;
  const mine = asked;
  const back = frames[1 - front];
  const addresses = said.pair === null ? [said.picture] : [said.picture, said.pair.picture];
  addresses.forEach((address, place) => { back.pictures[place].src = address; });
  const loaded = await Promise.allSettled(addresses.map((address, place) => back.pictures[place].decode()));
  if (mine !== asked) return;
  back.there = loaded.flatMap(({ status }, place) => (status === 'fulfilled' ? [place] : []));
  if (back.there.length === 0) throw new Error('None of the pictures that are on screen could be shown');
  put(back);
  frames[front].frame.classList.remove('showing');
  back.frame.classList.add('showing');
  front = 1 - front;
  showing = shownOf(said);
}

// There is nothing to show: the pictures go, and the page says why.
function stop(message) {
  // (What is still loading is given up.)
  asked += 1;
  showing = null;
  wanted = null;
  for (const { frame } of frames) frame.classList.remove('showing');
  $('message-text').textContent = message;
  $('message').hidden = false;
}

// Holds what shows, as it is: it does not move. Or lets it move again. (That it does not
// give way meanwhile is the server's to see to.)
function hold(held) {
  if (held === paused) return;
  paused = held;
  controls.pause.setAttribute('aria-pressed', String(paused));
  for (const picture of frames[front].pictures) {
    for (const movement of movements.get(picture) || []) {
      if (paused) movement.pause();
      else movement.play();
    }
  }
}

// Does as the server says the deck is played (`said`: see src/playing.js and the answer
// to api/playing): shows what is on screen, one picture or two side by side, where the
// page does not show it yet, holds it or lets it go, and moves it as is set.
function follow(said) {
  // Another version of the app runs now, or the app was started anew: the page loads
  // itself anew, from the address it has. (A page is of the app it was loaded from. One
  // that was started anew may be another, though its version is the same: the page would
  // go on as it was, and show what that app says as the one before did.)
  if ((version !== null && said.version !== version) || (started !== null && said.started !== started)) {
    location.reload();
    return;
  }
  version = said.version;
  started = said.started;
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
  if (shownOf(said) !== wanted) {
    wanted = shownOf(said);
    // A picture that cannot be shown (it is not there any more, is not one this browser
    // can show, the server does not answer) leaves what shows as it is, until the server
    // says another.
    show(said).catch(() => {});
    return;
  }
  // What shows is put on the stage anew, and set moving anew, or still, when the effect
  // was switched on or off, or was given another zoom or speed, or when the deck may fill
  // the screen or crop now, or may not any more, or within another maximum, or has
  // another target resolution, or when two that are side by side are put in another way:
  // that is seen at once, not only with what comes next.
  if (moved !== null && moved !== movingOf(moving) && showing === shownOf(moving)) put(frames[front]);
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
// A double click on the stage, where the pictures are, does the same as the full screen button.
stage.ondblclick = toggleFullScreen;

// The tab is called as the deck is.
document.title = `${deckName()} · Digital Deck`;
wake();
ask();
