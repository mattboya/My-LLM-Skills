import { readFileSync } from 'node:fs'
// Run: node ~/.agents/skills/wave/lane-runner.check.mjs  (stub agents; proves the control flow after any runner edit)
const src = readFileSync(new URL('./lane-runner.js', import.meta.url), 'utf8').replace(/^export const meta/m, 'const meta')
const body = new Function('args', 'agent', 'parallel', 'log', 'phase', `return (async () => {\n${src}\n})()`)
const calls = []
const reviewCount = {}
const prompts = {}, started = {}, ended = {}, optsOf = {}
const sev = p => p.includes('"severity": "low"') ? 'low' : p.includes('"severity": "medium"') ? 'medium' : 'high'
const find = (t, severity, file) => ({ title: t, severity, ticket: 'T', files: [file], evidence: '', reproduction: 'r', suggestedFix: '' })
const JOURNEY_FINDINGS = { J1: [find('J1-low', 'low', 'a.ts'), find('J1-high', 'high', 'a.ts')], J2: [find('J2-high', 'high', 'c.ts'), find('J2-downgraded', 'medium', 'c.ts')], J3: [find('J3-low', 'low', 'b.ts')], J4: [find('J4-medium', 'medium', 'd.ts')], J5: [] }
const rem = (title, severity, productCall) => ({ title, detail: 'd', severity, productCall })
const flake = test => ({ test, file: 'e2e/pill.spec.ts', runs: 'failed 1 of 4', whyTestNotProduct: 'clicks while the page fades in', reproduction: 'r', suggestedFix: 'wait for the fade' })
let flakyStub = false   // the flaky run: L2's lane gate is red only on a test-side flake
let personaStub = false   // the persona runs: L2's light gate keeper is clean, J1's high finding came from U2, and Fable is unavailable when rescueDown
let rescueDown = false
let leanStub = false   // the lean run: U3's builder commits nothing, and final gates fix one failure
async function agent(prompt, opts) {
  const l = opts.label; calls.push(l); prompts[l] = prompt; optsOf[l] = opts; started[l] = performance.now()
  await new Promise(r => setTimeout(r, l === 'journey:J5' ? 400 : /:U3\b/.test(l) ? 20 : 5))   // U3 is the slow lane, J5 the slow journey
  ended[l] = performance.now()
  if (personaStub && leanStub && l === 'impl:U5') return null
  if (leanStub && l === 'impl:U3') return { status: 'blocked', commits: [], filesTouched: [], summary: l, userFacingChange: '', testsAdded: [], decisions: [], deviationsFromBrief: [], pendingHumanSteps: [], openQuestions: [], crossLaneNotes: [], reviewPlan: [], laterItems: [], incomplete: ['could not build'] }
  if (leanStub && l === 'final-gates') return { gates: [], allGreen: true, failuresFixed: [{ what: 'lint', commit: 'g1' }], remainingFailures: [], notes: '' }
  if (l.startsWith('impl:')) return { status: 'complete', commits: [{ sha: 'abc' + l, ticket: 'T', subject: l }], filesTouched: [], summary: l, userFacingChange: '', testsAdded: l === 'impl:U3' ? [{ file: 'c.test.ts', what: 'w', tier: 'unit', sawRedFirst: true, redOutputFile: '/sp/tdd/U3-red.txt' }] : [], decisions: [{ question: 'Q-' + l, optionA: 'a', optionB: 'b', picked: 'a', why: 'W-' + l, productFlavour: false, often: 3 }],deviationsFromBrief: [], pendingHumanSteps: [], openQuestions: [], crossLaneNotes: [], reviewPlan: [], laterItems: [], incomplete: [] }
  if (l.startsWith('review:') || l.startsWith('verify:')) {
    const u = l.split(':')[1].split('#')[0]; reviewCount[u] = (reviewCount[u] || 0) + 1
    const fail = (u === 'U1' && reviewCount[u] < 3) || u === 'U3'   // U1 fails twice then passes; U3 never passes
    return { verdict: fail ? 'fail' : 'pass', mustFix: fail ? [{ title: 'bug', file: 'f', detail: 'd', howToVerify: 'h' }] : [], shouldFix: [], tddEvidence: { ok: true, detail: '' }, revertProofs: [], reproduced: [], gates: [], notes: '' }
  }
  if (rescueDown && l.startsWith('close:') && opts.model === 'fable') return null
  if (l.startsWith('fix:') || l.startsWith('jfix:') || l.startsWith('close:')) return { commits: [{ sha: 'fix' + l, ticket: 'T', subject: l }], fixed: [], notFixed: [], decisions: [], reviewPlanAdditions: [], summary: '' }
  if (l.startsWith('journey:')) return { findings: JOURNEY_FINDINGS[l.slice(8)], checkedAndFine: [] }
  if (l.startsWith('skeptic:')) return { real: true, severity: prompt.includes('J2-downgraded') ? 'low' : sev(prompt), reproducedHow: '', reasoning: '', causedBy: l === 'skeptic:J1#2' ? ['U2'] : [] }
  // J1's first verify leaves only a low and a product call (settled); J4's never settles (a medium stays)
  if (l === 'jverify:J1#1') return { resolved: false, remaining: [rem('new low', 'low', false), rem('ask Ed', 'medium', true)], revertProof: '', gates: [], notes: '' }
  if (l.startsWith('jverify:J4#')) return { resolved: false, remaining: [rem('still broken', 'medium', false), rem('J4 side low', 'low', false)], revertProof: '', gates: [], notes: '' }
  if (l.startsWith('jverify:') || l.startsWith('close-verify:')) return { resolved: true, remaining: [], revertProof: '', gates: [], notes: '' }
  if (l === 'final-gates-verify') return { resolved: true, remaining: [], revertProof: '', gates: [], notes: '' }
  if (flakyStub && l === 'final-gates') return { gates: [], allGreen: true, failuresFixed: [], remainingFailures: [], flaky: [flake('pill.spec.ts:119'), flake('other.spec.ts:7')], notes: '' }
  if (l === 'final-gates') return { gates: [], allGreen: true, failuresFixed: [], remainingFailures: [], notes: '' }
  if (flakyStub && l === 'lane-gates:U3') return { resolved: false, remaining: [], flaky: [flake('pill.spec.ts:119')], revertProof: '', gates: [], notes: '' }
  if (personaStub && l === 'lane-gates:U3') return { resolved: true, remaining: [], flaky: [], revertProof: '', gates: [{ name: 'unit', exitCode: '0', summary: '9 passed' }], notes: '' }
  if (personaStub && l === 'lane-gates:U4') return { resolved: true, remaining: [], flaky: [], revertProof: '', gates: [{ name: 'unit', exitCode: '0 on the gate run; 1 on a repeat', summary: 'LIGHT-SAID-GREEN' }], notes: '' }
  if (l === 'lane-gates:U1') return { resolved: false, remaining: [rem('lane red', 'high', false), rem('lane low', 'low', false)], revertProof: '', gates: [], notes: '' }   // L1's full gates go red
  if (l === 'lane-gates-recheck:U1') return { resolved: false, remaining: [{ ...rem('lane red', 'high', false), causedBy: ['U2'] }], flaky: [], revertProof: '', gates: [], notes: '' }
  if (l.startsWith('lane-gates')) return { resolved: true, remaining: [], revertProof: '', gates: [], notes: '' }
  throw new Error('unexpected label ' + l)
}
async function parallel(thunks) { return Promise.all(thunks.map(t => t().catch(() => null))) }
const args = {
  wave: 'Sim', repo: '/r', sp: '/sp', base: 'b0', waveDoc: '/r/w.md', tickets: { A: 'T-1', B: 'T-2', C: 'T-3' }, coAuthor: 'Co-Authored-By: x',
  protocol: { shared: 'S', hot: '', method: '', snapshot: 'SN', gates: 'G' },
  units: [ { id: 'U1', lane: 'L1', title: 'one', items: ['A'], files: ['a.ts'], brief: 'b' }, { id: 'U2', lane: 'L1', title: 'two', items: ['B'], brief: 'b' },
           { id: 'U3', lane: 'L2', title: 'three', items: ['C'], deps: ['U1'], files: ['c.ts'], brief: 'b' } ],
  lanes: [['U1', 'U2'], ['U3']],
  journeys: [{ key: 'J1', title: 'j', units: ['U1', 'U2'], focus: 'f' }, { key: 'J2', title: 'j', units: ['U3'], focus: 'f' }, { key: 'J3', title: 'j', units: ['U2'], focus: 'f' },
             { key: 'J4', title: 'j', units: ['U1'], focus: 'f' }, { key: 'J5', title: 'j', units: ['U2'], focus: 'f' }],
  seeds: { 'impl:U2': { status: 'complete', commits: [{ sha: 'seeded', ticket: 'T-2', subject: 's' }], filesTouched: [], summary: 'seeded', userFacingChange: '', testsAdded: [], decisions: [], deviationsFromBrief: [], pendingHumanSteps: [], openQuestions: [], crossLaneNotes: [], reviewPlan: [], laterItems: [], incomplete: [] } },
}
const logs = []
const out = await body(args, agent, parallel, m => logs.push(m), () => {})
const idx = l => calls.indexOf(l)
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
assert(!calls.includes('impl:U2'), 'seeded impl:U2 not re-run')
assert(idx('impl:U3') > idx('verify:U1#3'), 'U3 waits for U1 to finish its fix rounds')
assert(calls.filter(c => c.startsWith('fix:U1')).length === 2, 'U1 got exactly 2 fix rounds')
assert(calls.filter(c => c.startsWith('fix:U3')).length === 2 && out.leftovers.some(l => l.unit === 'U3' && l.kind === 'review-cap'), 'U3 capped at 2 fixes and left an open item')
assert(idx('journey:J1') > idx('review:U2'), 'journey J1 starts only after its lanes land')
assert(calls.some(c => c.startsWith('close:U3')), 'close-open-items ran for U3')
assert(calls[calls.length - 1] === 'final-gates', 'final gates run last')
assert(out.units.length === 3 && out.gates.allGreen, 'returns units + gates')

