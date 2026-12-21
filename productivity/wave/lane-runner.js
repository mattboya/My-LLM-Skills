export const meta = {
  name: 'wave-lanes',
  description: 'Run a planned wave: test-first lanes with adversarial review, rolling cross-lane journeys, close open items, final gates',
  phases: [
    { title: 'Lanes', detail: 'each unit: test-first implement, adversarial review with revert-proofs, up to 2 fix rounds' },
    { title: 'Journeys', detail: 'cross-lane reviews start as soon as the lanes they cover land; a skeptic re-reproduces every high and medium finding and those that hold are fixed; lows go to Later unchecked' },
    { title: 'Close open items', detail: 'whatever the fix-round caps left; each starts once the lanes have landed and its own journeys are done' },
    { title: 'Final gates', detail: 'full gates on the quiet tree; a test-side flaky test is listed for the queue, not fixed' },
  ],
}

// Generic runner for /wave. Everything project- or wave-specific arrives in `args`:
// {
//   wave: 'Wave 2026-09-25', repo, sp (run scratchpad), base (sha), waveDoc (path),
//   tickets: { 'DEAL-11': 'PROT-901', ... },            // one key per queue item
//   coAuthor: 'Co-Authored-By: ...',                    // last line of every commit
//   protocol: { shared, hot, method, snapshot, gates, reviewGates? }, // text blocks from the project's "## Wave protocol"
//     reviewGates (optional): per-unit reviews run these targeted gates instead of the full ones, and each lane
//     gets one full-gates run (lane-gates:<first unit>) after its last unit; a red one becomes an open item.
//   units: [{ id, lane, title, items: [...], deps: [...], implDeps: [...], files: [...], brief }],
//   lanes: [['U1a', 'U1b'], ['U2'], ...],               // units in a lane run in order
//   journeys: [{ key, title, units: [...], focus }],
//   seeds: { '<agent label>': <result> },               // continuation: labels already done return instantly
//   lean: true,                                          // /wave lean: test-first builders, then final gates; no reviews, lane gates,
//                                                        // journeys, close-outs or gate verifier (open items are reported, not closed)
//   units[].lean: true,     // risk-tiered run: a low-risk unit skips its own review; lane gates, journeys and final gates still cover it
//   units[].effort: 'max',  // this unit's builder, reviews and fixes run at this effort instead of the session's (personas: instead of its row's)
//   units[].row: 'small' | 'specified' | 'cross' | 'sensitive' | 'max',  // its rubric row (queue skill, Promote step 7); required with personas
//   personas: { tiers: { top, mid, light, rescue }, midRows, reviewOneIn },  // `personas.py args --harness <h>`, see personas.md;
//                                                        // absent → every agent runs on the session's model, as before
//   units[].proto: path,    // a planning checker's prototype patch: the builder lands it test-first instead of re-deriving the fix
//   agentTypes: { builder: 'wave-builder', checker: 'wave-checker' },  // slim subagent types; absent → the default subagent
//   baselineFailures: [{ gate, evidence, scope: 'in-wave' | 'outside-wave', heldItems: [...] }], // auto preflight evidence
// }
// Per-agent values (ports) derive from the label, never from call order, so a continuation reproduces prompts.

const A = args
const REPO = A.repo
const SP = A.sp
const P = A.protocol
const T = A.tickets
const SEEDS = A.seeds || {}
const LEAN = !!A.lean
const BASELINE = (A.baselineFailures || []).length ? `\n\nKNOWN BASELINE FAILURES (saved before this wave):\n${JSON.stringify(A.baselineFailures, null, 1)}\nRead the evidence files. Repair in-wave causes and regressions this wave introduces. An outside-wave failure is held scope, not a defect to attribute to this unit or permission to repair unrelated code. Still report its actual gate exit code and unresolved failure; never label a failing full suite green.` : ''

function port(label) {
  let h = 0
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return 8100 + (h % 900)
}
// Agents that write code get the builder type; everyone else only reproduces, reviews or runs gates.
const BUILDER_ROLES = new Set(['impl', 'fix', 'jfix', 'close', 'final-gates'])
const ROLE_EFFORT = { 'lane-gates': 'medium', 'lane-gates-recheck': 'medium' }   // runs the gates and sorts failures by lane: no design judgment
// Personas (personas.md): the unit's rubric row picks its builder's tier and effort; every role that judges or repairs runs on top.
const PERSONAS = A.personas || null
const TIERS = PERSONAS ? PERSONAS.tiers : {}
const ROW_EFFORT = { small: 'high', specified: 'xhigh', cross: 'high', sensitive: 'xhigh', max: 'max' }
const LEAN_ROW = { small: 'specified', specified: 'cross', cross: 'sensitive', sensitive: 'sensitive', max: 'max' }   // no reviewer: build one row up
const WAVE_EFFORT = PERSONAS && (A.units.some(u => u.row === 'sensitive' || u.row === 'max') ? 'xhigh' : 'high')
const ROLE_TIER = { 'lane-gates': 'light' }
const buildRow = u => LEAN ? LEAN_ROW[u.row] : u.row
const builderTier = u => PERSONAS && PERSONAS.midRows.includes(buildRow(u)) ? 'mid' : 'top'
function run(label, prompt, opts) {
  if (SEEDS[label] !== undefined) { log(`${label}: seeded from an earlier run`); return Promise.resolve(SEEDS[label]) }
  const role = label.split(':')[0]
  const agentType = A.agentTypes && A.agentTypes[BUILDER_ROLES.has(role) ? 'builder' : 'checker']
  const { tier = ROLE_TIER[role] || 'top', ...rest } = opts
  const persona = TIERS[tier] || TIERS.top || {}
  const model = persona.model === 'inherit' ? undefined : persona.model
  // Every persona agent names its effort: a session's level does not carry over to another model.
  const effort = persona.effort || opts.effort || ROLE_EFFORT[role] || WAVE_EFFORT
  return agent(`YOUR LABEL: ${label}. Use it, character for character, as your lock owner name and in every file name the rules ask you to create.\n\n${prompt}`, { ...rest, label, ...(agentType ? { agentType } : {}), ...(model ? { model } : {}), ...(effort ? { effort } : {}) })
}

const QUOTE_RULE = `SHELL SAFETY (this run is unattended; one command stuck on a safety prompt deadlocks the whole wave): ALWAYS double-quote variables in rm/cp/mv paths ("$D/x.tsx", "\${VAR:?}"), prefer literal absolute paths, and never run a command that needs interactive approval. NEVER put rm, cp or mv inside a for/while loop or a pipeline, even with quoted "\${VAR:?}" paths: the safety check still stops a loop for approval, and nobody is awake to give it (two agents stalled 40-77 minutes on 2026-09-28, one of them on its final cleanup). Delete each snapshot with its own single command (\`rm -rf "\${SNAP:?}"\`), tear e2e snapshots down with e2e-snapshot.sh down, and refresh a snapshot by making a new one with snapshot.sh rather than syncing files into an old one.`

