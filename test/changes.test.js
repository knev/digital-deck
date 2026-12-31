import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openChanges } from '../src/changes.js';

test('the count of what was changed of a deck is the same until something is changed, and another after', () => {
  const changes = openChanges({ start: 100 });
  assert.deepEqual([changes.count(), changes.count()], [100, 100]);
  changes.mark();
  assert.equal(changes.count(), 101);
  changes.mark();
  assert.equal(changes.count(), 102);
});

test('the count starts at the time: it is not one that a page knew before Digital Deck was started anew', () => {
  const before = Date.now();
  const count = openChanges().count();
  assert.ok(count >= before && count <= Date.now());
});
