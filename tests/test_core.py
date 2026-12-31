"""Tests for the logic that turns events into "where is each agent".

Run them with:  python3 -m unittest discover tests
"""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from webgentz_core import (  # noqa: E402
    BrandConfig, EventError, LayerConfig, Pricing, TranscriptReader, World, build_briefing, normalize_event,
    SLEEP_AFTER_SECONDS, STUCK_AFTER_SECONDS,
)

T0 = 1_800_000_000.0


def hook(event_name, session="s1", at=T0, **extra):
    """A Claude Code hook payload, as the hook script would send it."""
    return normalize_event({"session_id": session, "hook_event_name": event_name, "cwd": "/code/webgentz", **extra}, now=at)


def standard(event_name, session="s1", at=T0, **extra):
    """An event in the standard Webgentz format."""
    return normalize_event({"v": 1, "session_id": session, "event": event_name, **extra}, now=at)


class NormalizeEventTests(unittest.TestCase):
    def test_claude_code_names_become_standard_names(self):
        e = hook("PreToolUse", tool_name="Read", tool_input={"file_path": "/a/b.py"})
        self.assertEqual(e["event"], "tool_start")
        self.assertEqual(e["tool"], "Read")
        self.assertEqual(e["tool_input"], {"file_path": "/a/b.py"})

    def test_session_id_is_required(self):
        with self.assertRaisesRegex(EventError, "session_id"):
            normalize_event({"event": "start"})

    def test_unknown_event_is_rejected(self):
        with self.assertRaisesRegex(EventError, "event"):
            normalize_event({"session_id": "x", "event": "dance"})

    def test_bad_layer_is_rejected(self):
        with self.assertRaisesRegex(EventError, "layer"):
            normalize_event({"session_id": "x", "event": "start", "layer": "sky"})

    def test_bad_usage_is_rejected(self):
        with self.assertRaisesRegex(EventError, "usage"):
            normalize_event({"session_id": "x", "event": "tool_end", "usage": {"input": -3}})
        with self.assertRaisesRegex(EventError, "unknown key"):
            normalize_event({"session_id": "x", "event": "tool_end", "usage": {"prompt_tokens": 3}})

    def test_wrong_version_is_rejected(self):
        with self.assertRaisesRegex(EventError, "v1"):
            normalize_event({"session_id": "x", "event": "start", "v": 2})

    def test_long_tool_input_is_shortened(self):
        e = hook("PreToolUse", tool_name="Write", tool_input={"content": "x" * 5000})
        self.assertLessEqual(len(e["tool_input"]["content"]), 200)