// Every committed test runs on every CI push for as long as it lives; a wave that commits a browser test per layout fix
// tripled the project's CI browser job (8 to 25 minutes a run, 2026-09-28..10-19). /wave SKILL.md pastes this into planning checkers.
const PLACEMENT = `TEST PLACEMENT: every test you commit runs on every CI push from then on, so each test goes on the cheapest layer that can fail for the bug:
1. UNIT: the non-browser suites (unit, feature, component; mock layout values such as widths where you need them). Every rule, calculation, state change and branch goes here.
2. BROWSER: the CI browser suite, only for a user path that crosses pages, a reload or a real-time update, where a break costs a user their data, money, access or a message they sent. Add the test to the spec that already covers that path before you add a file.
3. PROOF: everything else that only a real browser shows (layout, fit, wrapping, overflow, spacing, contrast, paint, motion, focus). Write it as a normal browser test and run it in a disposable snapshot, never in the shared tree: see it red, make it green, then save the test file and both outputs under ${SP}/tdd/<your label>-<slice>-proof/. It is red-first evidence, and it is not committed.
In testsAdded, give each test its tier. For a BROWSER test, say in whyBrowser which data, money, access or message the path protects.${P.tiers ? `
THIS PROJECT'S TEST TIERS (they win over the list above):
${P.tiers}` : ''}`

const TDD = `TEST-DRIVEN DEVELOPMENT (required for every slice; the reviewer fails a unit without the evidence):
1. RED: write the test first. Run it against the current code and SEE IT FAIL for the right reason (the behaviour is missing or wrong, not a typo, import or setup error). Save that output to ${SP}/tdd/<your label>-<slice>-red.txt.
2. GREEN: write the smallest production change that makes it pass. Save the passing output to ${SP}/tdd/<your label>-<slice>-green.txt.
3. REFACTOR with the tests green.
Tests call production code (never restate the production predicate inside the test), must fail when the fix is reverted, and every new constant or branch has a real consumer (no dead code that looks wired). Report every test in testsAdded with sawRedFirst and its red-output file.${P.visualNeedsTests ? '' : `
Exception: a slice that changes only styling, copy or spacing (classes, CSS, text; no logic, conditions or data) needs no new test. Existing tests and gates still run. Say "Visual only: no new test" in your summary.`}

${PLACEMENT}`

const PROJECT_RULES = `If the project's CLAUDE.md or AGENTS.md sets commit, comment or test rules, follow those where they differ from these.`

const DECIDE = `DECISIONS: whenever you must choose, decide and record it in your report's decisions as the top two options and why you picked one, not in the commit. If the choice makes the code look wrong on purpose, leave a one-line comment there saying why. Do not stop to ask. If it truly needs a person, take the safe default, document it and add it to openQuestions. Mark product, design or wording decisions productFlavour=true: they go on the batch page for stakeholders. Give each decision often: 1 to 10, how many users meet the situation it decides (10 every user, each time; 6 a regular group, such as one role or a common setting; 1 an extreme edge case). Rate from the code path, not the feature: the page asks people only about 6 to 10.
If an instruction is impossible or wrong in the current code, do the closest correct thing and record the reasoned disagreement in deviationsFromBrief. That is a finding, not a failure.`

const STE = `PLAIN WRITING: write commit messages, reviewPlan steps and decisions in Simplified Technical English (ASD-STE100). Maximum 20 words in a step and 25 words in a description. One instruction in each sentence, in the imperative. Active voice. No contractions, no semicolons, no "-ing" verb forms. Use only "can", "must" and "will" as helping verbs. One name for one item. Noun clusters of maximum three words. No phrasal verbs ("remove", not "take out"). Code, identifiers, file paths, ticket keys and quoted text stay exactly as they are.`

const COMMITS = `${STE}
${PROJECT_RULES}
COMMIT MESSAGES: line 1 \`<TICKET>: <the outcome, plain words>\` (<= 72 chars; a ticket of \`none\` means no key: line 1 is just the plain words). The outcome is what a person can now do or see, or the value the change gives the team, never the code you changed. Good: \`PROT-1252: analytics shows which piece a rep opens, on every page\`. Bad: \`PROT-1252: add a piece_opened event to the card component\`. A change no user sees names its value to the team: \`CI no longer fails the analytics tests on a busy machine\`, not \`raise the analytics test timeout\`. A teammate who reads only the subjects of a PR must know what the PR gives them. Most commits stop there. Add a body (a blank line, then at most 3 lines) only for what neither the diff nor a code comment says: a why a reader would get wrong, or a step a person must take at deploy (a migration, a worker restart, an env var). Never put these in a commit: test runs or red/green evidence, decisions and their options, what you left alone, how you worked. They go in your report. Last line exactly: \`${A.coAuthor}\`. Key each commit to the ticket of the item it implements.
COMMIT SIZE: commit as a careful engineer does, not after every step. A commit holds one outcome: the one its subject line names. A subject that needs "and" to join two unrelated outcomes means two commits. A change with no outcome of its own (a test apart from the code it tests, a doc line, a renamed helper) goes in the commit it serves. A builder makes one commit for its unit when the unit's tests pass: the change and its tests together. Make two or three only where a reviewer reads the parts apart (a migration and its backfill apart from the code that uses them; a refactor with no change in behaviour apart from the change built on it). A change to a locked hot file can be its own commit, so you hold the lock for less time. A review fixer makes one commit for its round. A journey, close-out or gate fixer makes one commit for each problem it fixes, with its test. Never commit a half-done step, or a step that a later step of the same unit rewrites. TDD slices still save their red and green output each; only the commits get bigger.
LOCAL IDS: queue IDs (the "### " heading IDs in WORK_QUEUE.md, e.g. INC-12 S5) and unit IDs (U1a) exist only on this machine, and trackers show linked commits. A commit message names no queue or unit ID anywhere except its own <TICKET> on line 1. reviewPlan and reviewPlanAdditions are posted to tracker tickets: they name no queue or unit ID at all; say it in plain words.
reviewPlan = numbered steps a human can follow in the running app: where to go, what to do, what they should see, what counts as a failure, regressions tests can't cover, anything deliberately left as-is. Say the code is on the local branch, unpushed, and name any prerequisite.
CODE COMMENTS: write one only for what the code cannot say: a non-obvious why, a gotcha, a known limit. 1-2 lines. Never narrate what the code does, restate a name, record history or ticket keys, or list examples. PHPDoc only for types the signature cannot express. Never label a comment with a tool, plugin or agent name; use the project's label if it has one. In lines you change, cut existing comments that only narrate. A why in a comment is not repeated in the commit.`

