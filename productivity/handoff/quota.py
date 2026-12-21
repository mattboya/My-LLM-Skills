#!/usr/bin/env python3
"""How much usage this harness has left, and whether a long job should keep going, wait, or hand off.

Usage: quota.py --harness claude|codex|antigravity [--threshold 5] [--wait-max 60] [--json]
                [--app-usage FILE] [--models NAME,NAME] [--since FILE]
       quota.py --selftest

Prints one line per usage window, then a verdict line:
  verdict: ok             more than --threshold percent left in every window
  verdict: wait <min>     a window is low, but it is short (under a day) and resets within --wait-max minutes,
                          and no other window is low: wait that long, then carry on in this harness
  verdict: handoff        a window is low and won't reset soon: finish the chunk, write HANDOFF.md, stop
  verdict: unknown        no reading: carry on and check again at the next chunk
Exit code: 0 ok, 10 wait, 20 handoff, 30 unknown.

Where each harness's numbers come from:
- claude, in the desktop app: --app-usage FILE, where FILE is the JSON the session's get_usage tool just returned. The app
  has no statusline, so this is its only reading. One older than APP_MAX_AGE_MIN counts as no reading. A window for one
  model (Weekly · Fable) counts toward the verdict only when --models names that model.
- claude, in a terminal: the statusline payload, saved by claude-limits.sh (beside this file) on every statusline refresh, at
  ${CLAUDE_CONFIG_DIR:-~/.claude}/statusline-payload.json. Claude Code gives the limits to the statusline only.
- codex: the newest rate_limits reading in ~/.codex/sessions (Codex logs one on every turn).
- antigravity: the picked Gemini model's quota, from queue/agy-models.py --json (the running app's local server).

--since FILE (an earlier --json output) adds how many points of the longest window the job used since then.

ponytail: the readings are only as fresh as the harness's last log or statusline refresh; a reading whose window has
already reset counts as full. Upgrade path if a stale reading misleads a run: refuse readings older than N minutes.
"""
import argparse, glob, json, os, subprocess, sys, time
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.realpath(__file__))
DAY_MIN = 1440
APP_MAX_AGE_MIN = 10


def epoch(v):
    """resets_at as epoch seconds: Codex and Claude give epoch numbers, Antigravity an ISO string."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    return datetime.fromisoformat(str(v).replace('Z', '+00:00')).timestamp()


def window(name, used_pct, resets_at, minutes, now, read_at=None):
    """One usage window. A window whose reset time has passed has reset: it is full again."""
    reset = epoch(resets_at)
    left = 100.0 - float(used_pct)
    if reset is not None and reset <= now:
        left = 100.0
    age = round((now - read_at) / 60) if read_at else None
    return {'name': name, 'left': round(left, 1), 'resets_at': reset, 'minutes': minutes, 'age_min': age}


def claude(now):
    path = os.path.join(os.environ.get('CLAUDE_CONFIG_DIR') or os.path.expanduser('~/.claude'), 'statusline-payload.json')
    try:
        limits = json.load(open(path)).get('rate_limits') or {}
        read_at = os.path.getmtime(path)
    except (OSError, ValueError):
        return []
    sizes = {'five_hour': 300, 'seven_day': 7 * DAY_MIN}
    out = []
    for name, w in limits.items():
        if isinstance(w, dict):
            used = w.get('used_percentage', w.get('used_percent'))
            if used is not None:
                out.append(window(name, used, w.get('resets_at'), w.get('window_minutes') or sizes.get(name), now, read_at))
    return out


def app(reading, now, read_at, models=()):
    """Windows from the desktop app's get_usage result (the whole result, or its plan)."""
    plan = reading.get('plan', reading)
    if plan.get('status') != 'ok' or now - read_at > APP_MAX_AGE_MIN * 60:
        return []
    out = []
    for x in plan.get('windows') or []:
        label = x['label']
        scope = label.split('·')[1].strip().lower() if '·' in label else ''
        minutes = 7 * DAY_MIN if 'week' in label.lower() else 300   # ponytail: the app shows a weekly and a short (5-hour) limit
        out.append({**window(label, x['percentUsed'], x.get('resetsAt'), minutes, now, read_at),
                    'counts': not scope or scope.startswith('all') or any(m.lower() in scope for m in models)})
    return out


