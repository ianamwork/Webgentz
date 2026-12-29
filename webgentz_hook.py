"""Claude Code hook that reports what an agent is doing to the Webgentz jungle.

Claude Code runs this script on each hook event and passes a JSON description
of the event on stdin. We forward it to the local server and exit straight
away. If the jungle server is not running, we stay silent so Claude Code is
never slowed down or interrupted.

Context injection:
On the first UserPromptSubmit of each session, the hook fetches You.md and
Org.md from /api/memory/context and outputs them as hookSpecificOutput so
Claude Code injects them before the agent's first real turn.
"""

import json
import os
import subprocess
import sys
import urllib.request

BASE_URL = os.environ.get("WEBGENTZ_URL", "http://127.0.0.1:8765")
URL = BASE_URL + "/event"
# Must match WEBGENTZ_TOKEN on the server when the server has one set.
TOKEN = os.environ.get("WEBGENTZ_TOKEN") or None


def auth_headers():
    return {"Authorization": f"Bearer {TOKEN}"} if TOKEN else {}


# The app Claude Code is running in, so clicking the agent can bring it back.
APPS_BY_BUNDLE = {
    "com.apple.Terminal": "Terminal",
    "com.googlecode.iterm2": "iTerm2",
    "com.microsoft.VSCode": "Visual Studio Code",
    "com.todesktop.230313mzl4w4u92": "Cursor",
    "com.exafunction.windsurf": "Windsurf",
    "dev.zed.Zed": "Zed",
    "dev.warp.Warp-Stable": "Warp",
    "com.mitchellh.ghostty": "Ghostty",
    "com.github.wez.wezterm": "WezTerm",
    "org.alacritty": "Alacritty",
    "net.kovidgoyal.kitty": "kitty",
    "com.anthropic.claudefordesktop": "Claude",
}
APPS_BY_TERM_PROGRAM = {
    "Apple_Terminal": "Terminal",
    "iTerm.app": "iTerm2",
    "vscode": "Visual Studio Code",
    "WarpTerminal": "Warp",
    "ghostty": "Ghostty",
    "WezTerm": "WezTerm",
}


def find_tty():
    """The terminal tab Claude Code runs in, found by walking up to the parent processes."""
    pid = os.getppid()
    for _ in range(4):
        out = subprocess.run(["ps", "-o", "tty=,ppid=", "-p", str(pid)],
                             capture_output=True, text=True, timeout=1).stdout.split()
        if len(out) != 2:
            return None
        tty, parent = out
        if tty not in ("?", "??", "-"):
            return tty if tty.startswith("/dev/") else f"/dev/{tty}"
        pid = int(parent)
    return None


def where_am_i(env=os.environ):
    where = {}
    app = APPS_BY_BUNDLE.get(env.get("__CFBundleIdentifier", "")) or APPS_BY_TERM_PROGRAM.get(env.get("TERM_PROGRAM", ""))
    if app:
        where["app"] = app
    if app in ("Terminal", "iTerm2"):
        try:
            tty = find_tty()
        except (OSError, ValueError, subprocess.SubprocessError):
            tty = None
        if tty:
            where["tty"] = tty
    return where


def is_codex(payload):
    """Codex CLI runs the same hooks file format, so this script gets its events
    too. Its transcripts live under ~/.codex/, which is how we tell them apart."""
    path = str(payload.get("transcript_path") or "").replace("\\", "/")
    return "/.codex/" in path


def transform(payload):
    """Turn a Claude Code (or Codex) hook payload into a Webgentz event."""
    if is_codex(payload):
        # Report under the same id codex_watch.py uses, so the hooks (fast tool
        # and prompt updates) and the watcher (token counts) feed one Codex
        # animal instead of a second, Claude-looking one. The transcript is in
        # Codex's own format, which only codex_watch.py reads.
        if payload.get("session_id"):
            payload["session_id"] = f"codex-{payload['session_id']}"
        payload.pop("agent_type", None)
        payload.pop("transcript_path", None)
        payload["agent_type"] = "codex"
        return payload
    # Claude Code uses `agent_type` for the kind of helper agent (for example
    # "general-purpose"). In Webgentz that field picks the animal, so keep
    # Claude Code's value under another name.
    if "agent_type" in payload:
        payload["helper_type"] = payload.pop("agent_type")
    payload["agent_type"] = "claude-code"
    # Only look this up when a session starts or gets new orders; it rarely changes.
    if payload.get("hook_event_name") in ("SessionStart", "UserPromptSubmit"):
        where = where_am_i()
        if where:
            payload["open"] = where
    return payload


def _context_flag(session_id):
    return f"/tmp/webgentz-ctx-{session_id}"


def _context_already_injected(session_id):
    return session_id and os.path.exists(_context_flag(session_id))


def _mark_context_injected(session_id):
    try:
        open(_context_flag(session_id), "w").close()
    except OSError:
        pass


def fetch_context():
    """Fetch You.md + Org.md from the server and return them as a single string."""
    request = urllib.request.Request(BASE_URL + "/api/memory/context", headers=auth_headers())
    resp = urllib.request.urlopen(request, timeout=2)
    data = json.loads(resp.read())
    pages = data.get("pages", [])
    if not pages:
        return None
    return "\n\n---\n\n".join(p["content"].strip() for p in pages)


def main():
    try:
        payload = transform(json.loads(sys.stdin.read()))
        request = urllib.request.Request(
            URL, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json", **auth_headers()}
        )
        urllib.request.urlopen(request, timeout=1).close()
    except Exception:
        pass

    # Inject You.md + Org.md once per session, on the first prompt.
    if payload.get("hook_event_name") == "UserPromptSubmit":
        session_id = payload.get("session_id", "")
        if not _context_already_injected(session_id):
            try:
                ctx = fetch_context()
                if ctx:
                    _mark_context_injected(session_id)
                    print(json.dumps({"hookSpecificOutput": ctx}))
            except Exception:
                pass

    sys.exit(0)


if __name__ == "__main__":
    main()
