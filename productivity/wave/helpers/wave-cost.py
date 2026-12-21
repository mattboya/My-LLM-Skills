#!/usr/bin/env python3
"""What a /wave run cost and where its time went, from the session's own transcripts.

Usage: wave-cost.py --session <id>[,<id>] [--project-dir DIR] [--prev LAST.cost.md] [--ledger OUT.cost.md]
  --session      the run's session id (the UUID in the run's scratchpad path); a plan made by /wave plan in
                 another session adds that session's id first, comma-separated, so planning is counted too
  --project-dir  ~/.claude/projects/<slug>; default: derived from the current directory
  --prev         the previous run's ledger: adds a change column and flags roles that got dearer
  --ledger       write this report plus its numbers (a json block) for the next run to compare against;
                 name it <wave doc stem>.cost.md so it counts as a queue file (queue skill, Queue files in git)

Dollars are API list prices (cache reads included), so they compare runs and roles; they are not a bill.
A role is an agent label's first word (impl, review, journey, plan, handoff...). Per unit = per builder.
"Saved" prices the cheaper models' tokens at TOP: what personas saved if the top model had used the same tokens.
"""
import argparse, glob, json, os, re
from collections import Counter, defaultdict
from datetime import datetime, timedelta

# $ per million tokens: input, output, cache read. Cache writes: 1.25x input (5 min), 2x input (1 h).
# From platform.claude.com/docs/en/about-claude/pricing, read 2026-12-21. The first key found in a model's id wins, so the
# longer name comes first. A new model needs a row here: until then it is priced as TOP and the report says so.
PRICES = {'opus-5-5': (4, 20, 0.20), 'sonnet-5-5': (2, 10, 0.10), 'haiku-5-5': (0.10, 0.50, 0.01), 'fable-5-2': (8, 40, 0.20),
          'fable-5-1': (10, 50, 0.25), 'fable-5': (10, 50, 1.00), 'opus-5': (5, 25, 0.50), 'sonnet-5': (2, 10, 0.20), 'haiku-4-5': (1, 5, 0.10)}
LONG_PROMPT = {'haiku-5-5': (100_000, (0.50, 2.50, 0.05))}   # a request whose whole prompt is longer pays these
TOP = 'opus-5-5'                # the top persona's model (personas.md)
DOLLARS_PER_WEEKLY_POINT = 29   # measured 2026-10-03 on Opus 5.5 alone; re-measure on a wave that mixes models (personas, since 2026-12-21)
FLAG_RISE = 0.30                # a role whose $/unit rose more than this...
FLAG_MIN = 0.50                 # ...and by at least this many dollars a unit gets flagged
                                # (only between runs of 10+ units: small runs read high per unit, their fixed costs dominate)


UNPRICED = set()


