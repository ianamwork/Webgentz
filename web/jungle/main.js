// Entry point for the jungle page (web/index.html loads this as a module).
// Receives agent updates, loads history and notes, wires up document-level
// listeners and timers, and starts everything.
import { el } from './format.js';
import { S, upsert } from './state.js';
import { fetchDaily, fetchNotes, openStream } from './api.js';
import { render, renderBank, renderLedger, renderQuestLog, renderSettingsPop, scheduleRender } from './render.js';
import { renderLegend } from './legend.js';
import { applyRealTime, applyTheme, syncAgents, world } from './engine.js';
import { closeLedger, closeModals, closeSheet, nextNeedsYou, openBrief, toggleFocusMode } from './actions.js';
import { buildBrief, shouldAutoOpen } from './inbox.js';
import { activeAgents } from './agents.js';
import { playDone, playNeedsYou } from './sounds.js';
import { display, displayStreamState, renderBoard, startDisplay } from './display.js';

// ===== Stream state + tab title + urgent veil =============================

let _streamState = 'connecting';
let _streamEverConnected = false;

function updateStatusLine() {
  const all = activeAgents();
  const needsYou = all.filter(function(a){ return a.status === 'needs_you'; }).length;
  const working  = all.filter(function(a){ return a.status === 'working' || a.status === 'stuck'; }).length;

  if (_streamEverConnected && _streamState !== 'connected') {
    document.title = '○ Webgentz';
  } else if (needsYou > 0) {
    document.title = '⚠ (' + needsYou + ') Webgentz';
  } else if (working > 0) {
    document.title = '● Webgentz (' + working + ' working)';
  } else {
    document.title = 'Webgentz';
  }

  const stage = document.getElementById('stage');
  if (stage) stage.classList.toggle('has-urgent', needsYou > 0);

  // Activity ticker: show the most recently active agent's current task
  const ticker = document.getElementById('activity-ticker');
  if (ticker) {
    const busy = all
      .filter(function(a){ return a.status === 'working' || a.status === 'needs_you' || a.status === 'stuck'; })
      .sort(function(a, b){ return (b.last_seen || 0) - (a.last_seen || 0); });
    const src = busy[0] || all.sort(function(a, b){ return (b.last_seen || 0) - (a.last_seen || 0); })[0];
    if (src) {
      const proj = src.project || src.name || '';
      const act  = src.activity || '';
      const det  = src.detail   || '';
      const text = proj + (act ? ' · ' + act : '') + (det && det !== act ? ' ' + det : '');
      ticker.hidden = false;
      if (ticker.textContent !== text) ticker.textContent = text;
    } else {
      ticker.hidden = true;
    }
  }
}

function handleStreamState(state) {
  _streamState = state;
  const banner = document.getElementById('offline-banner');
  if (state === 'connected') {
    _streamEverConnected = true;
    if (banner) banner.hidden = true;
  } else if (_streamEverConnected && banner) {
    banner.hidden = false;
    banner.textContent = state === 'connecting' ? 'Reconnecting…' : 'Server offline — retrying…';
  }
  displayStreamState(state);
  updateStatusLine();
}

// ===== Data layer =========================================================

function receive(msg) {
  if (msg.type === 'state') {
    for (const a of (msg.agents || [])) upsert(a);
  } else if (msg.type === 'agent') {
    if (msg.agent) upsert(msg.agent);
  } else if (msg.type === 'note' && msg.note) {
    if (!S.boardNotes.some(function(n){ return n.received === msg.note.received && n.text === msg.note.text; })) S.boardNotes.push(msg.note);
  }

  if (S.soundOn && upsert._transitions.length) {
    let needsYou = false, done = false;
    for (const t of upsert._transitions) {
      if (t.to === 'needs_you') needsYou = true;
      if (t.to === 'idle' && t.from === 'working') done = true;
    }
    if (needsYou) playNeedsYou();
    else if (done) playDone();
  }
  upsert._transitions.length = 0;

  syncAgents();
  scheduleRender();
  renderLegend();
  updateStatusLine();
  renderBoard();
}

function loadBoardNotes() {
  fetchNotes().then(function(data){
    if (!data || !Array.isArray(data.notes)) return;
    S.boardNotes = data.notes;
    if (S.questsOpen) renderQuestLog();
  }).catch(function(){});
}

function loadHistory() {
  fetchDaily(14)
    .then(function(data){
      if (!data || !data.rows) return;
      const byDay = {};
      for (const row of data.rows) {
        if (!byDay[row.day]) byDay[row.day] = { day: row.day, cost: 0, tokens: 0 };
        byDay[row.day].cost += row.cost_usd || 0;
        byDay[row.day].tokens += (row.input||0) + (row.output||0) + (row.cache_read||0) + (row.cache_write||0);
      }
      S.bankHistory = Object.values(byDay).sort(function(a,b){ return a.day < b.day ? -1 : 1; }).slice(-14);
      renderBank();
    })
    .catch(function(){});
}

