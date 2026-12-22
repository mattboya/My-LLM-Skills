# My LLM Skills

Skills I've written for Claude Code and Codex, grouped by area. In Codex, type `$queue` / `$wave` instead of `/queue` / `/wave`.

| Skill | What it does |
|---|---|
| [`productivity/queue`](productivity/queue) | `/queue`: spec a fix or feature from the code into a project's `WORK_QUEUE.md`, plus summary, time-fit, quick-wins, promote, effort, unblock and stakeholder-answer commands. |
| [`productivity/wave`](productivity/wave) | `/wave`: build everything in the queue's Ready section as one parallel, test-first, adversarially reviewed batch. |
| [`productivity/where`](productivity/where) | `/where`: one thread's status: what it was about, whether its work shipped, and whether the thread is safe to close. |
| [`gamedev/blender-bpy`](gamedev/blender-bpy) | Rules for fast headless Blender (`bpy`/`bmesh`) scripts and AI-mesh cleanup: no `bpy.ops` in loops, NumPy `foreach_get`/`foreach_set`, UV-safe decimation, Blender 4.1+ smoothing, one-process batching, image prep for image-to-3D, `UCX_` collision hulls. |
| [`gamedev/sculta`](gamedev/sculta) | Build props from primitives with [Sculta](https://github.com/wrong-nebula/sculta) instead of headless Blender: booleans, GLB export, authored `UCX_` colliders and 2x2 previews in 5–12 ms per prop (measured). Install steps for macOS, Linux and Windows, the pipe language, MCP setup, and which tasks stay in Blender (AI-mesh cleanup, hulls of existing meshes). Needs the `sculta` binary (GPL-3.0, not in this repo). |
| [`gamedev/rtx3090-image-to-3d`](gamedev/rtx3090-image-to-3d) | Turn a concept image into a game-ready prop (FBX/GLB, LODs, `UCX_` collision, textures) through the local image-to-3D server at `F:\Code\ai-3d-pipeline` on the RTX 3090: check the server, prep the image, submit, monitor, verify. Set up for one PC; see [on another computer](#rtx3090-image-to-3d-on-another-computer). |
| [`gamedev/3d-asset-batch`](gamedev/3d-asset-batch) | `/3d-asset-batch`: Phase 1 bulk 3D asset generator (for GPT-6.1 Sol `xhigh`). Auto-detects Unreal/Unity/Godot, asks interactive setup questions once into `.3d-pipeline.json`, groups GPU jobs by model (`trellis2` vs `hunyuan3d`), runs `verify_assets.py`, renders 2x2 QA contact sheets, and writes `batch_manifest.json`. |
| [`gamedev/3d-asset-qa`](gamedev/3d-asset-qa) | `/3d-asset-qa`: Phase 2 visual QA & surgical repair (for Claude Opus 5.5 `xhigh`). Audits `qa_renders/` against concept art and runs single-process headless Blender (`bpy`/`bmesh`) repairs for 90° facing offsets, metallic blowouts, micro-tunnel LOD stalls, and `UCX_` collision hulls. |

`/queue`, `/wave`, `/3d-asset-batch`, and `/3d-asset-qa` are manual-only: they run when you type them, never on their own. `/where` is read-only, so it also runs when you ask where a thread stands. `blender-bpy` is reference rules, and loads on its own when a task involves Blender scripting or 3D asset cleanup. `sculta` loads on its own when you model a prop from primitives or ask for Sculta. `rtx3090-image-to-3d` loads on its own when you ask for a 3D model from an image; it needs the pipeline's server running (`start_server.bat`), and the skill starts it if it is down.

Every skill answers `help`: type `/<skill> help` (for example `/queue help`, `/wave help`, `/handoff help`, `/where help`) to list what it can do. Help starts nothing and changes nothing. In Codex, type `$queue help` and so on.

## How the two fit together

`/queue` fills a project's work queue, and `/wave` empties it.

```
 "this is broken" / "I want X"
            │
            ▼
   /queue <what>  ──spec from the code──▶  WORK_QUEUE.md (git root; in git for personal repos)
                                             ## Ready     what /wave builds next
                                             ## Waiting   blocked on something outside the code
                                             ## Later     parked
            │
   /queue summary · fit · quick · promote · unblock      (size, choose and move work)
            │
            ▼
   /wave  ──plan──▶ one go/no-go ──▶ parallel lanes (test-first, reviewed) ──▶ handoff
            │                                                                    │
            │      shipped entries deleted, leftovers back to Later or Ready ◀───┘
            ▼
   stakeholder page (decisions the code couldn't settle) ──▶ /queue answers
```

- **Queue entries are specced from the code**, not from the report: real file paths (tests included), `file:line` evidence and a "Done when", so an agent can build each one unattended.
- **Decisions the code can't settle** (product, wording, design, cost, legal) aren't asked in chat. The entry gets a recommended answer and a `🔴 Decision open` block. Those questions, and the decisions each wave made, live on one open-questions page per queue, at one link. A question stays there until it's answered, settled by later work, or no longer applies, and the answers flow back with `/queue answers`.
- **Planning tools:** `/queue summary` gives one line per item and the time to finish; `fit <window>` picks what one run finishes before a deadline; `quick` pulls small, unrelated fixes into one lean run; `promote` moves Later items that fit the next wave into Ready and shows which model builds each one. All of these use `estimate.py`, which learns from past runs: every `/wave` handoff adds its real hours and cost to `waves.json`, and the next estimate uses them.
- **Only `/wave land` pushes.** It pushes the finished wave as one branch and opens one PR, with the wave's summary as its description, so CI runs once on the whole wave. You merge it, and a second `/wave land` moves the tickets. Nothing merges for you. `/wave plan` shows the estimate (hours, and weekly usage from the planned units) and stops; `/wave auto` runs unattended, and picks up that plan; `/wave lean` skips reviews for about a third of the usage.
- **Tests go on the cheapest layer that can fail,** because every committed test runs on every CI push. A CI browser test is only for a user path that protects data, money, access or a sent message. Layout and motion checks are red-first proofs that stay out of the commit. Each wave reports its suites' test counts and minutes before and after.

- **Each agent runs on the cheapest model that holds the quality bar.** Every reviewer and fixer uses the best model; easy builds go to a mid model, and running the gates and filing tickets to a light one, in Claude, Codex and Antigravity. Each wave logs how the cheaper models did, and a kind of work they do badly goes back to the best model by itself. See [personas](productivity/wave/personas.md).
- **Long jobs hand off instead of dying.** `/handoff` (and `/wave`, between its phases) checks the usage left with `quota.py`. Near 5% it finishes the chunk, writes `HANDOFF.md`, and stops, so you can open Claude, Codex or Gemini and say "continue from HANDOFF.md". When only the 5-hour limit is low and it resets within the hour, it waits instead.

Each skill's README has the full command list and file guide: [queue](productivity/queue/README.md), [wave](productivity/wave/README.md).

## Repo layout

```
productivity/
  queue/                    /queue skill
    SKILL.md                the skill (intake, safe writes, every subcommand)
    estimate.py             sizing, lanes, hours, weekly usage, rubric row per item
    waves.json              every finished wave's size, hours and cost, which the estimates learn from
    queue-template.md       starting WORK_QUEUE.md
    batch-page-template.html  the open-questions page
    agents/openai.yaml      Codex: run only when typed
  wave/                     /wave skill
    SKILL.md                the skill (plan, go/no-go, run, handoff, auto, lean)
    lane-runner.js          generic Workflow script that runs every lane
    personas.md             which model does what, in Claude, Codex and Antigravity
    personas.py, .json      today's models, each wave's results, and what moved because of them
    native-host.mjs         Codex native-subagent bridge
    codex-host.mjs          Codex CLI host (only on explicit request)
    prepare-auto.mjs        isolated checkout for /wave auto
    *.check.mjs, *.check.py stub checks for each of the scripts above
    helpers/                commit, lock and run-cost helpers
    references/             Codex dispatch and auto-start procedures
    protocol-template.md    template for a project's ## Wave protocol
  handoff/                  /handoff skill: stop long jobs near a usage limit, continue in another model
    SKILL.md                when to check, how to stop, HANDOFF.md format, how to continue
    quota.py                usage left for Claude, Codex or Antigravity, ok / wait / handoff, and what a job used
    claude-limits.sh        statusline pass-through that saves Claude's rate limits for quota.py
gamedev/
  blender-bpy/               Blender bpy/bmesh and 3D asset optimization rules (SKILL.md only)
  sculta/                    Sculta CLI/MCP for props built from primitives, with measured times (SKILL.md only)
  rtx3090-image-to-3d/       drives the local image-to-3d server in F:\Code\ai-3d-pipeline (SKILL.md, and scripts/ for the review-loop comparison)
  3d-asset-batch/            /3d-asset-batch skill (intake, model-grouped batching, 2x2 QA sheet renderer)
  3d-asset-qa/               /3d-asset-qa skill (multimodal visual QA & headless bpy/bmesh repair runner)
docs/superpowers/plans/     implementation plans for past changes to these skills
```

## Install

This repo holds the only copy of the skills. Claude Code loads skills from `~/.claude/skills/<name>/`, and Codex from `~/.agents/skills/<name>/`. Both follow symlinks, so link each skill folder into both places:

```bash
for s in queue wave where handoff; do
  ln -sfn "$PWD/productivity/$s" ~/.claude/skills/$s
  ln -sfn "$PWD/productivity/$s" ~/.agents/skills/$s
  ln -sfn "$PWD/productivity/$s" ~/.gemini/config/skills/$s
done
for s in blender-bpy sculta rtx3090-image-to-3d 3d-asset-batch 3d-asset-qa; do
  ln -sfn "$PWD/gamedev/$s" ~/.claude/skills/$s
  ln -sfn "$PWD/gamedev/$s" ~/.agents/skills/$s
  ln -sfn "$PWD/gamedev/$s" ~/.gemini/config/skills/$s
done
```

On Windows without Developer Mode, `ln -s` fails with "Operation not permitted". Use a directory junction instead (no admin needed): `New-Item -ItemType Junction -Path $HOME\.claude\skills\<name> -Target <repo>\<area>\<name>` in PowerShell.

Run from the repo root. Edits here are live in every tool immediately, and `git pull` picks up changes made elsewhere. Make the `~/.agents/skills` links even without Codex: the skills find their own files (`estimate.py`, `codex-host.mjs`…) through `~/.agents/skills/<name>/`.

If a real folder with a skill's name is already there (another skill pack's `handoff`, for example), `ln` puts the link inside that folder, and the skill's scripts are not found. Move that folder away first. `ls -ld ~/.agents/skills/handoff` must show a link.

Each skill's `agents/openai.yaml` is Codex's version of `disable-model-invocation`: it runs only when you type it.

The third link is for Google Antigravity (app and IDE; `mkdir -p ~/.gemini/config/skills` first if it isn't there). `/queue` works there with the Codex fallbacks: a local open-questions page, and pasted answers. `/wave` runs there through Antigravity's `run_workflow` tool; it needs the `~/.agents/skills` links too. Antigravity ignores `disable-model-invocation`, so only each skill's "Use when the user types" description keeps it from running on its own.

### Outside this repo

`/wave` also uses two things that live outside this repo:

| What | Where | Used for |
|---|---|---|
| `wave-builder`, `wave-checker`, `wave-planner` agent types | `~/.claude/agents/wave-*.md` | Claude Code only. Slim agents with just the tools each role needs, so each starts at 28–39k tokens instead of about 78k. Without them `/wave` falls back to general agents. |
| `simplified-technical-english` skill | `~/.agents/skills/simplified-technical-english/` | Every text a person reads (go/no-go, wave doc, tickets, open-questions page, wrap-up) is written in it and run through its `ste_check.py`. |

### `rtx3090-image-to-3d` on another computer

This skill was built for one Windows PC with an RTX 3090, and it is set up for that PC: it expects the pipeline in `F:\Code\ai-3d-pipeline` and its server on `http://127.0.0.1:8000`. The skill only drives the pipeline. The image-to-3D server, its Python client and the Blender clean-up are a separate project that is not in this repo, so another computer needs its own copy:

1. **Hardware and tools:** Windows 10/11, an NVIDIA GPU with 24 GB of VRAM, Python 3.10, Blender, the Visual Studio "Desktop development with C++" workload, and at least 20 GB of disk for the model weights.
2. **Install the pipeline:** copy the project to that computer and run `powershell -ExecutionPolicy Bypass -File setup_env.ps1` in its folder. The installer builds the CUDA texture extension for the 3090 (`TORCH_CUDA_ARCH_LIST = "8.6"`). For another card, change that value to the card's compute capability first (for example `8.9` for an RTX 4090).
3. **Link the skill** as shown in Install above.
4. **Point the skill at the pipeline** if it is not in `F:\Code\ai-3d-pipeline`, then restart Claude Code or Codex:
   ```powershell
   setx ASSET_PIPELINE_HOME "D:\path\to\ai-3d-pipeline"
   setx ASSET_PIPELINE_URL "http://127.0.0.1:8000"   # only if the server uses another port (API_PORT in the pipeline's .env)
   ```
   The skill uses these in place of its built-in values, so the same `SKILL.md` works on every computer.

Using the 3090 from another computer over the network is not set up. The server listens only on its own PC, has no login, and reads the images and writes the assets on its own disk.

## Requirements

- Claude Code (with the Workflow tool for `/wave`), Codex with native subagent tools, or Antigravity with the `run_workflow` tool.
- `python3`, `node`, `git`, `bash` and `perl`, plus `gh` for `/wave land`.
- Stakeholder pages that save answers need Claude's Artifact tools. In Codex the page is a local file, and people paste their answers back.

## Checks

Run these after editing the scripts. Each one prints `ok` lines and stops on the first failure.

```bash
python3 productivity/queue/estimate.py --selftest
```

```bash
python3 productivity/wave/helpers/codex-usage.py --selftest
```

```bash
cd productivity/wave && for f in *.check.mjs; do node "$f" || break; done
```

```bash
cd productivity/wave && for f in *.check.py; do python3 "$f" || break; done
```

```bash
python3 gamedev/3d-asset-batch/scripts/render_qa_sheet.py --selftest
```

```bash
python3 gamedev/3d-asset-qa/scripts/repair_batch_assets.py --selftest
```
