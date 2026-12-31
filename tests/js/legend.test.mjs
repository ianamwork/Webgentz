// Tests for the "Who's who" brand key (web/jungle/legend.js) and the brand
// badge in web/jungle/agents.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
});

globalThis.window = globalThis; // av() checks window.JungleEngine (absent here: plain placeholder)

const { brandGroups, legendHTML } = await import('../../web/jungle/legend.js');
const { providerBadge } = await import('../../web/jungle/agents.js');

const agent = (id, brand, extra = {}) => ({ id, brand, brand_label: brand[0].toUpperCase() + brand.slice(1),
  family_label: { claude: 'Bugs', grok: 'Birds', unknown: 'Mammals' }[brand], status: 'working', ...extra });

describe('brandGroups', () => {
  test('groups by brand, biggest first, unknown last', () => {
    const groups = brandGroups([
      agent('a', 'grok'), agent('b', 'claude'), agent('c', 'unknown'), agent('d', 'unknown'), agent('e', 'claude'),
    ]);
    assert.deepEqual(groups.map(g => [g.brand, g.agents.length]), [['claude', 2], ['grok', 1], ['unknown', 2]]);
    assert.equal(groups[0].family, 'Bugs');
  });

  test('counts agents that need you or are stuck', () => {
    const [g] = brandGroups([agent('a', 'grok', { status: 'needs_you' }), agent('b', 'grok', { status: 'stuck' }), agent('c', 'grok')]);
    assert.equal(g.needYou, 2);
  });

  test('agents from an older server without brands are left out', () => {
    assert.deepEqual(brandGroups([{ id: 'x', status: 'working' }]), []);
    assert.equal(legendHTML([]), '');
  });

  test('brand names are escaped', () => {
    const html = legendHTML(brandGroups([agent('a', 'claude', { brand_label: '<b>x</b>' })]));
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
    assert.ok(!html.includes('<b>x</b>'));
  });
});

describe('providerBadge', () => {
  test('uses the brand and creature colour the server sent', () => {
    const html = providerBadge({ agent_type: 'gtm', brand: 'grok', brand_label: 'Grok', family_label: 'Birds', creature_color: '#e8382a' });
    assert.ok(html.includes('Grok') && html.includes('#e8382a') && html.includes('Birds'));
  });
  test('still works with just an agent_type (older callers)', () => {
    assert.ok(providerBadge('codex').includes('OpenAI'));
  });
  test('shows nothing for an unknown brand', () => {
    assert.equal(providerBadge({ agent_type: 'python', brand: 'unknown', brand_label: 'Unknown' }), '');
  });
});
