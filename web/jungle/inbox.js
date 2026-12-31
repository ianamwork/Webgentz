// What needs you, and the morning brief. Pure functions over the agent list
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

// "Good morning" etc. for the local hour.
export function greeting(hour) {
  if (hour < 5) return 'Up late';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// The first sentence of an answer, kept short, for a one-line summary.
export function firstSentence(text, max = 140) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const m = flat.match(/^(.+?[.!?])(\s|$)/);
  const s = m ? m[1] : flat;
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

// Everything the brief shows, worked out from the agents and today's /
// yesterday's spend. `since` is when you last looked (seconds).
//   waiting:  agents that need you (see waitingOnYou)
//   finished: agents that finished a job since then, newest first, with a one-line summary
//   working:  how many are busy right now
export function buildBrief(agents, { since = 0, now = Date.now() / 1000, spentToday = 0, spentYesterday = null } = {}) {
  const tops = agents.filter(a => !a.parent_id);
  const waiting = waitingOnYou(agents);
  const finished = tops
    .filter(a => a.finished_at && a.finished_at > since && !['working', 'needs_you', 'stuck'].includes(a.status))
    .sort((p, q) => q.finished_at - p.finished_at)
    .map(a => ({ agent: a, summary: firstSentence(a.answer) || 'Finished the job.' }));
  const working = tops.filter(a => a.status === 'working').length;
  const lines = [];
  if (waiting.length) lines.push(waiting.length === 1 ? '1 agent is waiting on you.' : waiting.length + ' agents are waiting on you.');
  if (finished.length) lines.push(finished.length === 1 ? '1 job finished while you were away.' : finished.length + ' jobs finished while you were away.');
  if (working) lines.push(working === 1 ? '1 agent is still working.' : working + ' agents are still working.');
  if (!lines.length) lines.push(tops.length ? 'Everything is quiet.' : 'No agents yet. Start a Claude Code session and it will show up here.');
  let spend = null;
  if (spentToday > 0 || (spentYesterday || 0) > 0) {
    spend = { today: spentToday, yesterday: spentYesterday };
  }
  return { waiting, finished, working, lines, spend, empty: !waiting.length && !finished.length };
}

// The brief opens by itself once a day, the first time you look, but only
// when there is something to say.
export function shouldAutoOpen(lastShownDay, today, brief) {
  return lastShownDay !== today && !brief.empty;
}
