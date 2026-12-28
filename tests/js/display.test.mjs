// Tests for the pure helpers behind the display page (web/jungle/display-logic.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { boardAgents, boardCounts, boardLayout, inHourRange, parseDisplayOptions, parseHourRange } from '../../web/jungle/display-logic.js';

describe('parseDisplayOptions', () => {
  test('off without ?display', () => {
    assert.equal(parseDisplayOptions('?demo').on, false);
    assert.equal(parseDisplayOptions('').on, false);
  });
  test('?display and ?terrarium both turn it on', () => {
    assert.equal(parseDisplayOptions('?display').on, true);
    assert.equal(parseDisplayOptions('?demo&terrarium').on, true);
  });
  test('reads quiet hours and sound', () => {
    const o = parseDisplayOptions('?display&dim=23-7&sound=on');
    assert.deepEqual(o.dim, { from: 23, to: 7 });
    assert.equal(o.sound, true);
    assert.equal(parseDisplayOptions('?display&sound=off').sound, false);
  });
});

describe('parseHourRange', () => {
  test('accepts H-H with hours 0-23', () => {
    assert.deepEqual(parseHourRange('0-6'), { from: 0, to: 6 });
    assert.deepEqual(parseHourRange(' 22-7 '), { from: 22, to: 7 });
  });
  test('rejects anything else', () => {
    for (const bad of [null, '', '23', '24-7', '7-7', 'a-b', '23-7-1']) assert.equal(parseHourRange(bad), null, String(bad));
  });
});

describe('inHourRange', () => {
  test('plain range', () => {
    const r = { from: 1, to: 6 };
    assert.equal(inHourRange(0.9, r), false);
    assert.equal(inHourRange(1, r), true);
    assert.equal(inHourRange(5.99, r), true);
    assert.equal(inHourRange(6, r), false);
  });
  test('range past midnight', () => {
    const r = { from: 23, to: 7 };
    assert.equal(inHourRange(23.5, r), true);
    assert.equal(inHourRange(3, r), true);
    assert.equal(inHourRange(7, r), false);
    assert.equal(inHourRange(12, r), false);
  });
  test('no range means never', () => assert.equal(inHourRange(3, null), false));
});

describe('boardAgents', () => {
  test('most urgent first, then most recent, sleepers left out', () => {
    const list = [
      { id: 'idle', status: 'idle', last_seen: 9 },
      { id: 'w-old', status: 'working', last_seen: 1 },
      { id: 'sleep', status: 'sleeping', last_seen: 10 },
      { id: 'need', status: 'needs_you', last_seen: 0 },
      { id: 'w-new', status: 'working', last_seen: 5 },
      { id: 'done', status: 'done', last_seen: 8 },
      { id: 'stuck', status: 'stuck', last_seen: 2 },
    ];
    assert.deepEqual(boardAgents(list).map(a => a.id), ['need', 'stuck', 'w-new', 'w-old', 'done', 'idle']);
  });
});

describe('boardCounts', () => {
  test('stuck counts as working', () => {
    const c = boardCounts([{ status: 'working' }, { status: 'stuck' }, { status: 'needs_you' }, { status: 'done' }, { status: 'sleeping' }]);
    assert.deepEqual(c, { working: 2, needs_you: 1, done: 1, total: 4 });
  });
});

describe('boardLayout', () => {
  test('wide screens put the board on the right, in the space the 4:3 art leaves', () => {
    const L = boardLayout(1920, 1080);
    assert.equal(L.side, 'right');
    assert.equal(L.size, 480);
  });
  test('a 5:3 Pi screen still gets a readable column', () => {
    const L = boardLayout(800, 480);
    assert.equal(L.side, 'right');
    assert.ok(L.size >= 800 * 0.25 - 1);
    assert.ok(L.unit >= 12);
  });
  test('portrait iPad puts the board along the bottom', () => {
    const L = boardLayout(820, 1180);
    assert.equal(L.side, 'bottom');
    assert.ok(L.size > 400 && L.size <= 1180 * 0.45);
  });
  test('the board never takes more than 40% of the width', () => {
    assert.ok(boardLayout(3440, 1000).size <= 3440 * 0.4);
  });
  test('zero size is safe', () => assert.equal(boardLayout(0, 0).size, 0));
});
