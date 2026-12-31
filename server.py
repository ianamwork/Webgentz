"""Webgentz jungle server.

Receives events from your agents, keeps track of every agent, stores the
history in SQLite, sends a desktop notification when an agent needs you,
and serves the jungle web page.

Run it with:  python3 server.py
Then open:    http://localhost:8765

Only the Python standard library is used, so there is nothing to install.
"""

import hmac
import json
import os
import queue
import shutil
import sqlite3
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from memory import ObsidianMemory
from webgentz_core import ASK_MAX_WAIT_SECONDS, Answers, BrandConfig, EventError, LayerConfig, Pricing, World, normalize_event

_cloud_port = os.environ.get("PORT")  # set by Fly.io, Railway, Render, etc.
HOST = os.environ.get("WEBGENTZ_HOST", "0.0.0.0" if _cloud_port else "127.0.0.1")
MEMORY_PATH = os.environ.get("WEBGENTZ_MEMORY")
PORT = int(os.environ.get("WEBGENTZ_PORT") or _cloud_port or "8765")
ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
DB_PATH = Path(os.environ.get("WEBGENTZ_DB", ROOT / "webgentz.db"))
CONFIG_PATH = Path(os.environ.get("WEBGENTZ_CONFIG", ROOT / "webgentz.json"))
PRICING_PATH = Path(os.environ.get("WEBGENTZ_PRICING", ROOT / "pricing.json"))
BRANDS_PATH = Path(os.environ.get("WEBGENTZ_BRANDS", ROOT / "brands.json"))
# Raw events older than this are deleted. Daily totals are kept forever.
KEEP_DAYS = int(os.environ.get("WEBGENTZ_KEEP_DAYS", "30"))
# Set WEBGENTZ_NOTIFY=0 to turn off desktop notifications.
NOTIFY = os.environ.get("WEBGENTZ_NOTIFY", "1") != "0"
# Say when an agent finishes a task that took at least this long.
DONE_ALERT_AFTER_SECONDS = int(os.environ.get("WEBGENTZ_DONE_ALERT_SECONDS", "60"))
MAX_EVENT_BYTES = 256 * 1024
# Optional shared secret. When set, /event, /api/* and /stream need it, sent as
# "Authorization: Bearer <token>" or "?token=<token>". Unset means no check.
TOKEN = os.environ.get("WEBGENTZ_TOKEN") or None
# Optional watch-only secret for a screen on the home network (an iPad or a
# Raspberry Pi showing /?display). It can only read the live view below, never
# post events, open, close or approve anything. Set on its own (no
# WEBGENTZ_TOKEN), this Mac keeps full access with no token and every other
# device must bring the view token and can only watch. See docs/TERRARIUM.md.
VIEW_TOKEN = os.environ.get("WEBGENTZ_VIEW_TOKEN") or None
VIEW_PATHS = frozenset(["/stream", "/api/state", "/api/daily", "/api/notes"])

# Origins allowed to POST /event from a browser (the tracker userscript).
# These are AI web tools whose pages run the tracker.user.js userscript.
TRACKER_ORIGINS = frozenset([
    "https://chatgpt.com",
    "https://chat.openai.com",
    "https://grok.com",
    "https://x.com",
    "https://claude.ai",
    "https://gemini.google.com",
    "https://www.perplexity.ai",
    "https://copilot.microsoft.com",
])


def day_of(timestamp):
    return datetime.fromtimestamp(timestamp).strftime("%Y-%m-%d")


# ---------------------------------------------------------------- storage

