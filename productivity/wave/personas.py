#!/usr/bin/env python3
"""Which model each /wave persona runs on, and what the waves have shown about it. The page for people is personas.md.

Usage: personas.py args --harness claude|codex|antigravity        (JSON: the runner's args.personas, models resolved for today)
       personas.py record --harness H --wave NAME --scorecard FILE [--cost LEDGER] [--hours N]
                                                                  (logs a wave, moves a weak row back up, prints the block for Results)
       personas.py move ROW mid|top --harness H --why TEXT        (down to mid only on the user's yes)
       personas.py status [--harness H]
FILE is the runner's result, or its scorecard alone. LEDGER is wave-cost.py's *.cost.md (Claude only).
--state and --codex-models point the checks at throwaway files.

State is personas.json. mid[harness] holds the rubric rows built on the mid model, each with the number of waves logged when
it moved there: only later waves count as evidence. Evidence is also dropped when the harness's mid model changes.

A row moves back to top by itself on either sign:
- a high finding a skeptic reproduced and traced to a unit of that row, after the unit was accepted;
- MIN_REVIEWS or more reviewed mid units (one its builder gave up on counts as reviewed and failed), failing first review more than MARGIN above BASE.
BASE is the top model's own rate on these same easy rows (Claude waves since 09-30: 5-19% on page, list and accessibility
units). Its overall rate would hide a weak mid model: most units the top model gets reviewed on are the hard ones, and those
fail 38-41%. ponytail: one fixed BASE; measure it per project if the trip wire fires too often.
"""
import argparse, json, os, re, sys
from datetime import date

ROWS = ('small', 'specified', 'cross', 'sensitive', 'max')   # the queue skill's rubric, cheapest first
CAN_BE_MID = ROWS[:3]
MIN_REVIEWS, BASE, MARGIN = 8, 0.19, 0.10


def newest(models, family):
    """Codex takes exact names only: the highest version it lists in a family (gpt-6.3-astra)."""
    found = []
    for m in models:
        v = re.fullmatch(r'gpt-(\d+(?:\.\d+)*)-' + family, m.get('slug', ''))
        if v and m.get('visibility') == 'list':
            found.append((tuple(int(x) for x in v.group(1).split('.')), m))
    return max(found, key=lambda x: x[0])[1] if found else None


def runner_args(s, harness, codex_models):
    tiers, mid = {}, [r for r in ROWS if r in s['mid'][harness]]
    try:
        with open(codex_models) as f:
            listed = json.load(f)['models'] if harness == 'codex' else []
    except (OSError, ValueError, KeyError):
        listed = []
    for name, t in s['tiers'][harness].items():
        if not t or 'family' not in t:
            tiers[name] = t
            continue
        m = newest(listed, t['family'])
        if m:
            tiers[name] = {'model': m['slug']}
            if t.get('effort'):
                levels = [x['effort'] for x in m.get('supported_reasoning_levels', [])]
                tiers[name]['effort'] = next((e for e in (t['effort'], 'xhigh', 'high') if e in levels), t['effort'])
        else:
            print(f"personas.py: Codex lists no {t['family']} model, so {name} agents run on the top model. "
                  f"Correct tiers.{harness} in personas.json if the family was renamed.", file=sys.stderr)
            if name == 'top':
                tiers[name] = {'model': 'inherit'}
    return {'tiers': tiers, 'midRows': mid if tiers.get('mid') else [], 'reviewOneIn': s['reviewOneIn']}


def same(a, b):   # 'sonnet' is claude-sonnet-5-5 when no ledger named the version
    return a == b or bool(a and b and (a in b or b in a))


def evidence(s, harness):
    """Each mid row's totals since it moved there, on the mid model the newest wave used."""
    waves = [(i, w) for i, w in enumerate(s['waves']) if w['harness'] == harness and w['models'].get('mid')]
    now = waves[-1][1]['models']['mid'] if waves else None
    out = {}
    for row, since in s['mid'][harness].items():
        got = [w['rows'][row] for i, w in waves if i >= since and row in w['rows'] and w['rows'][row]['tier'] == 'mid' and same(w['models']['mid'], now)]
        out[row] = {k: sum(g[k] for g in got) for k in ('units', 'reviewed', 'failed', 'high')}
    return out