// Lows and product calls never hold a fix loop open: lows go to later, product calls to productCalls.
assert(!calls.some(c => c.startsWith('jfix:J3')) && out.later.some(l => l.source === 'J3' && l.title === 'J3-low'), 'a journey with only lows skips the fix loop; its lows go to later')
assert(prompts['jfix:J1#1'].includes('J1-high') && !prompts['jfix:J1#1'].includes('J1-low'), 'the journey fixer gets high and medium findings only')
assert(!calls.includes('jfix:J1#2') && !out.leftovers.some(l => l.unit === 'J1'), 'a verify left with only a low and a product call ends the loop')
assert(out.later.some(l => l.title === 'new low') && out.productCalls.some(p => p.title === 'ask Ed'), 'a verifier\'s lows go to later, its product calls to productCalls')
const j4 = out.leftovers.find(l => l.unit === 'J4')
assert(j4 && j4.mustFix.length === 1 && j4.mustFix[0].title === 'still broken' && out.later.some(l => l.title === 'J4 side low'), 'an unsettled journey hands close-out only its blocking items')
// 2026-10-06: skeptics check only what the reviewer graded high or medium; a reviewer's low goes to later unchecked.
assert(calls.includes('skeptic:J1#2') && !calls.includes('skeptic:J1#1') && !calls.some(c => c.startsWith('skeptic:J3#')), 'skeptics check only high and medium findings, each under its own finding number')
assert(out.later.some(l => l.title === 'J1-low' && l.unconfirmed === true) && out.later.some(l => l.title === 'J3-low' && l.unconfirmed === true), 'a reviewer-graded low goes to later marked unconfirmed')
assert(calls.includes('skeptic:J2#2') && !prompts['jfix:J2#1'].includes('J2-downgraded') && out.later.some(l => l.title === 'J2-downgraded' && !l.unconfirmed), 'a medium the skeptic re-grades low goes to later as checked, not to the fixer')
assert(!out.later.find(l => l.title === 'new low').unconfirmed, 'a verifier\'s lows are not marked unconfirmed')
assert(out.journeys.find(x => x.journey === 'J1').findings.length === 2, 'the journey result still lists every finding, checked or not')
// Close-out starts as soon as its item exists, once every lane has landed and every journey covering its unit is done.
const laneEnd = Math.max(...Object.keys(ended).filter(l => /^(impl|review|fix|verify):/.test(l)).map(l => ended[l]))
assert(started['close:J4:journey#1'] >= laneEnd, 'close-out waits for every lane to land')
assert(started['close:J4:journey#1'] < ended['journey:J5'], 'close-out does not wait for unrelated journeys')
assert(started['close:U3:review-cap#1'] >= ended['jverify:J2#1'], 'a unit\'s close-out waits for the journeys covering it')