function connect() {
  if (new URLSearchParams(location.search).has('demo') && typeof WebgentzDemo !== 'undefined') {
    WebgentzDemo.start(receive);
    return;
  }
  openStream(receive, handleStreamState);
}

// Used to pick day or night when auto time is off.
const mq = window.matchMedia('(prefers-color-scheme: dark)');

// ===== Sleeping watchdog ==================================================
// Only promote idle → sleeping (conservative; never override working/stuck)
setInterval(function() {
  let changed = false;
  const now = Date.now() / 1000;
  for (const [id, a] of S.agents) {
    if (a.status === 'idle' && a.since && (now - a.since) > 900) {
      S.agents.set(id, Object.assign({}, a, { status: 'sleeping' }));
      changed = true;
    }
  }
  if (changed) { syncAgents(); scheduleRender(); renderLegend(); }
}, 30000);

// ===== Close modals on backdrop ==========================================
el('modal-back').addEventListener('click', closeModals);

// Dismiss transient HUD panels as soon as the pointer goes elsewhere. Use
// capture-phase pointerdown so frequent live updates cannot detach the target
// before its click event is delivered.
document.addEventListener('pointerdown', function(e) {
  const target = e.target;
  const ledger = el('ledger-wrap');
  const settingsPop = el('time-pop');
  const settingsBtn = el('btn-settings');

  if (S.settingsOpen && settingsPop && !settingsPop.contains(target) && settingsBtn && !settingsBtn.contains(target)) {
    S.settingsOpen = false;
    renderSettingsPop();
  }
  if (S.ledgerOpen && !ledger.contains(target)) {
    S.ledgerOpen = false;
    renderLedger();
  }
}, true);

// ===== Keyboard shortcuts =================================================
document.addEventListener('keydown', function(e) {
  if (display.on) return;  // display.js handles its own keys
  // F = toggle theater / focus mode (not when typing in an input)
  if (e.key === 'f' || e.key === 'F') {
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        toggleFocusMode();
        return;
      }
    }
  }
  const typing = document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.key === 'n' || e.key === 'N') { nextNeedsYou(); return; }
    if (e.key === 'b' || e.key === 'B') { if (S.briefOpen) closeModals(); else openBrief(); return; }
  }
  if (e.key !== 'Escape') return;
  if (S.briefOpen) { closeModals(); return; }
  if (S.focusMode) { toggleFocusMode(); return; }
  if (S.selectedId) { closeSheet(); return; }
  if (S.questsOpen || S.bankOpen) { closeModals(); return; }
  if (S.ledgerOpen) closeLedger();
});

// ===== Click outside agent sheet =========================================
document.addEventListener('click', function(e) {
  if (!S.selectedId) return;
  const sheet = el('agent-sheet');
  if (!sheet || sheet.hidden) return;
  const canvas = document.getElementById('world');
  // Canvas clicks are handled by the engine (onClick(null) closes sheet)
  if (canvas && canvas.contains(e.target)) return;
  // Use composedPath so re-renders during the event don't orphan e.target
  const path = e.composedPath ? e.composedPath() : [];
  if (sheet.contains(e.target) || path.indexOf(sheet) !== -1) return;
  // Rows in the roster and bank open the sheet on this same click; don't undo that.
  if (path.some(function(n){ return n.hasAttribute && n.hasAttribute('data-opens-sheet'); })) return;
  closeSheet();
});

// ===== Brief and countdowns ===============================================
// Open the brief by itself the first time you look each day, once the live
// state has arrived and there is something to tell you.
function maybeOpenBrief() {
  if (display.on || new URLSearchParams(location.search).has('nobrief')) return;
  setTimeout(function() {
    const today = new Date().toDateString();
    const last = localStorage.getItem('webgentz.briefDay');
    const brief = buildBrief([...S.agents.values()], { since: S.lastLook });
    if (shouldAutoOpen(last, today, brief) && !S.selectedId && !S.questsOpen) {
      try { localStorage.setItem('webgentz.briefDay', today); } catch (e) {}
      openBrief();
    }
  }, new URLSearchParams(location.search).has('demo') ? 9000 : 1500);
}

// A question with a deadline shows its countdown, so tick once a second
// while one is open.
setInterval(function() {
  for (const a of S.agents.values()) {
    if (a.ask) { scheduleRender(); return; }
  }
}, 1000);

// ===== Init ===============================================================
function init() {
  try { S.customs = JSON.parse(localStorage.getItem('wg-customs') || '{}'); } catch(e) {}
  // ?theme=aquarium or ?theme=jungle picks the world for this page only.
  const urlTheme = new URLSearchParams(location.search).get('theme');
  applyTheme(urlTheme || S.theme, false);
  startDisplay();
  if (world) { if (S.auto) applyRealTime(false); else world.setHour(mq.matches ? 22 : 12); }
  connect();
  maybeOpenBrief();
  loadHistory();
  loadBoardNotes();
  render();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