def move(s, harness, row, to, why):
    if to == 'mid':
        s['mid'][harness][row] = len(s['waves'])
    else:
        s['mid'][harness].pop(row, None)
    s['moves'].append({'date': date.today().isoformat(), 'harness': harness, 'row': row, 'to': to, 'why': why})


def tune(s, harness, titles):
    """Applies the trip wire; returns the lines to report."""
    ev, lines, up = evidence(s, harness), [], {}
    for row, t in titles.items():
        if row in ev:
            up[row] = f'high finding after acceptance in {s["waves"][-1]["wave"]}: {"; ".join(t)}'
    reviewed, failed = sum(e['reviewed'] for e in ev.values()), sum(e['failed'] for e in ev.values())
    if reviewed >= MIN_REVIEWS and failed / reviewed > BASE + MARGIN:
        for row, e in ev.items():
            if e['reviewed'] and e['failed'] / e['reviewed'] > BASE + MARGIN:
                up.setdefault(row, f"{e['failed']} of {e['reviewed']} failed first review (limit {100 * (BASE + MARGIN):.0f}%)")
    for row, why in up.items():
        move(s, harness, row, 'top', why)
        lines.append(f'**Moved up:** `{row}` units are built on the top model again. {why}.')
    if up or not ev:
        return lines
    lines.append(f'Mid model evidence: {reviewed} of {MIN_REVIEWS} reviews needed, {failed} failed.')
    candidate = next((r for r in CAN_BE_MID if r not in ev), None)
    if candidate and reviewed >= MIN_REVIEWS and failed / reviewed <= BASE and not sum(e['high'] for e in ev.values()):
        lines.append(f'**Suggest:** build `{candidate}` units on the mid model too. It failed {failed} of {reviewed} first reviews, no worse than '
                     f'the top model on the same kind of work. Ask the user; on a yes: personas.py move {candidate} mid --harness {harness} --why "<their words>".')
    return lines


def record(s, a):
    if any(w['wave'] == a.wave and w['harness'] == a.harness for w in s['waves']):
        sys.exit(f'personas.py: {a.wave} ({a.harness}) is already recorded')
    with open(a.scorecard) as f:
        card = json.load(f)
    card = card.get('scorecard') or card
    if 'units' not in card or 'models' not in card:
        sys.exit('personas.py: no scorecard in that file (a run without args.personas has none)')
    rows, titles = {}, {}
    for u in card['units']:
        r = rows.setdefault(u['row'], {'tier': u['tier'], 'units': 0, 'reviewed': 0, 'failed': 0, 'fixRounds': 0, 'high': 0, 'medium': 0, 'gateBreaks': 0})
        high = [m['title'] for m in u['misses'] if m['severity'] == 'high']
        r['units'] += 1
        gave_up = u['built'] is False   # no commits: it never reached a review, and it failed; None = the agent itself died
        r['reviewed'] += u['reviewed'] or gave_up
        r['failed'] += u['firstReview'] == 'fail' or gave_up
        r['fixRounds'] += u['fixRounds']
        r['high'] += len(high)
        r['medium'] += sum(m['severity'] == 'medium' for m in u['misses'])
        r['gateBreaks'] += u['gateBreaks']
        if high and u['tier'] == 'mid' and not card['lean']:
            titles.setdefault(u['row'], []).extend(high)
    entry = {'wave': a.wave, 'harness': a.harness, 'lean': card['lean'], 'effort': card['effort'], 'models': card['models'],
             'rows': rows, 'gates': card['gates'], 'rescue': card['rescue']}
    if a.hours:
        entry['hours'] = a.hours
    if a.cost:
        with open(a.cost) as f:
            c = json.loads(f.read().split('```json\n')[1].split('\n```')[0])
        built = c['roles'].get('impl', {}).get('models', {})
        entry['cost'] = {'total': round(c['total'], 2), 'saved': round(c.get('saved', 0), 2), 'build': {m: round(b['cost'] / b['n'], 2) for m, b in built.items()}}
        for tier, alias in card['models'].items():   # an alias tracks the newest version; the ledger says which one ran
            entry['models'][tier] = next((m for m in built if same(alias, m)), alias)
    s['waves'].append(entry)
    out = [f"**Personas** ({a.harness}{', lean' if card['lean'] else ''}): agents on the top model ran at {card['effort']} unless their unit's row sets another effort.", '',
           '| Rubric row | Built on | Units | Reviewed | Failed first review | Fix rounds | Later defects, high / medium | Gates broken |', '|---|---|---|---|---|---|---|---|']
    out += [f"| {r} | {x['tier']} ({entry['models'].get(x['tier'])}) | {x['units']} | {x['reviewed']} | {x['failed']} | {x['fixRounds']} | {x['high']} / {x['medium']} | {x['gateBreaks']} |"
            for r, x in ((r, rows[r]) for r in ROWS if r in rows)]
    g, res = card['gates'], card['rescue']
    out += ['', f"Light gate runs: {g['light']}; the top model re-judged {g['rechecked']}, and {g['cleared']} of those came back clean. Rescues: {res['solved']} of {res['items']} solved."]
    if a.cost:
        out.append('A build cost ' + ', '.join(f'${v:.2f} on {m}' for m, v in entry['cost']['build'].items()) + f". Cheaper models saved about ${entry['cost']['saved']:.0f}.")
    return out + tune(s, a.harness, titles)


