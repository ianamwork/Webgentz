# Webgentz event format (v1)

Every agent reports to the jungle the same way: it sends small JSON messages
("events") to the server with `POST http://127.0.0.1:8765/event`. Adapters for
new kinds of agents only need to produce these events. The server checks each
one and answers `400` with a plain-English error if something is wrong.

## A minimal example

```json
{"v": 1, "session_id": "sales-bot-2026-10-02", "event": "start",
 "agent_type": "gtm", "name": "sales-bot", "layer": "canopy"}
```

```json
{"v": 1, "session_id": "sales-bot-2026-10-02", "event": "tool_start",
 "tool": "send_email", "detail": "follow-up to 20 leads"}
```

```json
{"v": 1, "session_id": "sales-bot-2026-10-02", "event": "tool_end",
 "model": "claude-sonnet-5-5", "usage": {"input": 1840, "output": 312}}
```

## Events

`event` says what just happened. One agent run goes roughly
`start → prompt → (tool_start → tool_end)… → done`, possibly with `needs_you`
in the middle, and `end` when it shuts down.

| `event`       | Meaning                                   | Where the agent goes        |
|---------------|-------------------------------------------|-----------------------------|
| `start`       | the agent started (or was resumed)        | arrives on its layer        |
| `prompt`      | it was given a new task                   | the trunk ("taking orders") |
| `tool_start`  | it began using a tool                     | the spot for that tool      |
| `tool_end`    | the tool finished                         | stays put                   |
| `needs_you`   | it is waiting for a person                | the trunk, with a `!`       |
| `done`        | it finished the task and is idle          | the resting spot            |
| `helper_done` | a helper agent it started finished        | stays put                   |
| `end`         | the agent shut down                       | walks off                   |

Claude Code's own hook names are accepted too and mean the same thing:
`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`,
`Notification`, `Stop`, `SubagentStart`, `SubagentStop`, `SessionEnd`, and
`PermissionRequest` (a `needs_you` whose message is the tool and its command).

### Helpers (subagents)

An agent can start helper agents. A helper sends its own events with its own
`session_id`, plus `parent_id` set to the `session_id` of the agent that
started it. The jungle draws it as a small creature following that agent
instead of giving it a spot of its own, and lists it in that agent's details.
When the parent sends `end`, its helpers leave with it.

Claude Code needs nothing extra: hooks that fire inside a subagent carry the
main session's `session_id` and the subagent's `agent_id`, and the server
turns those into the helper's own events with `parent_id` set (`SubagentStart`
is the helper's `start`; `SubagentStop` with an `agent_id` is its `end`).
Claude Code does not say which subagent started a nested subagent, so nested
helpers all belong to the main session. A helper's tokens are counted with its
main session (from the transcript), not on the helper.

### Questions you can answer from the page (`ask`)

A `needs_you` event may carry `ask`: `{"id": "7f3a…", "wait": 60, "can_always": true}`.
It means the sender is holding the question open for `wait` seconds (at most
600) and will take an answer from the page. The agent's panel then shows
Allow / Deny (and "Always allow" when `can_always` is true). To get the answer,
the sender calls `GET /api/answer?ask=<id>&wait=<seconds>`, which waits and
returns `{"answer": {"allow": true, "always": false, "message": ""}}`, or
`{"answer": null}` if nobody answered in time. The page posts the answer to
`POST /api/answer` with `{"id": "<session_id>", "ask_id": "<id>", "allow": true}`.

`webgentz_hook.py --wait 60` does this for Claude Code permission requests
(`python3 install_hooks.py --answer-from-jungle` sets it up). Any later event
from the agent (it moved on) closes the question.

## Fields

| Field            | Required | Type   | Meaning |
|------------------|----------|--------|---------|
| `v`              | no       | number | format version, always `1` (assumed if missing) |
| `session_id`     | **yes**  | string | the same for every event from one agent run |
| `event`          | **yes**  | string | one of the events above |
| `agent_type`     | no       | string | the kind of agent, e.g. `claude-code`, `claude-api`, `codex`, `openai`, `grok`, `gemini`, `python`, `gtm`, `research`. Product types like `claude-code` also tell the jungle the brand (see `brands.json`) |
| `brand`          | no       | string | the AI brand behind the agent, e.g. `claude`, `grok`, `openai`, `gemini`. Decides the animal family. Optional: without it the brand comes from `agent_type`, then from `model` |
| `name`           | no       | string | the name shown in the jungle (default: project folder + id) |
| `layer`          | no       | string | `roots`, `understory` or `canopy` (default: from `webgentz.json`) |
| `parent_id`      | no       | string | the `session_id` of the agent that started this one; it is then shown as that agent's helper |
| `cwd`            | no       | string | the agent's project folder, used to pick a layer |
| `model`          | no       | string | the model in use, used to work out cost |
| `tool`           | no       | string | the tool name, on `tool_start` / `tool_end` |
| `detail`         | no       | string | a short description of what the tool is doing |
| `tool_input`     | no       | object | the tool's arguments (shortened before saving) |
| `prompt`         | no       | string | the task text, on `prompt` |
| `message`        | no       | string | what the agent needs, on `needs_you` |
| `ask`            | no       | object | on `needs_you`: a question the sender waits to have answered from the page, `{"id": "...", "wait": 60, "can_always": false}` (see above) |
| `usage`          | no       | object | tokens used **by this one call**, added to the running total |
| `tokens`         | no       | object | the agent's **running totals so far**, replacing the old totals |
| `cost_usd`       | no       | number | dollars spent by this call, if you know it better than the price table |
| `transcript_path`| no       | string | Claude Code only: the transcript to read token totals from |
| `answer`         | no       | string | on `done`: the agent's final answer, shown when you click it (Claude Code's is read from the transcript) |
| `open`           | no       | object | where clicking the agent takes you: `{"url": "https://..."}`, or `{"app": "Terminal", "tty": "/dev/ttys003"}`. `app` must be one of the names in `OPEN_APPS` in `webgentz_core.py` |

`usage` and `tokens` both look like
`{"input": 0, "output": 0, "cache_read": 0, "cache_write": 0}`, and any key can
be left out. Use `usage` when you see one API call at a time (the proxy and the
Python helper do this), and `tokens` when the agent keeps its own running
total (Codex does this).

Each brand is one family of animals, set in `brands.json`: Claude agents are
bugs, Grok agents birds, OpenAI agents reptiles, Gemini agents frogs, and
brands with no settings (or no brand at all) are mammals. Agents of the same
brand differ by species and colour. Add a brand to `brands.json` to give it a
family; no code change is needed.

Cost is worked out from `pricing.json` unless `cost_usd` is sent. Models that
are not in the price table show their cost as unknown.

## Rules that will not change within v1

- New optional fields may be added. Existing fields will not change meaning.
- Unknown fields are ignored, so adapters can send extra information safely.
- A breaking change would become `"v": 2`, and the server would say so in its error.
