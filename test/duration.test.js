import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leftSaid, UNITS, asAmount, asSeconds } from '../public/duration.js';

test('a time can be written in seconds, minutes or hours', () => {
  assert.deepEqual(UNITS.map((unit) => unit.name), ['seconds', 'minutes', 'hours']);
});

test('an amount in a unit is so many seconds', () => {
  assert.equal(asSeconds(10, 'seconds'), 10);
  assert.equal(asSeconds(10, 'minutes'), 600);
  assert.equal(asSeconds(2, 'hours'), 7200);
  assert.equal(asSeconds(24, 'hours'), 86400);
});

test('a part of a minute or an hour is its seconds', () => {
  assert.equal(asSeconds(0.5, 'minutes'), 30);
  assert.equal(asSeconds(1.5, 'hours'), 5400);
});

test('what the arithmetic of fractions adds is not part of the time', () => {
  // (As a computer multiplies them, 0.07 times 3600 is 252.00000000000003: not a whole number of seconds.)
  assert.equal(asSeconds(0.07, 'hours'), 252);
  assert.equal(asSeconds(0.55, 'hours'), 1980);
});

test('a part of a second stays one, for the server to refuse', () => {
  assert.equal(asSeconds(1.5, 'seconds'), 1.5);
  assert.equal(asSeconds(0.03, 'minutes'), 1.8);
});

test('a time in a unit that is not one is an error', () => {
  assert.throws(() => asSeconds(2, 'days'), /days is not a unit of time/);
});

test('a time is shown in the largest unit that it is a whole number of', () => {
  const shown = (seconds) => { const { amount, unit } = asAmount(seconds); return `${amount} ${unit}`; };
  assert.deepEqual([10, 59, 60, 90, 600, 3599].map(shown), ['10 seconds', '59 seconds', '1 minutes', '90 seconds', '10 minutes', '3599 seconds']);
  assert.deepEqual([3600, 5400, 7200, 86400].map(shown), ['1 hours', '90 minutes', '2 hours', '24 hours']);
});

test('a time that is shown and saved again is the same time', () => {
  for (const seconds of [1, 59, 60, 61, 3599, 3600, 3660, 86399, 86400]) {
    const { amount, unit } = asAmount(seconds);
    assert.equal(asSeconds(amount, unit), seconds);
  }
});

test('how long something still has is said in hours and minutes, a begun minute as a whole one; under a minute, as that', () => {
  assert.equal(leftSaid(1), 'less than a minute');
  assert.equal(leftSaid(59 * 1000), 'less than a minute');
  assert.equal(leftSaid(60 * 1000), '1 minute');
  assert.equal(leftSaid(61 * 1000), '2 minutes');
  assert.equal(leftSaid(59 * 60 * 1000), '59 minutes');
  assert.equal(leftSaid(3600 * 1000), '1 hour');
  assert.equal(leftSaid(3600 * 1000 + 1), '1 hour 1 minute');
  assert.equal(leftSaid(7 * 3600 * 1000 + 58 * 60 * 1000), '7 hours 58 minutes');
  assert.equal(leftSaid(8 * 3600 * 1000 - 1), '8 hours');
  assert.equal(leftSaid(30 * 24 * 3600 * 1000), '720 hours');
});
