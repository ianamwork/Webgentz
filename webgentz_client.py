"""Report your own Python agents to the Webgentz jungle.

Copy this one file next to your agent (it only needs the standard library),
then:

    from webgentz_client import Agent

    agent = Agent("sales-bot", agent_type="gtm", layer="canopy", brand="claude")
    agent.start()
    agent.prompt("Draft follow-ups for 20 leads")

    with agent.tool("search_crm", "leads from last week"):
        leads = search_crm()

    response = client.messages.create(...)   # any Anthropic or OpenAI call
    agent.record(response)                   # adds its tokens and model

    agent.needs_you("Approve the email before sending?")
    agent.done()

Reporting never raises and never slows your agent down: events are sent in
the background, and if the jungle server is not running they are dropped.

If the jungle needs a token (WEBGENTZ_TOKEN on the server), set the same
WEBGENTZ_TOKEN in this program's environment, or pass Agent(..., token="...").
"""

import json
import os
import queue
import threading
import time
import urllib.request
import uuid
from contextlib import contextmanager

DEFAULT_URL = os.environ.get("WEBGENTZ_URL", "http://127.0.0.1:8765")
DEFAULT_TOKEN = os.environ.get("WEBGENTZ_TOKEN") or None


def auth_headers(token):
    """The headers that carry the jungle's shared secret, if there is one."""
    return {"Authorization": f"Bearer {token}"} if token else {}


class _Sender:
    """One background thread that posts events in order."""

    def __init__(self):
        self.queue = queue.Queue(maxsize=1000)
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _run(self):
        while True:
            url, body, token = self.queue.get()
            try:
                headers = {"Content-Type": "application/json", **auth_headers(token)}
                req = urllib.request.Request(url, data=body, headers=headers)
                urllib.request.urlopen(req, timeout=2).close()
            except Exception:
                pass  # the jungle is optional; never bother the agent
            self.queue.task_done()

    def send(self, url, event, token=None):
        try:
            self.queue.put_nowait((url, json.dumps(event).encode(), token))
        except queue.Full:
            pass

    def flush(self, timeout=2.0):
        """Wait (briefly) until queued events are sent, e.g. before the program exits."""
        end = time.time() + timeout
        while self.queue.unfinished_tasks and time.time() < end:
            time.sleep(0.02)


_sender = None


def _get_sender():
    global _sender
    if _sender is None:
        _sender = _Sender()
    return _sender


def usage_from_response(response):
    """Pull (model, usage) out of an Anthropic, OpenAI or Gemini response object or dict."""
    get = (lambda obj, key: obj.get(key)) if isinstance(response, dict) else (lambda obj, key: getattr(obj, key, None))
    model = get(response, "model")
    meta = get(response, "usageMetadata")
    if isinstance(meta, dict):  # Gemini's own API counts cached tokens inside promptTokenCount
        cached = meta.get("cachedContentTokenCount") or 0
        usage = {"input": (meta.get("promptTokenCount") or 0) - cached,
                 "output": (meta.get("candidatesTokenCount") or 0) + (meta.get("thoughtsTokenCount") or 0),
                 "cache_read": cached}
        return model or get(response, "modelVersion"), {k: max(0, int(v)) for k, v in usage.items()}
    raw = get(response, "usage")
    if raw is None:
        return model, None
    u = raw if isinstance(raw, dict) else {k: getattr(raw, k, None) for k in (
        "input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens",
        "prompt_tokens", "completion_tokens", "prompt_tokens_details", "input_tokens_details")}

    def details(name):
        d = u.get(name)
        if d is None:
            return 0
        value = d.get("cached_tokens") if isinstance(d, dict) else getattr(d, "cached_tokens", None)
        return value or 0

    if u.get("prompt_tokens") is not None:  # OpenAI Chat Completions (also Grok, Gemini's OpenAI mode)
        cached = details("prompt_tokens_details")
        usage = {"input": (u.get("prompt_tokens") or 0) - cached, "output": u.get("completion_tokens") or 0,
                 "cache_read": cached}
    elif u.get("cache_read_input_tokens") is not None or u.get("cache_creation_input_tokens") is not None:
        usage = {"input": u.get("input_tokens") or 0, "output": u.get("output_tokens") or 0,  # Anthropic
                 "cache_read": u.get("cache_read_input_tokens") or 0,
                 "cache_write": u.get("cache_creation_input_tokens") or 0}
    else:  # OpenAI Responses API counts cached tokens inside input_tokens
        cached = details("input_tokens_details")
        usage = {"input": (u.get("input_tokens") or 0) - cached, "output": u.get("output_tokens") or 0,
                 "cache_read": cached}
    return model, {k: max(0, int(v)) for k, v in usage.items()}


class Agent:
    """One agent run in the jungle."""

    def __init__(self, name, agent_type="python", layer=None, session_id=None, url=None, cwd=None, link=None, token=None,
                 brand=None, parent=None):
        self.name = name
        # the AI brand behind it ("claude", "grok", "openai", "gemini"…), which picks
        # the animal family. Optional: the jungle also works it out from the model.
        self.brand = brand
        self.agent_type = agent_type
        self.layer = layer
        self.session_id = session_id or f"{name}-{uuid.uuid4().hex[:8]}"
        self.url = (url or DEFAULT_URL).rstrip("/") + "/event"
        self.token = token or DEFAULT_TOKEN
        # the project folder (picks the layer); "" means none, e.g. for the API proxy
        self.cwd = os.getcwd() if cwd is None else cwd
        # a web page to open when you click this agent, e.g. where it posts its results
        self.link = link
        # the Agent (or session_id) that started this one: it is drawn as a
        # small helper next to that agent instead of getting its own spot
        self.parent_id = parent.session_id if isinstance(parent, Agent) else parent

    def _send(self, event, **fields):
        body = {"v": 1, "session_id": self.session_id, "event": event, "name": self.name,
                "agent_type": self.agent_type}
        if self.cwd:
            body["cwd"] = self.cwd
        if self.layer:
            body["layer"] = self.layer
        if self.brand:
            body["brand"] = self.brand
        if self.parent_id:
            body["parent_id"] = self.parent_id
        body.update({k: v for k, v in fields.items() if v is not None})
        _get_sender().send(self.url, body, self.token)

    def start(self):
        self._send("start", open={"url": self.link} if self.link else None)
        return self

    def prompt(self, task):
        self._send("prompt", prompt=task)

    def tool_start(self, tool, detail=None):
        self._send("tool_start", tool=tool, detail=detail)

    def tool_end(self, tool, usage=None, model=None, cost_usd=None):
        self._send("tool_end", tool=tool, usage=usage, model=model, cost_usd=cost_usd)

    @contextmanager
    def tool(self, tool, detail=None):
        """Wrap a block of code: the agent walks to the tool's spot while it runs."""
        self.tool_start(tool, detail)
        try:
            yield
        finally:
            self.tool_end(tool)

    def record(self, response=None, model=None, usage=None, cost_usd=None):
        """Add the tokens of one model call. Pass the response, or model + usage yourself."""
        if response is not None:
            found_model, found_usage = usage_from_response(response)
            model = model or found_model
            usage = usage or found_usage
        if usage or cost_usd:
            self._send("tool_end", tool="llm_call", model=model, usage=usage, cost_usd=cost_usd)

    def needs_you(self, message):
        self._send("needs_you", message=message)

    def done(self, answer=None):
        """Finished a task. `answer` is shown when you click the agent."""
        self._send("done", answer=answer)

    def end(self):
        self._send("end")
        _get_sender().flush()

    def __enter__(self):
        return self.start()

    def __exit__(self, *exc):
        self.end()