const DEC = { type: 'object', properties: { question: { type: 'string' }, optionA: { type: 'string' }, optionB: { type: 'string' }, picked: { type: 'string' }, why: { type: 'string' }, productFlavour: { type: 'boolean' }, often: { type: 'number' } }, required: ['question', 'optionA', 'optionB', 'picked', 'why', 'productFlavour', 'often'] }
const COMMIT = { type: 'object', properties: { sha: { type: 'string' }, ticket: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'ticket', 'subject'] }
const GATE = { type: 'object', properties: { name: { type: 'string' }, exitCode: { type: 'string' }, summary: { type: 'string' }, tests: { type: 'number' }, minutes: { type: 'number' } }, required: ['name', 'exitCode', 'summary'] }
const IMPL = { type: 'object', properties: {
  status: { type: 'string', enum: ['complete', 'partial', 'blocked'] },
  commits: { type: 'array', items: COMMIT },
  filesTouched: { type: 'array', items: { type: 'string' } },
  summary: { type: 'string' },
  userFacingChange: { type: 'string' },
  testsAdded: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, what: { type: 'string' }, tier: { type: 'string', enum: ['unit', 'browser', 'proof'] }, whyBrowser: { type: 'string' }, sawRedFirst: { type: 'boolean' }, redOutputFile: { type: 'string' } }, required: ['file', 'what', 'tier', 'sawRedFirst', 'redOutputFile'] } },
  decisions: { type: 'array', items: DEC },
  deviationsFromBrief: { type: 'array', items: { type: 'string' } },
  pendingHumanSteps: { type: 'array', items: { type: 'string' } },
  openQuestions: { type: 'array', items: { type: 'string' } },
  crossLaneNotes: { type: 'array', items: { type: 'string' } },
  reviewPlan: { type: 'array', items: { type: 'string' } },
  laterItems: { type: 'array', items: { type: 'string' } },
  incomplete: { type: 'array', items: { type: 'string' } },
}, required: ['status', 'commits', 'filesTouched', 'summary', 'userFacingChange', 'testsAdded', 'decisions', 'deviationsFromBrief', 'pendingHumanSteps', 'openQuestions', 'crossLaneNotes', 'reviewPlan', 'laterItems', 'incomplete'] }
const REVIEW = { type: 'object', properties: {
  verdict: { type: 'string', enum: ['pass', 'fail'] },
  mustFix: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, file: { type: 'string' }, detail: { type: 'string' }, howToVerify: { type: 'string' } }, required: ['title', 'file', 'detail', 'howToVerify'] } },
  shouldFix: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' } }, required: ['title', 'detail'] } },
  tddEvidence: { type: 'object', properties: { ok: { type: 'boolean' }, detail: { type: 'string' } }, required: ['ok', 'detail'] },
  revertProofs: { type: 'array', items: { type: 'object', properties: { test: { type: 'string' }, fixReverted: { type: 'string' }, wentRed: { type: 'boolean' }, note: { type: 'string' } }, required: ['test', 'fixReverted', 'wentRed', 'note'] } },
  reproduced: { type: 'array', items: { type: 'string' } },
  gates: { type: 'array', items: GATE },
  notes: { type: 'string' },
}, required: ['verdict', 'mustFix', 'shouldFix', 'tddEvidence', 'revertProofs', 'reproduced', 'gates', 'notes'] }
const FIX = { type: 'object', properties: {
  commits: { type: 'array', items: COMMIT },
  fixed: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, how: { type: 'string' }, redOutputFile: { type: 'string' } }, required: ['title', 'how', 'redOutputFile'] } },
  notFixed: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, why: { type: 'string' } }, required: ['title', 'why'] } },
  decisions: { type: 'array', items: DEC },
  reviewPlanAdditions: { type: 'array', items: { type: 'object', properties: { ticket: { type: 'string' }, step: { type: 'string' } }, required: ['ticket', 'step'] } },
  summary: { type: 'string' },
}, required: ['commits', 'fixed', 'notFixed', 'decisions', 'reviewPlanAdditions', 'summary'] }
const FINDINGS = { type: 'object', properties: {
  findings: { type: 'array', items: { type: 'object', properties: {
    title: { type: 'string' }, severity: { type: 'string', enum: ['high', 'medium', 'low'] }, ticket: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } }, evidence: { type: 'string' }, reproduction: { type: 'string' }, suggestedFix: { type: 'string' },
  }, required: ['title', 'severity', 'ticket', 'files', 'evidence', 'reproduction', 'suggestedFix'] } },
  checkedAndFine: { type: 'array', items: { type: 'string' } },
}, required: ['findings', 'checkedAndFine'] }
const VERDICT = { type: 'object', properties: { real: { type: 'boolean' }, severity: { type: 'string', enum: ['high', 'medium', 'low'] }, reproducedHow: { type: 'string' }, reasoning: { type: 'string' }, causedBy: { type: 'array', items: { type: 'string' } } }, required: ['real', 'severity', 'reproducedHow', 'reasoning', 'causedBy'] }
const VERIFY = { type: 'object', properties: {
  resolved: { type: 'boolean' },
  remaining: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' }, severity: { type: 'string', enum: ['high', 'medium', 'low'] }, productCall: { type: 'boolean' } }, required: ['title', 'detail', 'severity', 'productCall'] } },
  revertProof: { type: 'string' }, gates: { type: 'array', items: GATE }, notes: { type: 'string' },
}, required: ['resolved', 'remaining', 'revertProof', 'gates', 'notes'] }
// A test that failed, then passed when re-run alone on the same code, with the timing problem in the test itself.
const FLAKY = { type: 'object', properties: { test: { type: 'string' }, file: { type: 'string' }, runs: { type: 'string' }, whyTestNotProduct: { type: 'string' }, reproduction: { type: 'string' }, suggestedFix: { type: 'string' } }, required: ['test', 'file', 'runs', 'whyTestNotProduct', 'reproduction', 'suggestedFix'] }
const REMAINING_ITEM = VERIFY.properties.remaining.items
const LANE_GATES = { ...VERIFY, properties: { ...VERIFY.properties, flaky: { type: 'array', items: FLAKY },
  remaining: { type: 'array', items: { ...REMAINING_ITEM, properties: { ...REMAINING_ITEM.properties, causedBy: { type: 'array', items: { type: 'string' } } }, required: [...REMAINING_ITEM.required, 'causedBy'] } } }, required: [...VERIFY.required, 'flaky'] }
const GATES = { type: 'object', properties: {
  gates: { type: 'array', items: GATE }, allGreen: { type: 'boolean' },
  failuresFixed: { type: 'array', items: { type: 'object', properties: { what: { type: 'string' }, commit: { type: 'string' } }, required: ['what', 'commit'] } },
  remainingFailures: { type: 'array', items: { type: 'string' } }, flaky: { type: 'array', items: FLAKY }, notes: { type: 'string' },
}, required: ['gates', 'allGreen', 'failuresFixed', 'remainingFailures', 'flaky', 'notes'] }

