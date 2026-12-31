// The display page: /?display turns the jungle into a screen to leave running
// in a room (a spare monitor, an iPad, a Raspberry Pi in a glass terrarium).
// No buttons, hover cards or clicks; a board beside the tree lists each agent
// in large type; the page keeps the screen awake, dims in quiet hours, nudges
// itself a few pixels against burn-in and reloads itself after long outages.
// A double tap swaps the jungle for the fish tank.
// The pure parts (options, ordering, layout) live in display-logic.js.
import { STATUS_LABEL } from './constants.js';
import { dur, el, esc, fmtUsd } from './format.js';
import { S } from './state.js';
import { morph } from './morph.js';
import { activeAgents, av, shortName } from './agents.js';
import { applyTheme, setWorldInset } from './engine.js';
import { B, briefCardHTML, loadBriefing, speak, stopSpeaking } from './briefing.js';
import { boardAgents, boardCounts, boardLayout, inHourRange, parseDisplayOptions } from './display-logic.js';

export const display = parseDisplayOptions(location.search);

let board = null, dimVeil = null;
let streamState = 'connecting', offlineSince = 0;

export function startDisplay() {
  if (!display.on) return;
  const stage = el('stage');
  document.documentElement.classList.add('display-mode');
  stage.classList.add('display-mode');
  if (display.sound) S.soundOn = true;

  board = document.createElement('section');
  board.id = 'display-board';
  board.setAttribute('aria-live', 'polite');
  stage.appendChild(board);
  dimVeil = document.createElement('div');
  dimVeil.id = 'display-dim';
  dimVeil.hidden = true;
  stage.appendChild(dimVeil);

  layout();
  if (window.ResizeObserver) new ResizeObserver(layout).observe(stage);
  else window.addEventListener('resize', layout);

  // The morning briefing card: tap it to hear it read aloud (a tap is the
  // only way a browser lets the page speak). Taps on it do not swap worlds.
  board.addEventListener('pointerdown', function(e) {
    if (e.target.closest && e.target.closest('.db-brief')) e.stopPropagation();
  });
  board.addEventListener('click', function(e) {
    if (!(e.target.closest && e.target.closest('.db-brief')) || !B.data) return;
    if (B.speaking) stopSpeaking(); else speak(B.data.speech, renderBoard);
    renderBoard();
  });
  refreshBriefing();
  setInterval(refreshBriefing, 3 * 60 * 1000);

  renderBoard();
  setInterval(renderBoard, 1000);   // clock and "for 3m 12s" timers
  setInterval(nudge, 4 * 60 * 1000);
  setInterval(dailyReload, 60 * 1000);
  keepAwake();
  hideIdleCursor();

  // One tap or click asks for full screen (kiosk browsers already are). A
  // double tap swaps the jungle for the fish tank and back, and is remembered.
  let lastTap = 0;
  document.addEventListener('pointerdown', function() {
    const d = document.documentElement;
    if (!document.fullscreenElement && d.requestFullscreen) d.requestFullscreen().catch(function(){});
    const now = Date.now();
    if (now - lastTap < 400) { applyTheme(S.theme === 'aquarium' ? 'jungle' : 'aquarium', true); lastTap = 0; }
    else lastTap = now;
  });
  // Escape leaves the display page for the normal one.
  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Escape') return;
    const p = new URLSearchParams(location.search);
    p.delete('display'); p.delete('terrarium');
    const rest = p.toString();
    location.href = location.pathname + (rest ? '?' + rest : '');
  });
}

// Called by main.js whenever the live stream connects or drops.
export function displayStreamState(state) {
  if (!display.on) return;
  const wasDown = offlineSince && Date.now() - offlineSince;
  if (state === 'connected') {
    offlineSince = 0;
    // Back after more than two minutes: the server most likely restarted,
    // perhaps with new page code, so load the page fresh.
    if (wasDown > 2 * 60 * 1000) { location.reload(); return; }
  } else if (!offlineSince) {
    offlineSince = Date.now();
  }
  streamState = state;
  renderBoard();
}

function briefingTime() {
  const d = new Date();
  return inHourRange(d.getHours() + d.getMinutes() / 60, display.brief);
}

function refreshBriefing() {
  if (!display.brief || !briefingTime() || new URLSearchParams(location.search).has('demo')) {
    if (B.data) { B.data = null; renderBoard(); }
    return;
  }
  loadBriefing(false).then(renderBoard);
}

function layout() {
  const stage = el('stage');
  const L = boardLayout(stage.clientWidth, stage.clientHeight);
  board.dataset.side = L.side;
  board.style.setProperty('--u', L.unit + 'px');
  board.style.setProperty('--board-size', L.size + 'px');
  if (L.side === 'right') setWorldInset(L.size, 0, true);
  else setWorldInset(0, L.size, true);
  renderBoard();
}

