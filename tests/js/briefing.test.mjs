// Tests for the morning briefing helpers (web/jungle/briefing-logic.js) and
// the display page's ?brief= option.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, pickVoice, shouldAutoOpen, sinceParam } from '../../web/jungle/briefing-logic.js';
import { parseDisplayOptions } from '../../web/jungle/display-logic.js';

describe('shouldAutoOpen', () => {
  test('opens on a morning you have not seen it', () => {
    assert.equal(shouldAutoOpen(new Date(2026, 11, 31, 8, 15), '2026-12-30'), true);
    assert.equal(shouldAutoOpen(new Date(2026, 11, 31, 8, 15), null), true);
  });
  test('stays shut once seen today, and outside the morning', () => {
    assert.equal(shouldAutoOpen(new Date(2026, 11, 31, 8, 15), '2026-12-31'), false);
    assert.equal(shouldAutoOpen(new Date(2026, 11, 31, 14, 0), '2026-12-30'), false);
    assert.equal(shouldAutoOpen(new Date(2026, 11, 31, 3, 0), '2026-12-30'), false);
  });
  test('honours a custom range', () => {
    assert.equal(shouldAutoOpen(new Date(2026, 11, 31, 14, 0), null, { from: 13, to: 15 }), true);
  });
});

test('dayKey pads month and day', () => {
  assert.equal(dayKey(new Date(2027, 0, 5, 9)), '2027-01-05');
});

describe('pickVoice', () => {
  test('prefers a British voice, then any English one', () => {
    const v = [{ name: 'Samantha', lang: 'en-US' }, { name: 'Daniel', lang: 'en-GB' }];
    assert.equal(pickVoice(v).name, 'Daniel');
    assert.equal(pickVoice([{ name: 'Amélie', lang: 'fr-CA' }, { name: 'Alex', lang: 'en-US' }]).name, 'Alex');
  });
  test('null when nothing fits', () => {
    assert.equal(pickVoice([]), null);
    assert.equal(pickVoice(undefined), null);
  });
});

describe('sinceParam', () => {
  const now = Date.UTC(2026, 11, 31, 8);
  test('uses a recent saved time, in seconds', () => {
    assert.equal(sinceParam(String(now - 3600e3), now), Math.floor((now - 3600e3) / 1000));
  });
  test('ignores missing, junk or old times', () => {
    assert.equal(sinceParam(null, now), null);
    assert.equal(sinceParam('abc', now), null);
    assert.equal(sinceParam(String(now - 3 * 86400e3), now), null);
  });
});

describe('display ?brief=', () => {
  test('defaults to the morning, can be moved or turned off', () => {
    assert.deepEqual(parseDisplayOptions('?display').brief, { from: 5, to: 12 });
    assert.deepEqual(parseDisplayOptions('?display&brief=6-10').brief, { from: 6, to: 10 });
    assert.equal(parseDisplayOptions('?display&brief=off').brief, null);
  });
});