const UNIT = {}
for (const u of A.units) UNIT[u.id] = { deps: [], implDeps: [], files: [], ...u }
// Refuse to start on a typo: an unknown ID would silently start a unit early or never review a lane.
const problems = []
const inLanes = A.lanes.flat()
for (const id of inLanes) if (!UNIT[id]) problems.push(`lane lists unknown unit ${id}`)
for (const u of Object.values(UNIT)) {
  if (!inLanes.includes(u.id)) problems.push(`unit ${u.id} is in no lane`)
  if (inLanes.filter(x => x === u.id).length > 1) problems.push(`unit ${u.id} is in more than one lane`)
  for (const d of u.deps.concat(u.implDeps)) if (!UNIT[d]) problems.push(`unit ${u.id} waits on unknown unit ${d}`)
  if (PERSONAS && !ROW_EFFORT[u.row]) problems.push(`unit ${u.id} has no rubric row (row: ${Object.keys(ROW_EFFORT).join(' | ')})`)
  for (const i of u.items) if (!T[i]) problems.push(`unit ${u.id} item ${i} has no entry in tickets`)
}
for (const j of A.journeys || []) for (const id of j.units) if (!UNIT[id]) problems.push(`journey ${j.key} covers unknown unit ${id}`)
// A unit waits on its lane predecessor and on its deps; a cycle would hang the run forever.
const waitsOn = {}
for (const id of Object.keys(UNIT)) waitsOn[id] = UNIT[id].deps.concat(UNIT[id].implDeps).filter(d => UNIT[d])
for (const lane of A.lanes) lane.forEach((id, k) => { if (k > 0 && waitsOn[id]) waitsOn[id].push(lane[k - 1]) })
const state = {}
function visit(id, path) {
  if (state[id] === 2) return
  if (state[id] === 1) { problems.push(`dependency cycle: ${path.concat(id).join(' -> ')}`); return }
  state[id] = 1
  for (const d of waitsOn[id] || []) visit(d, path.concat(id))
  state[id] = 2
}
for (const id of Object.keys(UNIT)) visit(id, [])
if (problems.length) throw new Error('wave args invalid:\n- ' + problems.join('\n- '))
// The mid model's builds are sampled: the top model reviews one in reviewOneIn, the first included, and every cross-cutting one.
const midBuilds = PERSONAS ? inLanes.filter(id => builderTier(UNIT[id]) === 'mid') : []
const SAMPLED = new Set(midBuilds.filter((id, k) => k % (PERSONAS.reviewOneIn || 4) === 0 || UNIT[id].row === 'cross'))
const skipsReview = u => LEAN || (!!u.lean && !SAMPLED.has(u.id))
// What later agents proved each unit got wrong, for the scorecard.
const misses = {}, gateBreaks = {}
const gateRuns = { light: 0, rechecked: 0, cleared: 0 }
function deferred() { let r; const p = new Promise(res => { r = res }); return { p, r } }
const done = {}
const implDone = {}
const RESULT = {}   // unit id -> its result, for the digest later agents get
for (const id of Object.keys(UNIT)) { done[id] = deferred(); implDone[id] = deferred() }
const leftovers = []
const jDone = {}
for (const j of A.journeys || []) jDone[j.key] = deferred()
const lanesLanded = deferred()
const closing = []
function openItem(item) {
  leftovers.push(item)
  if (!LEAN) closing.push(closeOut(item).catch(e => ({ item, error: String(e) })))
}
// Lows and product calls never hold a fix loop open: lows become ## Later entries, product calls go on the batch page.
const later = []
const productCalls = []
// Flaky tests never hold a run open: the gate keeper lists a test-side flake, the handoff puts it in Ready.
const flaky = []
function harvestFlaky(v, source) {
  for (const f of (v && v.flaky) || []) if (!flaky.some(x => x.file === f.file && x.test === f.test)) flaky.push({ source, ...f })
}
const blocking = v => ((v && v.remaining) || []).filter(r => !r.productCall && r.severity !== 'low')
const settled = v => !!v && (v.resolved || ((v.remaining || []).length > 0 && blocking(v).length === 0))
const cleanGates = v => !!v && v.resolved && !(v.remaining || []).length && !(v.flaky || []).length && (v.gates || []).length > 0 && v.gates.every(g => /^\s*0\s*$/.test(g.exitCode))
function harvest(v, source) {
  const unsettled = !settled(v)
  for (const r of (v && v.remaining) || []) {
    if (unsettled && !r.productCall && r.severity !== 'low') continue
    const to = r.productCall ? productCalls : later
    if (!to.some(x => x.title === r.title)) to.push({ source, ...r })
  }
}
const REMAINING = `List in remaining everything still wrong or newly broken, each with: severity (high, medium or low, graded honestly); productCall = true when it needs a product, design or wording decision from a person rather than a code fix; detail = how to reproduce it. Missing red-first evidence or a red gate is a high item. A low or a product call never makes resolved false: the runner queues lows for a later wave and puts product calls on the batch page.`
// Verifiers after a fix run the targeted gates when the protocol has them; the final gates run the full suite once at the end.
const VERIFY_GATES = P.reviewGates ? 'Run the REVIEW GATES below (targeted to what the fix touched; the final gates run the full suite at the end) in the snapshot and quote exit codes.' : 'Run the full gates in the snapshot and quote exit codes.'
const VGATES = P.reviewGates || P.gates
const FLAKY_RULE = `FLAKY TESTS: re-run each failing test on its own, on the same code, up to 3 times. If it passes on any re-run, it is flaky; decide where the timing problem lives. In the TEST (waiting for an animation or a re-render, test order, state shared between tests, a timeout tuned for an idle machine): list it in flaky with the runs ("failed 1 of 4"), why the problem is the test and not the product, a reproduction, and a suggested fix that never loosens an assertion; leave it out of remaining and do not fix it here. A builder fixes it from the queue on a quiet machine. In the PRODUCT (a person acting at the same speed would hit it too, or slowness a user on a slow device or network could also cause), or if you cannot tell: it is a real failure; report it like any other.${P.flaky ? `\nThis project's notes on flaky tests:\n${P.flaky}` : ''}`

function ticketsOf(u) { return u.items.map(i => `${i} = ${T[i] || '(no ticket)'}`).join(', ') }
function brief(u) {
  return `UNIT ${u.id} (lane ${u.lane}): ${u.title}\nTickets: ${ticketsOf(u)}. Queue entries: ${u.items.map(i => `"### ${i} — ..."`).join(', ')} in ${REPO}/WORK_QUEUE.md (READ-ONLY).\nBRIEF AND BINDING CALLS:\n${u.brief}${BASELINE}`
}
function protoNote(u) {
  return u.proto ? `\nPROTOTYPE: a planning checker already built and ran a candidate fix for this unit: ${u.proto} (a git diff against the plan's base, tests included). Land it rather than re-deriving it: apply only its test files first (git apply --include=<each test path>), run them and save YOUR red output, then apply the rest and go green. If it no longer applies cleanly, port it by hand. It is a head start, not the spec: the queue entry and the binding calls win, and every anchor still gets verified.\n` : ''
}
function history(results) {
  const lines = results.filter(Boolean).map(r => {
    const commits = [].concat(r.impl ? r.impl.commits : [], ...(r.fixes || []).filter(Boolean).map(f => f.commits || []))
    const decisions = [].concat(r.impl ? r.impl.decisions || [] : [], ...(r.fixes || []).filter(Boolean).map(f => f.decisions || []))
    return `- ${r.unit} (${r.title}): ${r.impl ? r.impl.summary : 'implementer returned nothing'}\n  commits: ${commits.map(c => c.sha.slice(0, 10) + ' ' + c.subject).join(' | ')}${decisions.map(d => `\n  decision: ${d.question} -> ${d.picked} (${d.why})`).join('')}`
  })
  return lines.length ? lines.join('\n') : '(none)'
}