// Bad args must stop the run before any agent starts.
const bad = { ...args, units: args.units.map(u => u.id === 'U3' ? { ...u, deps: ['U9'] } : u), journeys: [{ key: 'J2', title: 'j', units: ['U7'], focus: 'f' }] }
let err = null
const before = calls.length
try { await body(bad, agent, parallel, () => {}, () => {}) } catch (e) { err = String(e) }
assert(err && err.includes('U3 waits on unknown unit U9') && err.includes('journey J2 covers unknown unit U7') && calls.length === before, 'invalid args refused before any agent runs')

// A cycle across lanes must be refused, not hang.
const cyc = { ...args, units: args.units.map(u => u.id === 'U1' ? { ...u, deps: ['U3'] } : u) }
let cerr = null
try { await body(cyc, agent, parallel, () => {}, () => {}) } catch (e) { cerr = String(e) }
assert(cerr && cerr.includes('dependency cycle'), 'dependency cycle refused')
assert(calls.some(c => c.startsWith('close:U3:review-cap#')), 'close-out labels are deterministic (unit:kind#round)')

// Trial switch: protocol.reviewGates gives reviews the targeted gates and adds one full-gates run per lane; a red one becomes an open item.
assert(!calls.some(c => c.startsWith('lane-gates:')) && !prompts['review:U1'].includes('targeted to this unit') && prompts['review:U1'].includes('\n\nG\n\n'), 'without reviewGates: no lane gates, reviews run the full gates')
assert(prompts['jverify:J1#1'].includes('\n\nG\n\n') && prompts[calls.find(c => c.startsWith('close-verify:'))].includes('\n\nG\n\n'), 'without reviewGates: journey and close-out verifiers run the full gates')
calls.length = 0; for (const k in reviewCount) delete reviewCount[k]
const out2 = await body({ ...args, seeds: {}, protocol: { ...args.protocol, reviewGates: 'RG-TARGETED' } }, agent, parallel, () => {}, () => {})
assert(prompts['review:U1'].includes('RG-TARGETED') && prompts['review:U1'].includes('targeted to this unit') && prompts['verify:U1#3'].includes('RG-TARGETED'), 'with reviewGates: every unit review runs the targeted gates')
assert(calls.filter(c => c.startsWith('lane-gates:')).sort().join() === 'lane-gates:U1,lane-gates:U3', 'one lane-gates run per lane, keyed by its first unit')
assert(prompts['lane-gates:U1'].includes('\n\nG\n\n') && !prompts['lane-gates:U1'].includes('RG-TARGETED'), 'lane gates run the full gates')
assert(started['lane-gates:U1'] >= Math.max(ended['review:U2'], ended['verify:U1#3']), 'lane gates start after the lane\'s last unit settles')
assert(out2.leftovers.some(l => l.unit === 'U1' && l.kind === 'lane-gates' && l.mustFix.length === 1 && l.mustFix[0].title === 'lane red') && calls.includes('close:U1:lane-gates#1'), 'a red lane gate becomes an open item and is closed out')
assert(out2.later.some(l => l.title === 'lane low') && !out2.leftovers.some(l => l.unit === 'U3' && l.kind === 'lane-gates'), 'a lane gate\'s lows go to later; a green lane opens nothing')

