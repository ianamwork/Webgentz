// "Who's who" key in the corner of the world: one row per AI brand that has
// agents in the jungle, showing its animal family and how many are here.
// Brands come from the server (brands.json); see EVENTS.md.
import { esc } from './format.js';
import { av, activeAgents } from './agents.js';
import { S } from './state.js';

// In the fish tank each family swims as a different kind of sea creature
// (see SEA in web/aquarium-engine.js).
const TANK_FAMILY = { bugs: 'Reef fish', birds: 'Fancy fish', reptiles: 'Octopus & eels', frogs: 'Seahorses', mammals: 'Turtles' };

// Group live agents by brand, biggest first. Agents from an older server
// (no brand) are left out rather than shown as "Unknown".
export function brandGroups(agents) {
  const groups = new Map();
  for (const a of agents) {
    if (!a.brand) continue;
    let g = groups.get(a.brand);
    if (!g) groups.set(a.brand, g = { brand: a.brand, label: a.brand_label || a.brand, agents: [], needYou: 0,
      family: (S.theme === 'aquarium' && TANK_FAMILY[a.family]) || a.family_label || '' });
    g.agents.push(a);
    if (a.status === 'needs_you' || a.status === 'stuck') g.needYou++;
  }
  return [...groups.values()].sort((p, q) =>
    (p.brand === 'unknown') - (q.brand === 'unknown') || q.agents.length - p.agents.length || p.label.localeCompare(q.label));
}

export function legendHTML(groups) {
  if (!groups.length) return '';
  return '<div class="bl-title">Who\'s who</div>' + groups.map(function(g) {
    // up to three different-looking members, so you see the family's range
    const seen = new Set(), faces = [];
    for (const a of g.agents) {
      const k = (a.species || '') + (a.creature_color || '');
      if (seen.has(k)) continue;
      seen.add(k); faces.push(a);
      if (faces.length === 3) break;
    }
    return '<div class="bl-row" data-key="' + esc(g.brand) + '">' +
      '<span class="bl-faces">' + faces.map(a => av(a, 20)).join('') + '</span>' +
      '<span class="bl-name">' + esc(g.label) + '</span>' +
      (g.family ? '<span class="bl-family">' + esc(g.family) + '</span>' : '') +
      '<span class="bl-count">' + g.agents.length + '</span>' +
      (g.needYou ? '<span class="bl-need" title="' + g.needYou + ' need you">!' + g.needYou + '</span>' : '') +
      '</div>';
  }).join('');
}

let last = '';
export function renderLegend() {
  const box = document.getElementById('brand-legend');
  if (!box) return;
  const html = legendHTML(brandGroups(activeAgents()));
  if (html === last) return;
  last = html;
  box.innerHTML = html;
  box.hidden = !html;
}

// Fade the key while a creature walks behind it, so it never hides an agent.
// `points` are the agents' feet in page pixels.
export function fadeLegendOver(points) {
  const box = document.getElementById('brand-legend');
  if (!box || box.hidden) return;
  const r = box.getBoundingClientRect(), pad = 24;
  const covered = points.some(p => p.x > r.left - pad && p.x < r.right + pad && p.y > r.top && p.y < r.bottom + pad * 2);
  box.classList.toggle('covering', covered);
}