function implPrompt(u, laneHist, depHist, label) {
  return `You are implementing one unit of ${A.wave} in ${REPO}, as one of up to 16 agents working IN PARALLEL in the SAME checkout. The user kicked this wave off with /wave: ultracode quality, test-driven development, no shortcuts.

${brief(u)}
${protoNote(u)}
EARLIER UNITS IN YOUR LANE (already committed):
${laneHist}

UNITS YOU WAITED ON (already committed):
${depHist}

Read ${A.waveDoc} first: its protocol, your lane's row and your lane's calls. The calls are BINDING. Your spec is the queue entry named above (Now / Want / Done when / By hand / Notes / any 🔴 Decision open, built with its recommended answer). Verify every anchor against the code; a named symbol can be wrong.

${P.shared}

${P.hot || ''}

${P.method || ''}

${TDD}

${DECIDE}

${COMMITS}

Your port, if you need one: ${port(label)}. If it is in use, pick any free port between 8100 and 8999.

${QUOTE_RULE}

When finished, return through StructuredOutput.`
}

function reviewPrompt(u, impl, shas, round, prevReview, fixes) {
  const prior = prevReview ? `\nTHIS IS VERIFICATION ROUND ${round}. The previous mustFix list was:\n${JSON.stringify(prevReview.mustFix, null, 1)}\nThe fixer reported:\n${JSON.stringify((fixes || []).filter(Boolean).map(f => ({ fixed: f.fixed, notFixed: f.notFixed, commits: f.commits })), null, 1)}\nConfirm each item is truly resolved (reproduce it, revert-proof every new test) and look for regressions the fix introduced. New mustFix only for real defects.\n` : ''
  return `You are the ADVERSARIAL REVIEWER for one unit of ${A.wave}. You did NOT write this code. Find what is wrong by REPRODUCING it, not by reading it: in past waves 10-15 of every 26 units failed their first review while their tests were green.

${brief(u)}

COMMITS UNDER REVIEW (local, unpushed): ${shas.join(', ')}
IMPLEMENTER'S REPORT: ${JSON.stringify({ status: impl.status, summary: impl.summary, userFacingChange: impl.userFacingChange, testsAdded: impl.testsAdded, decisions: impl.decisions, deviationsFromBrief: impl.deviationsFromBrief, incomplete: impl.incomplete }, null, 1)}
${prior}
DO ALL OF THIS:
1. TDD EVIDENCE: for every test in testsAdded, and every fixer's fixed[].redOutputFile, read the red-output file under ${SP}/tdd/ and confirm it failed for the RIGHT reason before the fix. Missing or wrong-reason red output is a mustFix ("show the test failing against the pre-fix code").${P.visualNeedsTests ? '' : ' A slice marked visual-only with no tests passes when its diff has no logic; otherwise the missing test is a mustFix.'} Set tddEvidence.
2. REVERT-PROOF: in your snapshot, revert each production fix, prove its test goes red, then restore.
3. REPRODUCE the user-visible behaviour the entry describes, end to end, and trace each fix to what the user sees.
4. Check the two shapes we keep writing: a test that restates the production predicate instead of calling it, and dead code that looks wired.
5. ${P.reviewGates ? 'Run the REVIEW GATES below (targeted to this unit; the full gates run once per lane and again at the end)' : 'Run the full gates'} in your snapshot, each redirected to a file, and quote exit codes.
6. TEST PLACEMENT: hold every test in testsAdded to the rule below. A committed BROWSER test that a UNIT test or a PROOF can carry is a mustFix ("move it to <tier>"): it costs every later CI run. A PROOF counts as red-first evidence; revert-proof it from its saved file.

${PLACEMENT}

${P.snapshot}

${P.reviewGates || P.gates}

${QUOTE_RULE}

verdict = fail only for real defects (mustFix). Return through StructuredOutput.`
}

function laneGatesPrompt(ids, results, light) {
  const prior = light === undefined ? '' : `\n\nA CHEAPER GATE KEEPER ALREADY RAN THESE GATES:\n${JSON.stringify(light, null, 1)}\nTrust only a gate it reports at exit code 0 with nothing against it. Run every other gate yourself and judge each failure from your own output: its calls on cause, severity and flakiness are unconfirmed.`
  const tests = results.map(r => `- ${r.unit}: ${((r.impl && r.impl.testsAdded) || []).map(t => `${t.file}, red output ${t.redOutputFile}`).join(' | ') || `none reported${P.visualNeedsTests ? '' : ' (right only for a unit that changed styling, copy or spacing alone)'}`}`).join('\n')
  return `${CONTEXT}${prior}\n\nYou are the LANE GATE KEEPER for lane ${UNIT[ids[0]].lane} (units ${ids.join(', ')}). Each unit's review ran targeted tests only; you run the FULL gates once for the whole lane. Do not fix or commit anything.\n\nTHIS LANE'S COMMITS:\n${history(results)}\n\nTESTS EACH UNIT REPORTED, with the output that shows each one red first (a missing or empty file is missing evidence):\n${tests}\n\nMake a snapshot of HEAD and run every gate below, each redirected to a file, quoting totals; a gate's exitCode is the bare number. For each failure, find its cause. A failure this lane's commits caused is a high item in remaining, with the failing test and the commit, and causedBy = the unit(s) that commit belongs to. A failure outside this lane's files is probably another lane mid-edit: re-run it once in a fresh snapshot of the then-HEAD and report it only if it still fails, naming the commit that broke it. resolved = true only if every gate is green, or every failure is another lane's work in flight or a test-side flake you listed in flaky. ${REMAINING}\n\n${FLAKY_RULE}\n\n${P.snapshot}\n\n${P.gates}\n\n${QUOTE_RULE}\n\nReturn through StructuredOutput.`
}

function fixPrompt(u, impl, review, round) {
  return `You are the FIXER for one unit of ${A.wave}, working in the SHARED checkout ${REPO} alongside other agents. An adversarial reviewer found defects. Fix every mustFix item at its ROOT, where all callers route, with a test that goes red without the fix.

${brief(u)}

IMPLEMENTER'S COMMITS: ${impl.commits.map(c => c.sha.slice(0, 10) + ' ' + c.subject).join(' | ')}
REVIEW (round ${round}), mustFix:
${JSON.stringify(review.mustFix, null, 1)}
shouldFix (only if cheap and clearly right):
${JSON.stringify(review.shouldFix, null, 1)}
Reviewer notes: ${review.notes}

${P.shared}

${P.hot || ''}

${TDD}

${DECIDE}

${COMMITS}

${QUOTE_RULE}

Return through StructuredOutput.`
}