// Lean mode (/wave lean): builders only, then one final-gates run. No reviews, lane gates, journeys, close-outs or gate verifier.
calls.length = 0; leanStub = true
const out3 = await body({ ...args, lean: true, seeds: {}, protocol: { ...args.protocol, reviewGates: 'RG-TARGETED' } }, agent, parallel, () => {}, () => {})
leanStub = false
assert(calls.every(c => c.startsWith('impl:') || c === 'final-gates'), 'lean: only builders and final gates run (got ' + calls.join(',') + ')')
assert(calls.filter(c => c === 'final-gates').length === 1 && calls[calls.length - 1] === 'final-gates', 'lean: final gates run once, last, with no verifier after their fixes')
assert(idx('impl:U3') > idx('impl:U1') && idx('impl:U2') > idx('impl:U1'), 'lean: lane order and deps still hold')
assert(out3.leftovers.some(l => l.unit === 'U3' && l.kind === 'no-commits') && out3.closeResults.length === 0, 'lean: a unit that built nothing is reported, not closed out')
assert(out3.units.length === 3 && out3.journeys.length === 0, 'lean: returns every unit and no journeys')
assert(prompts['final-gates'].includes('FLAKY TESTS') && optsOf['final-gates'].schema.required.includes('flaky'), 'lean: the only gate keeper gets the flaky rule and must report a flaky list')