class WhereIsTheAgentTests(unittest.TestCase):
    def setUp(self):
        self.world = World()

    def apply(self, event):
        agent, _ = self.world.apply(event)
        return agent

    def test_new_agent_arrives_idle(self):
        a = self.apply(hook("SessionStart"))
        self.assertEqual((a["status"], a["location"]), ("idle", "square"))
        self.assertEqual(a["name"], "webgentz-s1")
        self.assertEqual(a["agent_type"], "claude-code")

    def test_tools_send_agents_to_the_right_spot(self):
        cases = {
            "Read": "library", "Grep": "library", "WebSearch": "library",
            "Edit": "workshop", "Write": "workshop",
            "Bash": "forge", "Task": "barracks", "Agent": "barracks",
            "TodoWrite": "townhall", "mcp__gmail__search": "market", "SomethingNew": "square",
        }
        for tool, spot in cases.items():
            a = self.apply(hook("PreToolUse", tool_name=tool))
            self.assertEqual(a["location"], spot, tool)
            self.assertEqual(a["status"], "working")

    def test_tool_detail_describes_the_file(self):
        a = self.apply(hook("PreToolUse", tool_name="Read", tool_input={"file_path": "/x/y/server.py"}))
        self.assertEqual(a["detail"], "Read: server.py")

    def test_prompt_needs_you_done_and_end(self):
        a = self.apply(hook("UserPromptSubmit", prompt="fix the bug"))
        self.assertEqual((a["status"], a["location"], a["prompts"]), ("working", "townhall", 1))
        a = self.apply(hook("Notification", message="Claude needs your permission"))
        self.assertEqual((a["status"], a["location"]), ("needs_you", "townhall"))
        a = self.apply(hook("Stop"))
        self.assertEqual((a["status"], a["location"]), ("idle", "campfire"))
        a = self.apply(hook("SessionEnd"))
        self.assertEqual(a["status"], "gone")

    def test_resumed_session_comes_back(self):
        self.apply(hook("SessionStart"))
        self.apply(hook("PreToolUse", tool_name="Read"))
        self.apply(hook("SessionEnd"))
        a = self.apply(hook("SessionStart", source="resume", at=T0 + 60))
        self.assertEqual(a["status"], "idle")
        self.assertEqual(a["tool_counts"], {"Read": 1})  # history is kept
        self.assertEqual(a["recent"][-1]["text"], "Came back to the jungle")

    def test_working_agent_that_goes_quiet_is_stuck(self):
        self.apply(hook("PreToolUse", tool_name="Bash"))
        a = self.world.view(self.world.agents["s1"], now=T0 + STUCK_AFTER_SECONDS + 1)
        self.assertEqual(a["status"], "stuck")
        a = self.world.view(self.world.agents["s1"], now=T0 + 10)
        self.assertEqual(a["status"], "working")

    def test_resting_agent_falls_asleep_but_waiting_agent_does_not(self):
        self.apply(hook("Stop"))
        a = self.world.view(self.world.agents["s1"], now=T0 + SLEEP_AFTER_SECONDS + 1)
        self.assertEqual((a["status"], a["location"]), ("sleeping", "houses"))
        self.apply(hook("Notification", session="s2"))
        a = self.world.view(self.world.agents["s2"], now=T0 + SLEEP_AFTER_SECONDS * 5)
        self.assertEqual(a["status"], "needs_you")

    def test_gone_agents_are_forgotten_after_a_day(self):
        self.apply(hook("SessionEnd"))
        self.assertEqual(len(self.world.snapshot(now=T0 + 60)), 1)
        self.assertEqual(len(self.world.snapshot(now=T0 + 2 * 86400)), 0)

    def test_standard_event_sets_kind_name_and_layer(self):
        a = self.apply(standard("start", agent_type="gtm", name="sales-bot", layer="canopy"))
        self.assertEqual((a["agent_type"], a["name"], a["layer"]), ("gtm", "sales-bot", "canopy"))
        a = self.apply(standard("tool_start", tool="send_email", detail="to 20 leads"))
        self.assertEqual(a["detail"], "send_email: to 20 leads")


class TokenAndCostTests(unittest.TestCase):
    def setUp(self):
        self.pricing = Pricing(table={"claude-opus-5-5": {"input": 4, "output": 20, "cache_read": 0.4, "cache_write": 5}})
        self.world = World(pricing=self.pricing)

    def test_usage_is_added_up(self):
        self.world.apply(standard("start", model="claude-opus-5-5"))
        _, c1 = self.world.apply(standard("tool_end", usage={"input": 1000, "output": 500}))
        a, c2 = self.world.apply(standard("tool_end", usage={"input": 1000}))
        self.assertEqual(a["tokens"]["input"], 2000)
        self.assertEqual(a["tokens"]["output"], 500)
        self.assertAlmostEqual(c1["cost_usd"], (1000 * 4 + 500 * 20) / 1e6)
        self.assertAlmostEqual(c2["cost_usd"], 1000 * 4 / 1e6)
        self.assertAlmostEqual(a["cost_usd"], c1["cost_usd"] + c2["cost_usd"])

    def test_running_totals_replace_and_only_the_increase_is_charged(self):
        self.world.apply(standard("start", model="claude-opus-5-5"))
        self.world.apply(standard("tool_end", tokens={"input": 100, "output": 10}))
        a, change = self.world.apply(standard("tool_end", tokens={"input": 150, "output": 10}))
        self.assertEqual(a["tokens"]["input"], 150)
        self.assertEqual(change["tokens"]["input"], 50)
        self.assertEqual(change["tokens"]["output"], 0)

    def test_reported_cost_wins(self):
        a, change = self.world.apply(standard("tool_end", usage={"input": 10}, cost_usd=0.5))
        self.assertEqual(change["cost_usd"], 0.5)

    def test_unknown_model_marks_cost_unknown(self):
        a, change = self.world.apply(standard("tool_end", model="mystery-1", usage={"input": 10}))
        self.assertEqual(change["cost_usd"], 0)
        self.assertFalse(a["cost_known"])

    def test_longest_price_prefix_wins(self):
        p = Pricing(table={"claude-opus": {"input": 1}, "claude-opus-5-5": {"input": 4}})
        self.assertEqual(p.price_for("claude-opus-5-5")["input"], 4)
        self.assertEqual(p.price_for("claude-opus-4-8")["input"], 1)
        self.assertIsNone(p.price_for("gpt-9"))