def used_since(before, after):
    """(window, percent left then, percent left now) for the longest window, or None if it reset or a reading is missing."""
    for b in sorted(before, key=lambda w: -(w['minutes'] or 0)):
        if b.get('counts', True):
            a = next((w for w in after if w['name'] == b['name'] and w['resets_at'] and b['resets_at'] and abs(w['resets_at'] - b['resets_at']) < 120), None)
            return (b['name'], b['left'], a['left']) if a else None
    return None


def codex(now, sessions=os.path.expanduser('~/.codex/sessions')):
    files = sorted(glob.glob(os.path.join(sessions, '**', '*.jsonl'), recursive=True), key=os.path.getmtime, reverse=True)
    for path in files[:5]:  # the newest reading is in the newest rollouts
        last = None
        read_at = os.path.getmtime(path)
        with open(path, encoding='utf-8', errors='replace') as f:
            for line in f:
                if '"rate_limits"' in line:
                    try:
                        last = json.loads(line)['payload']['rate_limits']
                    except (ValueError, KeyError, TypeError):
                        pass
        if last:
            return [window(f"{w['window_minutes']}-minute", w['used_percent'], w.get('resets_at'), w['window_minutes'], now, read_at)
                    for w in (last.get('primary'), last.get('secondary')) if w and w.get('used_percent') is not None]
    return []


def antigravity(now):
    script = os.path.join(HERE, '..', 'queue', 'agy-models.py')
    r = subprocess.run([sys.executable, script, '--json'], capture_output=True, text=True, timeout=15)
    if r.returncode:
        return []
    d = json.loads(r.stdout)
    for m in d['models']:
        if m['label'] == d['picked'] and 'remainingFraction' in m:
            reset = epoch(m.get('resetTime'))
            # ponytail: Antigravity doesn't say the window's length; time to reset stands in, so a refill due soon reads as short
            minutes = (reset - now) / 60 if reset else None
            return [window(m['label'], 100 * (1 - m['remainingFraction']), m.get('resetTime'), minutes, now)]
    return []


def verdict(windows, now, threshold=5, wait_max=60):
    """('ok' | 'wait' | 'handoff' | 'unknown', minutes to wait)."""
    windows = [w for w in windows if w.get('counts', True)]
    if not windows:
        return 'unknown', 0
    low = [w for w in windows if w['left'] <= threshold]
    if not low:
        return 'ok', 0
    if len(low) == 1:
        w = low[0]
        mins = (w['resets_at'] - now) / 60 if w['resets_at'] else None
        if mins is not None and (w['minutes'] or 0) < DAY_MIN and mins <= wait_max:
            return 'wait', max(1, round(mins))
    return 'handoff', 0


