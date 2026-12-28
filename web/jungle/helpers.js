// Helpers (subagents): agents that another agent started. They do not get a
// spot of their own; the world draws a few of them as small creatures
// following their parent, and the parent's details and board card list them.
// Pure functions, no DOM or app state, so tests/js/helpers.test.mjs can run
// them under Node.

// How many helpers are drawn next to their parent. More than this shows as a
// "+N" count instead, so a swarm never buries the agents themselves.
export const HELPERS_DRAWN = 3;

const LIVE = a => a.status !== 'gone' && a.status !== 'sleeping';

// Split agents into the ones shown on their own (`tops`, live only) and the
// live helpers of each of those (`byParent`: id -> list, oldest first). A
// helper whose parent the page has never heard of is shown on its own; one
// whose parent is known but has left is hidden with it.
export function splitHelpers(agents) {
  const byId = new Map();
  for (const a of agents) byId.set(a.id, a);
  const tops = [], byParent = new Map();
  for (const a of agents) {
    const root = rootOf(a, byId);
    if (root === a) { if (LIVE(a)) tops.push(a); continue; }
    if (!LIVE(a) || !LIVE(root)) continue;
    if (!byParent.has(root.id)) byParent.set(root.id, []);
    byParent.get(root.id).push(a);
  }
  for (const list of byParent.values()) list.sort((p, q) => (p.started || 0) - (q.started || 0));
  return { tops, byParent };
}

// The top-most known ancestor (a helper may have been started by a helper).
function rootOf(a, byId) {
  let cur = a;
  for (let i = 0; i < 8 && cur.parent_id && byId.has(cur.parent_id) && cur.parent_id !== cur.id; i++) {
    cur = byId.get(cur.parent_id);
  }
  return cur;
}

// "3 helpers", "3 helpers · 1 needs you", "1 helper · stuck" ...
export function helperSummary(helpers) {
  if (!helpers || !helpers.length) return '';
  const n = helpers.length;
  const need = helpers.filter(h => h.status === 'needs_you').length;
  const stuck = helpers.filter(h => h.status === 'stuck').length;
  const parts = [n + (n === 1 ? ' helper' : ' helpers')];
  if (need) parts.push(need + (need === 1 ? ' needs you' : ' need you'));
  if (stuck) parts.push(stuck + ' stuck');
  return parts.join(' · ');
}

// What the world engine draws: the first few helpers, the most urgent first,
// and how many more there are.
export function helpersToDraw(helpers) {
  const order = { needs_you: 0, stuck: 1, working: 2, idle: 3 };
  const list = (helpers || []).slice().sort((p, q) => (order[p.status] ?? 4) - (order[q.status] ?? 4));
  return {
    shown: list.slice(0, HELPERS_DRAWN).map(h => ({ id: h.id, status: h.status })),
    more: Math.max(0, list.length - HELPERS_DRAWN),
  };
}