def assistant_line(msg_id, inp, out, model="claude-opus-5-5"):
    return json.dumps({"type": "assistant", "message": {"id": msg_id, "model": model,
                       "usage": {"input_tokens": inp, "output_tokens": out,
                                 "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0}}}) + "\n"


class TranscriptTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "abc.jsonl")

    def tearDown(self):
        self.dir.cleanup()

    def test_each_message_is_counted_once(self):
        with open(self.path, "w") as f:
            f.write(assistant_line("m1", 10, 5))
            f.write(assistant_line("m1", 10, 5))  # same reply split over two lines
            f.write(json.dumps({"type": "user", "message": {"content": "hi"}}) + "\n")
            f.write(assistant_line("m2", 3, 2))
        tokens, model = TranscriptReader().totals(self.path)
        self.assertEqual((tokens["input"], tokens["output"]), (13, 7))
        self.assertEqual(model, "claude-opus-5-5")

    def test_reads_only_new_lines_and_waits_for_complete_lines(self):
        reader = TranscriptReader()
        with open(self.path, "w") as f:
            f.write(assistant_line("m1", 10, 5))
        self.assertEqual(reader.totals(self.path)[0]["input"], 10)
        line = assistant_line("m2", 7, 1)
        with open(self.path, "a") as f:
            f.write(line[:20])  # half-written line
        self.assertEqual(reader.totals(self.path)[0]["input"], 10)
        with open(self.path, "a") as f:
            f.write(line[20:])
        self.assertEqual(reader.totals(self.path)[0]["input"], 17)

    def test_helper_agent_transcripts_are_added(self):
        with open(self.path, "w") as f:
            f.write(assistant_line("m1", 10, 5))
        helpers = os.path.join(self.dir.name, "abc", "subagents")
        os.makedirs(helpers)
        with open(os.path.join(helpers, "agent-1.jsonl"), "w") as f:
            f.write(assistant_line("h1", 100, 50, model="claude-haiku-4-5"))
        tokens, model = TranscriptReader().totals(self.path)
        self.assertEqual((tokens["input"], tokens["output"]), (110, 55))
        self.assertEqual(model, "claude-opus-5-5")  # the main agent's model

    def test_missing_file_counts_nothing(self):
        tokens, model = TranscriptReader().totals(os.path.join(self.dir.name, "nope.jsonl"))
        self.assertEqual(sum(tokens.values()), 0)
        self.assertIsNone(model)

    def test_world_reads_tokens_from_the_transcript(self):
        with open(self.path, "w") as f:
            f.write(assistant_line("m1", 10, 5))
        world = World()
        a, change = world.apply(hook("PostToolUse", tool_name="Read", transcript_path=self.path))
        self.assertEqual(a["tokens"]["input"], 10)
        self.assertEqual(a["model"], "claude-opus-5-5")
        self.assertEqual(change["tokens"]["input"], 10)


class LayerConfigTests(unittest.TestCase):
    def test_folders_map_to_layers(self):
        cfg = LayerConfig(data={"default_layer": "roots", "layers": {"Sales": "canopy", "app": "understory"}})
        self.assertEqual(cfg.layer_for("/Users/ian/code/sales-bot"), "canopy")
        self.assertEqual(cfg.layer_for("/Users/ian/code/my-app"), "understory")
        self.assertEqual(cfg.layer_for("/Users/ian/code/terraform"), "roots")

    def test_default_is_understory(self):
        self.assertEqual(LayerConfig().layer_for("/anything"), "understory")


class AnswerAndOpenTests(unittest.TestCase):
    def test_the_last_reply_in_the_transcript_becomes_the_answer(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "s.jsonl")
            with open(path, "w") as f:
                for i, content in enumerate([[{"type": "text", "text": "Looking now."}],
                                             [{"type": "text", "text": "All 12 tests pass."}],
                                             [{"type": "tool_use", "name": "Bash"}]]):
                    f.write(json.dumps({"type": "assistant", "message": {
                        "id": f"m{i}", "content": content, "usage": {"input_tokens": 1}}}) + "\n")
            world = World()
            world.apply(hook("UserPromptSubmit", prompt="run the tests", transcript_path=path))
            agent, _ = world.apply(hook("Stop", at=T0 + 90, transcript_path=path))
        self.assertEqual(agent["answer"], "All 12 tests pass.")
        self.assertEqual((agent["task_started"], agent["finished_at"]), (T0, T0 + 90))

    def test_a_new_prompt_clears_the_old_answer(self):
        world = World()
        world.apply(standard("done", answer="Report written."))
        agent, _ = world.apply(standard("prompt", prompt="again"))
        self.assertEqual(agent["answer"], "")
        self.assertIsNone(agent["finished_at"])

    def test_open_is_checked_and_remembered(self):
        world = World()
        world.apply(standard("start", open={"app": "Terminal", "tty": "/dev/ttys003"}))
        agent, _ = world.apply(standard("prompt", prompt="hi"))
        self.assertEqual(agent["open"], {"app": "Terminal", "tty": "/dev/ttys003"})
        for bad in ({"app": "Calculator; rm -rf"}, {"tty": "/etc/passwd"}, {"url": "file:///etc/passwd"},
                    {"url": "javascript:alert(1)"}, "Terminal"):
            with self.assertRaises(EventError):
                standard("start", open=bad)


class HookTests(unittest.TestCase):
    def test_the_hook_says_which_app_it_runs_in(self):
        from webgentz_hook import where_am_i
        self.assertEqual(where_am_i({"__CFBundleIdentifier": "com.microsoft.VSCode"}), {"app": "Visual Studio Code"})
        self.assertEqual(where_am_i({"TERM_PROGRAM": "unknown"}), {})

    def test_claude_code_helper_type_does_not_change_the_animal(self):
        from webgentz_hook import transform
        e = normalize_event(transform({"session_id": "s", "hook_event_name": "PreToolUse",
                                       "tool_name": "Bash", "agent_type": "general-purpose"}))
        self.assertEqual(e["agent_type"], "claude-code")


class OddEventNameTests(unittest.TestCase):
    def test_a_list_or_object_as_the_event_name_is_an_event_error(self):
        for raw in ({"session_id": "a", "event": ["start"]},
                    {"session_id": "a", "hook_event_name": {"x": 1}}):
            with self.assertRaises(EventError):
                normalize_event(raw)



class ApprovalTextTests(unittest.TestCase):
    def test_approval_text_names_the_agent_and_its_request(self):
        w = World()
        w.apply(normalize_event({"session_id": "s1", "event": "needs_you", "name": "api-server", "message": "Run tests?"}))
        self.assertEqual(w.approval_text("s1", True), "Approved api-server: Run tests?")
        self.assertEqual(w.approval_text("s1", False), "Denied api-server: Run tests?")
        self.assertEqual(w.approval_text("ghost", True, "demo-ant"), "Approved demo-ant")
        self.assertEqual(w.approval_text("ghost", False), "Denied ghost")


BRANDS_FILE = Path(__file__).resolve().parent.parent / "brands.json"


class BrandCreatureTests(unittest.TestCase):
    """Each AI brand is one family of animals; agents differ by species and colour."""

    def setUp(self):
        self.brands = BrandConfig(str(BRANDS_FILE))
        self.world = World(layers=LayerConfig(data={}), pricing=Pricing(table={}), brands=self.brands)

    def arrive(self, session, **extra):
        agent, _ = self.world.apply(standard("start", session=session, **extra))
        return agent

    def test_the_shipped_brands_file_is_valid(self):
        data = json.loads(BRANDS_FILE.read_text())
        cleaned = BrandConfig(data=data).data
        self.assertEqual(set(cleaned["brands"]), set(data["brands"]))
        for key, fam in data["families"].items():
            self.assertEqual(cleaned["families"][key]["species"], fam["species"], f"{key} names an animal the jungle cannot draw")

    def test_brand_comes_from_agent_type(self):
        self.assertEqual(self.arrive("a", agent_type="claude-code")["family"], "bugs")
        self.assertEqual(self.arrive("b", agent_type="grok")["family"], "birds")
        self.assertEqual(self.arrive("c", agent_type="codex")["brand"], "openai")
        self.assertEqual(self.arrive("d", agent_type="gemini")["family"], "frogs")

    def test_claude_code_is_an_ant_and_claude_chat_a_butterfly(self):
        self.assertEqual(self.arrive("a", agent_type="claude-code")["species"], "ant")
        self.assertEqual(self.arrive("b", agent_type="claude-chat")["species"], "butterfly")

    def test_a_role_type_takes_its_brand_from_the_model(self):
        agent = self.arrive("s", agent_type="gtm")
        self.assertEqual(agent["brand"], "unknown")
        self.assertEqual(agent["brand_label"], "Unknown")
        self.assertEqual(agent["family"], "mammals")  # the fallback family
        agent, _ = self.world.apply(standard("tool_end", session="s", model="grok-4-fast"))
        self.assertEqual((agent["brand"], agent["family"]), ("grok", "birds"))
        agent, _ = self.world.apply(standard("tool_end", session="s", model="gpt-5.2"))
        self.assertEqual(agent["brand"], "openai")

    def test_the_brand_field_wins(self):
        agent = self.arrive("s", agent_type="python", brand="Gemini", model="claude-sonnet-5-5")
        self.assertEqual((agent["brand"], agent["brand_label"]), ("gemini", "Gemini"))

    def test_a_brand_with_no_settings_keeps_its_name_and_uses_the_fallback_family(self):
        agent = self.arrive("s", agent_type="python", brand="DeepSeek")
        self.assertEqual((agent["brand"], agent["brand_label"], agent["family"]), ("deepseek", "Deepseek", "mammals"))

    def test_look_is_kept_for_the_agents_life(self):
        first = self.arrive("s", agent_type="grok")
        look = (first["species"], first["creature_color"])
        for name in ("prompt", "tool_start", "done"):
            agent, _ = self.world.apply(standard(name, session="s", tool="Read"))
            self.assertEqual((agent["species"], agent["creature_color"]), look)

    def test_agents_of_one_brand_do_not_look_the_same(self):
        looks = {(a["species"], a["creature_color"])
                 for a in (self.arrive(f"claude-{i}", agent_type="claude-code") for i in range(8))}
        self.assertEqual(len(looks), 8)  # all ants, eight different colours

    def test_the_same_session_gets_the_same_look_every_time(self):
        other = World(layers=LayerConfig(data={}), pricing=Pricing(table={}), brands=self.brands)
        a = self.arrive("same-id", agent_type="grok")
        b, _ = other.apply(standard("start", session="same-id", agent_type="grok"))
        self.assertEqual((a["species"], a["creature_color"]), (b["species"], b["creature_color"]))

    def test_mistakes_in_the_file_are_skipped(self):
        cfg = BrandConfig(data={
            "fallback_family": "nope",
            "families": {"bugs": {"species": ["ant", "dragon"]}, "bad": {"species": ["dragon"]}},
            "brands": {"x": {"family": "bad", "agent_types": ["x"], "colors": ["red", "#123456"]}, "y": "oops"},
        })
        self.assertEqual(cfg.data["families"], {"bugs": {"label": "bugs", "species": ["ant"]}})
        self.assertEqual(cfg.data["brands"]["x"]["family"], "bugs")
        self.assertEqual(cfg.data["brands"]["x"]["colors"], ["#123456"])
        self.assertNotIn("y", cfg.data["brands"])

    def test_a_broken_file_falls_back_and_a_fixed_file_is_picked_up(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "brands.json")
            with open(path, "w") as f:
                f.write("{ not json")
            cfg = BrandConfig(path)
            self.assertEqual(cfg.brand_for("grok"), "unknown")
            with open(path, "w") as f:
                json.dump({"families": {"birds": {"species": ["owl"]}},
                           "brands": {"grok": {"family": "birds", "agent_types": ["grok"]}}}, f)
            os.utime(path, (T0, T0))
            self.assertEqual(cfg.brand_for("grok"), "grok")
            self.assertEqual(cfg.creature("grok", "grok", 7)["species"], "owl")


class BriefingTests(unittest.TestCase):
    def setUp(self):
        self.agents = [
            {"id": "a", "project": "webgentz", "status": "needs_you",
             "detail": "Claude needs your permission to use Bash", "last_seen": T0 - 600},
            {"id": "b", "project": "thesis", "status": "idle", "last_seen": T0 - 3000,
             "answer": "## Done\nI cleaned the panel data and ran the regressions. All four converged."},
            {"id": "c", "project": "site", "status": "working", "detail": "Edit: index.html", "last_seen": T0},
            {"id": "h", "project": "webgentz", "status": "idle", "helper_type": "Explore", "last_seen": T0},
        ]
        self.events = [
            {"session_id": "b", "event": "prompt", "prompt": "Clean the panel data", "received": T0 - 9000},
            {"session_id": "b", "event": "done", "received": T0 - 3000},
            {"session_id": "a", "event": "prompt", "prompt": "Add a briefing", "received": T0 - 7000},
            {"session_id": "a", "event": "prompt", "prompt": "Make it nicer", "received": T0 - 5000},
            {"session_id": "h", "event": "done", "helper_type": "Explore", "received": T0 - 4000},
        ]

    def brief(self, **kw):
        args = dict(now=T0, since=T0 - 12 * 3600, local_hour=8, today="2026-12-31", yesterday="2026-12-30")
        args.update(kw)
        return build_briefing(kw.pop("agents", self.agents), kw.pop("events", self.events), **{
            k: v for k, v in args.items() if k not in ("agents", "events")})

    def test_lists_what_needs_you_finished_and_running(self):
        b = self.brief()
        self.assertEqual([i["id"] for i in b["items"]["needs_you"]], ["a"])
        self.assertEqual([i["id"] for i in b["items"]["finished"]], ["b"])
        self.assertEqual([i["id"] for i in b["items"]["working"]], ["c"])
        self.assertEqual(b["headline"], "One agent needs you, one job finished while you were away "
                                        "and one agent is still working.")

    def test_finished_job_reads_naturally(self):
        b = self.brief()
        f = b["items"]["finished"][0]
        self.assertEqual(f["task"], "Clean the panel data")
        self.assertEqual(f["minutes"], 100)
        self.assertEqual(f["summary"], "I cleaned the panel data and ran the regressions.")
        self.assertIn("thesis finished \u201cClean the panel data\u201d after about 2 hours.", b["speech"])

    def test_helpers_are_left_out(self):
        b = self.brief()
        ids = [i["id"] for group in ("needs_you", "finished", "working") for i in b["items"][group]]
        self.assertNotIn("h", ids)

    def test_old_jobs_are_not_news(self):
        b = self.brief(since=T0 - 1000)
        self.assertEqual(b["items"]["finished"], [])

    def test_on_your_mind_and_notes(self):
        notes = [{"author": "you", "text": "call the bank", "received": T0 - 100},
                 {"author": "Approved", "text": "Approved x", "received": T0 - 50}]
        b = self.brief(notes=notes)
        self.assertEqual(b["items"]["on_your_mind"][0]["project"], "webgentz")
        self.assertEqual(b["items"]["on_your_mind"][0]["latest"], "Make it nicer")
        self.assertEqual([n["text"] for n in b["items"]["notes"]], ["call the bank"])

    def test_spend_compares_yesterday_with_a_usual_day(self):
        daily = [{"day": "2026-12-30", "cost_usd": 4.0}, {"day": "2026-12-29", "cost_usd": 2.0},
                 {"day": "2026-12-28", "cost_usd": 2.0}, {"day": "2026-12-31", "cost_usd": 0.5}]
        b = self.brief(daily_rows=daily)
        self.assertEqual(b["spend"], {"today": 0.5, "yesterday": 4.0, "week_average": 2.0})
        self.assertIn("Yesterday cost $4.00, about double your usual day.", b["paragraphs"])

    def test_greeting_by_time_and_name(self):
        self.assertEqual(self.brief(name="Ian")["greeting"], "Good morning, Ian.")
        self.assertEqual(self.brief(local_hour=15)["greeting"], "Good afternoon.")
        self.assertEqual(self.brief(local_hour=21)["greeting"], "Good evening.")

    def test_quiet_night(self):
        b = build_briefing([], [], now=T0, local_hour=7)
        self.assertEqual(b["headline"], "All quiet. Nothing is waiting on you.")
        self.assertEqual(b["paragraphs"], [])
        self.assertTrue(b["speech"].startswith("Good morning."))


if __name__ == "__main__":
    unittest.main()
