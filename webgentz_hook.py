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
import urllib.parse
import urllib.request
import uuid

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


def wait_seconds(argv):
    """`--wait N` (installed by `install_hooks.py --answer-from-jungle`): how long a
    permission request waits for you to answer it on the page."""
    try:
        return max(0.0, float(argv[argv.index("--wait") + 1]))
    except (ValueError, IndexError):
        return 0.0


def decision_output(answer, payload):
    """What Claude Code reads from a PermissionRequest hook to allow or deny."""
    if answer.get("allow"):
        decision = {"behavior": "allow"}
        if answer.get("always") and isinstance(payload.get("permission_suggestions"), list):
            decision["updatedPermissions"] = payload["permission_suggestions"]
    else:
        decision = {"behavior": "deny", "message": answer.get("message") or "Denied from Webgentz."}
    return {"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}}


def wait_for_answer(ask_id, wait):
    """Wait for you to press Allow or Deny on the page. None if you did not, or
    the server is not running, so Claude Code asks in the terminal as usual."""
    query = urllib.parse.urlencode({"ask": ask_id, "wait": int(wait)})
    request = urllib.request.Request(f"{BASE_URL}/api/answer?{query}", headers=auth_headers())
    with urllib.request.urlopen(request, timeout=wait + 3) as resp:
        return json.loads(resp.read()).get("answer")


def main(argv=sys.argv):
    payload = {}
    sent = False
    wait = wait_seconds(argv)
    try:
        payload = transform(json.loads(sys.stdin.read()))
        asking = payload.get("hook_event_name") == "PermissionRequest" and wait > 0 \
            and payload.get("agent_type") == "claude-code"
        if asking:
            payload["ask"] = {"id": uuid.uuid4().hex, "wait": wait,
                              "can_always": bool(payload.get("permission_suggestions"))}
        request = urllib.request.Request(
            URL, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json", **auth_headers()}
        )
        urllib.request.urlopen(request, timeout=1).close()
        sent = True
    except Exception:
        pass

    if sent and payload.get("ask"):
        try:
            answer = wait_for_answer(payload["ask"]["id"], wait)
            if answer:
                print(json.dumps(decision_output(answer, payload)))
        except Exception:
            pass
        sys.exit(0)

    # Inject You.md + Org.md once per session, on the first prompt.
    if payload.get("hook_event_name") == "UserPromptSubmit":
        session_id = payload.get("session_id", "")
        if not _context_already_injected(session_id):
            try:
                ctx = fetch_context()
                if ctx:
                    _mark_context_injected(session_id)
                    print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit",
                                                             "additionalContext": ctx}}))
            except Exception:
                pass

    sys.exit(0)


if __name__ == "__main__":
    main()
