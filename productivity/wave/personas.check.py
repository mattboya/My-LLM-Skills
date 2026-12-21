# Checks personas.py on a throwaway copy of the state.   python3 personas.check.py
import json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
T = tempfile.mkdtemp(prefix="wave-personas-check-")
STATE, MODELS = os.path.join(T, "personas.json"), os.path.join(T, "models.json")
with open(os.path.join(HERE, "personas.json")) as f:
    REAL = json.load(f)


def dump(path, value):
    with open(path, "w") as f:
        json.dump(value, f)
    return path


def fresh(**more):
    dump(STATE, {**REAL, "mid": {h: {"small": 0, "specified": 0} for h in REAL["tiers"]}, "moves": [], "waves": [], **more})


def state():
    with open(STATE) as f:
        return json.load(f)


def run(*argv, ok=True):
    r = subprocess.run([sys.executable, os.path.join(HERE, "personas.py"), *argv, "--state", STATE, "--codex-models", MODELS], capture_output=True, text=True)
    assert (r.returncode == 0) == ok, (argv, r.returncode, r.stdout, r.stderr)
    return r


def model(slug, visibility="list", levels=("low", "medium", "high", "xhigh", "max", "ultra")):
    return {"slug": slug, "visibility": visibility, "supported_reasoning_levels": [{"effort": e} for e in levels]}


def unit(row="small", tier="mid", review=None, miss=None, **more):
    return {"unit": "U", "row": row, "tier": tier, "built": True, "reviewed": review is not None, "firstReview": review, "fixRounds": int(review == "fail"),
            "tests": 2, "misses": [{"source": "J1", "severity": miss, "title": "loses the draft"}] if miss else [], "gateBreaks": 0, **more}


def card(*units, mid="sonnet", lean=False):
    return dump(os.path.join(T, "card.json"), {"scorecard": {"lean": lean, "effort": "xhigh", "models": {"top": "opus", "mid": mid}, "units": list(units),
                "gates": {"light": 3, "rechecked": 1, "cleared": 1}, "rescue": {"items": 1, "solved": 1}}})


def record(wave, *units, harness="claude", **kw):
    return run("record", "--harness", harness, "--wave", wave, "--scorecard", card(*units, **kw)).stdout


# Each harness gets models it can use, by role rather than by version.
fresh()
dump(MODELS, {"models": [model("gpt-6.3-astra"), model("gpt-6.10-astra"), model("gpt-7-astra", "hide"), model("gpt-6-sol"), model("gpt-6.2-sol"), model("gpt-6-luna")]})
a = json.loads(run("args", "--harness", "claude").stdout)
assert a["tiers"] == {"top": {"model": "opus"}, "mid": {"model": "sonnet"}, "light": {"model": "haiku"}, "rescue": {"model": "fable"}} and a["midRows"] == ["small", "specified"] and a["reviewOneIn"] == 4, a
a = json.loads(run("args", "--harness", "codex").stdout)["tiers"]
assert a["top"]["model"] == "gpt-6.10-astra" and a["mid"]["model"] == "gpt-6.2-sol" and a["light"]["model"] == "gpt-6-luna", a   # newest listed: 6.10 > 6.3, hidden skipped
assert a["rescue"] == {"model": "gpt-6.10-astra", "effort": "max"}, a
a = json.loads(run("args", "--harness", "antigravity").stdout)["tiers"]
assert a["top"]["model"] == "inherit" and a["mid"]["model"] == "pro" and a["light"]["model"] == "flash" and a["rescue"] is None, a
print("ok args: Claude aliases, Codex's newest listed model per family, Antigravity tiers")

# A family Codex no longer lists falls back to the top model and says so; it never guesses a name.
dump(MODELS, {"models": [model("gpt-6.3-astra", levels=("low", "high", "xhigh"))]})
r = run("args", "--harness", "codex")
a = json.loads(r.stdout)
assert set(a["tiers"]) == {"top", "rescue"} and a["midRows"] == [] and "sol" in r.stderr and "luna" in r.stderr, (a, r.stderr)
assert a["tiers"]["rescue"]["effort"] == "xhigh", a   # the highest level this model has
os.remove(MODELS)
r = run("args", "--harness", "codex")
assert json.loads(r.stdout)["tiers"]["top"] == {"model": "inherit"} and r.stderr, r.stdout
print("ok fallback: a missing family runs on top, a missing model list inherits")