def selftest():
    now = 1_000_000.0
    w = lambda left, reset_min, size: window('w', 100 - left, now + reset_min * 60, size, now)
    assert verdict([], now) == ('unknown', 0)
    assert verdict([w(40, 100, 300), w(60, 3000, 10080)], now) == ('ok', 0)
    assert verdict([w(4, 30, 300), w(60, 3000, 10080)], now) == ('wait', 30)  # short window, resets soon
    assert verdict([w(4, 90, 300), w(60, 3000, 10080)], now) == ('handoff', 0)  # short window, resets too late
    assert verdict([w(60, 30, 300), w(3, 30, 10080)], now) == ('handoff', 0)  # weekly window: never wait it out
    assert verdict([w(4, 30, 300), w(4, 3000, 10080)], now) == ('handoff', 0)  # both low
    assert window('w', 99, now - 1, 300, now)['left'] == 100  # its reset has passed: full again
    assert epoch('2026-11-18T00:00:00Z') == 1794960000
    # The Claude desktop app has no statusline: the session saves its get_usage result and passes the file.
    iso = lambda minutes: datetime.fromtimestamp(now + minutes * 60, timezone.utc).isoformat()
    plan = {'status': 'ok', 'windows': [{'label': 'Current session', 'percentUsed': 20, 'resetsAt': iso(100)},
                                        {'label': 'Weekly · all models', 'percentUsed': 40, 'resetsAt': iso(3000)},
                                        {'label': 'Weekly · Fable', 'percentUsed': 97, 'resetsAt': iso(3000)}]}
    ws = app({'plan': plan, 'context': {}}, now, now)
    assert [(w['name'], w['left'], w['minutes'], w['counts']) for w in ws] == [
        ('Current session', 80, 300, True), ('Weekly · all models', 60, 10080, True), ('Weekly · Fable', 3, 10080, False)], ws
    assert verdict(ws, now) == ('ok', 0), 'a model the job does not use cannot stop it'
    assert verdict(app(plan, now, now, ['opus', 'fable']), now) == ('handoff', 0), 'the bare plan object reads too; a model the job uses counts'
    assert app({'plan': {'status': 'unavailable'}}, now, now) == [] and app(plan, now, now - 11 * 60) == [], 'no reading, or one over 10 minutes old, is unknown'
    # How much of the longest window a job used, from a reading saved at its start.
    start = [w(60, 3000, 10080), w(90, 100, 300)]
    assert used_since(start, [w(48.5, 3000, 10080), w(30, 20, 300)]) == ('w', 60, 48.5)
    assert used_since(start, [w(95, 13000, 10080)]) is None and used_since([], start) is None, 'a window that reset in between, or no reading, measures nothing'
    print('selftest ok')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--harness', choices=['claude', 'codex', 'antigravity'])
    ap.add_argument('--threshold', type=float, default=5)
    ap.add_argument('--wait-max', type=float, default=60)
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--app-usage')
    ap.add_argument('--models', default='')
    ap.add_argument('--since')
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.harness:
        ap.error('--harness is required')
    now = time.time()
    if a.app_usage:
        with open(a.app_usage, encoding='utf-8') as f:
            windows = app(json.load(f), now, os.path.getmtime(a.app_usage), [m for m in a.models.split(',') if m])
    else:
        windows = {'claude': claude, 'codex': codex, 'antigravity': antigravity}[a.harness](now)
    v, mins = verdict(windows, now, a.threshold, a.wait_max)
    used = None
    if a.since:
        with open(a.since, encoding='utf-8') as f:
            used = used_since(json.load(f)['windows'], windows)
    if a.json:
        print(json.dumps({'harness': a.harness, 'windows': windows, 'verdict': v, 'wait_minutes': mins,
                          **({'used_points': round(used[1] - used[2], 1) if used else None} if a.since else {})}))
    else:
        for w in windows:
            when = datetime.fromtimestamp(w['resets_at']).strftime('%a %-I:%M%p') if w['resets_at'] else 'unknown'
            age = f", read {w['age_min']} min ago" if w['age_min'] else ''
            only = '' if w.get('counts', True) else ' (not counted: only agents on that model use it)'
            print(f"{a.harness} {w['name']}: {w['left']:.0f}% left, resets {when}{age}{only}")
        if not windows:
            print(f'{a.harness}: no usage reading found' + (f' (the file is missing a plan, or is over {APP_MAX_AGE_MIN} min old)' if a.app_usage else ''))
        if a.since:
            print(f"used: {used[1] - used[2]:.0f} points of {used[0]} ({used[1]:.0f}% left, then {used[2]:.0f}%); other sessions on the account count too" if used
                  else 'used: unknown (the window reset since the first reading, or a reading is missing)')
        print(f'verdict: {v}' + (f' {mins}' if v == 'wait' else ''))
    sys.exit({'ok': 0, 'wait': 10, 'handoff': 20, 'unknown': 30}[v])


if __name__ == '__main__':
    main()