// 2026-10-03: slim agent types, per-unit effort, risk-tiered review, planner prototypes, targeted verifies.
assert(optsOf['impl:U1'].agentType === undefined && optsOf['final-gates'].agentType === undefined, 'without agentTypes: agents use the default subagent type')
calls.length = 0; for (const k in reviewCount) delete reviewCount[k]
const units4 = args.units.map(u => u.id === 'U2' ? { ...u, lean: true } : u.id === 'U3' ? { ...u, effort: 'max' } : { ...u, proto: '/sp/proto/A.patch' })
const out4 = await body({ ...args, seeds: {}, units: units4, agentTypes: { builder: 'wave-builder', checker: 'wave-checker' }, protocol: { ...args.protocol, reviewGates: 'RG-TARGETED' } }, agent, parallel, () => {}, () => {})
const typeOf = l => optsOf[l] && optsOf[l].agentType
const builders = calls.filter(c => /^(impl|fix|jfix|close|final-gates)(:|$)/.test(c))
const checkers = calls.filter(c => !builders.includes(c))
assert(builders.length >= 5 && builders.every(c => typeOf(c) === 'wave-builder'), 'agentTypes: builders and fixers run as the builder type (' + builders.filter(c => typeOf(c) !== 'wave-builder').join(',') + ')')
assert(checkers.length >= 8 && checkers.every(c => typeOf(c) === 'wave-checker'), 'agentTypes: reviewers, verifiers, skeptics, journeys and gate keepers run as the checker type (' + checkers.filter(c => typeOf(c) !== 'wave-checker').join(',') + ')')
assert(['impl:U3', 'review:U3', 'fix:U3#1', 'verify:U3#2'].every(l => optsOf[l] && optsOf[l].effort === 'max'), 'per-unit effort: the unit\'s builder, reviews and fixes run at it')
assert(optsOf['impl:U1'].effort === undefined && optsOf['journey:J1'].effort === undefined && optsOf['skeptic:J1#2'].effort === undefined, 'other units and the journeys keep the session effort')
assert(optsOf['lane-gates:U1'].effort === 'medium' && optsOf['lane-gates:U3'].effort === 'medium', 'lane gate keepers run at medium effort')
assert(!calls.some(c => /^(review|verify|fix):U2\b/.test(c)), 'risk-tiered: a lean unit gets no per-unit review or fix')
assert(['journey:J1', 'journey:J3', 'journey:J5', 'lane-gates:U1'].every(l => calls.includes(l)), 'risk-tiered: the journeys and lane gates covering a lean unit still run')
const u1r = out4.units.find(u => u.unit === 'U1'), u2r = out4.units.find(u => u.unit === 'U2')
assert(u2r.lean === true && u2r.reviews.length === 0 && u1r.lean === false && u1r.reviews.length === 3, 'risk-tiered: results say which units skipped review')
assert(prompts['impl:U1'].includes('/sp/proto/A.patch') && prompts['impl:U1'].includes('PROTOTYPE') && !prompts['impl:U3'].includes('PROTOTYPE'), 'a unit with a planner prototype gets it in its build prompt; others do not')
assert(prompts['impl:U1'].includes('Simplified Technical English') && prompts['impl:U1'].includes('COMMIT MESSAGES'), 'builders get the STE writing rule with the commit rules')
const cv4 = calls.find(c => c.startsWith('close-verify:'))
assert(prompts['jverify:J1#1'].includes('RG-TARGETED') && !prompts['jverify:J1#1'].includes('\n\nG\n\n'), 'with reviewGates: journey verifiers run the targeted gates')
assert(cv4 && prompts[cv4].includes('RG-TARGETED') && !prompts[cv4].includes('\n\nG\n\n'), 'with reviewGates: close-out verifiers run the targeted gates')
assert(prompts['final-gates'].includes('\nG\n') && !prompts['final-gates'].includes('RG-TARGETED'), 'the final gates still run the full gates')

// Auto may continue independently verifiable work alongside a known unrelated baseline failure.
calls.length = 0; for (const k in reviewCount) delete reviewCount[k]
await body({ ...args, seeds: {}, baselineFailures: [{ gate: 'legacy suite', evidence: '/sp/baseline-red.txt', scope: 'outside-wave', heldItems: ['OLD'] }] }, agent, parallel, () => {}, () => {})
assert(['impl:U1', 'review:U1', 'journey:J1', 'final-gates'].every(l => prompts[l].includes('/sp/baseline-red.txt') && prompts[l].includes('outside-wave')), 'auto baseline evidence and scope reach builders, reviewers, journeys and final gates')
assert(prompts['final-gates'].includes('\nG\n') && prompts['final-gates'].includes('allGreen is false while any full gate is red') && !prompts['final-gates'].includes('4. Fix any failure'), 'known unrelated baseline failures remain visible without granting final gates permission to repair held scope')