async function runUnit(u, laneResults) {
  const implDeps = await Promise.all(u.implDeps.filter(d => implDone[d]).map(d => implDone[d].p))
  const deps = await Promise.all(u.deps.filter(d => done[d]).map(d => done[d].p))
  log(`${u.id} starting: ${u.title}`)
  const phaseName = 'Lanes'
  const tier = builderTier(u)
  const effort = u.effort || ROW_EFFORT[PERSONAS ? buildRow(u) : '']
  const eff = effort ? { effort } : {}
  const topEff = tier === 'mid' ? { effort: 'high' } : eff   // the row's effort was set for the mid model
  const implLabel = `impl:${u.id}`
  const impl = await run(implLabel, implPrompt(u, history(laneResults), history(deps.concat(implDeps)), implLabel), { phase: phaseName, schema: IMPL, tier, ...eff })
  const result = { unit: u.id, title: u.title, items: u.items, lane: u.lane, impl, reviews: [], fixes: [] }
  RESULT[u.id] = result
  implDone[u.id].r(result)
  if (!impl || !impl.commits || impl.commits.length === 0) {
    log(`${u.id}: implementer produced no commits (${impl ? impl.status : 'null'})`)
    openItem({ unit: u.id, items: u.items, tickets: u.items.map(i => T[i]), kind: 'no-commits', detail: impl ? (impl.incomplete || []).concat(impl.deviationsFromBrief || []) : ['implementer returned nothing'], files: u.files })
    return result
  }
  if (skipsReview(u)) { log(`${u.id} built (lean: no review)`); return result }
  let shas = impl.commits.map(c => c.sha)
  let review = await run(`review:${u.id}`, reviewPrompt(u, impl, shas, 1, null, null), { phase: phaseName, schema: REVIEW, ...topEff })
  result.reviews.push(review)
  let round = 1
  while (review && review.verdict === 'fail' && review.mustFix.length > 0 && round <= 2) {
    const fix = await run(`fix:${u.id}#${round}`, fixPrompt(u, impl, review, round), { phase: phaseName, schema: FIX, ...topEff })
    result.fixes.push(fix)
    if (fix && fix.commits) shas = shas.concat(fix.commits.map(c => c.sha))
    round++
    const prev = review
    review = await run(`verify:${u.id}#${round}`, reviewPrompt(u, impl, shas, round, prev, result.fixes), { phase: phaseName, schema: REVIEW, ...topEff })
    result.reviews.push(review)
  }
  const final = result.reviews[result.reviews.length - 1]
  if (final && final.verdict === 'fail' && final.mustFix.length) {
    openItem({ unit: u.id, items: u.items, tickets: u.items.map(i => T[i]), kind: 'review-cap', mustFix: final.mustFix, notes: final.notes, shas, files: u.files })
  }
  log(`${u.id} done: review ${final ? final.verdict : 'n/a'} after ${result.reviews.length} review(s), ${result.fixes.length} fix pass(es)`)
  return result
}

async function runLane(ids) {
  const out = []
  for (const id of ids) {
    let r = null
    try { r = await runUnit(UNIT[id], out) } catch (e) {
      r = { unit: id, title: UNIT[id].title, items: UNIT[id].items, error: String(e) }
      implDone[id].r(r)
      openItem({ unit: id, items: UNIT[id].items, tickets: UNIT[id].items.map(i => T[i]), kind: 'error', detail: [String(e)], files: UNIT[id].files })
    }
    done[id].r(r)
    out.push(r)
  }
  if (P.reviewGates && !LEAN) {
    const key = ids[0]
    let ver = await run(`lane-gates:${key}`, laneGatesPrompt(ids, out), { phase: 'Lanes', schema: LANE_GATES })
    if (TIERS.light) {
      gateRuns.light++
      if (!cleanGates(ver)) {   // a red, a flake or a gate with no exit 0 is never the light model's call
        ver = await run(`lane-gates-recheck:${key}`, laneGatesPrompt(ids, out, ver), { phase: 'Lanes', schema: LANE_GATES })
        gateRuns.rechecked++
        if (settled(ver)) gateRuns.cleared++
      }
    }
    for (const r of ver ? blocking(ver) : []) for (const id of r.causedBy || []) gateBreaks[id] = (gateBreaks[id] || 0) + 1
    harvest(ver, key)
    harvestFlaky(ver, key)
    const onlyFlaky = !!ver && blocking(ver).length === 0 && (ver.flaky || []).length > 0
    if (!settled(ver) && !onlyFlaky) {
      const items = ids.flatMap(id => UNIT[id].items)
      openItem({ unit: key, items, tickets: items.map(i => T[i]), kind: 'lane-gates', mustFix: (ver ? blocking(ver) : [{ title: 'lane gates did not report', detail: 'the lane gate keeper returned nothing' }]).map(r => ({ title: r.title, file: '', detail: r.detail, howToVerify: '' })), files: ids.flatMap(id => UNIT[id].files) })
    }
  }
  return out
}

// A fix batch claims its files so two fixers never write the same file at once.
const held = new Map()
async function withFiles(files, fn) {
  const fs = Array.from(new Set((files || []).filter(Boolean)))
  while (true) {
    const busy = fs.filter(f => held.has(f))
    if (!busy.length) break
    await Promise.race(busy.map(f => held.get(f)))
  }
  let release
  const p = new Promise(r => { release = r })
  fs.forEach(f => held.set(f, p))
  try { return await fn() } finally { fs.forEach(f => held.delete(f)); release() }
}
function ownersOf(files) {
  const owners = new Set()
  for (const f of files) for (const u of Object.values(UNIT)) if (u.files.some(k => f.includes(k))) owners.add(u.id)
  return Array.from(owners)
}

const CONTEXT = `CONTEXT: ${A.wave} is landing on the LOCAL branch (unpushed) in ${REPO} since ${A.base}; \`git -C ${REPO} log --oneline ${A.base}..HEAD\` lists every commit. Tickets: ${Object.keys(T).map(k => `${k}=${T[k]}`).join(', ')}. Plan and binding calls: ${A.waveDoc}. Specs: the matching "### <ID>" entries in ${REPO}/WORK_QUEUE.md (READ-ONLY). Other lanes may still be committing while you work.${BASELINE}`
const context = ids => `${CONTEXT}\n\nWHAT THE UNITS DID (builders' summaries and decisions; a deliberate choice here is not a defect):\n${history(ids.map(id => RESULT[id]))}`
const FIX_RULES = `RULES FOR WRITING IN THE SHARED CHECKOUT:
${P.shared}
${P.hot || ''}
Before editing a file, check it for uncommitted changes you did not make; if it has some, another agent is mid-edit: leave it and list the item in notFixed as "owned by a running lane: <file>".
${TDD}
${DECIDE}
${COMMITS}
${QUOTE_RULE}`

