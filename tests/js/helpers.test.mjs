// Tests for web/jungle/helpers.js (subagents shown with their parent).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { splitHelpers, helperSummary, helpersToDraw, HELPERS_DRAWN } from '../../web/jungle/helpers.js';

const A = (id, status, parent_id, started) => ({ id, status, parent_id, started: started || 0 });

describe('splitHelpers', () => {
  test('helpers go under their parent, not on their own', () => {
    const { tops, byParent } = splitHelpers([A('p', 'working'), A('h1', 'working', 'p', 2), A('h2', 'idle', 'p', 1)]);
    assert.deepEqual(tops.map(a => a.id), ['p']);
    assert.deepEqual(byParent.get('p').map(a => a.id), ['h2', 'h1']);
  });
  test('a nested helper belongs to the top-most agent', () => {
    const { tops, byParent } = splitHelpers([A('p', 'working'), A('h1', 'working', 'p'), A('h2', 'working', 'h1')]);
    assert.deepEqual(tops.map(a => a.id), ['p']);
    assert.deepEqual(byParent.get('p').map(a => a.id), ['h1', 'h2']);
  });
  test('a helper whose parent is unknown shows on its own', () => {
    assert.deepEqual(splitHelpers([A('h', 'working', 'nobody')]).tops.map(a => a.id), ['h']);
  });
  test('finished helpers and helpers of a parent that left are hidden', () => {
    const { tops, byParent } = splitHelpers([A('p', 'gone'), A('h', 'working', 'p'), A('q', 'idle'), A('g', 'gone', 'q')]);
    assert.deepEqual(tops.map(a => a.id), ['q']);
    assert.equal(byParent.size, 0);
  });
  test('a parent loop does not hang', () => {
    const { tops } = splitHelpers([A('a', 'working', 'b'), A('b', 'working', 'a')]);
    assert.ok(Array.isArray(tops));
  });
});

describe('helperSummary', () => {
  test('counts and urgent states', () => {
    assert.equal(helperSummary([]), '');
    assert.equal(helperSummary([A('a', 'working')]), '1 helper');
    assert.equal(helperSummary([A('a', 'working'), A('b', 'needs_you'), A('c', 'stuck')]), '3 helpers · 1 needs you · 1 stuck');
  });
});

describe('helpersToDraw', () => {
  test('draws a few, urgent first, and counts the rest', () => {
    const list = Array.from({ length: 10 }, (_, i) => A('h' + i, i === 7 ? 'needs_you' : 'working'));
    const d = helpersToDraw(list);
    assert.equal(d.shown.length, HELPERS_DRAWN);
    assert.equal(d.shown[0].id, 'h7');
    assert.equal(d.more, 10 - HELPERS_DRAWN);
  });
});
