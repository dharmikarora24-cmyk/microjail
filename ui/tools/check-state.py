#!/usr/bin/env python3
"""check-state.py: checks that the engine's state.json will work with the UI.

  python3 tools/check-state.py /path/to/state.json            check one snapshot
  python3 tools/check-state.py /path/to/state.json --watch 20  also watch it for 20 s

The one-shot check covers the file (exists, readable by a normal user), the JSON
(valid, schema v1, every field with the right type) and freshness. --watch
reads the file every 0.5 s to check the timing rules: written about once a
second, never half-written, counters never go down, and a killed jail stays
listed long enough for the UI to show the kill.

Exit code 0 = no failures (warnings are allowed), 1 = something the UI can't use.
Needs only Python 3, no extra packages.
"""
import json
import os
import re
import stat
import sys
import time
from datetime import datetime, timezone

STATUSES = {'running', 'exited', 'killed'}
RESULTS = {'PASS', 'FAIL', 'PENDING'}
ISO_UTC = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$')

fails, warns, oks = [], [], []
def fail(msg): fails.append(msg)
def warn(msg): warns.append(msg)
def ok(msg): oks.append(msg)


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def parse_iso(s):
    return datetime.strptime(s.replace('Z', '').split('.')[0], '%Y-%m-%dT%H:%M:%S').replace(tzinfo=timezone.utc)


def check_file(path):
    if not os.path.exists(path):
        fail(f'{path} does not exist. The engine must write it (the UI reads it from its own folder).')
        return None
    st = os.stat(path)
    if not (st.st_mode & stat.S_IROTH):
        fail(f'{path} is not readable by other users (mode {oct(st.st_mode & 0o777)}). Use chmod 644: the UI server runs as a normal user.')
    else:
        ok(f'File permissions {oct(st.st_mode & 0o777)}: readable by the UI.')
    try:
        with open(path, encoding='utf-8') as f:
            text = f.read()
    except OSError as e:
        fail(f'Cannot read {path}: {e}')
        return None
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        fail(f'Not valid JSON: {e.msg} at line {e.lineno}, column {e.colno}. Check string escaping and commas.')
        return None
    ok('Valid JSON.')
    return data


def need(obj, key, check, where, what):
    if not isinstance(obj, dict) or key not in obj:
        fail(f'{where}: missing "{key}" ({what}).')
        return None
    v = obj[key]
    if not check(v):
        fail(f'{where}: "{key}" should be {what}, got {json.dumps(v)[:60]}.')
        return None
    return v