def ts(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00'))


def dollars(u, key):
    cc = u.get('cache_creation') or {}
    w5, w1 = cc.get('ephemeral_5m_input_tokens'), cc.get('ephemeral_1h_input_tokens')
    if w5 is None and w1 is None:
        w5, w1 = u.get('cache_creation_input_tokens', 0), 0
    w5, w1, fresh, read = w5 or 0, w1 or 0, u.get('input_tokens', 0), u.get('cache_read_input_tokens', 0)
    pin, pout, pread = PRICES[key]
    if key in LONG_PROMPT and fresh + read + w5 + w1 > LONG_PROMPT[key][0]:
        pin, pout, pread = LONG_PROMPT[key][1]
    return (fresh * pin + u.get('output_tokens', 0) * pout + read * pread + w5 * pin * 1.25 + w1 * pin * 2) / 1e6


def scan(path):
    seen, times, first_ctx = {}, [], None
    for line in open(path):
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get('timestamp'):
            times.append(ts(e['timestamp']))
        m = e.get('message') or {}
        if e.get('type') == 'assistant' and isinstance(m, dict) and m.get('usage') and m.get('id'):
            seen[m['id']] = (m['usage'], m.get('model', ''))
    cost, saved, ran = 0.0, 0.0, Counter()
    for i, (u, model) in enumerate(seen.values()):
        key = next((k for k in PRICES if k in model), None)
        if key is None and model.startswith('claude-'):
            UNPRICED.add(model)
        cost += dollars(u, key or TOP)
        if key and PRICES[key][1] < PRICES[TOP][1]:
            saved += dollars(u, TOP) - dollars(u, key)
        if model.startswith('claude-'):   # not '<synthetic>', the harness's own messages
            ran[model] += 1
        if i == 0:
            first_ctx = u.get('input_tokens', 0) + u.get('cache_read_input_tokens', 0) + u.get('cache_creation_input_tokens', 0)
    return {'cost': cost, 'saved': saved, 'model': ran.most_common(1)[0][0] if ran else '', 'turns': len(seen), 'start': min(times) if times else None, 'end': max(times) if times else None, 'ctx0': first_ctx or 0}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--session', required=True)
    ap.add_argument('--project-dir', default=os.path.expanduser('~/.claude/projects/') + re.sub(r'[^A-Za-z0-9]', '-', os.getcwd()))
    ap.add_argument('--prev')
    ap.add_argument('--ledger')
    a = ap.parse_args()
    sds = [os.path.join(a.project_dir, s.strip()) for s in a.session.split(',') if s.strip()]
    mains = [scan(sd + '.jsonl') for sd in sds]
    main_s = {'cost': sum(m['cost'] for m in mains), 'turns': sum(m['turns'] for m in mains), 'ctx0': mains[0]['ctx0']}
    agents, flows = [], defaultdict(list)
    for meta in [m for sd in sds for m in glob.glob(os.path.join(sd, 'subagents', '**', '*.meta.json'), recursive=True)]:
        j = meta[:-len('.meta.json')] + '.jsonl'
        if not os.path.exists(j):
            continue
        label = json.load(open(meta)).get('description', '')
        r = scan(j)
        r['label'], r['role'] = label, re.split(r'[:\s]', label)[0] or '?'
        agents.append(r)
        flows[os.path.basename(os.path.dirname(meta))].append(r)
    units = sum(1 for r in agents if r['role'] == 'impl') or 1
    total = main_s['cost'] + sum(r['cost'] for r in agents)
    saved = sum(r['saved'] for r in mains + agents)
    tally = lambda: defaultdict(lambda: {'n': 0, 'cost': 0.0})
    roles = defaultdict(lambda: {'n': 0, 'cost': 0.0, 'mins': 0.0, 'turns': 0, 'ctx0': 0, 'models': tally()})
    roles['main session'].update({'n': 1, 'cost': main_s['cost'], 'turns': main_s['turns'], 'ctx0': main_s['ctx0']})
    by_model = tally()
    for role, r in [('main session', m) for m in mains] + [(r['role'], r) for r in agents]:
        for t in (roles[role]['models'], by_model):
            t[r['model']]['n'] += 1; t[r['model']]['cost'] += r['cost']
    for r in agents:
        b = roles[r['role']]
        b['n'] += 1; b['cost'] += r['cost']; b['turns'] += r['turns']; b['ctx0'] += r['ctx0']
        if r['start']:
            b['mins'] += (r['end'] - r['start']).total_seconds() / 60
    prev = json.loads(open(a.prev).read().split('```json\n')[1].split('\n```')[0]) if a.prev else None
    out = []

    out.append(f'**Run cost:** about ${total:.0f} at API list prices (≈ {total / DOLLARS_PER_WEEKLY_POINT:.0f} weekly points), '
          f'{units} units, ${total / units:.1f} a unit, {len(agents)} agents.' +
          (f' Last run: ${prev["perUnit"]:.1f} a unit.' if prev else ''))
    out.append('By model: ' + ', '.join(f"{m or 'unknown'} ${b['cost']:.0f} ({b['n']})" for m, b in sorted(by_model.items(), key=lambda x: -x[1]['cost'])) + '.' +
               (f' About ${saved:.0f} ({100 * saved / (total + saved):.0f}%) less than the same tokens on {TOP}.' if saved else ''))
    if UNPRICED:
        out.append(f"No price for {', '.join(sorted(UNPRICED))}: counted as {TOP}. Add it to PRICES.")
    out.append('')
    head = '| Role | Agents | $ | Share | $ a unit | Minutes an agent | Turns an agent | Start context (k tokens) |' + (' $ a unit last run |' if prev else '')
    out.append(head)
    out.append('|' + '|'.join(['---'] * (head.count('|') - 1)) + '|')
    flags = []
    for k, b in sorted(roles.items(), key=lambda x: -x[1]['cost']):
        n = b['n']
        mins = '—' if k == 'main session' else f"{b['mins'] / n:.1f}"
        row = f"| {k} | {n} | {b['cost']:.0f} | {100 * b['cost'] / total:.0f}% | {b['cost'] / units:.2f} | {mins} | {b['turns'] / n:.0f} | {b['ctx0'] / n / 1000:.0f} |"
        if prev:
            was = (prev['roles'].get(k) or {}).get('perUnit')
            row += f" {was:.2f} |" if was is not None else ' new |'
            now = b['cost'] / units
            if was is not None and k != 'main session' and min(units, prev['units']) >= 10 and now > was * (1 + FLAG_RISE) and now - was >= FLAG_MIN:
                flags.append(f'{k}: ${was:.2f} → ${now:.2f} a unit')
        out.append(row)
    out.append('')
    for name, rs in sorted(flows.items(), key=lambda x: min(r['start'] for r in x[1] if r['start'])):
        rs = [r for r in rs if r['start']]
        st, en = min(r['start'] for r in rs), max(r['end'] for r in rs)
        conc, t = [], st
        while t < en:
            conc.append(sum(1 for r in rs if r['start'] <= t < r['end']))
            t += timedelta(minutes=1)
        kinds = ', '.join(sorted({r['role'] for r in rs}))
        tail = sorted(rs, key=lambda r: r['end'])[-3:]
        out.append(f"- {kinds}: {(en - st).total_seconds() / 60:.0f} min, {len(rs)} agents, at most {max(conc or [0])} at once; "
              f"last to finish: {', '.join(r['label'] + ' ' + str(round((r['end'] - r['start']).total_seconds() / 60)) + ' min' for r in tail)}")
    if flags:
        out.append('')
        out.append('**Got dearer since the last run:** ' + '; '.join(flags))
    print('\n'.join(out))
    if a.ledger:
        numbers = {'session': a.session, 'total': total, 'units': units, 'perUnit': total / units, 'agents': len(agents), 'saved': saved,
                   'roles': {k: {'n': b['n'], 'cost': b['cost'], 'perUnit': b['cost'] / units, 'models': b['models']} for k, b in roles.items()}}
        open(a.ledger, 'w').write('\n'.join(out) + '\n\n```json\n' + json.dumps(numbers, indent=1) + '\n```\n')


if __name__ == '__main__':
    main()
