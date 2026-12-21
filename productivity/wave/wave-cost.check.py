# Runs wave-cost.py on made-up transcripts.   python3 wave-cost.check.py
import json, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
T = tempfile.mkdtemp(prefix="wave-cost-check-")
SUB = os.path.join(T, "s1", "subagents", "workflows", "wf_1")
os.makedirs(SUB)


def transcript(path, model, usages):
    with open(path, "w") as f:
        for i, u in enumerate(usages):
            f.write(json.dumps({"type": "assistant", "timestamp": f"2026-12-21T10:{i:02d}:00Z",
                                "message": {"id": f"{os.path.basename(path)}-{i}", "model": model, "usage": u}}) + "\n")


def worker(n, label, model, usages):
    with open(os.path.join(SUB, f"agent-{n}.meta.json"), "w") as f:
        json.dump({"description": label}, f)
    transcript(os.path.join(SUB, f"agent-{n}.jsonl"), model, usages)


M = 1_000_000
OUT = {"input_tokens": 0, "output_tokens": M}                # a million output tokens
READ = {"input_tokens": 0, "output_tokens": 0, "cache_read_input_tokens": M}
transcript(os.path.join(T, "s1.jsonl"), "claude-opus-5-5", [OUT])                    # $20
worker(1, "impl:U1", "claude-opus-5-5", [OUT, READ])                                 # $20.20
worker(2, "impl:U2", "claude-sonnet-5-5", [OUT, READ])                               # $10.10, not $10.20
worker(3, "lane-gates:U1", "claude-haiku-5-5", [{"input_tokens": 50_000, "output_tokens": 100_000}])   # short prompt: $0.055
worker(4, "lane-gates:U2", "claude-haiku-5-5", [{"input_tokens": 200_000, "output_tokens": 100_000}])  # over 100k: $0.35
worker(5, "close:U1", "claude-fable-5-2", [OUT])                                     # $40, not Opus's $20
worker(6, "review:U1", "claude-opus-9", [OUT])                                       # no price yet: priced as the top model, and said so
ledger = os.path.join(T, "w.cost.md")
r = subprocess.run([sys.executable, os.path.join(HERE, "helpers", "wave-cost.py"), "--session", "s1", "--project-dir", T, "--ledger", ledger],
                   capture_output=True, text=True)
assert r.returncode == 0, r.stderr
with open(ledger) as f:
    d = json.loads(f.read().split("```json\n")[1].split("\n```")[0])


def cost(role, model):
    return round(d["roles"][role]["models"][model]["cost"], 3)


assert cost("impl", "claude-opus-5-5") == 20.2 and cost("impl", "claude-sonnet-5-5") == 10.1, d["roles"]["impl"]
assert cost("lane-gates", "claude-haiku-5-5") == round(0.055 + 0.35, 3), d["roles"]["lane-gates"]
assert cost("close", "claude-fable-5-2") == 40.0, d["roles"]["close"]
assert d["roles"]["impl"]["models"]["claude-sonnet-5-5"]["n"] == 1
print("ok prices: Sonnet 5.5 cache reads, Haiku 5.5 by prompt length, Fable 5.2, per role and model")

# What the cheaper models saved: the same tokens at the top model's price. Fable's extra cost is not a saving.
want = (20.2 - 10.1) + (0.05 * 4 + 0.1 * 20 - 0.055) + (0.2 * 4 + 0.1 * 20 - 0.35)
assert abs(d["saved"] - want) < 0.001, (d["saved"], want)
assert "claude-sonnet-5-5" in r.stdout and "less than the same tokens on" in r.stdout, r.stdout
assert "No price for claude-opus-9" in r.stdout, r.stdout
print("ok report: saving against the top model, cost by model, unpriced models named")

# A ledger from before personas still works as --prev.
old = os.path.join(T, "old.cost.md")
with open(old, "w") as f:
    f.write("x\n\n```json\n" + json.dumps({"session": "s0", "total": 50, "units": 2, "perUnit": 25, "agents": 3, "roles": {"impl": {"n": 2, "cost": 30, "perUnit": 15}}}) + "\n```\n")
r = subprocess.run([sys.executable, os.path.join(HERE, "helpers", "wave-cost.py"), "--session", "s1", "--project-dir", T, "--prev", old], capture_output=True, text=True)
assert r.returncode == 0 and "Last run: $25.0 a unit" in r.stdout, r.stderr
print("ok prev: an older ledger still compares")
