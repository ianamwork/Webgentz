// Pure helpers for the display page (/?display): reading its options, quiet
// hours, which agents the board lists first, and where the board goes. No DOM
// and no app state, so tests/js/display.test.mjs can run them under Node.

// Status order on the board: what needs a person first, then live work, then
// recently finished, then idle.
const BOARD_ORDER = { needs_you: 0, stuck: 1, working: 2, done: 3, idle: 4 };

// Read the display options from a query string such as
// "?display&dim=23-7&sound=on&brief=6-10". Unknown or malformed values are
// ignored. `brief` is when the morning briefing sits on top of the board
// (5 AM to noon unless given; brief=off hides it).
export function parseDisplayOptions(search) {
  const p = new URLSearchParams(search || '');
  const on = p.has('display') || p.has('terrarium');
  return {
    on: on,
    dim: parseHourRange(p.get('dim')),
    sound: p.get('sound') === 'on' || p.get('sound') === '1',
    brief: p.get('brief') === 'off' ? null : (parseHourRange(p.get('brief')) || { from: 5, to: 12 }),
  };
}

// "23-7" -> { from: 23, to: 7 }. Hours are 0-23. Returns null for anything else.
export function parseHourRange(text) {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(text || '').trim());
  if (!m) return null;
  const from = Number(m[1]), to = Number(m[2]);
  if (from > 23 || to > 23 || from === to) return null;
  return { from: from, to: to };
}

// True when `hour` (0-24, may have a fraction) falls inside the range. A range
// that wraps past midnight, like 23-7, is handled.
export function inHourRange(hour, range) {
  if (!range) return false;
  const h = Math.floor(hour) % 24;
  return range.from < range.to
    ? h >= range.from && h < range.to
    : h >= range.from || h < range.to;
}

// The agents for the board, most urgent first. Within a status, the one that
// changed most recently comes first. Sleeping and gone agents are left out.
export function boardAgents(agents) {
  return agents
    .filter(function(a) { return a.status in BOARD_ORDER; })
    .sort(function(a, b) {
      const d = BOARD_ORDER[a.status] - BOARD_ORDER[b.status];
      if (d) return d;
      return (b.last_seen || b.since || 0) - (a.last_seen || a.since || 0);
    });
}

// Counts for the board's headline.
export function boardCounts(agents) {
  const c = { working: 0, needs_you: 0, done: 0, total: 0 };
  for (const a of agents) {
    if (!(a.status in BOARD_ORDER)) continue;
    c.total++;
    if (a.status === 'working' || a.status === 'stuck') c.working++;
    else if (a.status === 'needs_you') c.needs_you++;
    else if (a.status === 'done') c.done++;
  }
  return c;
}

// Where the board sits for a screen of width w and height h (CSS pixels), and
// how much room it takes. The jungle art is 4:3. On screens wider than that
// the board takes the right-hand column the art cannot use anyway (at least a
// quarter of the width, so names stay big); on squarer or portrait screens it
// sits along the bottom. `unit` is the board's base text size in pixels.
export function boardLayout(w, h) {
  if (!(w > 0 && h > 0)) return { side: 'right', size: 0, unit: 16 };
  if (w / h >= 1.3) {
    const size = Math.round(clamp(w - h * 4 / 3, w * 0.25, w * 0.4));
    return { side: 'right', size: size, unit: Math.round(clamp(Math.min(size / 20, h / 34), 12, 36)) };
  }
  const size = Math.round(clamp(h - w * 3 / 4, h * 0.24, h * 0.45));
  return { side: 'bottom', size: size, unit: Math.round(clamp(Math.min(w / 34, size / 9), 12, 40)) };
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