def main():
    here = os.path.dirname(os.path.realpath(__file__))
    ap = argparse.ArgumentParser(usage=__doc__)
    ap.add_argument('action', choices=['args', 'record', 'move', 'status'])
    ap.add_argument('row', nargs='?')
    ap.add_argument('to', nargs='?', choices=['mid', 'top'])
    ap.add_argument('--harness', choices=['claude', 'codex', 'antigravity'])
    for flag in ('--wave', '--scorecard', '--cost', '--why'):
        ap.add_argument(flag)
    ap.add_argument('--hours', type=float)
    ap.add_argument('--state', default=os.path.join(here, 'personas.json'))
    ap.add_argument('--codex-models', default=os.path.expanduser('~/.codex/models_cache.json'))
    a = ap.parse_args()
    with open(a.state) as f:
        s = json.load(f)
    if a.action != 'status' and not a.harness:
        ap.error('--harness is required')
    if a.action == 'args':
        return print(json.dumps(runner_args(s, a.harness, a.codex_models), indent=1))
    if a.action == 'status':
        for h in [a.harness] if a.harness else s['mid']:
            ev = evidence(s, h)
            print(f"{h}: mid builds {', '.join(f'{r} ({e_line(e)})' for r, e in ev.items()) or 'nothing'}")
        for m in s['moves'][-10:]:
            print(f"{m['date']} {m['harness']}: {m['row']} → {m['to']}: {m['why']}")
        return
    if a.action == 'move':
        if a.row not in CAN_BE_MID or not a.to or not a.why:
            sys.exit(f"personas.py: move needs a row ({', '.join(CAN_BE_MID)}), mid or top, and --why; sensitive and max units always build on top")
        move(s, a.harness, a.row, a.to, a.why)
        out = [f'{a.harness}: {a.row} → {a.to}']
    else:
        if not a.wave or not a.scorecard:
            ap.error('record needs --wave and --scorecard')
        out = record(s, a)
    with open(a.state + '.tmp', 'w') as f:
        json.dump(s, f, indent=1, ensure_ascii=False)
        f.write('\n')
    os.replace(a.state + '.tmp', a.state)
    print('\n'.join(out))


def e_line(e):
    return f"{e['units']} built, {e['reviewed']} reviewed, {e['failed']} failed, {e['high']} high found later"


if __name__ == '__main__':
    main()
