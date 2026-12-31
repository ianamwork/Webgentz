// What needs you, in the order to deal with it. Pure functions over the agent list
// (no DOM, no state), so tests/js/inbox.test.mjs can check them.

// How urgent each status is for you. Lower comes first in the queue.
const URGENCY = { needs_you: 0, stuck: 1 };

// The agents waiting on you, most urgent first, oldest wait first. Helpers
// count too: a helper asking permission blocks its parent.
export function waitingOnYou(agents) {
  return agents
    .filter(a => a.status in URGENCY)
    .sort((p, q) => (URGENCY[p.status] - URGENCY[q.status])
      || ((p.ask ? 0 : 1) - (q.ask ? 0 : 1))
      || ((p.last_seen || 0) - (q.last_seen || 0)));
}

// The next agent to look at after `currentId` (wraps around); the first one
// when nothing, or something that isn't waiting, is open.
export function nextWaiting(agents, currentId) {
  const queue = waitingOnYou(agents);
  if (!queue.length) return null;
  const i = queue.findIndex(a => a.id === currentId);
  return queue[(i + 1) % queue.length];   // i is -1 when nothing waiting is open, so this gives the first
}
