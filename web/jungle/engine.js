// The bridge to the world renderer (web/jungle-engine.js or, for the fish
// tank, web/aquarium-engine.js; see worldEngine()): mounting it, feeding it
// agents, fitting the canvas to the window, the canvas cursor, and the
// real-time clock.
import { autoHour, clock, el } from './format.js';
import { S, closeHudPopups } from './state.js';
import { activeAgents, helpersOf, shortName, toEngineAgent, worldEngine } from './agents.js';
import { fadeLegendOver, renderLegend } from './legend.js';
import { HELPERS_DRAWN } from './helpers.js';
import { postOpen } from './api.js';
import { setShown } from './motion.js';
import { render, renderAgentSheet, renderBank, renderBankTip, renderBoardTip, renderHoverCard, renderQuestLog, renderSettingsPop, renderTheme } from './render.js';

export let world = null;

// setAgents triggers scenery recompute; only push every 2s to stop season flashing
export let syncTimeout = 0, syncPending = false, syncLast = 0;

export function syncAgents() {
  if (!world) return;
  const now = Date.now();
  if (now - syncLast > 2000) {
    syncLast = now;
    world.setAgents(activeAgents().map(toEngineAgent));
    return;
  }
  if (!syncPending) {
    syncPending = true;
    syncTimeout = setTimeout(function() {
      syncPending = false;
      syncLast = Date.now();
      if (world) world.setAgents(activeAgents().map(toEngineAgent));
    }, 2000 - (now - syncLast));
  }
}

export function mountEngine() {
  const canvas = document.getElementById('world');
  const Engine = worldEngine();
  if (!canvas || !Engine) return;
  if (world) { world.destroy(); world = null; }
  world = Engine.mount(canvas, {
    hour: S.auto ? autoHour() : S.hour,
    selectedId: function() { return S.selectedId; },
    onHover: function(agent, pos, place) {
      S.hover = agent;
      // The engine gives positions inside the canvas; panels are placed in the stage.
      S.hoverPos = pos && { x: pos.x + canvas.offsetLeft, y: pos.y + canvas.offsetTop };
      S.bankHover = place === 'bank';
      S.boardHover = place === 'board';
      // Only update the lightweight floating elements, not the whole page
      renderHoverCard();
      renderBankTip();
      renderBoardTip();
    },
    onClick: function(agent) {
      if (agent) {
        S.selectedId = agent.id;
        S.hover = null;
        renderHoverCard();
        postOpen(agent.id);
      } else {
        S.selectedId = null;
      }
      renderAgentSheet();
    },
    onBank: function() {
      closeHudPopups();
      S.bankOpen = !S.bankOpen;
      S.questsOpen = false;
      setShown(el('modal-back'), S.bankOpen || S.questsOpen);
      renderQuestLog(); renderBank();
    },
    onBoard: function() {
      closeHudPopups();
      S.questsOpen = !S.questsOpen;
      S.bankOpen = false;
      setShown(el('modal-back'), S.bankOpen || S.questsOpen);
      renderQuestLog(); renderBank();
    },
    onHour: function(hour, dark, animating) {
      var prevDark = S.dark;
      S.hour = hour;
      S.dark = dark;
      S.animating = animating;
      // Update clock text in-place — don't rebuild the whole HUD on every frame
      var ct = document.getElementById('hud-clock');
      if (ct) ct.textContent = clock(hour);
      // Only flip theme when the day/night threshold actually crosses
      if ((dark > 0.5) !== (prevDark > 0.5)) renderTheme();
      renderSettingsPop();
    },
  });
  syncAgents();
  layoutWorld();
  startLabels();
}

// Switch between the jungle and the fish tank: remount the renderer for the
// chosen world and redraw everything that shows its animals or layer names.
export function applyTheme(theme, save) {
  theme = theme === 'aquarium' ? 'aquarium' : 'jungle';
  if (save) { try { localStorage.setItem('webgentz.theme', theme); } catch (e) {} }
  const stage = el('stage');
  if (stage) stage.dataset.world = theme;
  if (S.theme === theme && world) return;
  S.theme = theme;
  syncLast = 0;  // hand the new world its agents straight away
  mountEngine();
  render();
  renderLegend();  // the key shows the new world's creatures
}

