// The morning briefing: your "main agent" telling you, in plain sentences,
// what needs you, what finished while you were away, what is still running,
// what you have been working on and what it cost. The words come from the
// server (GET /api/briefing, built in webgentz_core.build_briefing); this
// module shows them in a panel with buttons to act on each agent, reads them
// aloud with the browser's own voice, and opens the panel by itself on the
// first visit of each morning. The display page shows a short version on its
// board (display.js calls briefCardHTML).
import { BP, SVG } from './constants.js';
import { el, esc, fmtUsd } from './format.js';
import { S } from './state.js';
import { morph } from './morph.js';
import { setShown } from './motion.js';
import { av } from './agents.js';
import { dayKey, pickVoice, shouldAutoOpen, sinceParam } from './briefing-logic.js';

const SEEN_DAY = 'webgentz.briefedDay';
const LAST_LOOK = 'webgentz.lastLook';

export const B = { open: false, data: null, loading: false, speaking: false, error: '' };

// Fetch the briefing. `sinceLastLook` asks for "since you last closed it".
export function loadBriefing(sinceLastLook) {
  let url = '/api/briefing';
  const since = sinceLastLook ? sinceParam(localStorage.getItem(LAST_LOOK), Date.now()) : null;
  if (since) url += '?since=' + since;
  B.loading = true;
  return fetch(url)
    .then(function(r) { if (!r.ok) throw new Error('The server did not answer'); return r.json(); })
    .then(function(data) { B.data = data; B.error = ''; return data; })
    .catch(function(err) { B.error = err.message || 'Could not load the briefing'; return null; })
    .finally(function() { B.loading = false; renderBriefing(); });
}

export function openBriefing() {
  B.open = true;
  S.questsOpen = false; S.bankOpen = false;
  setShown(el('modal-back'), true);
  renderBriefing();
  loadBriefing(true);
}

export function closeBriefing() {
  if (!B.open) return;
  B.open = false;
  stopSpeaking();
  try {
    localStorage.setItem(SEEN_DAY, dayKey(new Date()));
    localStorage.setItem(LAST_LOOK, String(Date.now()));
  } catch (e) {}
  if (!S.questsOpen && !S.bankOpen) setShown(el('modal-back'), false);
  renderBriefing();
}

// Open by itself on the first visit of the morning (main page only).
export function maybeAutoOpen() {
  let seen = null;
  try { seen = localStorage.getItem(SEEN_DAY); } catch (e) {}
  if (shouldAutoOpen(new Date(), seen)) setTimeout(openBriefing, 900);
}

// ---- voice

export function speak(text, onEnd) {
  const synth = window.speechSynthesis;
  if (!synth || !text) return false;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(synth.getVoices());
  if (voice) { u.voice = voice; u.lang = voice.lang; }
  u.rate = 1.0;
  u.pitch = 0.95;
  u.onend = u.onerror = function() { B.speaking = false; renderBriefing(); if (onEnd) onEnd(); };
  B.speaking = true;
  synth.speak(u);
  return true;
}

export function stopSpeaking() {
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  B.speaking = false;
}

export function toggleSpeakBriefing() {
  if (B.speaking) { stopSpeaking(); renderBriefing(); return; }
  if (B.data) speak(B.data.speech);
  renderBriefing();
}

// Safari and Chrome load their voice list late; ask once so it is ready.
if (window.speechSynthesis) {
  window.speechSynthesis.getVoices();
  if ('onvoiceschanged' in window.speechSynthesis) window.speechSynthesis.onvoiceschanged = function() {};
}

// ---- panel

function agentOf(id) { return S.agents.get(id) || { id: id }; }

