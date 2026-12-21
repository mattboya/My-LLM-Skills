# /wave

A skill for Claude Code (`/wave`), Codex (`$wave`) and Antigravity (`/wave`) that builds everything in a project's `WORK_QUEUE.md` `## Ready` section as one parallel batch (a "wave"), from plan to handoff, with test-driven development and adversarial review on every unit. Pairs with [`/queue`](../queue), which fills the queue.

Manual-only (`disable-model-invocation: true`): it runs when you type `/wave`. Typing it is your opt-in to multi-agent orchestration for the whole run.

In Codex, `$wave` uses native subagents launched from the parent chat, so the app can show their threads and activity. The Codex-only bridge uses the existing lane runner for scheduling and reports; the parent chat stays active to dispatch jobs. [Native dispatch and recovery](references/codex-native.md). Claude Code continues to use the Workflow tool. In Antigravity, `/wave` runs its phases with the `run_workflow` tool, and `antigravity-host.py` runs the same lane runner through the same job bridge. [Antigravity dispatch and recovery](references/antigravity.md). An explicitly requested Codex CLI run can still use `codex-host.mjs`, with file logs rather than parent-chat native activity.

## What a run does

1. **Pick up or plan.** Resumes an interrupted run (wave doc at `RUNNING`) or a saved plan (`PLANNED`); applies any pending stakeholder answers first. A missing `## Wave protocol` section is drafted from repo evidence: manual mode confirms it once; auto records conservative local defaults and continues.
2. **Plan.** Staleness check per item (already shipped? already ticketed?), a snapshot of the queue, a collision graph of which items touch the same files, then lanes: units in a lane run in order, lanes run in parallel, and files three or more lanes touch get locks. Writes a dated wave doc beside the queue with scope, lanes, calls made, and an estimate: hours, and weekly usage priced from the unit count.
3. **Go/no-go: the only stop.** One message with scope, critical path, risks, estimate and up to three questions only you can answer, then Go / Go with changes / Stop.
4. **Run.** Wave 0 checks the prepared checkout and baseline gates, files tickets per the protocol, and arms a stall watchdog. Manual mode stops for a dirty tree or red baseline; auto preserves source work and diagnoses failures before continuing verifiable units. Then `lane-runner.js` schedules parallel lanes through the client's adapter: each unit is written test-first (red output saved before any production code), reviewed adversarially with revert-proofs, and fixed up to two rounds. Every committed test runs on every CI push, so each test goes on the cheapest layer that can fail: rules and branches in the non-browser suites, a CI browser test only for a user path that protects data, money, access or a sent message, and layout or motion checks as uncommitted red-first proofs. A project's `### Test tiers` block can change those lines. Cross-lane "journey" reviews follow shared user paths, with a skeptic re-checking each high and medium finding (lows go to the queue unchecked), and final gates run on the quiet tree. A test that fails, then passes when re-run alone, with the problem in the test, goes to the queue's Ready list instead of holding the run open.
5. **Handoff.** Tickets get their review plans, shipped entries are harvested and deleted from the queue, leftover findings become `## Later` entries and flaky tests become `## Ready` entries, the open-questions page is updated in place with the wave's decisions, and the wave doc gets its Results, including each suite's test count and minutes before and after (what the wave adds to every CI run). It also writes, for `/wave land`, a commit plan and a description for each PR. The run's hours and cost are added to `estimate.py`'s calibration rows, and a miss over 30% is reported as a refit to do.
6. **Land (at the end of `/wave auto`, or `/wave land` when you type it).** In PR mode (the default; set per project by the protocol's `PRs:` line), pushes the wave as one PR per story, each built on a new branch from the wave's commits: one commit per unit with its review fixes folded in, so a teammate reviews a few engineer-sized commits instead of every step. A PR starts on main, so it merges in any order, unless its story needs another story's code: then it stacks on that story's PR. A story over the project's size limit lands as a stack of its parts. Each PR's description has what changes, the design calls and the tests. You merge them with a merge commit; `/wave land` again moves the merged PRs' tickets, and once all are in, levels local main with origin. In yolo mode (`/wave yolo`, or `PRs: yolo` for a solo project) the wave lands as one PR with its commits as they are.

Only Land pushes, and nothing merges a PR or moves a ticket to Done except as that step says.

## Commands

```
/wave                      every ## Ready item: plan, one go/no-go, then build
/wave ITEM-ID [ITEM-ID…]   only those items (IDs as the ### heading writes them, e.g. INC-12 S5)
/wave auto                 same as /wave, unattended: takes every recommended answer and its own Go
/wave auto ITEM-ID […]     auto mode for only those items
/wave lean [ITEM-ID…]      build only: test-first builders, one final check, no reviews (~a third of the usage)
/wave auto lean [ITEM-ID…] lean and unattended
/wave plan [ITEM-ID…]      plan only: shows the estimate and questions, saves the plan; then /wave auto runs it without stopping
/wave yolo [ITEM-IDs]      lands as one PR, not one per story (solo work)
/wave land                 push the finished wave as its PRs (one per story, or one in yolo); after you merge them, move their tickets
/wave help                 this list

Automatic, no argument needed:
- a wave doc at RUNNING resumes the interrupted run instead of planning fresh
- a wave doc at PLANNED is picked up instead of re-planning
- Ready empty → an unlock message: what each Waiting item waits on, with questions you can answer
- pages under ## Awaiting answers are applied before planning

Each agent's model and effort come from its persona ([personas.md](personas.md)), not from the app setting; in Antigravity, set the app to the best model first.
Low-risk units skip their own review, except one in four of those the mid model builds.
Only Land pushes (at the end of /wave auto, or /wave land), and it never merges.
```

**Auto mode** prepares and recovers the run without another user turn, answers its own go/no-go and logs the decisions. Uncommitted work is captured into an isolated local checkout; the source files, staging and branch history are preserved. Missing protocol details use conservative local defaults. Baseline failures are diagnosed/repaired, and independent verifiable work continues. Empty Ready or unresolved blockers that prevent all scoped work are reported honestly. Existing holds, stakeholder disagreements and external posts remain in "Held for you". See [auto startup and recovery](references/auto-start.md).

## Files

| File | What it is |
|---|---|
| `SKILL.md` | The skill itself: plan, go/no-go, run, handoff and auto-mode rules. |
| `lane-runner.js` | Generic Workflow script that runs the lanes, journeys, open-item close-outs and final gates. Everything project-specific arrives in `args`; don't edit it per wave. |
| `lane-runner.check.mjs` | Stub-agent check of the runner's control flow. Run `node lane-runner.check.mjs` after any runner edit. |
| `personas.md` | Who does what in a wave, on which model in each app, and how that split changes on evidence. |
| `personas.py` | Resolves today's models for the runner, logs each wave's results per rubric row, and moves a row back to the top model when the mid model does badly. State is `personas.json`. |
| `personas.check.py` | Checks it on a throwaway state. Run `python3 personas.check.py` after any edit to the script, the state or the page. |
| `protocol-template.md` | Template for the queue's `## Wave protocol` section (branch, author, helpers, hot-file locks, test method, gates). |
| `helpers/wave-commit.sh` | Commits only the named paths in a shared checkout (`git commit --only`), so one lane's work never rides along in another's commit. |
| `helpers/lock.sh` | Hot-file locks for files several lanes edit. Takes all paths in one sorted call so lanes can't deadlock. |
| `helpers/wave-cost.py` | Run-cost table from Claude session transcripts, by role and model, and what the cheaper models saved (Claude only). `wave-cost.check.py` checks its prices. |
| `helpers/codex-usage.py` | The share of the Codex weekly limit a run took, from Codex's session logs (Codex only). |
| `codex-host.mjs` | Runs `lane-runner.js`, or any script written for the Workflow tool, under Codex: one `codex exec` per agent, with a journal for `--resume` and a stall watchdog. |
| `codex-host.check.mjs` | Stub-codex check of the host. Run `node codex-host.check.mjs` after any host edit. |
| `native-host.mjs` | Job bridge for Codex and Antigravity: runs the shared scheduler while the parent chat (Codex) or `antigravity-host.py` dispatches the agents; validates and checkpoints their reports. |
| `native-host.check.mjs` | Bridge checks for ordering, reports, failures and interrupted-run recovery. Run `node native-host.check.mjs`. |
| `references/codex-native.md` | Parent-chat native dispatch, permissions, concurrency and recovery procedure. |
| `antigravity-host.py` | Antigravity-only: a `run_workflow` script that runs each `native-host.mjs` job as a workflow agent (up to 16 at once) and hands its report back; resumes a stopped run. |
| `antigravity-host.check.py` | Bridge checks with stand-in agents: ordering, the correction turn, failures, resume and the lean lane runner. Run `python3 antigravity-host.check.py`. |
| `references/antigravity.md` | Antigravity dispatch: paths, the unattended-agent proof, planning and lanes with `run_workflow`, recovery. |
| `prepare-auto.mjs` | Capture existing work with a temporary index and create/reuse an isolated auto checkout; preserve the original source branch/index. |
| `prepare-auto.check.mjs` | Real-Git checks for dirty startup, source preservation, ignored queue inputs and recovery. |
| `references/auto-start.md` | Unattended preparation, preflight recovery and handoff for every client. |
| `agents/openai.yaml` | Codex metadata: runs only when you type `$wave`. |

## Requirements

- Claude Code with the Workflow tool and the `workflow-authoring` skill, Codex with native subagent tools, or Antigravity with the `run_workflow` tool (its tool execution policy and non-workspace file access must let agents work unattended; see [the reference](references/antigravity.md)). Native agents inherit the parent chat's permissions. The legacy CLI host requires the `codex` CLI and uses its own sandbox settings; it is selected only on explicit request.
- `node`, `git`, `bash`, `perl` (lock polling), and `gh` for `/wave land`.
- [`/queue`](../queue) linked at `~/.agents/skills/queue`: `/wave` reads its `SKILL.md` and `estimate.py` from there.
- The `simplified-technical-english` skill at `~/.agents/skills/simplified-technical-english/`: every text a person reads is written in it and checked with its `ste_check.py`.
- Claude Code only, optional: the agent files `wave-builder.md`, `wave-checker.md` and `wave-planner.md` in `~/.claude/agents/`. They give each agent only the tools its role needs (28–39k starting tokens instead of about 78k). They aren't in this repo; without them, `/wave` uses general agents.

## Checks

Run `node <name>.check.mjs` for each check script after editing the script it covers, `python3 antigravity-host.check.py` after editing the Antigravity bridge, and `python3 helpers/codex-usage.py --selftest` after editing that helper.
