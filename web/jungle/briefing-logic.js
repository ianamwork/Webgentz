// Pure helpers for the morning briefing (briefing.js): when it opens by
// itself, and which voice reads it aloud. No DOM, so tests/js run them.
import { inHourRange } from './display-logic.js';

// The hours the briefing opens by itself on the main page and sits on top of
// the display board. 5 AM up to noon.
export const MORNING = { from: 5, to: 12 };

// "YYYY-MM-DD" for the local calendar day of a Date.
export function dayKey(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// True when the main page should open the briefing on its own: it is morning
// and you have not seen today's briefing yet.
export function shouldAutoOpen(now, lastShownDay, range) {
  return inHourRange(now.getHours() + now.getMinutes() / 60, range || MORNING) && lastShownDay !== dayKey(now);
}

// Voices in order of preference: a calm British voice first (macOS and iOS
// "Daniel", Chrome "Google UK English Male"), then any English voice.
const PREFERRED = [/^Daniel/i, /Google UK English Male/i, /^Arthur/i, /^Oliver/i, /en-GB/i];

// Pick a voice from speechSynthesis.getVoices(). Returns null for the default.
export function pickVoice(voices) {
  const list = Array.from(voices || []);
  for (const re of PREFERRED) {
    const v = list.find(function(x) { return re.test(x.name) || re.test(x.lang); });
    if (v) return v;
  }
  return list.find(function(x) { return /^en/i.test(x.lang); }) || null;
}

// Where "since you last looked" starts, as a Unix time in seconds: the time
// saved when you last closed the briefing, if it is from the last two days.
export function sinceParam(saved, nowMs) {
  const t = Number(saved);
  if (!(t > 0)) return null;
  const s = t / 1000;
  return nowMs / 1000 - s < 48 * 3600 ? Math.floor(s) : null;
}