function actionRow(id, kind) {
  const q = "'" + esc(id).replace(/'/g, '') + "'";
  const find = '<button class="btn-ghost" data-opens-sheet onclick="closeBriefing();jumpTo(' + q + ')">' + SVG.find + ' Find</button>';
  const open = '<button class="btn-secondary" onclick="openAgentApp(' + q + ')">Open</button>';
  if (kind === 'needs_you') {
    return '<div class="btn-row brief-actions">' +
      '<button class="btn-primary" onclick="resolveAgent(' + q + ',true);briefRefresh()">Approve</button>' +
      '<button class="btn-secondary" onclick="resolveAgent(' + q + ',false);briefRefresh()">Deny</button>' +
      open + find + '</div>';
  }
  return '<div class="btn-row brief-actions">' + open + find + '</div>';
}

function itemCard(item, kind, body) {
  return '<article class="brief-item is-' + kind + '" data-key="' + esc(kind + ':' + item.id) + '">' +
    '<div class="brief-item-hdr">' + av(agentOf(item.id), 28) + '<b>' + esc(item.name) + '</b>' +
      (kind === 'needs_you' ? '<span class="brief-tag">' + (item.status === 'stuck' ? 'Stuck' : 'Needs you') + '</span>' : '') +
    '</div>' +
    '<div class="brief-item-text">' + body + '</div>' +
    actionRow(item.id, kind) +
  '</article>';
}

function section(key, title, html) {
  return html ? '<section class="brief-sect" data-key="' + key + '"><div class="lbl">' + title + '</div>' + html + '</section>' : '';
}

export function renderBriefing() {
  const panel = el('brief-panel');
  if (!panel) return;
  if (!B.open) { setShown(panel, false); return; }
  setShown(panel, true);
  panel.className = 'bp modal-panel brief-panel-el';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Morning briefing');

  const d = B.data;
  const date = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  if (!d) {
    morph(panel, BP + '<div class="brief-loading" data-key="loading">' +
      esc(B.error || 'Gathering your briefing…') + '</div>');
    return;
  }
  const it = d.items || {};
  const needs = (it.needs_you || []).map(function(n) { return itemCard(n, 'needs_you', esc(n.text)); }).join('');
  const done = (it.finished || []).slice(0, 6).map(function(f) {
    return itemCard(f, 'finished',
      (f.task ? '<div class="brief-task">' + esc(f.task) + '</div>' : '') +
      (f.summary ? '<div class="brief-summary">' + esc(f.summary) + '</div>' : ''));
  }).join('');
  const working = (it.working || []).map(function(w) { return itemCard(w, 'working', esc(w.text)); }).join('');
  const mind = (it.on_your_mind || []).map(function(m) {
    return '<li data-key="' + esc(m.project) + '"><b>' + esc(m.project) + '</b><span>' + m.count + ' ask' + (m.count === 1 ? '' : 's') + '</span>' +
      (m.latest ? '<q>' + esc(m.latest) + '</q>' : '') + '</li>';
  }).join('');
  const sp = d.spend || {};
  const stats = [
    sp.yesterday != null ? '<div class="brief-stat"><span>Yesterday</span><b>' + fmtUsd(sp.yesterday) + '</b></div>' : '',
    sp.today != null ? '<div class="brief-stat"><span>Today so far</span><b>' + fmtUsd(sp.today) + '</b></div>' : '',
    sp.week_average != null ? '<div class="brief-stat"><span>Usual day</span><b>' + fmtUsd(sp.week_average) + '</b></div>' : '',
  ].join('');
  const canSpeak = !!window.speechSynthesis;

  morph(panel,
    BP +
    '<header class="brief-hdr" data-key="hdr">' +
      '<div class="brief-kicker">' + SVG.sun + '<span>Morning briefing</span><span class="brief-date">' + esc(date) + '</span></div>' +
      '<h2 class="brief-greeting">' + esc(d.greeting) + '</h2>' +
      '<p class="brief-headline">' + esc(d.headline) + '</p>' +
      '<button class="modal-close" onclick="closeBriefing()" title="Close" aria-label="Close">' + SVG.x + '</button>' +
    '</header>' +
    '<div class="brief-body" data-key="body">' +
      '<section class="brief-rundown" data-key="rundown">' +
        (d.paragraphs || []).map(function(p, i) { return '<p data-key="p' + i + '">' + esc(p) + '</p>'; }).join('') +
        (mind ? '<div class="lbl">On your mind</div><ul class="brief-mind">' + mind + '</ul>' : '') +
        (stats ? '<div class="brief-stats" data-key="stats">' + stats + '</div>' : '') +
      '</section>' +
      '<div class="brief-items" data-key="items">' +
        section('needs', 'Needs you', needs) +
        section('done', 'Finished while you were away', done) +
        section('working', 'Still working', working) +
        (needs || done || working ? '' : '<div class="brief-clear" data-key="clear">Nothing to act on. Enjoy your coffee.</div>') +
      '</div>' +
    '</div>' +
    '<footer class="brief-foot" data-key="foot">' +
      (canSpeak ? '<button class="btn-secondary brief-speak' + (B.speaking ? ' is-on' : '') + '" onclick="toggleSpeakBriefing()">' +
        (B.speaking ? SVG.stop + ' Stop' : SVG.speaker + ' Read it to me') + '</button>' : '') +
      '<button class="btn-primary" onclick="closeBriefing()">Got it</button>' +
    '</footer>');
}

// A short version for the display page's board. Tapping it reads it aloud
// (browsers only let a page speak after a tap).
export function briefCardHTML(d) {
  if (!d) return '';
  const lines = (d.paragraphs || []).slice(0, 2).map(function(p) { return '<p>' + esc(p) + '</p>'; }).join('');
  return '<div class="db-brief" data-key="brief" role="button" tabindex="0">' +
    '<div class="db-brief-kicker">' + SVG.sun + '<span>' + esc(d.greeting) + '</span>' +
      (window.speechSynthesis ? '<span class="db-brief-hint">' + (B.speaking ? 'Speaking…' : 'Tap to hear it') + '</span>' : '') + '</div>' +
    '<div class="db-brief-headline">' + esc(d.headline) + '</div>' + lines +
  '</div>';
}

// Re-fetch after an action so the panel reflects it.
function briefRefresh() { setTimeout(function() { loadBriefing(true); }, 400); }

Object.assign(window, { openBriefing, closeBriefing, toggleSpeakBriefing, briefRefresh });
