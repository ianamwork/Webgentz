// The UI's single state object, and merging agent updates into it.

export const S = {
  agents: new Map(),
  messages: [],
  selectedId: null,
  layerNames: JSON.parse(localStorage.getItem('webgentz.layerNames') || 'null') || {},
  renamingLayer: null,
  hover: null,
  hoverPos: null,
  bankHover: false,
  boardHover: false,
  ledgerOpen: false,
  ledgerTab: 'chat',
  ledgerChannel: null,
  seenT: 0,
  questsOpen: false,
  boardNotes: [],
  boardError: '',
  bankOpen: false,
  settingsOpen: false,
  hour: 12,
  dark: 0,
  auto: true,
  darkOverride: null,
  animating: false,
  measure: 'cost',
  bankHistory: [],
  sectOpen: { helpers: true, recent: true },
  customs: {},
  customPanel: null,
  showNames: localStorage.getItem('webgentz.showNames') !== 'false',
  focusMode: false,
  soundOn: localStorage.getItem('webgentz.soundOn') === 'true',
  // 'jungle' or 'aquarium'. A ?theme= in the address wins for that page (main.js).
  briefOpen: false,
  // when you last looked at the page (seconds): the brief lists what finished since
  lastLook: Number(localStorage.getItem('webgentz.lastLook')) || 0,
  answerError: {},   // agent id -> why an Allow / Deny did not go through
  theme: localStorage.getItem('webgentz.theme') === 'aquarium' ? 'aquarium' : 'jungle',
};

export function upsert(a) {
  const existing = S.agents.get(a.id) || {};
  const prevStatus = existing.status;
  const merged = Object.assign({}, existing, a);
  S.agents.set(a.id, merged);
  if (a.status && a.status !== prevStatus) upsert._transitions.push({ id: a.id, from: prevStatus, to: a.status });
  const recent = a.recent || [];
  for (const r of recent) {
    const t = r.time || r.t || 0;
    if (!S.messages.find(function(m){ return m.agent_id === a.id && (m.time || m.t) === t; })) {
      S.messages.push({ agent_id: a.id, agent_name: a.name, time: t, text: r.text || '', kind: r.kind || '' });
    }
  }
  S.messages.sort(function(a,b){ return (a.time||a.t||0) - (b.time||b.t||0); });
  if (S.messages.length > 1000) S.messages = S.messages.slice(-500);
}

upsert._transitions = [];

export function closeHudPopups() { S.ledgerOpen = false; }