// ===== Persistent name labels over canvas =================================
// HTML chips positioned absolutely over the canvas, updated at ~10fps so they
// follow agents smoothly without blocking the 60fps canvas render loop.
let _labelsTimer = 0;
export function startLabels() {
  if (_labelsTimer) clearInterval(_labelsTimer);
  const container = document.getElementById('canvas-labels');
  const canvas = document.getElementById('world');
  if (!container || !canvas) return;

  const chips = new Map();

  _labelsTimer = setInterval(function() {
    if (!world) return;
    const positions = world.positions();
    const agents = activeAgents();
    const seen = new Set();
    const placed = [];   // chips already placed this tick, so later ones can step around them

    for (const a of agents.slice().sort((p, q) => (p.started || 0) - (q.started || 0))) {
      seen.add(a.id);
      let chip = chips.get(a.id);
      if (!chip) {
        chip = document.createElement('span');
        chip.className = 'canvas-name-chip';
        chip.setAttribute('data-opens-sheet', '');
        chip.title = 'Open this agent';
        chip.addEventListener('click', () => window.openAgent && window.openAgent(chip.dataset.id));
        container.appendChild(chip);
        chips.set(a.id, chip);
      }
      chip.dataset.id = a.id;
      chip.hidden = !S.showNames;

      // The agent's own name (without its id suffix): the project folder is
      // wrong for agents reported from somewhere else, like the API proxy.
      const text = (shortName(a.name) || a.project || '').slice(0, 18);
      // Helpers past the few drawn behind the agent show as "+N" here.
      const more = Math.max(0, helpersOf(a.id).length - HELPERS_DRAWN);
      const key = text + '|' + more;
      if (chip.dataset.text !== key) {
        chip.dataset.text = key;
        chip.textContent = text;
        if (more) {
          const b = document.createElement('b');
          b.className = 'chip-helpers';
          b.textContent = '+' + more;
          b.title = more + ' more helper' + (more === 1 ? '' : 's');
          chip.appendChild(b);
        }
      }
      chip.dataset.status = a.status || '';
      chip.classList.toggle('selected', S.selectedId === a.id);
      // a dot in the creature's colour ties the label to its animal
      const dot = (S.customs[a.id] && S.customs[a.id].color) || a.creature_color || '';
      if (chip.dataset.dot !== dot) { chip.dataset.dot = dot; chip.style.setProperty('--dot', dot || 'transparent'); }

      const pos = positions[a.id];
      // No tag until the animal is in view: one still walking in from the
      // edge would leave its tag hanging outside the world.
      const inView = pos && pos.x > 0.01 && pos.x < 0.99;
      chip.classList.toggle('offstage', !inView);
      if (inView && canvas.offsetWidth && !chip.hidden) {
        const x = canvas.offsetLeft + pos.x * canvas.offsetWidth;
        // Sit just above the creature's status marker. Engines that only
        // give the feet get room for the tallest sprite.
        const scale = canvas.offsetHeight / 432;  // both worlds are 576×432
        const bottom = pos.top != null ? canvas.offsetTop + pos.top * canvas.offsetHeight
          : canvas.offsetTop + pos.y * canvas.offsetHeight - Math.ceil(20 * scale) - 5;
        const w = chip.offsetWidth, h = chip.offsetHeight;
        const box = { l: x - w / 2, r: x + w / 2, t: bottom - h, b: bottom };
        // Agents standing close together: lift this chip above the ones in the way.
        for (let n = 0; n < 6; n++) {
          const hit = placed.find(o => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t);
          if (!hit) break;
          box.b = hit.t - 2; box.t = box.b - h;
        }
        // Keep the tag inside the world, never over the page around it.
        const minL = canvas.offsetLeft + 2, maxR = canvas.offsetLeft + canvas.offsetWidth - 2;
        const shift = box.l < minL ? minL - box.l : box.r > maxR ? maxR - box.r : 0;
        box.l += shift; box.r += shift;
        if (box.t < canvas.offsetTop + 2) { box.t = canvas.offsetTop + 2; box.b = box.t + h; }
        placed.push(box);
        chip.style.transform = 'translate(' + box.l + 'px, ' + box.t + 'px)';
      }
    }

    for (const [id, chip] of chips) {
      if (!seen.has(id)) { chip.remove(); chips.delete(id); }
    }
    const cr = canvas.getBoundingClientRect();
    fadeLegendOver(agents.map(a => positions[a.id]).filter(Boolean).map(p => ({
      x: cr.left + p.x * cr.width, y: cr.top + p.y * cr.height })));
  }, 100);
}

// ===== Fitting the world to the window ====================================
// The art is 576×432 (4:3). Scale it to fit the stage without distorting it,
// and when it is at least 2 device pixels per art pixel, round down to a
// whole number so every art pixel is the same size (crisp on retina too).
// The space left over shows #world-fill: a tiny, blurred copy of the scene.
// The stage gets --world-x/y/w/h so the layer labels can follow the art.
// The display page keeps a strip on the right or bottom for its board; the
// art fits in what is left (see setWorldInset). It also sets `fill`: a screen
// across a room should show the tree as big as it fits, so whole-number
// scaling is skipped when it would leave more than a tenth of the room empty.
const inset = { right: 0, bottom: 0, fill: false };