function jPrompt(j) {
  return `${context(j.units)}\n\nYou are a CROSS-LANE ADVERSARIAL REVIEWER for journey ${j.key} "${j.title}". Each unit was already reviewed on its own; your job is the defects that appear where lanes COMPOSE, plus anything the per-unit reviews missed. In past waves this pass found 34-39 real defects each time. Find real user-visible or data-integrity defects, not style. Only your high and medium findings get an independent check and a fix in this run. A low goes straight to the queue as you wrote it, so grade honestly and give every finding a reproduction someone else can run.\n\nFOCUS:\n${j.focus}\n\n${P.snapshot}\n\nREPRODUCE every finding (a throwaway test, a browser script in an isolated snapshot, or a precise trace through production code when a test is impractical). List what you checked and found fine.\n\n${QUOTE_RULE}\n\nReturn through StructuredOutput.`
}
function skepticPrompt(f, j) {
  return `${CONTEXT}\n\nYou are a SKEPTICAL VERIFIER. A cross-lane reviewer (journey ${j.key} "${j.title}") reported the finding below. Try to REFUTE it: reproduce it yourself from scratch against current code. real = true only if you reproduced the harm yourself. Re-grade severity honestly. Default to real = false when you cannot reproduce it. causedBy = the unit IDs whose commits put the harm there (\`git log\` and \`git blame\` on the lines at fault), from: ${j.units.map(id => `${id} (${(((RESULT[id] || {}).impl || {}).commits || []).map(c => c.sha.slice(0, 10)).join(' ')})`).join(', ')}. Empty when it was there before this wave.\n\nFINDING:\n${JSON.stringify(f, null, 1)}\n\n${P.snapshot}\n\n${QUOTE_RULE}\n\nReturn through StructuredOutput.`
}
function jFixPrompt(j, confirmed, round, prevVerify) {
  return `${context(j.units)}\n\nYou are the FIXER for confirmed cross-lane defects from journey ${j.key} "${j.title}". Each was reproduced by a reviewer AND independently by a skeptic, and each is high or medium. Fix every one at its root with a test that goes red without the fix. Lows from this journey are queued for a later wave: do not fix them here.\n${prevVerify ? `\nThis is fix round ${round}; the verifier says:\n${JSON.stringify(prevVerify, null, 1)}\n` : ''}\nCONFIRMED FINDINGS:\n${JSON.stringify(confirmed.map(f => ({ title: f.title, severity: f.verdict.severity, ticket: f.ticket, files: f.files, evidence: f.evidence, reproduction: f.reproduction, suggestedFix: f.suggestedFix })), null, 1)}\n\n${FIX_RULES}\n\nReturn through StructuredOutput.`
}
function jVerifyPrompt(j, confirmed, fix) {
  return `${CONTEXT}\n\nYou are an INDEPENDENT VERIFIER for cross-lane fixes from journey ${j.key} "${j.title}". For each finding, reproduce the original scenario against the new code and confirm the harm is gone by every path you can find; read each fixer's red-output file (fixed[].redOutputFile) and confirm it failed for the right reason; revert-proof each new test in your snapshot. Missing red-first evidence means resolved = false. ${VERIFY_GATES} resolved = true only if every finding is gone and nothing high or medium regressed. ${REMAINING}\n\nFINDINGS:\n${JSON.stringify(confirmed.map(f => ({ title: f.title, reproduction: f.reproduction })), null, 1)}\nFIXER'S REPORT:\n${JSON.stringify(fix, null, 1)}\n\n${P.snapshot}\n\n${VGATES}\n\n${QUOTE_RULE}\n\nReturn through StructuredOutput.`
}

async function runJourney(j) {
  await Promise.all(j.units.filter(id => done[id]).map(id => done[id].p))
  log(`${j.key} ${j.title}: its lanes have landed, starting the journey review`)
  const found = await run(`journey:${j.key}`, jPrompt(j), { phase: 'Journeys', schema: FINDINGS })
  const findings = (found && found.findings) || []
  // Skeptics check only what the reviewer graded high or medium (2026-10-06: 0 of 37 lows re-graded up, 4 refuted;
  // 10 of 17 mediums re-graded down). A low goes to later unchecked. Labels keep the finding's own number.
  const numbered = findings.map((f, i) => ({ f, n: i + 1 }))
  const unchecked = numbered.filter(x => x.f.severity === 'low').map(x => ({ ...x.f, journey: j.key, verdict: null }))
  const verdicts = await parallel(numbered.filter(x => x.f.severity !== 'low').map(({ f, n }) => () => run(`skeptic:${j.key}#${n}`, skepticPrompt(f, j), { phase: 'Journeys', schema: VERDICT }).then(v => ({ ...f, journey: j.key, verdict: v }))))
  const judged = verdicts.filter(Boolean)
  const real = judged.filter(f => f.verdict && f.verdict.real)
  const confirmed = real.filter(f => f.verdict.severity !== 'low')
  for (const f of confirmed) for (const id of f.verdict.causedBy || []) (misses[id] = misses[id] || []).push({ source: j.key, severity: f.verdict.severity, title: f.title })
  const laterEntry = f => ({ source: j.key, title: f.title, severity: 'low', productCall: false, ticket: f.ticket, detail: `${f.reproduction}\nEvidence: ${f.evidence}\nFiles: ${(f.files || []).join(', ')}\nSuggested fix: ${f.suggestedFix}` })
  for (const f of real) if (f.verdict.severity === 'low') later.push(laterEntry(f))
  for (const f of unchecked) later.push({ ...laterEntry(f), unconfirmed: true })
  log(`${j.key}: ${findings.length} findings, ${unchecked.length} low queued unchecked, ${real.length} of ${judged.length} checked confirmed by a skeptic, ${confirmed.length} high or medium to fix now`)
  const out = { journey: j.key, title: j.title, checkedAndFine: (found && found.checkedAndFine) || [], findings: judged.concat(unchecked), fixes: [], verifies: [] }
  if (!confirmed.length) return out
  const files = confirmed.flatMap(f => f.files || [])
  const owners = ownersOf(files).filter(id => !j.units.includes(id))
  if (owners.length) { log(`${j.key}: fix waits for lanes still owning its files: ${owners.join(', ')}`); await Promise.all(owners.map(id => done[id].p)) }
  let ver = null
  for (let round = 1; round <= 2; round++) {
    const fix = await withFiles(files, () => run(`jfix:${j.key}#${round}`, jFixPrompt(j, confirmed, round, ver && { ...ver, remaining: blocking(ver) }), { phase: 'Journeys', schema: FIX }))
    out.fixes.push(fix)
    ver = await run(`jverify:${j.key}#${round}`, jVerifyPrompt(j, confirmed, fix), { phase: 'Journeys', schema: VERIFY })
    out.verifies.push(ver)
    if (settled(ver)) break
  }
  harvest(ver, j.key)
  if (!settled(ver)) {
    openItem({ unit: j.key, items: [], tickets: Array.from(new Set(confirmed.map(f => f.ticket))), kind: 'journey', mustFix: blocking(ver).map(r => ({ title: r.title, file: '', detail: r.detail, howToVerify: '' })), files })
  }
  return out
}

