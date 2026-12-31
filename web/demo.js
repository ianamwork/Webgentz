// Demo mode: invents a few busy agents so you can see the jungle without
// running Claude Code. Open the page with ?demo at the end of the address.
// The fake agents look exactly like what server.py sends.

window.WebgentzDemo = (() => {
  const TOOLS = [
    { tool: "Read", location: "library", activity: "researching", things: ["server.py", "README.md", "pricing.csv", "notes.md"] },
    { tool: "Grep", location: "library", activity: "researching", things: ["TODO", "def main", "token"] },
    { tool: "WebSearch", location: "library", activity: "researching", things: ["competitor pricing 2026", "agent observability tools"] },
    { tool: "Edit", location: "workshop", activity: "building", things: ["world.js", "style.css", "landing.html"] },
    { tool: "Write", location: "workshop", activity: "building", things: ["report.md", "email_draft.txt"] },
    { tool: "Bash", location: "forge", activity: "running commands", things: ["npm test", "python3 analysis.py", "git status"] },
    { tool: "Task", location: "barracks", activity: "briefing a helper", things: ["Summarize the sales calls"] },
    { tool: "mcp__gmail__search", location: "market", activity: "using an outside tool", things: ["inbox: leads"] },
    { tool: "TodoWrite", location: "townhall", activity: "planning", things: ["plan the week"] },
  ];

  // How the server dresses each brand (see brands.json): Claude agents are
  // bugs, Grok birds, OpenAI reptiles, Gemini frogs. The demo has no server,
  // so the looks are written out here.
  const BRAND = {
    claude: { brand_label: "Claude", family: "bugs", family_label: "Bugs", model: "claude-opus-5-5" },
    grok:   { brand_label: "Grok", family: "birds", family_label: "Birds", model: "grok-4" },
    openai: { brand_label: "OpenAI", family: "reptiles", family_label: "Reptiles", model: "gpt-5.2" },
    gemini: { brand_label: "Gemini", family: "frogs", family_label: "Frogs", model: "gemini-3-pro" },
  };

  // A crew on every layer of the tree, from four different AI brands.
  const CREW = [
    { project: "infra-terraform", type: "claude-code", brand: "claude", species: "ant", color: "#d97757", layer: "roots", job: "Set up the database backups",
      open: { app: "Terminal" }, answer: "Nightly backups now run at 2am and keep 14 days. I tested a restore into a scratch database and it worked." },
    { project: "api-server", type: "codex", brand: "openai", species: "chameleon", color: "#10a37f", layer: "roots", job: "Speed up the slow /events endpoint",
      open: { app: "iTerm2" }, answer: "Added an index on (session_id, received). The endpoint went from 840ms to 95ms." },
    { project: "webgentz-app", type: "claude-code", brand: "claude", species: "ant", color: "#5aa3d9", layer: "understory", job: "Build the jungle view",
      open: { app: "Cursor" }, answer: "The jungle view is done. Agents climb the trunk between layers and the leaves wilt when someone is stuck." },
    { project: "onboarding-flow", type: "openai", brand: "openai", species: "snake", color: "#6fbf3a", layer: "understory", job: "Fix the signup form bugs",
      open: { url: "https://example.com/runs/onboarding" }, answer: "Fixed 3 bugs: the email check, the double submit, and the error message that never cleared." },
    { project: "pricing-page", type: "claude-chat", brand: "claude", species: "butterfly", color: "#a77ad9", layer: "understory", job: "Rewrite the pricing page copy",
      open: { url: "https://claude.ai/" }, answer: "Three versions of the pricing copy are in the chat. The shortest one tested best with the team." },
    { project: "sales-outreach", type: "grok", brand: "grok", species: "parrot", color: "#e8382a", layer: "canopy", job: "Draft follow-ups for 20 leads",
      open: { url: "https://example.com/drafts" }, answer: "20 drafts are ready in Gmail. 4 leads asked for pricing, so those drafts include the one-pager." },
    { project: "trend-watch", type: "grok", brand: "grok", species: "owl", color: "#ffb020", layer: "canopy", job: "Watch what people say about the launch",
      open: { url: "https://grok.com/" }, answer: "Mentions are up 3x since Tuesday. Most are positive; two threads ask about self-hosting." },
    { project: "market-research", type: "gemini", brand: "gemini", species: "frog", color: "#4285f4", layer: "canopy", job: "Compare agent observability tools",
      open: { app: "Claude" }, answer: "Compared 6 tools. None show agents across providers in one place, and only two track cost per agent." },
    { project: "launch-posts", type: "python", brand: "gemini", species: "frog", color: "#e8302a", layer: "canopy", job: "Write the launch thread",
      open: { url: "https://example.com/launch" }, answer: "The launch thread has 7 posts and is saved as a draft." },
  ];

  const pick = list => list[Math.floor(Math.random() * list.length)];
  const rid = () => Math.random().toString(16).slice(2, 10);

  function makeAgent(member) {
    const now = Date.now() / 1000;
    const id = rid() + rid();
    return {
      id,
      name: `${member.project}-${id.slice(0, 4)}`,
      project: member.project,
      agent_type: member.type,
      layer: member.layer,
      cwd: `~/code/${member.project}`,
      model: BRAND[member.brand].model,
      brand: member.brand,
      ...BRAND[member.brand],
      species: member.species,
      creature_color: member.color,
      status: "idle",
      location: "square",
      activity: "just arrived",
      detail: "",
      started: now - Math.random() * 1800,
      last_seen: now,
      tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
      cost_usd: 0,
      cost_known: member.brand === "claude",
      tool_counts: {},
      prompts: 0,
      recent: [],
      job: member.job,
      open: member.open,
      answer: "",
      demoAnswer: member.answer,
    };
  }

  function step(agent) {
    const now = Date.now() / 1000;
    // finished agents stay finished for a while, so you can click them
    if (agent.status === "idle" && agent.prompts && Math.random() < 0.65) {
      return { ...agent, tokens: { ...agent.tokens }, tool_counts: { ...agent.tool_counts }, recent: [...agent.recent] };
    }
    // Waiting on you stays waiting until you answer (or a while passes).
    if (agent.status === "needs_you" && Math.random() < 0.85) {
      return { ...agent, tokens: { ...agent.tokens }, tool_counts: { ...agent.tool_counts }, recent: [...agent.recent] };
    }
    agent.ask = null;
    const roll = Math.random();
    let text;
    if (agent.prompts === 0 || roll < 0.08) {
      agent.prompts++;
      Object.assign(agent, { status: "working", location: "townhall", activity: "taking orders", detail: agent.job, answer: "", last_prompt: agent.job });
      text = `New orders: ${agent.job}`;
    } else if (roll < 0.14) {
      // Claude Code agents ask a question you can answer from the page
      // (install_hooks.py --answer-from-jungle); others just need you.
      const cmd = pick(["rm -rf build && npm run build", "git push origin main", "curl -X POST https://api.stripe.com/v1/refunds"]);
      Object.assign(agent, { status: "needs_you", location: "townhall", activity: "waiting for you",
        detail: agent.agent_type === "claude-code" ? `Wants to use Bash: ${cmd}` : "Needs your go-ahead to send the drafts",
        ask: agent.agent_type === "claude-code" ? { id: rid(), text: `Wants to use Bash: ${cmd}`, tool: "Bash", can_always: true, until: now + 60 } : null });
      text = agent.detail;
    } else if (roll < 0.17) {
      Object.assign(agent, { status: "stuck", activity: "a long tool run, may be stuck", detail: "Bash: npm run build" });
      text = "Quiet for 5 minutes during a long command";
    } else if (roll < 0.3) {
      Object.assign(agent, { status: "idle", location: "campfire", activity: "resting", detail: "Finished the job", answer: agent.demoAnswer, finished_at: now });
      text = "Finished and resting at the campfire";
    } else {
      const t = pick(TOOLS);
      const detail = `${t.tool}: ${pick(t.things)}`;
      agent.tool_counts[t.tool] = (agent.tool_counts[t.tool] || 0) + 1;
      Object.assign(agent, { status: "working", location: t.location, activity: t.activity, detail });
      text = detail;
    }
    const k = Math.floor(Math.random() * 4000) + 500;
    agent.tokens.input += Math.floor(k * 0.05);
    agent.tokens.output += Math.floor(k * 0.3);
    agent.tokens.cache_read += k * 6;
    agent.tokens.cache_write += Math.floor(k * 0.8);
    if (agent.cost_known) agent.cost_usd += (k * 0.05 * 4 + k * 0.3 * 20 + k * 6 * 0.4 + k * 0.8 * 5) / 1e6;
    agent.last_seen = now;
    agent.recent.push({ time: now, kind: "demo", text });
    agent.recent = agent.recent.slice(-40);
    return { ...agent, tokens: { ...agent.tokens }, tool_counts: { ...agent.tool_counts }, recent: [...agent.recent] };
  }

  let crew = [], sendTo = null;

  // Allow / Deny in demo mode: there is no Claude Code waiting, so the fake
  // agent just gets back to work.
  function answer(id, allow) {
    const agent = crew.find(a => a.id === id);
    if (!agent || !sendTo) return false;
    const now = Date.now() / 1000;
    const text = (allow ? "Allowed: " : "Denied: ") + (agent.ask ? agent.ask.text : agent.detail);
    Object.assign(agent, { ask: null, status: "working", activity: allow ? "back to work" : "told no", last_seen: now,
      detail: allow ? agent.detail.replace(/^Wants to use /, "") : "You said no" });
    agent.recent.push({ time: now, kind: "you", text });
    sendTo({ type: "agent", agent: { ...agent, recent: [...agent.recent] } });
    return true;
  }

  function start(send) {
    sendTo = send;
    crew = CREW.map(makeAgent);
    send({ type: "state", agents: [] });
    crew.forEach((agent, i) => {
      setTimeout(() => {
        send({ type: "agent", agent: step(agent) });
        const loop = () => {
          send({ type: "agent", agent: step(agent) });
          setTimeout(loop, 2500 + Math.random() * 4500);
        };
        setTimeout(loop, 2000 + Math.random() * 3000);
      }, 400 + i * 900);
    });
  }

  return { start, answer, get running() { return !!sendTo; } };
})();
