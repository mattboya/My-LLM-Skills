# Personas: who does what in a wave, and on which model

Each wave agent has a persona, and each persona runs on one of four tiers. A tier is a role, not a version: when a provider ships a newer model, the tier moves to it. The versions below are examples, checked 2026-12-21.

## Tiers

| Tier | Claude Code | Codex | Antigravity |
|---|---|---|---|
| **top**: the best everyday model | the latest Opus (`opus`; Opus 5.5) | the newest Astra (`gpt-6.3-astra`) | the conversation's model (`inherit`). Set it to the highest-quality Gemini, such as Carbon or Neon |
| **mid**: a strong model at a lower price | the latest Sonnet (`sonnet`; Sonnet 5.5) | the newest Sol (`gpt-6.2-sol`) | the `pro` tier (users report Hydrogen at its highest level) |
| **light**: a fast, cheap model | the latest Haiku (`haiku`; Haiku 5.5) | the newest Luna (`gpt-6-luna`), at `high` as OpenAI advises | the `flash` tier (users report Hydrogen, one level lower) |
| **rescue**: the strongest there is | the latest Fable (`fable`; Fable 5.2) | the newest Astra at `max` | none: nothing is stronger than the conversation's model |

- **Claude Code** aliases follow new versions by themselves.
- **Codex** takes exact names only, so `personas.py` picks the newest listed version of each family when a wave starts. `ultra` is not used: it makes an agent start agents of its own.
- **Antigravity** workflow agents take a tier, never an exact model, and have no effort setting. `pro` is not the top model there.

## Personas

| Persona | Tier | Effort | Its jobs |
|---|---|---|---|
| **Planner** | top | the wave's | staleness checks and prototypes (`plan:*`) |
| **Builder** | by rubric row: mid for `small` and `specified`, top for the rest | its row's | `impl` |
| **Reviewer** | top | its unit's row's; `high` for a unit the mid model built | `review`, `verify` |
| **Journey reviewer, skeptic, verifier** | top | the wave's | `journey`, `skeptic`, `jverify`, `close-verify` |
| **Fixer** | top, whoever built the unit | as the reviewer; the wave's after the lanes | `fix`, `jfix`, `close` |
| **Gate runner** | light | `medium` | `lane-gates` |
| **Final gate keeper** | top | the wave's | `final-gates`, `final-gates-verify`, `lane-gates-recheck` (`medium`) |
| **Clerk** | light | `low` | tracker lookups, filing and moving tickets |
| **Editor** | mid | `high` | the queue harvest, the open-questions page |
| **Rescue** | rescue | the wave's | `close`, for what the top model's fix rounds left open |

The rubric rows are in the queue skill, Promote step 7. A row's effort: `small` high, `specified` xhigh, `cross` high, `sensitive` xhigh, `max` max. The wave's effort is xhigh when any unit is `sensitive` or `max`, else high.

`lane-runner.js` applies all of this to the lanes from `args.personas` and each unit's `row`. A script you write yourself (planning, handoff) names the persona's `model` and `effort` on every `agent()` call, from `personas.py args`: an agent without them runs on whatever the chat is set to.

## What keeps quality level

- **Judging stays on top.** Every reviewer, skeptic, verifier and fixer runs on the top model, whichever model built the unit.
- **Mid builds are sampled.** The top model reviews one mid build in four, and always the first in a wave. This holds even when the plan lets low-risk units skip review. A `cross` unit on the mid model is always reviewed. The lane gates and journeys cover all of them.
- **The light model only reports green.** Anything else goes to the top model: a red gate, a flaky test, or a gate without a plain exit code 0. It runs that gate again and decides.
- **A missing model falls back to top.** That covers a tier that is out of quota, or not on the user's plan.
- **Lean** builds each unit one row up, because nobody reviews it.

## How the split changes

After each wave, `personas.py record` logs every row's units, first reviews, fix rounds, later defects and broken gates, and prints them for the wave doc's Results. Claude waves add the cost of a build on each model. Results from all projects count together. Each app has its own record, because each has its own mid model.

- **Up to top: automatic,** for one row in one app. Either sign is enough:
  - a skeptic reproduced a high finding and traced it to a mid-built unit of that row after the unit was accepted;
  - eight or more mid builds were reviewed, and more than 29% failed the first review (a unit its builder gave up on counts as a failure). That is 10 points above the top model's own worst rate on the same easy work (19%).
- **Down to mid: only on the user's yes.** `record` prints a `Suggest` line with the numbers once eight reviews failed no more than 19% of the time and no high finding came later. `personas.py move` applies the yes. `sensitive` and `max` never move down.
- A new version in the mid tier starts with a clean record.

Gate breaks are logged but move nothing: the top model breaks lane gates too, and there is no rate yet to compare with.

The machine-readable copy is `personas.json`: tiers, which rows the mid model builds, every move and every wave. A renamed model family is a change to `tiers` there and to the table above.