export function setWorldInset(right, bottom, fill) {
  fill = !!fill;
  if (inset.right === right && inset.bottom === bottom && inset.fill === fill) return;
  inset.right = right; inset.bottom = bottom; inset.fill = fill;
  layoutWorld();
}

export function layoutWorld() {
  const canvas = el('world'), stage = el('stage');
  const Engine = worldEngine();
  if (!canvas || !stage || !Engine) return;
  const W = Engine.W, H = Engine.H;
  const dpr = window.devicePixelRatio || 1;
  const sw = Math.max(1, stage.clientWidth - inset.right), sh = Math.max(1, stage.clientHeight - inset.bottom);
  let s = Math.min(sw * dpr / W, sh * dpr / H);   // device pixels per art pixel
  if (s >= 2 && !(inset.fill && Math.floor(s) / s < 0.9)) s = Math.floor(s);
  const w = W * s / dpr, h = H * s / dpr;
  // Snap the offset to whole device pixels so the grid does not straddle them.
  const x = Math.round((sw - w) / 2 * dpr) / dpr, y = Math.round((sh - h) / 2 * dpr) / dpr;
  Object.assign(canvas.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  stage.style.setProperty('--world-x', x + 'px');
  stage.style.setProperty('--world-y', y + 'px');
  stage.style.setProperty('--world-w', w + 'px');
  stage.style.setProperty('--world-h', h + 'px');
  stage.style.setProperty('--chip-font', Math.max(10, Math.round(h / 48)) + 'px');
  stage.classList.toggle('world-banded', w < stage.clientWidth - 1 || h < stage.clientHeight - 1);
}

(function watchSize() {
  const stage = el('stage');
  if (!stage) return;
  if (window.ResizeObserver) new ResizeObserver(layoutWorld).observe(stage);
  else window.addEventListener('resize', layoutWorld);
  // devicePixelRatio changes (browser zoom, moving to another screen) without
  // always resizing the stage, so listen for it too.
  (function watchDpr() {
    const mq = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
    mq.addEventListener('change', function once() { mq.removeEventListener('change', once); layoutWorld(); watchDpr(); });
  })();
})();

// Refresh the soft fill four times a second from the real canvas. It is 48×36
// pixels, so this costs next to nothing; it stops while the tab is hidden.
(function fillLoop() {
  const fill = el('world-fill'), canvas = el('world');
  if (!fill || !canvas) return;
  fill.width = 48; fill.height = 36;
  const fctx = fill.getContext('2d');
  fctx.imageSmoothingEnabled = true;
  fctx.imageSmoothingQuality = 'high';
  setInterval(function() {
    if (document.hidden || !el('stage').classList.contains('world-banded')) return;
    fctx.drawImage(canvas, 0, 0, fill.width, fill.height);
  }, 250);
})();

export function applyRealTime(animate) {
  if (!world) return;
  if (animate) world.animateTo(autoHour(), 2);
  else world.setHour(autoHour());
}

// ===== Cursor tracking + hover stale check ================================
let _cx = -1, _cy = -1;
(function() {
  const canvas = document.getElementById('world');
  if (!canvas) return;
  function clearCanvasHover() {
    if (!S.hover && !S.bankHover && !S.boardHover) return;
    S.hover = null; S.hoverPos = null; S.bankHover = false; S.boardHover = false;
    renderHoverCard(); renderBankTip(); renderBoardTip();
  }
  canvas.addEventListener('mousemove', function(e) {
    const r = canvas.getBoundingClientRect();
    _cx = (e.clientX - r.left) / r.width;
    _cy = (e.clientY - r.top) / r.height;
  });
  canvas.addEventListener('mouseleave', function() { _cx = -1; _cy = -1; clearCanvasHover(); });
  canvas.addEventListener('pointerleave', clearCanvasHover);
  document.addEventListener('pointermove', function(e) {
    if (!canvas.contains(e.target)) clearCanvasHover();
  }, true);
})();
(function checkStaleHover() {
  if (S.hover && world && _cx >= 0) {
    const pos = world.positions()[S.hover.id];
    if (!pos) { S.hover = null; S.hoverPos = null; renderHoverCard(); }
    else {
      // Distance from the cursor to the creature, measured to anywhere from its
      // feet up to its marker, so tall creatures keep their card when you
      // point at their head.
      const top = pos.top != null ? pos.top : pos.y;
      const dx = (pos.x - _cx) * 576;
      const dy = (_cy < top ? top - _cy : _cy > pos.y ? _cy - pos.y : 0) * 432;
      if (Math.hypot(dx, dy) > 22) { S.hover = null; S.hoverPos = null; renderHoverCard(); }
    }
  }
  requestAnimationFrame(checkStaleHover);
})();

// ===== Real-time clock ====================================================
// Advance time every minute when in auto mode
setInterval(function() { if (S.auto && world && !S.animating) world.animateTo(autoHour(), 2); }, 60000);