def check_snapshot(d, fresh_limit=5):
    if not isinstance(d, dict):
        fail('The top level must be a JSON object { ... }.')
        return
    v = need(d, 'schema_version', is_int, 'top level', 'the number 1')
    if v is not None:
        (ok if v == 1 else fail)('schema_version is 1.' if v == 1 else f'schema_version is {v}; the UI expects 1.')

    g = need(d, 'generated_at', lambda x: isinstance(x, str) and bool(ISO_UTC.match(x)), 'top level', 'UTC time like "2026-11-27T12:00:00Z" (note the Z)')
    if g:
        age = (datetime.now(timezone.utc) - parse_iso(g)).total_seconds()
        if age < -2:
            warn(f'generated_at is {-age:.0f} s in the future. Is the clock right, and is it UTC (date -u)?')
        elif age > fresh_limit:
            warn(f'generated_at is {age:.0f} s old: the UI will show "Stale data". The engine should rewrite the file every second.')
        else:
            ok(f'Fresh: written {age:.1f} s ago.')

    h = need(d, 'host', lambda x: isinstance(x, dict), 'top level', 'an object')
    if h is not None:
        for k in ('hostname', 'kernel', 'cgroup'):
            need(h, k, lambda x: isinstance(x, str), 'host', 'a string')

    jails = need(d, 'jails', lambda x: isinstance(x, list), 'top level', 'a list (an empty list [] when nothing runs)')
    if jails is not None:
        ok(f'{len(jails)} jail(s) listed.')
        seen = set()
        for i, j in enumerate(jails):
            w = f'jails[{i}]'
            jid = need(j, 'id', lambda x: isinstance(x, str) and x.strip() != '', w, 'a non-empty string')
            if jid:
                w = f'jail "{jid}"'
                if jid in seen:
                    fail(f'{w}: the id appears twice. Every jail needs a unique id.')
                seen.add(jid)
            need(j, 'command', lambda x: isinstance(x, str), w, 'a string')
            need(j, 'hostname', lambda x: isinstance(x, str), w, 'a string')
            st = need(j, 'status', lambda x: x in STATUSES, w, '"running", "exited" or "killed"')
            need(j, 'started_at', lambda x: isinstance(x, str) and bool(ISO_UTC.match(x)), w, 'UTC time with Z')
            need(j, 'uptime_sec', lambda x: is_int(x) and x >= 0, w, 'a whole number of seconds, 0 or more')
            need(j, 'host_pid', lambda x: is_int(x) and x >= 0, w, 'a whole number')
            need(j, 'ip', lambda x: isinstance(x, str), w, 'a string ("" if networking is off)')
            lim = need(j, 'limits', lambda x: isinstance(x, dict), w, 'an object')
            use = need(j, 'usage', lambda x: isinstance(x, dict), w, 'an object')
            ev = need(j, 'events', lambda x: isinstance(x, dict), w, 'an object')
            if lim is not None:
                for k in ('memory_bytes', 'cpu_percent', 'pids'):
                    v = need(lim, k, lambda x: is_num(x) and x >= 0, f'{w} limits', 'a number, 0 or more')
                    if v == 0:
                        warn(f'{w}: limits.{k} is 0 (the cgroup said "max"). The UI shows it as unknown and uses the default.')
                if lim.get('memory_bytes') not in (None, 0) and lim.get('memory_bytes') < 1048576:
                    warn(f'{w}: limits.memory_bytes is {lim.get("memory_bytes")}. Memory must be in BYTES (256 MB = 268435456).')
            if use is not None:
                mem = need(use, 'memory_bytes', lambda x: is_num(x) and x >= 0, f'{w} usage', 'bytes, 0 or more')
                peak = need(use, 'memory_peak_bytes', lambda x: is_num(x) and x >= 0, f'{w} usage', 'bytes, 0 or more')
                cpu = need(use, 'cpu_percent', lambda x: is_num(x) and x >= 0, f'{w} usage', 'a number (percent of one core)')
                need(use, 'pids', lambda x: is_int(x) and x >= 0, f'{w} usage', 'a whole number')
                if is_num(mem) and is_num(peak) and peak < mem:
                    warn(f'{w}: memory_peak_bytes ({peak}) is below memory_bytes ({mem}). Read memory.peak; the peak can never be lower.')
                if is_num(cpu) and cpu > 1000:
                    warn(f'{w}: cpu_percent is {cpu}. It should be a percentage from two samples, not usage_usec itself.')
            if ev is not None:
                for k in ('oom_kill', 'cpu_nr_throttled', 'cpu_throttled_usec', 'pids_max_hits'):
                    need(ev, k, lambda x: is_num(x) and x >= 0, f'{w} events', 'a count, 0 or more')
                if st == 'killed' and ev.get('oom_kill', 0) == 0:
                    warn(f'{w}: status is "killed" but events.oom_kill is 0. The red "Killed by kernel: memory limit" banner needs oom_kill > 0.')
                if st == 'running' and ev.get('oom_kill', 0) > 0:
                    warn(f'{w}: still "running" but oom_kill > 0. The kernel may have killed a child process; fine if intended.')

    tests = need(d, 'tests', lambda x: isinstance(x, list), 'top level', 'a list ([] if no tests yet)')
    if tests is not None:
        for i, t in enumerate(tests):
            need(t, 'name', lambda x: isinstance(x, str) and x != '', f'tests[{i}]', 'a non-empty string')
            need(t, 'result', lambda x: x in RESULTS, f'tests[{i}]', '"PASS", "FAIL" or "PENDING"')