// 2026-10-06: a lane gate whose only red is a test-side flake opens no close-out; the flake is returned for the queue's Ready.
calls.length = 0; for (const k in reviewCount) delete reviewCount[k]; flakyStub = true
const out5 = await body({ ...args, seeds: {}, protocol: { ...args.protocol, reviewGates: 'RG-TARGETED', flaky: 'FLK-NOTES' } }, agent, parallel, () => {}, () => {})
flakyStub = false
assert(!calls.some(c => c.startsWith('close:U3:lane-gates')) && !out5.leftovers.some(l => l.unit === 'U3' && l.kind === 'lane-gates'), 'a lane gate whose only red is a test-side flake opens no close-out')
assert((out5.flaky || []).some(f => f.source === 'U3' && f.test === 'pill.spec.ts:119' && f.whyTestNotProduct), 'the flake is returned in flaky, keyed to its lane, with the test-or-product call')
assert(calls.includes('close:U1:lane-gates#1'), 'a real red lane gate in the same run is still closed out')
assert(prompts['lane-gates:U1'].includes('FLAKY TESTS') && prompts['lane-gates:U1'].includes('or if you cannot tell: it is a real failure') && prompts['lane-gates:U1'].includes('FLK-NOTES'), 'lane gate keepers get the flaky rule, its safe default and the project\'s notes')
assert(optsOf['lane-gates:U1'].schema.required.includes('flaky') && optsOf['lane-gates:U1'].schema.properties.flaky?.items.required.includes('whyTestNotProduct'), 'the lane-gates schema requires the flaky list and the test-or-product call')
assert(src.split('const A = args\n').length === 2, 'const A = args appears exactly once (wrappers replace it)')
assert((out5.flaky || []).filter(f => f.test === 'pill.spec.ts:119').length === 1 && (out5.flaky || []).some(f => f.source === 'final-gates' && f.test === 'other.spec.ts:7'), 'final-gates flakes join flaky once each, keyed to final-gates')
assert(prompts['final-gates'].includes('A test-side flake (FLAKY TESTS below) is listed, not fixed.') && prompts['final-gates'].includes('counts as green'), 'the final gate keeper lists a test-side flake instead of fixing it')
assert(optsOf['final-gates'].schema.required.includes('flaky'), 'the final-gates schema requires the flaky list')
// Review fix: load on the shared machine is not a test-side cause by itself; slowness a user could hit is a product race.
assert(!/In the TEST \([^)]*machine load/.test(prompts['lane-gates:U1']) && prompts['lane-gates:U1'].includes('a timeout tuned for an idle machine') && prompts['lane-gates:U1'].includes('slowness a user on a slow device or network could also cause'), 'the flaky rule does not file machine load under test-side causes; user-reachable slowness is a product race')

// 2026-10-16: short commits and comments. Decisions live in the report and reach later agents as a digest, not via commit bodies.
calls.length = 0; for (const k in reviewCount) delete reviewCount[k]
await body({ ...args, seeds: {} }, agent, parallel, () => {}, () => {})
const writers = ['impl:U1', 'fix:U1#1', 'jfix:J1#1', calls.find(c => c.startsWith('close:'))]
assert(prompts['impl:U1'].includes('Most commits stop there') && !prompts['impl:U1'].includes('problem and root cause'), 'commits default to one line; no mandated body')
assert(Object.values(prompts).every(p => !/commit body|documented commit/.test(p)), 'no prompt asks for a commit body or a documented commit')
assert(writers.every(l => prompts[l].includes('CODE COMMENTS') && prompts[l].includes('If the project\'s CLAUDE.md or AGENTS.md sets')), 'builders and every fixer get the comment rule and the project-rules precedence')
assert(prompts['impl:U1'].includes('Visual only: no new test') && prompts['review:U1'].includes('visual-only'), 'builders and reviewers get the visual-only test exception')
assert(prompts['journey:J1'].includes('W-impl:U1') && prompts['journey:J1'].includes('Q-impl:U1') && !prompts['journey:J2'].includes('W-impl:U1') && !prompts['journey:J1'].includes('each message documents'), 'a journey gets its own units\' summaries and decisions, not a pointer to commit bodies')
assert(prompts['final-gates'].includes('W-impl:U3') && prompts['final-gates'].includes('W-impl:U1'), 'the final gates get every unit\'s digest')
// 2026-10-21: every committed test runs on every CI push, so layout and motion checks are uncommitted proofs.
assert(writers.concat('review:U1').every(l => prompts[l].includes('TEST PLACEMENT') && prompts[l].includes('-proof/')), 'builders, every fixer and reviewers get the test placement rule')
assert(prompts['review:U1'].includes('is a mustFix ("move it to <tier>")'), 'a reviewer fails a browser test that a unit test or a proof can carry')
assert(optsOf['impl:U1'].schema.properties.testsAdded.items.required.includes('tier') && optsOf['final-gates'].schema.properties.gates.items.properties.minutes, 'builders report each test\'s tier; final gates can report suite minutes')
assert(prompts['final-gates'].includes('set the gate\'s tests'), 'the final gate keeper counts and times each whole suite')
calls.length = 0; for (const k in reviewCount) delete reviewCount[k]
await body({ ...args, seeds: {}, protocol: { ...args.protocol, tiers: 'TIERS-XYZ' } }, agent, parallel, () => {}, () => {})
assert(prompts['impl:U1'].includes('TIERS-XYZ') && prompts['review:U1'].includes('TIERS-XYZ'), 'a project\'s Test tiers block reaches builders and reviewers')
calls.length = 0; for (const k in reviewCount) delete reviewCount[k]
await body({ ...args, seeds: {}, protocol: { ...args.protocol, visualNeedsTests: true } }, agent, parallel, () => {}, () => {})
assert(!prompts['impl:U1'].includes('Visual only: no new test') && !prompts['review:U1'].includes('visual-only'), 'a project can turn the visual-only exception off')

