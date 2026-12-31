// Read-only views of agents: lists, labels, avatars and the engine's shape.
import { LAYER_LABEL, PROVIDER_INFO, TANK_LAYER_LABEL, STATUS_ICON, STATUS_LABEL, STATUS_ORDER, TOOL_MAP } from './constants.js';
import { esc, statusStyle } from './format.js';
import { S } from './state.js';
import { helpersToDraw, splitHelpers } from './helpers.js';

// A neutral hairline badge with a small square in the brand's colour, so
// brand colours never compete with status colours. Takes the agent (the
// server names its brand) or, for older callers, just its agent_type.
export function providerBadge(a) {
  const agent = typeof a === 'object' && a ? a : { agent_type: a };
  const info = PROVIDER_INFO[agent.agent_type];
  const label = agent.brand_label && agent.brand !== 'unknown' ? agent.brand_label : info && info.label;
  if (!label) return '';
  const color = agent.creature_color || (info && info.color) || '#888';
  return '<span class="provider-badge" title="' + esc(label + (agent.family_label ? ' · ' + agent.family_label : '')) + '"><i style="background:' + esc(color) + '"></i>' + esc(label) + '</span>';
}

// Status tag with an icon and a label.
export function statusTag(status) {
  return '<span class="status-tag ' + statusStyle(status) + '">' + (STATUS_ICON[status] || '') +
    esc(STATUS_LABEL[status] || status || '') + '</span>';
}

// The name without its hex session suffix, for tight spaces.
export function shortName(name) {
  const m = name && name.match(/^(.+)-([0-9a-f]{4,8})$/i);
  return m ? m[1] : (name || '');
}

export function displayName(name) {
  const m = name && name.match(/^(.+)-([0-9a-f]{4,8})$/i);
  if (!m) return esc(name || '');
  return esc(m[1]) + '<span class="name-suffix">-' + esc(m[2]) + '</span>';
}

// The renderer for the chosen world: JungleEngine or AquariumEngine. Both
// have the same shape (mount, avatar, KINDS, W, H).
export function worldEngine() {
  return (S.theme === 'aquarium' && window.AquariumEngine) || window.JungleEngine || null;
}

export function defaultLayerLabel(layer) {
  return (S.theme === 'aquarium' ? TANK_LAYER_LABEL : LAYER_LABEL)[layer] || layer;
}

export function layerDisplayName(layer) {
  return S.layerNames[layer] || defaultLayerLabel(layer);
}

export function agentSummary(a) {
  const parts = [];
  if (a.activity) parts.push(a.activity);
  if (a.location) parts.push('at ' + a.location);
  return parts.join(' ') || '';
}

export function av(a, size) {
  size = size || 28;
  const engine = worldEngine();
  if (!engine) return '<span class="av" style="width:' + size + 'px;height:' + size + 'px"></span>';
  const custom = a && a.id && S.customs[a.id];
  const url = engine.avatar({ agent_type: a.agent_type || 'backend', species: a.species,
    creature_color: a.creature_color, color: custom && custom.color });
  return '<img class="av" src="' + url + '" width="' + size + '" height="' + size + '" alt="">';
}

export function openLabel(a) {
  if (a.status === 'needs_you') return a.detail || 'Needs your approval';
  return '';
}

// The live agents shown on their own. Helpers (subagents) are left out: they
// travel with their parent (see helpers.js and helpersOf).
export function activeAgents() {
  return splitHelpers([...S.agents.values()]).tops;
}

// Every agent still around, helpers included: a helper asking permission is
// waiting on you as much as its parent.
export function liveAgents() {
  return [...S.agents.values()].filter(a => a.status !== 'gone');
}

// The live helpers of one agent, oldest first.
export function helpersOf(id) {
  return splitHelpers([...S.agents.values()]).byParent.get(id) || [];
}

export function sortedAgents() {
  return activeAgents().sort((a, b) =>
    (STATUS_ORDER[a.status] ?? 99) - (STATUS_ORDER[b.status] ?? 99)
  );
}

export function toEngineAgent(a) {
  const tools = a.tool_counts || {};
  let loc = 'square', act = 'idle';
  const toolKeys = Object.keys(tools).filter(k => tools[k] > 0);
  if (toolKeys.length) {
    const entry = TOOL_MAP[toolKeys[toolKeys.length - 1]] || ['square', 'idle'];
    loc = entry[0]; act = entry[1];
  }
  if (a.status === 'done') { loc = 'townhall'; act = 'checking off'; }
  const recent = (a.recent || []).map(r => ({ t: r.time || r.t || 0, text: r.text || '' }));
  const custom = S.customs[a.id];
  return {
    id: a.id, name: a.name, agent_type: a.agent_type,
    species: a.species, creature_color: a.creature_color,
    brand: a.brand, brand_label: a.brand_label, family_label: a.family_label,
    layer: a.layer || 'understory',
    status: a.status || 'idle',
    location: a.location || loc,
    activity: a.activity || act,
    detail: a.detail, started: a.started, since: a.since,
    done: a.done, answer: a.answer,
    tokens: a.tokens || {}, cost_usd: a.cost_usd, tool_counts: tools, recent,
    color: custom && custom.color || null,
    helpers: helpersToDraw(helpersOf(a.id)),
  };
}
