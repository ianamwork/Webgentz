// Tests for web/jungle/inbox.js (the waiting-on-you queue).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { waitingOnYou, nextWaiting } from '../../web/jungle/inbox.js';

const A = (id, status, extra = {}) => ({ id, status, last_seen: 0, ...extra });

describe('waitingOnYou', () => {
  test('needs-you before stuck, answerable questions first, oldest wait first', () => {
    const q = waitingOnYou([A('w', 'working'), A('s', 'stuck'), A('n2', 'needs_you', { last_seen: 5 }),
      A('n1', 'needs_you', { last_seen: 9, ask: { id: 'q' } }), A('n3', 'needs_you', { last_seen: 1 })]);
    assert.deepEqual(q.map(a => a.id), ['n1', 'n3', 'n2', 's']);
  });
});

describe('nextWaiting', () => {
  const list = [A('a', 'needs_you', { last_seen: 1 }), A('b', 'needs_you', { last_seen: 2 }), A('c', 'idle')];
  test('starts at the top and wraps around', () => {
    assert.equal(nextWaiting(list, null).id, 'a');
    assert.equal(nextWaiting(list, 'c').id, 'a');
    assert.equal(nextWaiting(list, 'a').id, 'b');
    assert.equal(nextWaiting(list, 'b').id, 'a');
  });
  test('nothing waiting gives null', () => assert.equal(nextWaiting([A('c', 'idle')], null), null));
});