export function renderBoard() {
  if (!board) return;
  const agents = activeAgents();
  const list = boardAgents(agents);
  const c = boardCounts(agents);
  const now = new Date();
  const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const date = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const spend = agents.reduce(function(s, a) { return s + (a.cost_usd || 0); }, 0);

  let headline;
  if (c.needs_you) headline = '<b class="db-need">' + c.needs_you + ' need' + (c.needs_you === 1 ? 's' : '') + ' you</b>';
  else if (c.working) headline = '<b>' + c.working + '</b> working';
  else if (c.total) headline = 'All quiet';
  else headline = 'Nobody here yet';

  const offline = streamState !== 'connected' && !new URLSearchParams(location.search).has('demo');

  morph(board,
    '<header class="db-head">' +
      '<div class="db-time">' + esc(time) + '</div>' +
      '<div class="db-date">' + esc(date) + '</div>' +
      '<div class="db-headline">' + headline + '</div>' +
    '</header>' +
    (B.data && briefingTime() ? briefCardHTML(B.data) : '') +
    '<ol class="db-list">' +
      list.map(card).join('') +
      (list.length ? '' : '<li class="db-empty" data-key="empty">When an agent starts working it walks onto the tree and shows up here.</li>') +
    '</ol>' +
    '<div class="db-more" data-key="more" hidden></div>' +
    '<footer class="db-foot">' +
      '<span class="db-dot' + (offline ? ' is-off' : '') + '"></span>' +
      '<span>' + (offline ? 'Server offline, retrying' : 'Live') + '</span>' +
      (spend ? '<span class="db-spend">Today ' + fmtUsd(spend) + '</span>' : '') +
    '</footer>');
  fitList();
  applyDim(now);
}

function card(a) {
  const doing = a.status === 'needs_you' ? (a.detail || 'Waiting for your OK')
    : a.status === 'done' ? 'Finished' + (a.since ? ' ' + ago(a.since) : '')
    : [a.activity, a.detail && a.detail !== a.activity ? a.detail : ''].filter(Boolean).join(' · ') || 'Idle';
  const timer = (a.status === 'working' || a.status === 'stuck' || a.status === 'needs_you') && a.since ? dur(a.since) : '';
  return '<li class="db-card" data-key="' + esc(a.id) + '" data-status="' + esc(a.status) + '">' +
    av(a, 64) +
    '<div class="db-main">' +
      '<div class="db-row">' +
        '<span class="db-name">' + esc(a.project || shortName(a.name)) + '</span>' +
        (timer ? '<span class="db-timer" data-key="timer">' + esc(timer) + '</span>' : '') +
      '</div>' +
      '<div class="db-row">' +
        '<span class="db-status">' + esc(STATUS_LABEL[a.status] || a.status) + '</span>' +
        '<span class="db-doing">' + esc(doing) + '</span>' +
      '</div>' +
    '</div>' +
  '</li>';
}

function ago(ts) {
  const m = Math.floor(Math.max(0, Date.now() / 1000 - ts) / 60);
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  return Math.floor(m / 60) + 'h ago';
}

// Hide cards that do not fit and say how many are left out, so the board
// never scrolls (nobody is there to scroll it).
function fitList() {
  const list = board.querySelector('.db-list');
  const more = board.querySelector('.db-more');
  if (!list || !more) return;
  const cards = list.querySelectorAll('.db-card');
  cards.forEach(function(c) { c.hidden = false; });
  // Measure with the "+ N more" line showing, so hiding it later only adds room.
  more.hidden = false;
  more.textContent = '+';
  const bottom = list.getBoundingClientRect().bottom;
  let hidden = 0;
  cards.forEach(function(c) {
    if (c.getBoundingClientRect().bottom > bottom + 1) { c.hidden = true; hidden++; }
  });
  more.hidden = !hidden;
  more.textContent = hidden ? '+ ' + hidden + ' more on the tree' : '';
}

// Quiet hours: a dark veil over everything, lifted while an agent needs you.
function applyDim(now) {
  if (!dimVeil) return;
  const needs = activeAgents().some(function(a) { return a.status === 'needs_you'; });
  dimVeil.hidden = !(inHourRange(now.getHours(), display.dim) && !needs);
}

// Move the whole page up to 3px every few minutes so a fixed layout does not
// burn into a cheap screen. Too small to notice from across a room.
function nudge() {
  const r = function() { return Math.round(Math.random() * 6 - 3); };
  el('stage').style.transform = 'translate(' + r() + 'px,' + r() + 'px)';
}

// Reload once a day at 4 AM while connected, so a page left open for weeks
// starts fresh and picks up any new code.
function dailyReload() {
  const d = new Date();
  if (d.getHours() === 4 && d.getMinutes() === 0 && streamState === 'connected') location.reload();
}

// Ask the browser to keep the screen on. Browsers only allow this on
// localhost or https, so a screen reading the server over plain http on the
// home network must have its own sleep turned off (see docs/TERRARIUM.md).
function keepAwake() {
  if (!navigator.wakeLock) return;
  let lock = null;
  function request() {
    if (document.visibilityState !== 'visible' || lock) return;
    navigator.wakeLock.request('screen')
      .then(function(l) { lock = l; l.addEventListener('release', function() { lock = null; }); })
      .catch(function(){});
  }
  document.addEventListener('visibilitychange', request);
  request();
}

// Hide the mouse pointer after three seconds without movement.
function hideIdleCursor() {
  let t = 0;
  const root = document.documentElement;
  function show() {
    root.classList.remove('cursor-hidden');
    clearTimeout(t);
    t = setTimeout(function() { root.classList.add('cursor-hidden'); }, 3000);
  }
  document.addEventListener('pointermove', show);
  show();
}