// A close-out starts as soon as its item exists, once every lane has landed and every journey covering its unit is done.
// withFiles keeps it off files a journey fixer or another close-out is writing.
async function closeOut(item) {
  await lanesLanded.p
  await Promise.all((A.journeys || []).filter(j => j.units.includes(item.unit)).map(j => jDone[j.key].p))
  return withFiles(item.files || [], async () => {
    const fixes = []
    let ver = null
    // The rescue model takes what the top model's fix rounds left open: at once for a capped review or journey, else after two rounds here.
    const plan = !TIERS.rescue ? ['top', 'top'] : ['review-cap', 'journey'].includes(item.kind) ? ['rescue', 'rescue'] : ['top', 'top', 'rescue']
    for (const [k, tier] of plan.entries()) {
      const round = k + 1
      const label = `close:${item.unit}:${item.kind}#${round}`
      const prompt = `${context(UNIT[item.unit] ? [item.unit] : [])}\n\nEvery lane has landed. Journey fixers and other close-out fixers may still be committing, never on this item's files. Close this OPEN ITEM (kind: ${item.kind}) at the ROOT, with a test that reproduces the exact scenario through production code, red first.\n\nOPEN ITEM:\n${JSON.stringify(item, null, 1)}\n${ver ? `\nYour previous round did not resolve it. The verifier says:\n${JSON.stringify({ ...ver, remaining: blocking(ver) }, null, 1)}\n` : ''}\n${FIX_RULES}\n\nReturn through StructuredOutput.`
      let fix = await run(label, prompt, { phase: 'Close open items', schema: FIX, tier })
      if (!fix && tier === 'rescue') fix = await run(`${label}-top`, prompt, { phase: 'Close open items', schema: FIX })   // not on this plan, or out of credits
      fixes.push(fix)
      ver = await run(`close-verify:${item.unit}:${item.kind}#${round}`, `${CONTEXT}\n\nYou are an INDEPENDENT VERIFIER. An open item was reported fixed; prove or disprove it by REPRODUCING the scenario against the new code, read the fixer's red-output files and confirm each failed for the right reason, and revert-proof each new test in a snapshot. Missing red-first evidence means resolved = false. ${VERIFY_GATES}\n\nOPEN ITEM:\n${JSON.stringify(item, null, 1)}\nFIXER'S REPORT:\n${JSON.stringify(fix, null, 1)}\n\n${P.snapshot}\n\n${VGATES}\n\n${QUOTE_RULE}\n\nresolved = true only if the high and medium harm is gone by every path you can find. ${REMAINING} Return through StructuredOutput.`, { phase: 'Close open items', schema: VERIFY })
      if (settled(ver)) break
    }
    harvest(ver, item.unit)
    return { item, fixes, verdict: ver, rescued: plan[fixes.length - 1] === 'rescue' }
  })
}

phase('Lanes')
const lanePromise = parallel(A.lanes.map(ids => () => runLane(ids)))
const journeyPromise = parallel((LEAN ? [] : A.journeys || []).map(j => () => runJourney(j).finally(() => jDone[j.key].r())))
const laneResults = (await lanePromise).filter(Boolean).flat()
lanesLanded.r()
const journeyResults = (await journeyPromise).filter(Boolean)

phase('Close open items')
if (leftovers.length) log(`${leftovers.length} open items left after the review caps; each close-out started as soon as it could`)
const closeResults = await Promise.all(closing)

phase('Final gates')
const finalRepair = (BASELINE ? 'Fix in-wave failures and regressions at their root with a commit (test red first), then re-run that gate. Preserve outside-wave baseline failures in remainingFailures; allGreen is false while any full gate is red. A stale test\'s premise gets fixed only within scope, never weakened or deleted.' : 'Fix any failure at its root with a commit (test red first), then re-run that gate. A stale test\'s premise gets fixed, never deleted.') + ' A test-side flake (FLAKY TESTS below) is listed, not fixed.'
const gates = await run('final-gates', `${context(Object.keys(UNIT))}\n\nEvery lane, journey and close-out fix has finished. You are the FINAL GATE KEEPER; no other agent is writing now.\n1. \`git -C ${REPO} status --porcelain\`: report anything uncommitted. If a stray file obviously belongs to one of this wave's commits, add it in its own commit; otherwise leave it and report it.\n2. \`${SP}/wave/lock.sh status\` must show no locks; report any.\n3. Run the full gates IN THE SHARED TREE, each redirected to a file, quoting exit codes and totals. For each whole suite, time the run (\`date +%s\` before and after) and set the gate's tests (the test count) and minutes: the handoff compares them with the baseline to show what this wave adds to every CI run.\n${P.gates}\n4. ${finalRepair}\n5. ${FLAKY_RULE}\nA gate whose only failures are test-side flakes you listed counts as green; name each one in notes too.\n\n${FIX_RULES}\n\nReturn through StructuredOutput.`, { phase: 'Final gates', schema: GATES })
harvestFlaky(gates, 'final-gates')

const gateFixes = (gates && gates.failuresFixed) || []
const gateVerify = gateFixes.length && !LEAN ? await run('final-gates-verify', `${CONTEXT}\n\nYou are an INDEPENDENT VERIFIER. The final gate keeper fixed these failures with new commits:\n${JSON.stringify(gateFixes, null, 1)}\nFor each: read the commit, confirm a test was written first and seen failing for the right reason (its red-output file under ${SP}/tdd/), revert-proof it in a snapshot, and confirm the fix is at the root, not a weakened test. Then run the full gates in the snapshot and quote exit codes.\n\n${P.snapshot}\n\n${P.gates}\n\n${QUOTE_RULE}\n\nresolved = true only if every fix holds. Return through StructuredOutput.`, { phase: 'Final gates', schema: VERIFY }) : null

return {
  units: laneResults.map(r => ({ unit: r.unit, title: r.title, items: r.items, lane: r.lane, lean: skipsReview(UNIT[r.unit]), error: r.error || null, impl: r.impl || null, finalVerdict: r.reviews && r.reviews.length ? (r.reviews[r.reviews.length - 1] || {}).verdict : null, reviews: r.reviews || [], fixes: r.fixes || [] })),
  journeys: journeyResults,
  leftovers,
  closeResults,
  later,
  productCalls,
  flaky,
  gates,
  gateVerify,
  // personas.py record reads this: how each builder tier did, by rubric row.
  scorecard: PERSONAS && {
    lean: LEAN,
    effort: WAVE_EFFORT,
    models: Object.fromEntries(Object.entries(TIERS).filter(([, t]) => t).map(([k, t]) => [k, t.model])),
    units: laneResults.map(r => {
      const reviews = (r.reviews || []).filter(Boolean)
      return { unit: r.unit, row: UNIT[r.unit].row, tier: builderTier(UNIT[r.unit]), built: r.impl ? (r.impl.commits || []).length > 0 : null, reviewed: reviews.length > 0,
        firstReview: reviews.length ? reviews[0].verdict : null, fixRounds: (r.fixes || []).length, tests: ((r.impl && r.impl.testsAdded) || []).length, misses: misses[r.unit] || [], gateBreaks: gateBreaks[r.unit] || 0 }
    }),
    gates: gateRuns,
    rescue: { items: closeResults.filter(c => c.rescued).length, solved: closeResults.filter(c => c.rescued && settled(c.verdict)).length },
  },
}
