// Webgentz fish tank renderer: the same world as web/jungle-engine.js, drawn
// as an aquarium. The three layers become depths of water: canopy = the
// sunlit surface, understory = the reef, roots = the sea floor. Each kind of
// agent is a sea creature, and everything swims.
// AquariumEngine.mount(canvas, {hour, onHover, onClick, onBank, onBoard, onHour})
//   -> {setAgents, setHour, animateTo, getHour, running, positions, destroy}
// It has the same shape as JungleEngine, so web/jungle/engine.js can mount
// either one (see worldEngine() in web/jungle/agents.js).
(() => {
  "use strict";
  const W = 576, H = 432, RS = 2;
  const SURF = 14, SAND = 392;                      // water line, top of the sand
  const BAND = { canopy: [44, 128], understory: [150, 262], roots: [300, SAND - 8] };
  const CHEST = { x: 196, y: SAND + 4 }, SIGN = { x: 382, y: SAND + 4 }, CAVE = { x: 62, y: SAND - 6 };
  // Where each kind of work sends a creature, as [x, y] inside its layer.
  const COLS = { library: 84, workshop: 150, barracks: 222, campfire: 354, forge: 430, market: 500, houses: 536, square: 300 };
  const DEPTH = { canopy: 92, understory: 204, roots: 350 };

  function rand(seed) { let h = (seed * 374761393) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function px(c, x, y, w, h, color) { c.fillStyle = color; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function blob(c, cx, cy, r, color, squash = 1) {
    c.fillStyle = color;
    for (let dy = -r; dy <= r; dy++) { const half = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy))); c.fillRect(Math.round(cx - half), Math.round(cy + dy * squash), half * 2, Math.max(1, Math.round(squash))); }
  }
  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amount)), g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amount)), b = Math.max(0, Math.min(255, (n & 255) + amount));
    return `rgb(${r},${g},${b})`;
  }
  function ball(c, cx, cy, r, color, squash = 1) {
    blob(c, cx, cy, r, shade(color, -50), squash); blob(c, cx - 0.5, cy - 0.6, Math.max(1, r - 1), color, squash);
    if (r >= 2) blob(c, cx - r * 0.35, cy - r * 0.45 * squash, Math.max(1, Math.round(r * 0.35)), shade(color, 50), squash);
  }
  function mixHex(a, b, t) {
    const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
    const ch = s => Math.round(((A >> s) & 255) + (((B >> s) & 255) - ((A >> s) & 255)) * t);
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  }

  // ---------------- creatures (drawn facing right, origin at the belly)
  function tail(c, x, y, len, color, step) {
    const k = step ? 1 : 0;
    for (let i = 0; i < len; i++) px(c, x - i, y - 1 - i + k, 1, 2 + i * 2 - k, i === len - 1 ? shade(color, -40) : color);
  }
  function eye(c, x, y) { px(c, x, y, 2, 2, "#f6f6f0"); px(c, x + 1, y, 1, 1, "#111"); }
  const CREATURES = {
    // Claude Code: a striped orange reef fish
    striped(c, color, step) {
      tail(c, -7, -8, 4, color, step);
      ball(c, 0, -8, 7, color, 0.62);
      for (const sx of [-3, 2]) { px(c, sx - 1, -12, 1, 8, "#1b1410"); px(c, sx, -12, 2, 8, "#fbf5ea"); px(c, sx + 2, -12, 1, 8, "#1b1410"); }
      px(c, -2, -14 + step, 4, 2, shade(color, -30));
      eye(c, 4, -10);
    },
    // Claude API / Claude.ai: an octopus
    octopus(c, color, step) {
      for (let i = 0; i < 4; i++) {
        const x0 = -5 + i * 3.4;
        for (let j = 0; j < 7; j++) px(c, x0 + Math.round(Math.sin(j * 0.9 + i + step * 1.6) * 1.2), -9 + j, 2, 1, j > 4 ? shade(color, -30) : color);
      }
      ball(c, 0, -14, 6, color, 0.95);
      eye(c, -3, -14); eye(c, 2, -14);
    },
    // Other AI providers: a pufferfish
    puffer(c, color, step) {
      tail(c, -6, -8, 3, color, step);
      ball(c, 0, -8, 6, color);
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; px(c, Math.cos(a) * 7.5, -8 + Math.sin(a) * 7.5, 1, 1, shade(color, -60)); }
      blob(c, 1, -5, 3, "#f3ead0", 0.6);
      eye(c, 3, -10);
    },
    // Backend: an eel
    eel(c, color, step) {
      for (let i = 0; i < 12; i++) { const x = -12 + i * 2, y = -5 + Math.sin(i * 0.7 + step * 1.5) * 2; blob(c, x, y, i > 9 ? 2 : 2, i % 3 ? color : shade(color, -25)); }
      ball(c, 11, -5, 3, color, 0.8);
      px(c, 12, -6, 1, 1, "#111");
    },
    // Frontend: a seahorse
    seahorse(c, color, step) {
      for (let j = 0; j < 9; j++) blob(c, Math.round(Math.sin(j * 0.45) * 2) - 1, -4 - j * 1.6, j < 3 ? 2 : 3, j % 2 ? color : shade(color, -20));
      for (let j = 0; j < 4; j++) px(c, 1 + j - (j > 2 ? 1 : 0), -1 - j * 0.5, 1, 1, shade(color, -30));
      ball(c, 0, -19, 3, color);
      px(c, 2, -19, 4, 2, shade(color, -20));
      px(c, -3, -13 + step, 2, 3, shade(color, 60));
      px(c, 0, -20, 1, 1, "#111");
    },
    // UX: a small neon fish
    neon(c, color, step) {
      tail(c, -4, -6, 3, "#e8e8ff", step);
      ball(c, 0, -6, 4, "#d8e4ff", 0.6);
      px(c, -3, -7, 7, 1, color); px(c, -2, -6, 5, 1, "#ff4060");
      eye(c, 2, -7);
    },
    // PM: a sea turtle
    turtle(c, color, step) {
      const f = step ? 1 : -1;
      px(c, -3, -6 + f, 4, 2, "#8bb071"); px(c, 3, -6 - f, 4, 2, "#8bb071");
      ball(c, -8, -8, 2, "#8bb071");
      ball(c, 9, -9, 3, "#9bc27f");
      px(c, 10, -10, 1, 1, "#111");
      ball(c, 0, -10, 7, color, 0.55);
      for (const [x, y] of [[-3, -11], [1, -12], [3, -9], [-1, -8]]) px(c, x, y, 2, 1, shade(color, -45));
    },
    // Marketing: an angelfish
    angel(c, color, step) {
      for (let j = 0; j < 8; j++) px(c, -2 + Math.round(j * 0.3), -21 + j, 2, 1, shade(color, -20));
      for (let j = 0; j < 6; j++) px(c, -3 + Math.round(j * 0.3), -2 - j, 2, 1, shade(color, -20));
      tail(c, -6, -10, 3, color, step);
      blob(c, 0, -10, 6, color, 1.1);
      for (const sx of [-2, 2]) px(c, sx, -16, 1, 12, "#1b1b22");
      eye(c, 3, -12);
    },
    // Sales: a parrotfish
    parrotfish(c, color, step) {
      tail(c, -9, -9, 4, "#ffd23f", step);
      ball(c, 0, -9, 8, color, 0.6);
      blob(c, -1, -7, 5, shade(color, 40), 0.5);
      px(c, 7, -10, 3, 3, "#f0e6c8");
      px(c, -3, -14 + step, 5, 2, "#3fb6e8");
      eye(c, 3, -11);
    },
    // Research: a jellyfish (slightly see-through)
    jelly(c, color, step) {
      c.globalAlpha = 0.85;
      for (let i = 0; i < 5; i++) { const x0 = -5 + i * 2.6; for (let j = 0; j < 9 + (i % 2) * 3; j++) px(c, x0 + Math.round(Math.sin(j * 0.6 + i + step) * 1), -9 + j, 1, 1, shade(color, 30)); }
      blob(c, 0, -13, 7, shade(color, -30), 0.6 + step * 0.1);
      blob(c, 0, -14, 6, color, 0.55 + step * 0.1);
      blob(c, -2, -16, 2, shade(color, 70), 0.6);
      c.globalAlpha = 1;
    },
  };
  // Same agent kinds as the jungle, mapped to creatures.
  const SPECIES = { ant: "striped", chameleon: "octopus", beetle: "puffer", snake: "eel", frog: "seahorse", hummingbird: "neon", monkey: "turtle", toucan: "angel", parrot: "parrotfish", owl: "jelly" };
  const KINDS = {
    "claude-code": { animal: "ant", color: "#d97757", label: "Claude Code" },
    "claude-api":  { animal: "chameleon", color: "#a855f7", label: "Claude API" },
    "claude-web":  { animal: "chameleon", color: "#f59e0b", label: "Claude.ai" },
    codex: { animal: "beetle", color: "#2fa39a", label: "Codex" },
    chatgpt: { animal: "beetle", color: "#10a37f", label: "ChatGPT" },
    openai: { animal: "beetle", color: "#10a37f", label: "OpenAI API" },
    grok: { animal: "beetle", color: "#6c67f1", label: "Grok" },
    gemini: { animal: "beetle", color: "#4285f4", label: "Gemini" },
    perplexity: { animal: "beetle", color: "#20b0b0", label: "Perplexity" },
    copilot: { animal: "beetle", color: "#0078d4", label: "Copilot" },
    infra: { animal: "ant", color: "#c9a27a", label: "Reef fish" },
    backend: { animal: "snake", color: "#7a9a4a", label: "Eel" },
    frontend: { animal: "frog", color: "#e0a93a", label: "Seahorse" },
    ux: { animal: "hummingbird", color: "#3fd0ff", label: "Neon fish" },
    pm: { animal: "monkey", color: "#7a6a3a", label: "Sea turtle" },
    marketing: { animal: "toucan", color: "#f2d98a", label: "Angelfish" },
    sales: { animal: "parrot", color: "#2fbf9a", label: "Parrotfish" },
    research: { animal: "owl", color: "#e87aaa", label: "Jellyfish" },
    engineering: { animal: "ant", color: "#d97757", label: "Engineering" },
    devops: { animal: "frog", color: "#e0a93a", label: "DevOps" },
    gtm: { animal: "parrot", color: "#2fbf9a", label: "GTM" },
    outreach: { animal: "parrot", color: "#2fbf9a", label: "Outreach" },
    python: { animal: "monkey", color: "#7a6a3a", label: "Python agent" },
    snake: { animal: "snake", color: "#7a9a4a", label: "Snake agent" },
  };
  const HGT = { striped: 13, octopus: 20, puffer: 15, eel: 8, seahorse: 22, neon: 9, turtle: 14, angel: 22, parrotfish: 15, jelly: 20 };
  const SPD = { striped: 60, octopus: 34, puffer: 40, eel: 42, seahorse: 26, neon: 95, turtle: 32, angel: 46, parrotfish: 52, jelly: 18 };
  // Brand families under water (the server picks a jungle species per brand,
  // see brands.json): Claude's bugs are small reef fish, Grok's birds are
  // showy fish and jellies, OpenAI's reptiles are octopuses and eels,
  // Gemini's frogs are seahorses, everyone else a sea turtle.
  const SEA = { ant: "striped", beetle: "puffer", ladybug: "puffer", butterfly: "neon", parrot: "parrotfish", toucan: "angel",
    owl: "jelly", hummingbird: "angel", chameleon: "octopus", snake: "eel", frog: "seahorse", monkey: "turtle" };
  const kindOf = type => KINDS[type] || KINDS.frontend;
  // d: an agent (or, from older callers, just its agent_type)
  const speciesOf = d => {
    if (typeof d !== "object" || !d) d = { agent_type: d };
    return (d.species && SEA[d.species]) || SPECIES[kindOf(d.agent_type).animal] || "striped";
  };
  const colorOf = d => d.color || d.creature_color || kindOf(d.agent_type).color;

  const OUTLINE = "#071a24", SW = 40, SH = 34, FX = 20, FY = 30, sprites = new Map();
  function sprite(species, color, step) {
    const key = `${species}|${step % 2}|${color}`;
    if (sprites.has(key)) return sprites.get(key);
    const make = () => { const c = document.createElement("canvas"); c.width = SW * RS; c.height = SH * RS; c.getContext("2d").setTransform(RS, 0, 0, RS, 0, 0); return c; };
    const raw = make(), r = raw.getContext("2d"); r.translate(FX, FY); CREATURES[species](r, color, step % 2);
    const sil = make(), sc = sil.getContext("2d"); sc.setTransform(1, 0, 0, 1, 0, 0); sc.drawImage(raw, 0, 0); sc.globalCompositeOperation = "source-in"; sc.fillStyle = OUTLINE; sc.fillRect(0, 0, SW * RS, SH * RS);
    const out = make(), o = out.getContext("2d"); o.setTransform(1, 0, 0, 1, 0, 0);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) o.drawImage(sil, dx * RS, dy * RS);
    o.drawImage(raw, 0, 0); sprites.set(key, out); return out;
  }
  const avatarCache = {};
  // avatar(agent) or avatar(agent_type, colour), the same as JungleEngine
  function avatar(who, colorOverride) {
    const d = typeof who === "object" && who ? who : { agent_type: who, color: colorOverride };
    const sp = speciesOf(d), color = colorOf(d), key = sp + "|" + color;
    if (avatarCache[key]) return avatarCache[key];
    const s = sprite(sp, color, 0), c = document.createElement("canvas"); c.width = 48; c.height = 48;
    const x = c.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(s, 8 * RS, 8 * RS, 24 * RS, 24 * RS, 0, 0, 48, 48);
    return (avatarCache[key] = c.toDataURL());
  }

  // ---------------- water colour through the day: [hour, [surface, mid, deep, floor]]
  const WATER = [
    [0, ["#123a5c", "#0c2a48", "#081d36", "#05122a"]],
    [5, ["#1c4a6a", "#123656", "#0b2540", "#07182e"]],
    [7, ["#4fa6c4", "#2c7aa0", "#185478", "#0d3352"]],
    [12, ["#6cd0e6", "#2f98c0", "#18668e", "#0d3f62"]],
    [17, ["#5ab8d2", "#2a82a8", "#175a80", "#0c3856"]],
    [19, ["#3c6e8e", "#22507a", "#143758", "#0a2240"]],
    [21, ["#163e60", "#0e2c4c", "#091f38", "#05132b"]],
    [24, ["#123a5c", "#0c2a48", "#081d36", "#05122a"]],
  ];
  function water(h) {
    let i = 0; while (i < WATER.length - 2 && WATER[i + 1][0] <= h) i++;
    const A = WATER[i], B = WATER[i + 1], t = (h - A[0]) / (B[0] - A[0]);
    return A[1].map((c, k) => mixHex(c, B[1][k], t));
  }
  function daylight(h) { return Math.max(0, Math.min(1, (Math.sin((h - 6) / 12 * Math.PI) + 0.15) / 1.0)); }

  // ---------------- static scenery
  function sandTop(x) { return SAND + Math.round(Math.sin(x * 0.045) * 3 + Math.sin(x * 0.13 + 1) * 1.5); }
  function drawSand(c) {
    for (let x = 0; x < W; x++) {
      const y = sandTop(x);
      px(c, x, y, 1, H - y, "#c9b07a"); px(c, x, y, 1, 2, "#e2cc94");
    }
    for (let i = 0; i < 260; i++) { const x = rand(i + 9) * W, y = SAND + 4 + rand(i + 99) * (H - SAND - 4); px(c, x, y, 1, 1, rand(i + 7) > 0.5 ? "#b0965f" : "#ddc790"); }
    for (let i = 0; i < 9; i++) { const x = 20 + rand(i + 300) * (W - 40); blob(c, x, sandTop(x) + 1, 2 + Math.round(rand(i + 310) * 2), "#8d8a82", 0.6); }
  }
  function rock(c, x, y, r, seed) {
    blob(c, x, y, r, "#3b4450", 0.7); blob(c, x - r * 0.2, y - r * 0.2, Math.round(r * 0.8), "#4e5866", 0.65);
    blob(c, x - r * 0.4, y - r * 0.4, Math.round(r * 0.35), "#66717f", 0.6);
    for (let i = 0; i < r; i++) px(c, x - r + rand(seed + i) * r * 2, y - rand(seed + i + 50) * r * 0.6, 1, 1, "#2d6a4f");
  }
  function coral(c, x, y, h, color, seed) {
    function branch(bx, by, len, ang, depth) {
      for (let i = 0; i < len; i++) { px(c, bx + Math.cos(ang) * i, by - Math.sin(ang) * i, 2, 2, depth ? color : shade(color, -30)); }
      const ex = bx + Math.cos(ang) * len, ey = by - Math.sin(ang) * len;
      if (depth < 3) { branch(ex, ey, len * 0.7, ang + 0.5, depth + 1); branch(ex, ey, len * 0.7, ang - 0.45, depth + 1); }
      else blob(c, ex, ey, 1, shade(color, 50));
    }
    branch(x, y, h * 0.4, Math.PI / 2 + (rand(seed) - 0.5) * 0.3, 0);
  }
  // Far away, in the blue: low hills and kelp shadows that give the water depth.
  function drawFar(c) {
    for (let x = 0; x < W; x++) {
      const y = 330 + Math.round(Math.sin(x * 0.02 + 2) * 16 + Math.sin(x * 0.07) * 5);
      px(c, x, y, 1, H - y, "#0a2a40");
    }
    for (let i = 0; i < 14; i++) {
      const x0 = 10 + rand(i + 600) * (W - 20), h = 60 + rand(i + 610) * 120;
      for (let j = 0; j < h; j += 2) px(c, x0 + Math.sin(j * 0.05 + i) * 4, 340 - j, 3, 2, "#0c3348");
    }
    for (let x = 0; x < W; x++) {
      const y = 360 + Math.round(Math.sin(x * 0.03) * 10 + Math.sin(x * 0.11 + 3) * 4);
      px(c, x, y, 1, H - y, "#0e3a4c");
    }
  }
  function brain(c, x, y, r, color) { blob(c, x, y, r, shade(color, -40), 0.6); blob(c, x, y - 1, r - 1, color, 0.55); for (let i = -r + 2; i < r - 1; i += 3) px(c, x + i, y - r * 0.3, 1, Math.max(1, r * 0.4), shade(color, -50)); }
  function drawReef(c) {
    // Two rock ledges at reef depth frame the middle layer.
    for (const [x0, x1, dir] of [[0, 150, 1], [W - 150, W, -1]]) {
      for (let x = x0; x < x1; x++) {
        const k = dir > 0 ? (x - x0) / (x1 - x0) : (x1 - x) / (x1 - x0);
        const top = 236 + Math.round(k * k * 26 + Math.sin(x * 0.3) * 1.5), bottom = 262 + Math.round((1 - k) * 8);
        px(c, x, top, 1, bottom - top, "#3b4450"); px(c, x, top, 1, 2, "#58626f");
      }
    }
    coral(c, 34, 238, 30, "#ff7a8a", 1); coral(c, 78, 240, 24, "#ffb347", 2); brain(c, 118, 249, 6, "#c58fe0");
    coral(c, W - 40, 238, 30, "#ff9fd0", 3); brain(c, W - 86, 241, 7, "#7fd18b"); coral(c, W - 120, 252, 18, "#ffd23f", 4);
    // Floor: rocks, coral and a cave for sleepers.
    rock(c, CAVE.x, SAND - 2, 26, 10);
    blob(c, CAVE.x + 4, SAND - 3, 9, "#141a22", 0.8);
    rock(c, 470, SAND, 14, 20); rock(c, 300, SAND + 2, 9, 30); rock(c, 540, SAND - 2, 18, 40);
    coral(c, 260, SAND, 26, "#ff7a8a", 5); coral(c, 452, SAND - 6, 22, "#ffb347", 6); brain(c, 330, SAND, 6, "#ff9fd0");
    coral(c, 130, SAND + 2, 20, "#c58fe0", 7); brain(c, 520, SAND - 10, 5, "#7fd18b");
  }
  function drawChest(c, hover) {
    const { x, y } = CHEST;
    px(c, x - 11, y - 14, 22, 12, "#6b4426"); px(c, x - 11, y - 14, 22, 2, "#8a5a32"); px(c, x - 12, y - 19, 24, 6, "#7a4e2c");
    px(c, x - 12, y - 19, 24, 1, "#a06a3a"); px(c, x - 1, y - 16, 3, 4, "#ffd23f"); px(c, x - 11, y - 8, 22, 1, "#4e3018");
    for (const dx of [-8, -3, 4, 8]) px(c, x + dx, y - 21 - (dx & 1), 2, 2, "#ffd23f");
    if (hover) { c.strokeStyle = "#fff"; c.lineWidth = 1; c.strokeRect(x - 15.5, y - 25.5, 31, 26); }
  }
  function drawSign(c, hover, need) {
    const { x, y } = SIGN;
    px(c, x - 1, y - 30, 3, 30, "#5a3a20");
    px(c, x - 16, y - 40, 32, 20, "#7a5232"); px(c, x - 15, y - 39, 30, 18, "#a27448");
    for (let i = 0; i < 3; i++) { px(c, x - 12 + i * 9, y - 36, 7, 10, "#efe6cf"); px(c, x - 11 + i * 9, y - 33, 5, 1, "#8c8270"); px(c, x - 11 + i * 9, y - 31, 4, 1, "#8c8270"); }
    px(c, x - 16, y - 22, 32, 2, "#2d6a4f");
    if (need) { px(c, x + 12, y - 48, 7, 9, OUTLINE); px(c, x + 13, y - 47, 5, 7, "#ffd23f"); px(c, x + 15, y - 46, 1, 3, OUTLINE); px(c, x + 15, y - 42, 1, 1, OUTLINE); }
    if (hover) { c.strokeStyle = "#fff"; c.lineWidth = 1; c.strokeRect(x - 18.5, y - 42.5, 37, 43); }
  }

  // ---------------- markers above heads (same meanings as the jungle)
  const ICONS = {
    research: [".xxx...", "x...x..", "x...x..", "x...x..", ".xxx...", "....xx.", ".....xx"],
    build: [".xxx...", "xxxxx..", ".xxx...", "..xx...", "...xx..", "....xx.", ".....xx"],
    cmd: ["x......", ".x.....", "..x....", ".x.....", "x......", ".......", "...xxxx"],
    board: ["xxxxxxx", "x.....x", "x.xxx.x", "x.....x", "x.xxx.x", "x.....x", "xxxxxxx"],
    check: ["......x", ".....xx", "x...xx.", "xx.xx..", ".xxx...", "..x....", "......."],
  };
  const ACT_ICON = { researching: "research", building: "build", "running commands": "cmd", "taking orders": "board", "checking off": "check" };
  function icon(c, name, x, y, color) { ICONS[name].forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === "x") px(c, x + i, y + j, 1, 1, color); }); }
  function marker(c, a, t, top) {
    const x = Math.round(a.x), st = a.data.status; top = Math.round(top);
    if (st === "needs_you") {
      const b = Math.round(Math.sin(t * 6) * 1.5);
      px(c, x - 4, top - 6 + b, 9, 11, OUTLINE); px(c, x - 3, top - 5 + b, 7, 9, "#ffd23f"); px(c, x, top - 4 + b, 1, 4, OUTLINE); px(c, x, top + 1 + b, 1, 1, OUTLINE);
    } else if (st === "stuck") {
      px(c, x - 4, top - 5, 9, 10, OUTLINE); px(c, x - 3, top - 4, 7, 8, "#f8a830"); px(c, x - 1, top - 3, 3, 1, OUTLINE); px(c, x + 1, top - 2, 1, 2, OUTLINE); px(c, x, top, 1, 1, OUTLINE); px(c, x, top + 2, 1, 1, OUTLINE);
    } else if (st === "working") {
      const ic = ACT_ICON[a.data.activity], b = Math.round(Math.sin(t * 3));
      px(c, x - 6, top - 7 + b, 13, 11, OUTLINE); px(c, x - 5, top - 6 + b, 11, 9, "#f2f2f3"); px(c, x - 1, top + 4 + b, 3, 1, OUTLINE); px(c, x, top + 5 + b, 1, 1, OUTLINE);
      if (ic) icon(c, ic, x - 3, top - 5 + b, ic === "check" ? "#2a8a44" : "#1d1f20");
      else { const n = Math.floor(t * 3) % 4; for (let i = 0; i < 3; i++) px(c, x - 4 + i * 3, top - 2 + b, 2, 2, i < n ? "#1d1f20" : "#b8bcc0"); }
    } else if (st === "idle" && a.data.answer) {
      px(c, x - 4, top - 4, 9, 9, OUTLINE); px(c, x - 3, top - 3, 7, 7, "#3fbf6a");
      px(c, x - 2, top, 1, 1, "#fff"); px(c, x - 1, top + 1, 1, 1, "#fff"); px(c, x, top, 1, 1, "#fff"); px(c, x + 1, top - 1, 1, 1, "#fff"); px(c, x + 2, top - 2, 1, 1, "#fff");
    } else if (st === "sleeping") {
      const f = (t * 0.6) % 1; c.globalAlpha = 1 - f; px(c, x + 3, top - f * 10, 2, 2, "#d8f4ff"); px(c, x + 6, top + 3 - f * 10, 1, 1, "#d8f4ff"); c.globalAlpha = 1;
    }
  }

  // Animals are drawn half again as big as the scenery's pixels, like the jungle,
  // so they read from across a room.
  const AS = 1.5, hgt = d => (HGT[speciesOf(d)] || 14) * AS;
  function mount(canvas, opts) {
    canvas.width = W * RS; canvas.height = H * RS;
    const ctx = canvas.getContext("2d"); ctx.imageSmoothingEnabled = false;
    const mk = () => { const c = document.createElement("canvas"); c.width = W * RS; c.height = H * RS; return c; };
    const back = mk(), fore = mk(), far = mk(), tmp = mk();
    { const f = fore.getContext("2d"); f.setTransform(RS, 0, 0, RS, 0, 0); drawSand(f); drawReef(f); }
    { const f = far.getContext("2d"); f.setTransform(RS, 0, 0, RS, 0, 0); drawFar(f); }
    const reduceMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    let agents = new Map(), hoverId = null, place = null, raf = 0, last = performance.now(), alive = true;
    let hour = opts.hour ?? 12, composedAt = -99, dark = 0, day = 1, anim = null, lastNotify = 0, needN = 0;
    const PARTS = [];
    const KELP = [24, 100, 168, 236, 342, 404, 488, 556].map((x, i) => ({ x, h: 70 + rand(i + 700) * 90, p: rand(i + 710) * 6.28, c: i % 2 ? "#2f7d3c" : "#3f9a48" }));
    const bubbles = Array.from({ length: 16 }, (_, i) => ({ x: 512 + rand(i + 800) * 8, y: SAND - rand(i + 810) * (SAND - SURF), v: 18 + rand(i + 820) * 16, p: rand(i + 830) * 6 }));
    // A far-off school of tiny fish, just for life. Not agents: dim, small, behind everything.
    const school = Array.from({ length: 9 }, (_, i) => ({ dx: (i % 3) * 7 + rand(i + 1000) * 3, dy: Math.floor(i / 3) * 5 + rand(i + 1010) * 2 }));
    // Drifting specks ("marine snow") that make the water feel deep in daylight.
    const snow = Array.from({ length: 46 }, (_, i) => ({ x: rand(i + 1100) * W, y: rand(i + 1110) * H, v: 2 + rand(i + 1120) * 4, p: rand(i + 1130) * 6.28 }));
    // A second, bigger school far back, swimming the other way.
    const school2 = Array.from({ length: 7 }, (_, i) => ({ dx: (i % 4) * 11 + rand(i + 1200) * 4, dy: Math.floor(i / 4) * 7 + rand(i + 1210) * 3 }));
    // Darker corners, as if you were looking into a lit tank in a room.
    const vignette = mk();
    { const v = vignette.getContext("2d"), g = v.createRadialGradient(vignette.width / 2, vignette.height * 0.45, vignette.height * 0.35, vignette.width / 2, vignette.height * 0.45, vignette.width * 0.72);
      g.addColorStop(0, "rgba(0,10,25,0)"); g.addColorStop(1, "rgba(0,10,25,0.42)"); v.fillStyle = g; v.fillRect(0, 0, vignette.width, vignette.height); }
    const plankton = Array.from({ length: 34 }, (_, i) => ({ x: rand(i + 900) * W, y: 40 + rand(i + 910) * 330, p: rand(i + 920) * 6.28 }));

    function compose(h) {
      const st = water(h); day = daylight(h); dark = 1 - day;
      const b = back.getContext("2d"); b.setTransform(RS, 0, 0, RS, 0, 0); b.clearRect(0, 0, W, H);
      const g = b.createLinearGradient(0, 0, 0, H); [0, 0.35, 0.7, 1].forEach((p, i) => g.addColorStop(p, st[i]));
      b.fillStyle = g; b.fillRect(0, 0, W, H);
      // Sun or moon seen as a soft blur above the water line.
      const sx = 120 + ((h % 24) / 24) * 340, glow = b.createRadialGradient(sx, 0, 0, sx, 0, 80);
      glow.addColorStop(0, day > 0.3 ? "rgba(255,250,220,0.45)" : "rgba(210,225,255,0.22)"); glow.addColorStop(1, "rgba(255,255,255,0)");
      b.fillStyle = glow; b.fillRect(sx - 80, 0, 160, 80);
      b.save(); b.setTransform(1, 0, 0, 1, 0, 0);
      // The far hills take on the colour of the deep water, like distance does.
      const t = tmp.getContext("2d"); t.globalCompositeOperation = "source-over"; t.clearRect(0, 0, tmp.width, tmp.height); t.drawImage(far, 0, 0);
      t.globalCompositeOperation = "source-atop"; t.globalAlpha = 0.6; t.fillStyle = st[2]; t.fillRect(0, 0, tmp.width, tmp.height); t.globalAlpha = 1; t.globalCompositeOperation = "source-over";
      b.globalAlpha = 0.85; b.drawImage(tmp, 0, 0);
      b.globalAlpha = 0.55 + day * 0.45; b.drawImage(fore, 0, 0); b.globalAlpha = 1;
      b.restore();
      // Darken the floor at night.
      if (dark > 0.05) { b.fillStyle = "rgba(2,8,20," + dark * 0.35 + ")"; b.fillRect(0, 0, W, H); }
    }

    const keyOf = d => { const l = d.status === "sleeping" ? "cave" : d.location; return l === "townhall" ? "sign" : d.layer + l; };
    // Agents trailing helpers need more room so the helpers do not mix.
    const kidRoom = crowd => 10 * Math.max(0, ...crowd.map(o => (o.data.helpers && o.data.helpers.shown.length) || 0));
    function target(a) {
      const d = a.data, key = keyOf(d);
      let base;
      if (d.status === "sleeping") base = [CAVE.x + 26, SAND - 10];
      else if (d.location === "townhall") base = [SIGN.x, SAND - 50];
      else base = [COLS[d.location] ?? COLS.square, DEPTH[d.layer] ?? DEPTH.understory];
      const crowd = [...agents.values()].filter(o => keyOf(o.data) === key).sort((p, q) => (p.data.started || 0) - (q.data.started || 0));
      const i = Math.max(0, crowd.indexOf(a));
      const gap = 42 + kidRoom(crowd), dx = i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.ceil(i / 2) * gap, dy = i === 0 ? 0 : (i % 3 - 1) * 8;
      return clampSpot(base[0] + dx, base[1] + dy, d.layer);
    }
    function clampSpot(x, y, layer) {
      const band = BAND[layer] || BAND.understory;
      return { x: Math.max(18, Math.min(W - 18, x)), y: Math.max(SURF + 24, Math.min(SAND - 6, y, band[1] + 40)) };
    }
    function swimTo(a, to) {
      const x = a.x, y = a.y, dist = Math.hypot(to.x - x, to.y - y);
      a.seg = { x0: x, y0: y, x1: to.x, y1: to.y, cx: (x + to.x) / 2 + (Math.random() - 0.5) * dist * 0.3, cy: (y + to.y) / 2 + (Math.random() - 0.5) * dist * 0.3, len: dist + 1, u: 0 };
    }
    function celebrate(a, now) {
      a.cele = now;
      for (let i = 0; i < 18; i++) PARTS.push({ x: a.x + (Math.random() - 0.5) * 12, y: a.y - 10, vx: (Math.random() - 0.5) * 20, vy: -20 - Math.random() * 40, life: 2, max: 2, r: 1 + (i % 3 === 0) });
    }
    function wander(a, now) {
      const st = a.data.status, r = (lo, hi) => lo + Math.random() * (hi - lo);
      a.wanderAt = now + (st === "working" ? 1200 + Math.random() * 1600 : 3000 + Math.random() * 4000);
      if (st === "needs_you" || st === "stuck" || st === "sleeping" || a.data.location === "townhall") return;
      const band = BAND[a.data.layer] || BAND.understory;
      if (st === "working") swimTo(a, clampSpot(a.base.x + r(-36, 36), a.base.y + r(-12, 12), a.data.layer));
      else if (Math.random() < 0.5) swimTo(a, clampSpot(r(30, W - 30), r(band[0], band[1]), a.data.layer));
      else swimTo(a, a.base);
    }
    function setAgents(list) {
      const seen = new Set(), now = performance.now();
      for (const d of list) {
        seen.add(d.id); let a = agents.get(d.id);
        if (!a) {
          const z = clampSpot(0, DEPTH[d.layer] ?? DEPTH.understory, d.layer), fromLeft = rand(d.id.length + (d.started | 0)) > 0.5;
          a = { data: d, x: fromLeft ? -20 : W + 20, y: z.y, seg: null, face: fromLeft ? 1 : -1, t: Math.random() * 5, wanderAt: now + 2000 + Math.random() * 3000, cele: 0, pop: 0, kids: new Map() };
          agents.set(d.id, a);
        } else {
          const p = a.data;
          if (d.status === "idle" && d.answer && !(p.status === "idle" && p.answer)) celebrate(a, now);
          if ((d.done || 0) > (p.done || 0)) a.pop = now;
        }
        a.data = d;
      }
      for (const id of [...agents.keys()]) if (!seen.has(id)) agents.delete(id);
      for (const a of agents.values()) {
        const t = target(a);
        if (!a.base || Math.abs(a.base.x - t.x) > 0.5 || Math.abs(a.base.y - t.y) > 0.5) { a.base = t; swimTo(a, t); }
      }
      needN = list.filter(d => d.status === "needs_you").length;
    }
    function drawKelp(t) {
      for (const k of KELP) {
        const n = Math.round(k.h / 3), y0 = sandTop(k.x);
        for (let i = 0; i < n; i++) {
          const f = i / n, x = k.x + Math.sin(t * 0.8 + k.p + f * 3) * f * f * 9, y = y0 - i * 3;
          px(ctx, x, y, 2, 3, k.c);
          if (i % 4 === 2) px(ctx, x + (i % 8 === 2 ? 2 : -3), y, 3, 2, shade(k.c === "#2f7d3c" ? "#2f7d3c" : "#3f9a48", 25));
        }
      }
    }
    function drawRays(t) {
      if (day < 0.15) return;
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const x = 60 + i * 115 + Math.sin(t * 0.2 + i) * 14, w = 22 + (i % 2) * 14;
        const g = ctx.createLinearGradient(0, SURF, 0, 330); g.addColorStop(0, "rgba(255,255,230," + 0.13 * day + ")"); g.addColorStop(1, "rgba(255,255,230,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, SURF); ctx.lineTo(x + w, SURF); ctx.lineTo(x + w + 70, 330); ctx.lineTo(x + 50, 330); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // Rippling light on the sand, where the sun comes through the waves.
    function drawCaustics(t) {
      if (day < 0.2) return;
      for (let r = 0; r < 5; r++) {
        for (let x = 0; x < W; x += 2) {
          const v = Math.sin(x * 0.085 + t * 1.2 + r * 1.7) + Math.sin(x * 0.047 - t * 0.8 + r * 2.9);
          if (v < 1.15) continue;
          ctx.fillStyle = "rgba(255,252,215," + Math.min(0.32, (v - 1.15) * 0.5) * day * (1 - r * 0.15) + ")";
          ctx.fillRect(x, sandTop(x) + 3 + r * 7 + ((x >> 3) % 2), 2, 1);
        }
      }
    }
    function drawSurface(t) {
      px(ctx, 0, 0, W, SURF, day > 0.3 ? "rgba(200,240,255,0.35)" : "rgba(120,150,190,0.25)");
      for (let x = 0; x < W; x += 2) { const y = SURF + Math.round(Math.sin(x * 0.08 + t * 1.6) * 1.2); px(ctx, x, y, 2, 1, "rgba(235,250,255," + (0.35 + day * 0.4) + ")"); }
    }
    // Helpers (subagents) swim behind their parent as small fry, catching up
    // when it moves. Only a few are drawn (the page sends at most three); the rest are a "+N" on the parent's name chip.
    const KID = 0.8;
    // Where helper i swims: a tight little school just behind the parent.
    function kidSpot(a, i) { return { x: a.x - a.face * (18 + i * 10), y: a.y + [3, -5, 6][i % 3] }; }
    function stepKids(a, dt) {
      const want = (a.data.helpers && a.data.helpers.shown) || [], keep = new Set();
      want.forEach((h, i) => {
        keep.add(h.id);
        const to = kidSpot(a, i);
        let k = a.kids.get(h.id);
        if (!k) { k = { x: a.x, y: a.y, face: a.face, t: Math.random() * 5 }; a.kids.set(h.id, k); }
        const nx = k.x + (to.x - k.x) * Math.min(1, dt * 6), ny = k.y + (to.y - k.y) * Math.min(1, dt * 6);
        if (Math.abs(nx - k.x) > 0.05) k.face = nx > k.x ? 1 : -1;
        k.moving = Math.hypot(nx - k.x, ny - k.y) > 0.05;
        k.x = nx; k.y = ny; k.t += dt; k.status = h.status;
      });
      for (const id of [...a.kids.keys()]) if (!keep.has(id)) a.kids.delete(id);
    }
    function drawKids(a, t) {
      if (!a.kids.size) return;
      const d = a.data, sp = speciesOf(d), Hh = (HGT[sp] || 14) * KID;
      for (const k of a.kids.values()) {
        const busy = k.status === "working" || k.moving;
        const oy = Math.sin(k.t * (busy ? 4 : 1.5)) * (busy ? 1.2 : 0.6), step = Math.floor(k.t * (busy ? 6 : 2)) % 2;
        ctx.save(); ctx.translate(Math.round(k.x), Math.round(k.y + oy));
        if (k.face < 0 && sp !== "jelly" && sp !== "octopus") ctx.scale(-1, 1);
        if (k.status === "stuck" || k.status === "idle") ctx.globalAlpha = 0.7;
        ctx.drawImage(sprite(sp, colorOf(d), step), -FX * KID, -FY * KID, SW * KID, SH * KID);
        ctx.restore();
        const top = Math.round(k.y + oy - Hh - 5), x = Math.round(k.x);
        // Waiting for a person is the one helper state worth a full-size sign.
        if (k.status === "needs_you") { const b = Math.round(Math.sin(t * 6) * 1.5); px(ctx, x - 4, top - 8 + b, 9, 11, "#10170f"); px(ctx, x - 3, top - 7 + b, 7, 9, "#ffd23f"); px(ctx, x, top - 6 + b, 1, 4, "#10170f"); px(ctx, x, top - 1 + b, 1, 1, "#10170f"); }
        else if (k.status === "stuck") { px(ctx, x - 1, top + 1, 3, 3, "#10170f"); px(ctx, x, top + 2, 1, 1, "#f8a830"); }
      }
    }
    function drawAgent(a, now, t) {
      const d = a.data, st = d.status, sp = speciesOf(d), Hh = hgt(d);
      let ox = 0, oy = Math.sin(a.t * 1.3) * 1.2, step = Math.floor(a.t * (a.seg ? 6 : st === "working" ? 4 : 2)) % 2;
      if (st === "sleeping") { oy = 0; step = 0; }
      if (sp === "jelly" && st !== "sleeping") oy = Math.sin(a.t * 1.6) * 3;
      if (a.cele) { const p = (now - a.cele) / 2400; if (p >= 1) a.cele = 0; else { oy -= Math.abs(Math.sin(p * Math.PI * 3)) * 10; step = Math.floor(t * 12) % 2; } }
      const glow = st === "idle" && d.answer ? 0.3 + 0.12 * Math.sin(t * 3) : a.cele ? 0.8 : 0;
      if (glow > 0) {
        const gx = a.x, gy = a.y + oy - Hh / 2, R = 28, g = ctx.createRadialGradient(gx, gy, 0, gx, gy, R);
        g.addColorStop(0, "rgba(160,255,230," + 0.6 * glow + ")"); g.addColorStop(1, "rgba(160,255,230,0)"); ctx.fillStyle = g; ctx.fillRect(gx - R, gy - R, R * 2, R * 2);
      }
      drawKids(a, t);
      const s = sprite(sp, colorOf(d), step);
      ctx.save(); ctx.translate(Math.round(a.x + ox), Math.round(a.y + oy));
      if (a.face < 0 && sp !== "jelly" && sp !== "octopus") ctx.scale(-1, 1);
      if (st === "sleeping") ctx.globalAlpha = 0.75;
      ctx.drawImage(s, -FX * AS, -FY * AS, SW * AS, SH * AS); ctx.restore();
      if (d.id === hoverId || d.id === opts.selectedId?.()) {
        // Corner brackets, like the jungle's selection.
        const L = Math.round(a.x - 20) + 0.5, T = Math.round(a.y + oy - Hh - 4) + 0.5, R = L + 40, B = Math.round(a.y + oy + 6) + 0.5, k = 5;
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(L, T + k); ctx.lineTo(L, T); ctx.lineTo(L + k, T); ctx.moveTo(R - k, T); ctx.lineTo(R, T); ctx.lineTo(R, T + k);
        ctx.moveTo(L, B - k); ctx.lineTo(L, B); ctx.lineTo(L + k, B); ctx.moveTo(R - k, B); ctx.lineTo(R, B); ctx.lineTo(R, B - k); ctx.stroke();
      }
      if (!a.seg && !a.cele) marker(ctx, a, t, a.y + oy - Hh - 9);
      if (a.pop) {
        const p = (now - a.pop) / 1300;
        if (p >= 1) a.pop = 0; else { ctx.globalAlpha = 1 - p; icon(ctx, "check", Math.round(a.x + 9), Math.round(a.y - Hh - 4 - p * 14), "#3fdf6a"); ctx.globalAlpha = 1; }
      }
    }
    function frame(now) {
      if (!alive) return;
      if (document.hidden) { raf = 0; return; }
      const dt = Math.min(0.05, (now - last) / 1000); last = now; const t = reduceMotion.matches ? 0 : now / 1000;
      if (anim) {
        const p = Math.min(1, (now - anim.start) / (anim.dur * 1000)), k = anim.linear ? p : p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        hour = (((anim.from + (anim.to - anim.from) * k) % 24) + 24) % 24; if (p >= 1) anim = null;
      }
      if (Math.abs(hour - composedAt) > 0.004) {
        compose(hour); composedAt = hour;
        if (opts.onHour && (now - lastNotify > 80 || !anim)) { lastNotify = now; opts.onHour(hour, dark, !!anim); }
      }
      for (const a of agents.values()) {
        a.t += dt;
        if (a.data.id === hoverId) continue;
        if (a.seg) {
          const s = a.seg, sp = speciesOf(a.data);
          s.u = Math.min(1, s.u + (SPD[sp] || 50) * dt / s.len);
          const u = s.u < 0.5 ? 2 * s.u * s.u : 1 - Math.pow(-2 * s.u + 2, 2) / 2, v = 1 - u;
          const nx = v * v * s.x0 + 2 * v * u * s.cx + u * u * s.x1, ny = v * v * s.y0 + 2 * v * u * s.cy + u * u * s.y1;
          if (Math.abs(nx - a.x) > 0.05) a.face = nx > a.x ? 1 : -1;
          a.x = nx; a.y = ny;
          if (s.u >= 1) a.seg = null;
        } else if (now > a.wanderAt) wander(a, now);
      }
      for (const a of agents.values()) stepKids(a, dt);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(back, 0, 0); ctx.setTransform(RS, 0, 0, RS, 0, 0);
      drawRays(t);
      { const sx = ((t * 14) % (W + 120)) - 60, sy = 170 + Math.sin(t * 0.3) * 30;
        ctx.fillStyle = day > 0.3 ? "rgba(20,60,90,0.45)" : "rgba(140,200,230,0.18)";
        for (const f of school) ctx.fillRect(Math.round(sx + f.dx + Math.sin(t * 2 + f.dy) * 1.5), Math.round(sy + f.dy), 3, 1); }
      { const sx = W + 60 - ((t * 7) % (W + 160)), sy = 110 + Math.sin(t * 0.21 + 2) * 18;
        ctx.fillStyle = day > 0.3 ? "rgba(20,60,95,0.28)" : "rgba(140,200,230,0.1)";
        for (const f of school2) { const x = Math.round(sx + f.dx + Math.sin(t * 1.7 + f.dy) * 1.2), y = Math.round(sy + f.dy); ctx.fillRect(x, y, 4, 2); ctx.fillRect(x + 4, y - 1, 1, 4); } }
      for (const f of snow) {
        f.y += f.v * dt; if (f.y > SAND) { f.y = SURF + 4; f.x = Math.random() * W; }
        ctx.fillStyle = "rgba(230,245,255," + (0.12 + day * 0.2) + ")"; ctx.fillRect(Math.round(f.x + Math.sin(t * 0.5 + f.p) * 3), Math.round(f.y), 1, 1);
      }
      drawCaustics(t);
      drawKelp(t);
      drawChest(ctx, place === "bank"); drawSign(ctx, place === "board", needN);
      // Bubbles from the air stone, and the bubbles of celebrations.
      for (const b of bubbles) {
        b.y -= b.v * dt; if (b.y < SURF + 2) { b.y = SAND - 4; b.x = 512 + Math.random() * 8; }
        const x = b.x + Math.sin(t * 2 + b.p) * 2; ctx.fillStyle = "rgba(220,245,255,0.55)"; ctx.fillRect(Math.round(x), Math.round(b.y), 2, 2); ctx.fillStyle = "rgba(255,255,255,0.8)"; ctx.fillRect(Math.round(x), Math.round(b.y), 1, 1);
      }
      for (const a of [...agents.values()].sort((p, q) => p.y - q.y)) drawAgent(a, now, t);
      for (let i = PARTS.length - 1; i >= 0; i--) {
        const p = PARTS[i]; p.life -= dt; if (p.life <= 0 || p.y < SURF) { PARTS.splice(i, 1); continue; }
        p.vy -= 10 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.globalAlpha = Math.min(1, p.life / p.max * 1.5); ctx.strokeStyle = "rgba(230,250,255,0.9)"; ctx.lineWidth = 1; ctx.strokeRect(Math.round(p.x) + 0.5, Math.round(p.y) + 0.5, p.r + 1, p.r + 1);
      }
      ctx.globalAlpha = 1;
      if (dark > 0.35) for (const f of plankton) {
        const x = f.x + Math.sin(t * 0.4 + f.p) * 12, y = f.y + Math.cos(t * 0.5 + f.p) * 8, al = (0.35 + 0.65 * Math.max(0, Math.sin(t * 1.5 + f.p))) * Math.min(1, (dark - 0.35) / 0.4);
        ctx.fillStyle = "rgba(120,255,230," + al * 0.3 + ")"; ctx.fillRect(x - 1, y - 1, 3, 3); ctx.fillStyle = "rgba(200,255,245," + al + ")"; ctx.fillRect(x, y, 1, 1);
      }
      drawSurface(t);
      // Glass: a faint highlight down both sides of the tank.
      ctx.fillStyle = "rgba(255,255,255,0.06)"; ctx.fillRect(3, 0, 3, H); ctx.fillRect(W - 8, 0, 2, H);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(vignette, 0, 0); ctx.setTransform(RS, 0, 0, RS, 0, 0);
      raf = requestAnimationFrame(frame);
    }
    function toWorld(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H, r }; }
    function hit(p) {
      let best = null, bd = 22;
      for (const a of agents.values()) { const d = Math.hypot(a.x - p.x, a.y - hgt(a.data) / 2 - p.y); if (d < bd) { bd = d; best = a; } }
      return best;
    }
    const inBank = p => Math.abs(p.x - CHEST.x) < 16 && p.y > CHEST.y - 26 && p.y < CHEST.y + 2;
    const inBoard = p => Math.abs(p.x - SIGN.x) < 19 && p.y > SIGN.y - 44 && p.y < SIGN.y + 2;
    function onMove(e) {
      const p = toWorld(e), a = hit(p); place = a ? null : inBank(p) ? "bank" : inBoard(p) ? "board" : null;
      canvas.style.cursor = a || place ? "pointer" : "default";
      hoverId = a ? a.data.id : null;
      const Hh = a ? hgt(a.data) : 0;
      opts.onHover && opts.onHover(a ? a.data : null, a ? { x: a.x / W * p.r.width, y: (a.y - Hh - 4) / H * p.r.height } : null, place);
    }
    function onLeave() { hoverId = null; place = null; opts.onHover && opts.onHover(null, null, null); }
    function onClick(e) {
      const p = toWorld(e), a = hit(p);
      if (a) opts.onClick && opts.onClick(a.data); else if (inBank(p)) opts.onBank && opts.onBank(); else if (inBoard(p)) opts.onBoard && opts.onBoard(); else opts.onClick && opts.onClick(null);
    }
    canvas.addEventListener("mousemove", onMove); canvas.addEventListener("mouseleave", onLeave); canvas.addEventListener("click", onClick);
    function onVisibility() {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
      else if (alive && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    }
    document.addEventListener("visibilitychange", onVisibility);
    raf = requestAnimationFrame(frame);
    return {
      setAgents,
      setHour(h) { anim = null; hour = ((h % 24) + 24) % 24; },
      animateTo(to, secs, from, linear) { const f = from ?? hour; let tt = to; while (tt < f) tt += 24; anim = { from: f, to: tt, start: performance.now(), dur: secs, linear: !!linear }; },
      getHour() { return hour; },
      running() { return !!raf; },
      positions() { const o = {}; for (const a of agents.values()) o[a.data.id] = { x: a.x / W, y: a.y / H, top: (a.y - hgt(a.data) - 16) / H }; return o; },
      destroy() { alive = false; cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", onVisibility); canvas.removeEventListener("mousemove", onMove); canvas.removeEventListener("mouseleave", onLeave); canvas.removeEventListener("click", onClick); },
    };
  }
  window.AquariumEngine = { mount, avatar, KINDS, W, H };
})();