// 2026-12-21: personas. args.personas (personas.py args) picks each agent's model and effort; without it nothing changes.
assert(Object.values(optsOf).every(o => o.model === undefined && o.tier === undefined), 'without personas: no agent gets a model')
const PERS = { tiers: { top: { model: 'opus' }, mid: { model: 'sonnet' }, light: { model: 'haiku' }, rescue: { model: 'fable' } }, midRows: ['small', 'specified'], reviewOneIn: 4 }
const pUnit = (id, row, more = {}) => ({ id, lane: 'L' + id, title: id, items: ['A'], files: [id + '.ts'], brief: 'b', row, lean: true, ...more })
const pArgs = { ...args, seeds: {}, personas: PERS, protocol: { ...args.protocol, reviewGates: 'RG-TARGETED' },
  units: [{ ...args.units[0], row: 'sensitive' }, { ...args.units[1], row: 'small', lean: true }, { ...args.units[2], row: 'max' },
          pUnit('U4', 'specified'), pUnit('U5', 'small'), pUnit('U6', 'small'), pUnit('U7', 'small'), pUnit('U8', 'cross')],
  lanes: [['U1', 'U2'], ['U3'], ['U4', 'U5', 'U6', 'U7', 'U8']] }
async function runPersonas(a) {
  calls.length = 0; for (const o of [reviewCount, optsOf, prompts]) for (const k in o) delete o[k]
  personaStub = true
  try { return await body(a, agent, parallel, () => {}, () => {}) } finally { personaStub = false }
}
const on = l => optsOf[l] ? `${optsOf[l].model}/${optsOf[l].effort}` : 'not run'
const all = (re, want) => { const ls = calls.filter(c => re.test(c)); return ls.length > 0 && ls.every(l => on(l) === want) }
const pOut = await runPersonas(pArgs)
assert(on('impl:U2') === 'sonnet/high' && on('impl:U4') === 'sonnet/xhigh', 'personas: rows the mid model has earned are built on it, at the row\'s effort')
assert(on('impl:U1') === 'opus/xhigh' && on('impl:U3') === 'opus/max' && on('impl:U8') === 'opus/high', 'personas: sensitive, max and cross-cutting units are built on the top model')
assert(on('review:U1') === 'opus/xhigh' && on('fix:U3#1') === 'opus/max' && all(/^(journey|skeptic|jfix|jverify|close-verify|final-gates)(:|$)/, 'opus/xhigh'), 'personas: every reviewer, fixer, verifier, journey and the final gates run on the top model, at the wave\'s effort')
assert(on('review:U2') === 'opus/high' && on('review:U7') === 'opus/high' && !calls.some(c => /^review:U[456]$/.test(c)), 'personas: the top model reviews one mid-built unit in four, the first included')
assert(!calls.includes('review:U8'), 'personas: a low-risk unit built on the top model still skips its own review')
assert(all(/^lane-gates:/, 'haiku/medium') && !calls.includes('lane-gates-recheck:U3'), 'personas: the light model runs the lane gates, and a clean run stands')
assert(on('lane-gates-recheck:U1') === 'opus/medium' && prompts['lane-gates-recheck:U1'].includes('lane red'), 'personas: the top model re-judges a red lane gate and gets the light keeper\'s report')
assert(calls.includes('lane-gates-recheck:U4') && prompts['lane-gates-recheck:U4'].includes('LIGHT-SAID-GREEN'), 'personas: a light keeper that calls anything but a plain exit 0 green is re-judged')
assert(prompts['lane-gates:U3'].includes('U3: c.test.ts, red output /sp/tdd/U3-red.txt') && prompts['lane-gates:U1'].includes('U2: none reported'), 'lane gate keepers are told each unit\'s tests and where their red output is')
assert(on('close:U3:review-cap#1') === 'fable/xhigh' && on('close:J4:journey#1') === 'fable/xhigh' && on('close:U1:lane-gates#1') === 'opus/xhigh', 'personas: the rescue model takes only what the fix rounds left open')
const sc = pOut.scorecard, su = id => sc.units.find(u => u.unit === id)
assert(su('U2').tier === 'mid' && su('U2').row === 'small' && su('U2').reviewed && su('U2').firstReview === 'pass' && !su('U5').reviewed && su('U5').firstReview === null, 'scorecard: each unit\'s row, builder tier and first review')
assert(su('U1').firstReview === 'fail' && su('U1').fixRounds === 2 && su('U1').tier === 'top', 'scorecard: failed first reviews and fix rounds')
assert(su('U2').misses.length === 1 && su('U2').misses[0].source === 'J1' && su('U2').misses[0].severity === 'high' && su('U2').gateBreaks === 1 && su('U1').misses.length === 0, 'scorecard: a confirmed later defect is traced to the unit that caused it; a gate it broke is counted apart')
assert(sc.gates.light === 3 && sc.gates.rechecked === 2 && sc.gates.cleared === 1 && sc.rescue.items === 2 && sc.rescue.solved === 2, 'scorecard: light gate runs, re-judged runs, those that came back clean, rescues')
assert(sc.models.mid === 'sonnet' && sc.models.top === 'opus' && sc.effort === 'xhigh' && sc.lean === false, 'scorecard: the models and effort the wave ran on')
assert(pOut.units.find(u => u.unit === 'U2').lean === false && pOut.units.find(u => u.unit === 'U5').lean === true, 'personas: results say a sampled unit was reviewed')
leanStub = true
const gaveUp = await runPersonas({ ...pArgs, units: pArgs.units.map(u => u.id === 'U3' ? { ...u, row: 'small' } : u) })
leanStub = false
assert(gaveUp.scorecard.units.find(u => u.unit === 'U3').built === false && gaveUp.scorecard.units.find(u => u.unit === 'U2').built === true && gaveUp.scorecard.units.find(u => u.unit === 'U5').built === null && on('close:U3:no-commits#1') === 'opus/xhigh', 'personas: a unit its builder gave up on is scored as not built, one whose agent died as unknown, and the top model builds it')
rescueDown = true
await runPersonas(pArgs)
rescueDown = false
assert(on('close:U3:review-cap#1-top') === 'opus/xhigh' && on('close-verify:U3:review-cap#1') === 'opus/xhigh', 'personas: a rescue model that is unavailable falls back to the top model')
let perr = null
try { await body({ ...pArgs, units: pArgs.units.map(u => u.id === 'U4' ? { ...u, row: undefined } : u.id === 'U5' ? { ...u, row: 'tiny' } : u) }, agent, parallel, () => {}, () => {}) } catch (e) { perr = String(e) }
assert(perr && perr.includes('U4 has no rubric row') && perr.includes('U5 has no rubric row'), 'personas: a unit without a known rubric row is refused before any agent runs')
await runPersonas({ ...pArgs, lean: true })
assert(on('impl:U2') === 'sonnet/xhigh' && on('impl:U4') === 'opus/high' && on('impl:U8') === 'opus/xhigh' && !calls.some(c => /^review/.test(c)), 'personas: a lean run builds each unit one row up and reviews nothing')
await runPersonas({ ...pArgs, personas: { ...PERS, midRows: ['small', 'cross'] } })
assert(on('impl:U8') === 'sonnet/high' && calls.includes('review:U8') && on('impl:U4') === 'opus/xhigh', 'personas: a cross-cutting unit on the mid model always gets its own review; a row moved back up builds on top')
await runPersonas({ ...pArgs, personas: { ...PERS, tiers: { top: { model: 'inherit' }, mid: { model: 'pro' }, light: { model: 'flash' }, rescue: null } } })
assert(on('impl:U1') === 'undefined/xhigh' && on('impl:U2') === 'pro/high' && optsOf['close:U3:review-cap#1'].model === undefined && calls.every(c => optsOf[c].model !== 'inherit'), 'personas: an inherit tier sets no model; with no rescue tier the top model closes out')
await runPersonas({ ...pArgs, personas: { ...PERS, tiers: { top: { model: 'astra' }, mid: { model: 'sol' }, light: { model: 'luna', effort: 'high' }, rescue: { model: 'astra', effort: 'max' } } } })
assert(on('close:U3:review-cap#1') === 'astra/max' && on('lane-gates:U1') === 'luna/high', 'personas: a tier\'s own effort wins')

const skill = readFileSync(new URL('./SKILL.md', import.meta.url), 'utf8')
assert(skill.includes('`PLACEMENT` paragraph from `lane-runner.js`') && src.includes('const PLACEMENT = '), 'planning checkers get the runner\'s placement paragraph')
assert(/## Land \(`\/wave land`\)/.test(skill) && skill.includes('Never merge one, and never turn on auto-merge') && skill.includes('Merge a pull request or turn on auto-merge, even in `/wave land`'), '/wave land pushes one PR per group and never merges')
assert(skill.includes('**Settle first: a wave already on origin is never landed again.**') && skill.includes('**Settle at startup:**') && skill.includes('**Wave range:** <base>..<tip>') && skill.includes('Never push the run branch, and never move the source branch to it'), 'Land settles waves already on origin, and an isolated run lands only its own commits')
assert(/technical notes[^\n]*productFlavour: false|productFlavour: false[^\n]*technical notes/.test(skill), 'handoff puts engineering decisions on the ticket\'s technical notes')
