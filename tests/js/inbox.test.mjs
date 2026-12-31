// Tests for web/jungle/inbox.js (the needs-you queue and the morning brief).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { waitingOnYou, nextWaiting, greeting, firstSentence, buildBrief, shouldAutoOpen } from '../../web/jungle/inbox.js';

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

describe('brief', () => {
  test('greeting follows the hour', () => {
    assert.equal(greeting(8), 'Good morning');
    assert.equal(greeting(14), 'Good afternoon');
    assert.equal(greeting(21), 'Good evening');
    assert.equal(greeting(2), 'Up late');
  });
  test('first sentence of an answer', () => {
    assert.equal(firstSentence('Done. Then more.'), 'Done.');
    assert.equal(firstSentence('  no stop at all  '), 'no stop at all');
    assert.equal(firstSentence('x'.repeat(200), 20).length, 20);
  });
  test('lists what finished since you looked, and what waits', () => {
    const b = buildBrief([
      A('old', 'idle', { finished_at: 50, answer: 'Old news.' }),
      A('new', 'idle', { finished_at: 150, answer: 'Backups run nightly. Restore tested.' }),
      A('ask', 'needs_you'), A('busy', 'working'), A('kid', 'working', { parent_id: 'busy' }),
    ], { since: 100, spentToday: 1.5, spentYesterday: 2 });
    assert.deepEqual(b.finished.map(f => [f.agent.id, f.summary]), [['new', 'Backups run nightly.']]);
    assert.deepEqual(b.waiting.map(a => a.id), ['ask']);
    assert.equal(b.working, 1);   // helpers are not counted on their own
    assert.deepEqual(b.lines, ['1 agent is waiting on you.', '1 job finished while you were away.', '1 agent is still working.']);
    assert.deepEqual(b.spend, { today: 1.5, yesterday: 2 });
  });
  test('opens by itself once a day, only with news', () => {
    const news = buildBrief([A('a', 'needs_you')]);
    const quiet = buildBrief([A('a', 'idle')]);
    assert.equal(shouldAutoOpen('2026-12-30', '2026-12-31', news), true);
    assert.equal(shouldAutoOpen('2026-12-31', '2026-12-31', news), false);
    assert.equal(shouldAutoOpen(null, '2026-12-31', quiet), false);
    assert.deepEqual(quiet.lines, ['Everything is quiet.']);
  });
});