def watch(path, seconds):
    print(f'\nWatching {path} for {seconds} s ...')
    stamps, broken, reads = [], 0, 0
    last_events, killed_at, decreased, vanished_early = {}, {}, set(), set()
    end = time.time() + seconds
    while time.time() < end:
        reads += 1
        try:
            with open(path, encoding='utf-8') as f:
                d = json.load(f)
        except FileNotFoundError:
            broken += 1
            time.sleep(0.5)
            continue
        except (json.JSONDecodeError, OSError):
            broken += 1
            time.sleep(0.5)
            continue
        g = d.get('generated_at')
        if g and (not stamps or stamps[-1] != g):
            stamps.append(g)
        now = time.time()
        ids = set()
        for j in d.get('jails', []) if isinstance(d.get('jails'), list) else []:
            jid = j.get('id') if isinstance(j, dict) else None
            if not jid:
                continue
            ids.add(jid)
            ev = j.get('events', {}) if isinstance(j.get('events'), dict) else {}
            prev = last_events.get(jid)
            if prev:
                for k, v in ev.items():
                    if is_num(v) and is_num(prev.get(k)) and v < prev[k]:
                        decreased.add(f'{jid}.{k}')
            last_events[jid] = ev
            if j.get('status') == 'killed' and jid not in killed_at:
                killed_at[jid] = now
        for jid, t0 in list(killed_at.items()):
            if jid not in ids and now - t0 < 60:
                vanished_early.add(f'{jid} ({now - t0:.0f} s after being killed)')
                del killed_at[jid]
        time.sleep(0.5)

    rate = (len(stamps) - 1) / seconds if len(stamps) > 1 else 0
    if len(stamps) <= 1:
        fail('generated_at never changed while watching: the engine is not rewriting state.json.')
    elif rate < 0.5:
        warn(f'Only {len(stamps)} new writes in {seconds} s. The engine should write about once a second.')
    else:
        ok(f'{len(stamps)} fresh writes in {seconds} s: about one per second.')
    if broken:
        fail(f'{broken} of {reads} reads found a missing or half-written file. Write to a temp file in the same folder, then mv it over state.json.')
    else:
        ok(f'All {reads} reads were complete, valid files (writes look atomic).')
    if decreased:
        fail('These counters went DOWN, but they must only go up for a jail\'s life: ' + ', '.join(sorted(decreased)))
    else:
        ok('No counter ever went down.')
    if vanished_early:
        fail('Killed jails disappeared too fast for the UI to show the kill (keep them listed 60 s or more): ' + ', '.join(sorted(vanished_early)))
    elif killed_at:
        ok('Killed jails stayed listed while watching.')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    path = args[0] if args else 'state.json'
    seconds = 0
    if '--watch' in sys.argv:
        i = sys.argv.index('--watch')
        seconds = int(sys.argv[i + 1]) if i + 1 < len(sys.argv) and sys.argv[i + 1].isdigit() else 20
    d = check_file(path)
    if d is not None:
        check_snapshot(d)
    if seconds and d is not None:
        watch(path, seconds)
    for m in oks:
        print(f'  OK    {m}')
    for m in warns:
        print(f'  WARN  {m}')
    for m in fails:
        print(f'  FAIL  {m}')
    print()
    if fails:
        print(f'RESULT: {len(fails)} problem(s) the UI cannot handle. Fix the FAIL lines above.')
        sys.exit(1)
    print('RESULT: compatible with the MicroJail UI' + (f' ({len(warns)} warning(s) to look at).' if warns else '.'))


if __name__ == '__main__':
    main()