class Store:
    """The SQLite database: every raw event, plus daily totals per agent."""

    def __init__(self, path):
        self.lock = threading.Lock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript(
            """
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                received REAL NOT NULL,
                session_id TEXT NOT NULL,
                body TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS events_received ON events (received);
            CREATE INDEX IF NOT EXISTS events_session ON events (session_id, id);
            CREATE TABLE IF NOT EXISTS notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                received REAL NOT NULL,
                author TEXT NOT NULL DEFAULT 'you',
                text TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS daily (
                day TEXT NOT NULL,
                session_id TEXT NOT NULL,
                name TEXT, agent_type TEXT, layer TEXT, model TEXT,
                input INTEGER DEFAULT 0, output INTEGER DEFAULT 0,
                cache_read INTEGER DEFAULT 0, cache_write INTEGER DEFAULT 0,
                cost_usd REAL DEFAULT 0, tool_calls INTEGER DEFAULT 0,
                prompts INTEGER DEFAULT 0, events INTEGER DEFAULT 0,
                PRIMARY KEY (day, session_id));
            """
        )
        self.db.commit()

    def add(self, event, agent, change):
        with self.lock:
            self.db.execute(
                "INSERT INTO events (received, session_id, body) VALUES (?, ?, ?)",
                (event["received"], event["session_id"], json.dumps(event)),
            )
            t = change["tokens"]
            self.db.execute(
                """
                INSERT INTO daily (day, session_id, name, agent_type, layer, model, input, output,
                                   cache_read, cache_write, cost_usd, tool_calls, prompts, events)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                ON CONFLICT (day, session_id) DO UPDATE SET
                    name = excluded.name, agent_type = excluded.agent_type, layer = excluded.layer,
                    model = COALESCE(excluded.model, daily.model),
                    input = daily.input + excluded.input, output = daily.output + excluded.output,
                    cache_read = daily.cache_read + excluded.cache_read,
                    cache_write = daily.cache_write + excluded.cache_write,
                    cost_usd = daily.cost_usd + excluded.cost_usd,
                    tool_calls = daily.tool_calls + excluded.tool_calls,
                    prompts = daily.prompts + excluded.prompts,
                    events = daily.events + 1
                """,
                (day_of(event["received"]), event["session_id"], agent["name"], agent["agent_type"],
                 agent["layer"], agent["model"], t["input"], t["output"], t["cache_read"],
                 t["cache_write"], change["cost_usd"], 1 if change["tool"] else 0,
                 1 if change["prompt"] else 0),
            )
            self.db.commit()

    def close(self):
        with self.lock:
            self.db.close()

    def recent_events(self, since):
        with self.lock:
            rows = self.db.execute(
                "SELECT body FROM events WHERE received >= ? ORDER BY id", (since,)
            ).fetchall()
        return [json.loads(r[0]) for r in rows]

    def prune(self, keep_days):
        cutoff = time.time() - keep_days * 86400
        with self.lock:
            deleted = self.db.execute("DELETE FROM events WHERE received < ?", (cutoff,)).rowcount
            self.db.commit()
        if deleted:
            print(f"Deleted {deleted} events older than {keep_days} days (daily totals are kept).")

    def daily(self, days):
        first = (datetime.now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
        with self.lock:
            cur = self.db.execute("SELECT * FROM daily WHERE day >= ? ORDER BY day, session_id", (first,))
            cols = [c[0] for c in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]

    def add_note(self, text, author="you"):
        now = time.time()
        with self.lock:
            self.db.execute(
                "INSERT INTO notes (received, author, text) VALUES (?, ?, ?)",
                (now, author, text)
            )
            self.db.commit()
        return {"received": now, "author": author, "text": text}

    def notes(self, limit=100):
        with self.lock:
            rows = self.db.execute(
                "SELECT received, author, text FROM notes ORDER BY received DESC LIMIT ?",
                (limit,)
            ).fetchall()
        return [{"received": received, "author": author, "text": text}
                for received, author, text in reversed(rows)]

    _LEDGER_EVENTS = frozenset({"start", "prompt", "needs_you", "done", "end"})
    _LEDGER_TOOLS = frozenset({"Edit", "MultiEdit", "Write", "Bash", "Task", "Agent",
                                "WebSearch", "WebFetch", "NotebookEdit", "TodoWrite"})

    def ledger(self, limit=120, agent_names=None):
        agent_names = agent_names or {}
        since = time.time() - 86400
        with self.lock:
            event_rows = self.db.execute(
                "SELECT received, session_id, body FROM events WHERE received >= ? ORDER BY received",
                (since,)
            ).fetchall()
            note_rows = self.db.execute(
                "SELECT received, author, text FROM notes WHERE received >= ? ORDER BY received",
                (since,)
            ).fetchall()

        entries = []
        for received, session_id, body in event_rows:
            try:
                evt = json.loads(body)
            except Exception:
                continue
            event_type = evt.get("event", "")
            if event_type not in self._LEDGER_EVENTS:
                if event_type == "tool_start":
                    if evt.get("tool", "") not in self._LEDGER_TOOLS:
                        continue
                else:
                    continue

            if event_type == "prompt":
                text = (evt.get("prompt") or "new orders")[:200]
            elif event_type == "tool_start":
                text = evt.get("detail") or evt.get("tool", "")
            elif event_type == "done":
                text = (evt.get("answer") or "finished")[:200]
            elif event_type == "needs_you":
                text = evt.get("message") or evt.get("detail") or "needs your attention"
            elif event_type == "start":
                text = "arrived"
            elif event_type == "end":
                text = "left"
            else:
                text = evt.get("detail") or event_type

            entries.append({
                "type": "event",
                "received": received,
                "session_id": session_id,
                "agent_name": agent_names.get(session_id) or evt.get("name") or session_id[:8],
                "agent_type": evt.get("agent_type") or "claude-code",
                "event": event_type,
                "text": text,
            })

        for received, author, text in note_rows:
            entries.append({
                "type": "note",
                "received": received,
                "author": author,
                "text": text,
            })

        entries.sort(key=lambda x: x["received"])
        return entries[-limit:]

    def timeline(self, session_id=None, limit=200):
        with self.lock:
            if session_id:
                rows = self.db.execute(
                    "SELECT body FROM events WHERE session_id = ? ORDER BY id DESC LIMIT ?", (session_id, limit)
                ).fetchall()
            else:
                rows = self.db.execute("SELECT body FROM events ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [json.loads(r[0]) for r in rows]


# ---------------------------------------------------------------- notifications

class Notifier:
    """Pops up a desktop notification when an agent needs you or looks stuck."""

    def __init__(self, enabled):
        self.enabled = enabled
        self.flagged = set()  # (agent id, status) pairs already announced
        # check() runs on request threads and the background thread at once.
        self.lock = threading.Lock()

    def _show(self, title, message):
        if not self.enabled:
            return
        try:
            if sys.platform == "darwin":
                script = f"display notification {json.dumps(message)} with title {json.dumps(title)}"
                subprocess.Popen(["osascript", "-e", script], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            elif shutil.which("notify-send"):
                subprocess.Popen(["notify-send", title, message], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            pass

    def check(self, agent):
        """Announce an agent once each time it needs you, gets stuck, or finishes a long task."""
        with self.lock:
            self._check(agent)

    def _check(self, agent):
        key = agent["id"]
        status = agent["status"]
        finished, started = agent.get("finished_at"), agent.get("task_started")
        if (status == "idle" and finished and started and finished - started >= DONE_ALERT_AFTER_SECONDS
                and time.time() - finished < 120 and (key, "done", finished) not in self.flagged):
            self.flagged.add((key, "done", finished))
            answer = " ".join((agent.get("answer") or "").split())
            self._show(f"{agent['name']} is done", answer[:120] or "Finished the job. Click it in the jungle to jump there.")
            return
        if status in ("needs_you", "stuck"):
            if (key, status) not in self.flagged:
                self.flagged.add((key, status))
                if status == "needs_you":
                    self._show(f"{agent['name']} needs you", agent.get("detail") or "Waiting for your answer")
                else:
                    self._show(f"{agent['name']} may be stuck", "No activity for 5 minutes")
        else:
            self.flagged = {f for f in self.flagged if f[0] != key or f[1] == "done"}


# ---------------------------------------------------------------- jumping to an agent

# AppleScript that finds the Terminal or iTerm2 tab running on a given tty
# and brings it to the front. The tty is passed as an argument, never pasted
# into the script.
TERMINAL_SCRIPT = """
on run argv
  set target to item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if tty of t is target then
          set selected tab of w to t
          set index of w to 1
          activate
          return "found"
        end if
      end repeat
    end repeat
    activate
  end tell
end run
"""

ITERM_SCRIPT = """
on run argv
  set target to item 1 of argv
  tell application "iTerm2"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with s in sessions of t
          if tty of s is target then
            select w
            select t
            select s
            activate
            return "found"
          end if
        end repeat
      end repeat
    end repeat
    activate
  end tell
end run
"""

# Editors open the agent's project folder, which focuses the right window.
EDITORS = ("Visual Studio Code", "Cursor", "Windsurf", "Zed")

# AppleScript that opens a new terminal tab and runs `claude` in the given directory.
# The directory is passed as argv[1] so it never needs to be string-escaped inline.
TERMINAL_SPAWN_SCRIPT = """
on run argv
  set cwd to item 1 of argv
  tell application "Terminal"
    activate
    do script "cd " & quoted form of cwd & " && claude"
  end tell
end run
"""

ITERM_SPAWN_SCRIPT = """
on run argv
  set cwd to item 1 of argv
  if application "iTerm2" is running then
    tell application "iTerm2"
      activate
      tell current window
        create tab with default profile
        tell current session
          write text "cd " & quoted form of cwd & " && claude"
        end tell
      end tell
    end tell
    return "ok"
  else
    return "not running"
  end if
end run
"""


# ---------------------------------------------------------------- closing a session

TERMINAL_CLOSE_SCRIPT = """
on run argv
  set target to item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if tty of t is target then
          close t
          return "closed"
        end if
      end repeat
    end repeat
  end tell
  return "not found"
end run
"""

ITERM_CLOSE_SCRIPT = """
on run argv
  set target to item 1 of argv
  tell application "iTerm2"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with s in sessions of t
          if tty of s is target then
            close s
            return "closed"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return "not found"
end run
"""


def open_command(agent, platform=sys.platform):
    """The command that brings an agent's window to the front, and a label for it.

    Returns (None, reason) when there is nowhere to go.
    """
    where = agent.get("open") or {}
    app, tty, url = where.get("app"), where.get("tty"), where.get("url")
    cwd = agent.get("cwd") or ""
    if platform == "darwin":
        if app == "Terminal" and tty:
            return ["osascript", "-e", TERMINAL_SCRIPT, tty], "Terminal"
        if app == "iTerm2" and tty:
            return ["osascript", "-e", ITERM_SCRIPT, tty], "iTerm2"
        if app in EDITORS and cwd and os.path.isdir(cwd):
            return ["open", "-a", app, cwd], app
        if app:
            return ["open", "-a", app], app
        if url:
            return ["open", url], "your browser"
    elif url and shutil.which("xdg-open"):
        return ["xdg-open", url], "your browser"
    elif app:
        return None, "Jumping to an app only works on a Mac for now"
    return None, "This agent did not say where it is running"


def open_agent(agent_id):
    agent = next((a for a in world.snapshot() if a["id"] == agent_id), None)
    if agent is None:
        return 404, {"error": "no agent with that id"}
    command, label = open_command(agent)
    if command is None:
        return 409, {"error": label}
    try:
        subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError as exc:
        return 500, {"error": f"could not open {label}: {exc}"}
    return 200, {"ok": True, "opened": label}


def close_command(agent, platform=sys.platform):
    """The command that closes an agent's terminal tab.

    Returns (None, reason) when remote close is not supported.
    """
    where = agent.get("open") or {}
    app, tty = where.get("app"), where.get("tty")
    if platform == "darwin":
        if app == "Terminal" and tty:
            return ["osascript", "-e", TERMINAL_CLOSE_SCRIPT, tty], "Terminal"
        if app == "iTerm2" and tty:
            return ["osascript", "-e", ITERM_CLOSE_SCRIPT, tty], "iTerm2"
    return None, "Remote close is only supported for Terminal and iTerm2 on Mac"


def close_agent(agent_id):
    agent = next((a for a in world.snapshot() if a["id"] == agent_id), None)
    if agent is None:
        return 404, {"error": "no agent with that id"}
    command, label = close_command(agent)
    if command is None:
        return 409, {"error": label}
    tty = (agent.get("open") or {}).get("tty", "")
    short_tty = tty.replace("/dev/", "")
    # Kill all processes on the tty so the terminal tab closes without a prompt.
    if short_tty:
        subprocess.run(["pkill", "-9", "-t", short_tty], capture_output=True)
    try:
        subprocess.run(command, capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return 500, {"error": f"could not close {label}: {exc}"}
    # Inject an end event so the agent walks to the gate and fades out.
    try:
        ingest({"session_id": agent_id, "event": "end",
                "agent_type": agent.get("agent_type", "claude-code")})
    except EventError:
        pass
    return 200, {"ok": True, "closed": label}


def dismiss_agent(agent_id):
    """Mark an agent as having left the jungle without closing its app."""
    agent = next((a for a in world.snapshot() if a["id"] == agent_id), None)
    if agent is None:
        return 404, {"error": "no agent with that id"}
    try:
        ingest({"session_id": agent_id, "event": "end",
                "agent_type": agent.get("agent_type", "claude-code")})
    except EventError as exc:
        return 400, {"error": str(exc)}
    return 200, {"ok": True, "dismissed": True}


def spawn_session(cwd, platform=sys.platform):
    """Open a new terminal tab and run `claude` in the given directory."""
    if not isinstance(cwd, str) or not cwd.strip():
        return 400, {"error": "send {\"cwd\": \"/path/to/project\"}"}
    cwd = os.path.expanduser(cwd.strip())
    if not os.path.isdir(cwd):
        return 400, {"error": f"directory not found: {cwd}"}
    if platform != "darwin":
        return 409, {"error": "Spawning sessions only works on a Mac for now"}
    for script, app in [(ITERM_SPAWN_SCRIPT, "iTerm2"), (TERMINAL_SPAWN_SCRIPT, "Terminal")]:
        try:
            result = subprocess.run(
                ["osascript", "-e", script, cwd],
                capture_output=True, text=True, timeout=5
            )
            if result.returncode == 0 and result.stdout.strip() != "not running":
                return 200, {"ok": True, "spawned": app, "cwd": cwd}
        except (OSError, subprocess.TimeoutExpired):
            continue
    return 500, {"error": "could not open a terminal — is Terminal or iTerm2 running?"}


# ---------------------------------------------------------------- live updates

class Broadcaster:
    """Pushes updates to every open browser tab (Server-Sent Events)."""

    def __init__(self):
        self.lock = threading.Lock()
        self.clients = set()

    def subscribe(self):
        q = queue.Queue(maxsize=500)
        with self.lock:
            self.clients.add(q)
        return q

    def unsubscribe(self, q):
        with self.lock:
            self.clients.discard(q)

    def is_subscribed(self, q):
        """False once send() dropped this client for falling too far behind."""
        with self.lock:
            return q in self.clients

    def send(self, message):
        with self.lock:
            for q in list(self.clients):
                try:
                    q.put_nowait(message)
                except queue.Full:
                    self.clients.discard(q)


store = Store(DB_PATH)
world = World(layers=LayerConfig(CONFIG_PATH), pricing=Pricing(PRICING_PATH), brands=BrandConfig(BRANDS_PATH))
broadcaster = Broadcaster()
answers = Answers()
notifier = Notifier(NOTIFY)
memory = ObsidianMemory(MEMORY_PATH)

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
}


def answer_agent(body):
    """You pressed Allow or Deny in an agent's panel: hand the answer to the
    hook that is waiting for it, and show the agent moving on."""
    if not isinstance(body, dict) or not isinstance(body.get("id"), str) \
            or not isinstance(body.get("ask_id"), str) or not isinstance(body.get("allow"), bool):
        return 400, {"error": "send {\"id\": \"<agent id>\", \"ask_id\": \"<question id>\", \"allow\": true}"}
    allow = body["allow"]
    message = body.get("message") if isinstance(body.get("message"), str) else ""
    note_text = world.approval_text(body["id"], allow)
    agent = world.answered(body["id"], body["ask_id"], allow)
    if agent is None:
        return 409, {"error": "That question is no longer waiting. It may have been answered in the terminal."}
    answers.give(body["ask_id"], {"allow": allow, "always": allow and body.get("always") is True,
                                  "message": message.strip()[:500]})
    broadcaster.send({"type": "agent", "agent": agent})
    note = store.add_note(note_text[:500], "you")
    broadcaster.send({"type": "note", "note": note})
    return 200, {"ok": True}


def ingest(raw):
    """Check one incoming event, update the world, save it, and tell the page."""
    event = normalize_event(raw)
    agent, change = world.apply(event)
    store.add(event, agent, change)
    broadcaster.send({"type": "agent", "agent": agent})
    notifier.check(agent)
    if event["event"] == "done":
        memory.write_completion(agent)
    return agent


def watch_for_quiet_agents():
    """Every 30 seconds: spot agents that went quiet, and tidy the database daily."""
    last_prune = time.time()
    while True:
        time.sleep(30)
        # One bad pass (a locked database, say) must not stop the watcher for good.
        try:
            for agent in world.snapshot():
                notifier.check(agent)
                if agent["status"] in ("stuck", "sleeping"):
                    broadcaster.send({"type": "agent", "agent": agent})
            if time.time() - last_prune > 86400:
                last_prune = time.time()
                store.prune(KEEP_DAYS)
        except Exception as exc:  # noqa: BLE001 - keep the background thread alive
            print(f"Webgentz watcher hit an error and will try again: {exc!r}", file=sys.stderr)


class _BadQuery(ValueError):
    """A query-string value the API cannot use; answered with HTTP 400."""


class Handler(BaseHTTPRequestHandler):
    server_version = "Webgentz/0.2"

    def log_message(self, fmt, *args):
        pass  # keep the terminal quiet

    def _is_tracker_origin(self, origin):
        """True for AI web tool origins and browser extensions running the tracker."""
        if not origin:
            return False
        scheme = urlparse(origin).scheme
        if scheme in ("chrome-extension", "moz-extension", "safari-web-extension"):
            return True
        return origin in TRACKER_ORIGINS

    def _json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        origin = self.headers.get("Origin", "")
        if self._is_tracker_origin(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()
        self.wfile.write(body)

    def _from_this_machine(self):
        host = self.client_address[0] if self.client_address else ""
        return host in ("127.0.0.1", "::1") or host.startswith("::ffff:127.")

    def _authorized(self, view_ok=False):
        """True when no WEBGENTZ_TOKEN is set, or the request carries it. With
        view_ok, the watch-only WEBGENTZ_VIEW_TOKEN is accepted too. With only
        a view token set, other devices may watch with it and do nothing else."""
        sent = self._sent_token()
        if not TOKEN:
            if VIEW_TOKEN and not self._from_this_machine():
                return bool(view_ok and hmac.compare_digest(sent.encode(), VIEW_TOKEN.encode()))
            return True
        if hmac.compare_digest(sent.encode(), TOKEN.encode()):
            return True
        return bool(view_ok and VIEW_TOKEN and hmac.compare_digest(sent.encode(), VIEW_TOKEN.encode()))

    def _sent_token(self):
        header = self.headers.get("Authorization", "")
        if header[:7].lower() == "bearer ":
            return header[7:].strip()
        return (parse_qs(urlparse(self.path).query).get("token") or [""])[0]

    def _unauthorized(self):
        return self._json(401, {"error": "missing or wrong token (set WEBGENTZ_TOKEN)"})

    def _from_other_website(self, path):
        """Browsers say which site a request came from. Only our own page may
        post anywhere; known AI tool origins (the tracker userscript) may only
        post /event, never the /api/* actions that open, close or spawn apps."""
        origin = self.headers.get("Origin")
        if not origin:
            return False  # scripts and hooks, not a browser
        if urlparse(origin).hostname in ("localhost", "127.0.0.1", "::1"):
            return False
        return not (path == "/event" and self._is_tracker_origin(origin))

    def do_OPTIONS(self):
        """Handle preflight CORS requests from the tracker userscript."""
        origin = self.headers.get("Origin", "")
        if self._is_tracker_origin(origin):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Content-Length", "0")
            self.end_headers()
        else:
            self.send_response(405)
            self.end_headers()

    def do_POST(self):
        path = urlparse(self.path).path
        if path not in ("/event", "/api/open", "/api/close", "/api/dismiss", "/api/spawn", "/api/note", "/api/answer"):
            return self._json(404, {"error": "not found"})
        if not self._authorized():
            return self._unauthorized()
        if self._from_other_website(path):
            return self._json(403, {"error": "requests from other websites are not allowed"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if length < 0:
            return self._json(400, {"error": "Content-Length must be a number of 0 or more"})
        if length > MAX_EVENT_BYTES:
            return self._json(413, {"error": "event is too large"})
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:  # bad JSON, or bytes that are not UTF-8
            return self._json(400, {"error": "the body is not valid JSON"})
        if path == "/api/open":
            if not isinstance(body, dict) or not isinstance(body.get("id"), str):
                return self._json(400, {"error": "send {\"id\": \"<agent id>\"}"})
            return self._json(*open_agent(body["id"]))
        if path == "/api/close":
            if not isinstance(body, dict) or not isinstance(body.get("id"), str):
                return self._json(400, {"error": "send {\"id\": \"<agent id>\"}"})
            return self._json(*close_agent(body["id"]))
        if path == "/api/dismiss":
            if not isinstance(body, dict) or not isinstance(body.get("id"), str):
                return self._json(400, {"error": "send {\"id\": \"<agent id>\"}"})
            return self._json(*dismiss_agent(body["id"]))
        if path == "/api/answer":
            return self._json(*answer_agent(body))
        if path == "/api/spawn":
            if not isinstance(body, dict) or not isinstance(body.get("cwd"), str):
                return self._json(400, {"error": "send {\"cwd\": \"/path/to/project\"}"})
            return self._json(*spawn_session(body["cwd"]))
        if path == "/api/note":
            text = body.get("text") if isinstance(body, dict) else None
            text = text.strip() if isinstance(text, str) else ""
            # Approve / Deny on the page sends {agent_id, approved} with no text.
            if not text and isinstance(body, dict) and isinstance(body.get("agent_id"), str) \
                    and isinstance(body.get("approved"), bool):
                name = body.get("agent_name") if isinstance(body.get("agent_name"), str) else None
                text = world.approval_text(body["agent_id"], body["approved"], name)
            if not text:
                return self._json(400, {"error": "send {\"text\": \"your note\"}"})
            author = body.get("author")
            author = (author if isinstance(author, str) and author else "you")[:50]
            note = store.add_note(text[:500], author)
            broadcaster.send({"type": "note", "note": note})
            return self._json(200, {"ok": True, "note": note})
        try:
            ingest(body)
        except EventError as exc:
            return self._json(400, {"error": str(exc)})
        self._json(200, {"ok": True})

    def do_GET(self):
        try:
            return self._get()
        except _BadQuery as exc:
            return self._json(400, {"error": str(exc)})

    @staticmethod
    def _number(query, name, default, lowest, highest):
        """A whole-number query parameter, clamped to [lowest, highest]."""
        raw = (query.get(name) or [str(default)])[0]
        try:
            value = int(raw)
        except ValueError:
            raise _BadQuery(f"'{name}' must be a whole number (got {raw!r})") from None
        return max(lowest, min(highest, value))

    def _get(self):
        url = urlparse(self.path)
        query = parse_qs(url.query)
        if (url.path == "/stream" or url.path.startswith("/api/")) \
                and not self._authorized(view_ok=url.path in VIEW_PATHS):
            return self._unauthorized()
        if url.path == "/api/state":
            return self._json(200, {"agents": world.snapshot(), "now": time.time()})
        if url.path == "/api/answer":
            # The Claude Code hook waits here for you to answer on the page.
            ask_id = (query.get("ask") or [""])[0]
            if not ask_id:
                return self._json(400, {"error": "send ?ask=<question id>&wait=<seconds>"})
            wait = self._number(query, "wait", 60, 1, ASK_MAX_WAIT_SECONDS)
            return self._json(200, {"answer": answers.wait(ask_id[:64], wait)})
        if url.path == "/api/daily":
            days = self._number(query, "days", 14, 1, 366)
            return self._json(200, {"days": days, "rows": store.daily(days)})
        if url.path == "/api/notes":
            limit = self._number(query, "limit", 100, 1, 500)
            return self._json(200, {"notes": store.notes(limit)})
        if url.path == "/api/memory":
            n = self._number(query, "n", 20, 1, 200)
            project = (query.get("project") or [None])[0]
            q = (query.get("q") or [None])[0]
            vault = memory.vault or ""
            if q:
                return self._json(200, {"vault": vault, "query": q, "results": memory.search(q, n, project)})
            return self._json(200, {"vault": vault, "completions": memory.recent(n, project)})
        if url.path == "/api/memory/context":
            return self._json(200, {"vault": memory.vault or "", "pages": memory.context_pages()})
        if url.path == "/api/ledger":
            limit = self._number(query, "limit", 120, 1, 500)
            names = {a["id"]: a["name"] for a in world.snapshot()}
            return self._json(200, {"entries": store.ledger(limit, names)})
        if url.path == "/api/timeline":
            session = (query.get("session") or [None])[0]
            limit = self._number(query, "limit", 200, 1, 1000)
            return self._json(200, {"events": store.timeline(session, limit)})
        if url.path == "/stream":
            return self._stream()
        return self._static(url.path)

    def _stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        q = broadcaster.subscribe()
        try:
            self.wfile.write(f"data: {json.dumps({'type': 'state', 'agents': world.snapshot()})}\n\n".encode())
            self.wfile.flush()
            # A tab that fell too far behind is dropped by the broadcaster. Close
            # its stream so the page reconnects and gets a fresh state message,
            # instead of staying open on pings with no more updates.
            while broadcaster.is_subscribed(q):
                try:
                    message = q.get(timeout=15)
                    self.wfile.write(f"data: {json.dumps(message)}\n\n".encode())
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")  # keeps the connection open
                self.wfile.flush()
        except OSError:  # the tab went away (broken pipe, reset, aborted)
            pass
        finally:
            broadcaster.unsubscribe(q)

    def _static(self, path):
        if path == "/":
            path = "/index.html"
        try:
            target = (WEB_DIR / path.lstrip("/")).resolve()
            found = WEB_DIR in target.parents and target.is_file()
        except (OSError, ValueError):  # a name too long, or with a null byte
            found = False
        if not found:
            return self._json(404, {"error": "not found"})
        body = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", CONTENT_TYPES.get(target.suffix, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def open_server(make, wait=False, sleep=time.sleep, every=30):
    """Open the listening socket. With `wait` (set by autostart.py), a port that
    is already taken, such as by a jungle started by hand, is retried quietly
    every `every` seconds instead of exiting. Exiting made launchd restart the
    server every 10 seconds, and one Mac logged that 54,000 times in a week."""
    told = False
    while True:
        try:
            return make()
        except OSError:
            if not wait:
                raise
            if not told:
                print(f"Port {PORT} is in use, probably by a jungle started by hand. "
                      f"Waiting for it to close; checking every {every}s.", flush=True)
                told = True
            sleep(every)


def main():
    # Read memory_path from webgentz.json if not set by env var.
    if not memory.vault and CONFIG_PATH.exists():
        try:
            cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(cfg.get("memory_path"), str):
                memory.vault = os.path.expanduser(cfg["memory_path"])
        except (OSError, ValueError):
            pass
    if memory.vault:
        print(f"Writing agent memory to {memory.vault}")

    store.prune(KEEP_DAYS)
    # Rebuild the live view from the last day of events. Daily totals are
    # already saved, so replaying does not count anything twice.
    for event in store.recent_events(time.time() - 86400):
        try:
            world.apply(normalize_event(event, now=event["received"]))
        except (EventError, KeyError):
            continue
    try:
        server = open_server(lambda: ThreadingHTTPServer((HOST, PORT), Handler),
                             wait=os.environ.get("WEBGENTZ_WAIT_FOR_PORT") == "1")
    except OSError:
        sys.exit(f"Port {PORT} is already in use. The jungle may already be running "
                 f"(check with `python3 autostart.py status`), or set WEBGENTZ_PORT to another port.")
    server.daemon_threads = True
    threading.Thread(target=watch_for_quiet_agents, daemon=True).start()
    print(f"Webgentz jungle is open at http://{HOST}:{PORT}  (Ctrl+C to close)")
    if HOST not in ("127.0.0.1", "localhost", "::1"):
        if TOKEN or VIEW_TOKEN:
            print("Other devices need a token. A display can use "
                  f"http://<this computer's name>.local:{PORT}/?display&token=<view token>")
        else:
            print("Warning: other devices on your network can reach this server with no "
                  "password, and could open or close apps here. Set WEBGENTZ_VIEW_TOKEN "
                  "so they can only watch. See docs/TERRARIUM.md.")
    print(f"Saving history to {DB_PATH}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nJungle closed.")
        sys.exit(0)


if __name__ == "__main__":
    main()
