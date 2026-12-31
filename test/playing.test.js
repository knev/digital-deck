import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTROLS, openPlaying } from '../src/playing.js';
import { ValidationError } from '../src/validation.js';

test('the controls of the pictures: the one before, the next, pause and play', () => {
  assert.deepEqual(CONTROLS, ['previous', 'next', 'pause', 'play']);
});

test('until a control is pressed, the pictures go on, and no step was asked for', () => {
  assert.deepEqual(openPlaying().state(), { paused: false, steps: 0, presses: 0 });
});

test('pause holds the picture that shows, and play lets the pictures go on', () => {
  const playing = openPlaying();
  assert.equal(playing.press('pause').paused, true);
  assert.equal(playing.state().paused, true);
  assert.equal(playing.press('play').paused, false);
});

test('next and previous are steps for the screens to take: one forward, one back. They are counted together', () => {
  const playing = openPlaying();
  playing.press('next');
  playing.press('next');
  assert.equal(playing.state().steps, 2);
  for (let times = 0; times < 5; times += 1) playing.press('previous');
  assert.equal(playing.state().steps, -3);
  // A step is taken while the pictures are held, too: holding is not changed by it.
  playing.press('pause');
  assert.deepEqual([playing.press('next').steps, playing.state().paused], [-2, true]);
});

test('every press is counted, also one that changes nothing: what was said later is told from what was said before', () => {
  const playing = openPlaying();
  playing.press('pause');
  assert.deepEqual(playing.press('pause'), { paused: true, steps: 0, presses: 2 });
  assert.deepEqual(playing.press('next'), { paused: true, steps: 1, presses: 3 });
});

test('what is no control is not pressed, and which there are is said', () => {
  const playing = openPlaying();
  for (const control of ['stop', 'Pause', '', 7, null, undefined, ['next']]) {
    assert.throws(() => playing.press(control), (error) => error instanceof ValidationError && /previous, next, pause or play/.test(error.message), String(control));
  }
  assert.deepEqual(playing.state(), { paused: false, steps: 0, presses: 0 });
});