# A serious miss moves only its row up, in its own harness.
fresh()
out = record("w1", unit(review="pass"), unit("specified"), unit(miss="high"), unit("sensitive", "top", "fail"))
s = state()
assert list(s["mid"]["claude"]) == ["specified"] and set(s["mid"]["codex"]) == {"small", "specified"}, s["mid"]
assert s["moves"][-1]["row"] == "small" and s["moves"][-1]["to"] == "top" and "loses the draft" in s["moves"][-1]["why"] and "Moved up" in out, (s["moves"], out)
assert s["waves"][0]["rows"]["sensitive"] == {"tier": "top", "units": 1, "reviewed": 1, "failed": 1, "fixRounds": 1, "high": 0, "medium": 0, "gateBreaks": 0}, s["waves"][0]
fresh()
record("w1", unit(miss="medium"), unit("cross", "top", miss="high"))
assert set(state()["mid"]["claude"]) == {"small", "specified"} and not state()["moves"], "a medium, or a top-model unit's miss, moves nothing"
print("ok serious miss: moves its row up at once, in that harness only")

# A bad first-review rate moves up once there are 8 reviews: 3 of 8 is over 29%, 2 of 8 is not.
fresh()
record("w1", *[unit(review="fail")] * 3, *[unit(review="pass")] * 4)
assert not state()["moves"], "7 reviews decide nothing"
out = record("w2", unit("specified", review="pass"))
assert [m["row"] for m in state()["moves"]] == ["small"] and "specified" in state()["mid"]["claude"], (state()["moves"], out)
fresh()
out = record("w1", *[unit(review="fail")] * 2, *[unit(review="pass")] * 6)
assert not state()["moves"] and "Suggest" not in out, out
fresh()
record("w1", *[unit(built=False)] * 3, unit(built=None), *[unit(review="pass")] * 5)
assert state()["waves"][0]["rows"]["small"]["reviewed"] == 8 and [m["row"] for m in state()["moves"]] == ["small"], "a unit the builder gave up on is a failure; one whose agent died (a usage limit) is not"
print("ok bad rate: needs 8 reviews, moves the rows that failed")

# Moving down is only ever suggested, and the user's yes starts the evidence again.
fresh()
out = record("w1", *[unit(review="pass")] * 7, unit("specified", review="fail"))
assert "Suggest" in out and "cross" in out and "cross" not in state()["mid"]["claude"], out
run("move", "cross", "mid", "--harness", "claude", "--why", "Matt said yes")
assert state()["mid"]["claude"]["cross"] == 1 and state()["moves"][-1]["why"] == "Matt said yes"
fresh()
record("w1", unit(miss="high"))
run("move", "small", "mid", "--harness", "claude", "--why", "Matt said yes")
record("w2", unit(review="pass"))
assert "small" in state()["mid"]["claude"], "a miss from before the user's yes is not held against the row again"
for row in ("sensitive", "max", "tiny"):
    run("move", row, "mid", "--harness", "claude", "--why", "x", ok=False)
print("ok moving down: suggested, done only by move, never for sensitive or max")

# A new mid model starts with a clean record; lean runs and repeats don't count.
fresh()
record("w1", *[unit(review="fail")] * 3, *[unit(review="pass")] * 4, mid="gpt-6.2-sol", harness="codex")
out = record("w2", unit(review="pass"), mid="gpt-7-sol", harness="codex")
assert not state()["moves"] and "1 of 8" in out, out
fresh()
record("w1", unit(miss="high"), lean=True)
assert not state()["moves"]
run("record", "--harness", "claude", "--wave", "w1", "--scorecard", card(unit()), ok=False)
assert len(state()["waves"]) == 1
print("ok record: evidence follows the model; lean runs move nothing; a wave is recorded once")

# The cost ledger names Claude's real mid model and prices each builder.
fresh()
ledger = os.path.join(T, "w.cost.md")
with open(ledger, "w") as f:
    f.write("x\n\n```json\n" + json.dumps({"total": 100, "saved": 5, "roles": {"impl": {"models": {"claude-opus-5-5": {"n": 2, "cost": 8}, "claude-sonnet-5-5": {"n": 4, "cost": 8}}}}}) + "\n```\n")
out = run("record", "--harness", "claude", "--wave", "w1", "--scorecard", card(unit()), "--cost", ledger, "--hours", "3.5").stdout
w = state()["waves"][0]
assert w["models"]["mid"] == "claude-sonnet-5-5" and w["hours"] == 3.5 and w["cost"]["build"]["claude-sonnet-5-5"] == 2 and "$2.00" in out and "$4.00" in out, (w, out)
print("ok cost: a build's price per model, from wave-cost.py's ledger")

# The shipped state and the page people read agree.
with open(os.path.join(HERE, "personas.md")) as f:
    page = f.read()
for h, tiers in REAL["tiers"].items():
    for t in filter(None, tiers.values()):
        word = t.get("model") or t["family"]
        assert re.search(r"\b" + word + r"\b", page, re.I), f"personas.md does not name {h}'s {word}"
print("ok page: personas.md names every model family the state uses")
