# MicroJail UI data kit

Test data for building the MicroJail UI without the real engine. Everything follows the brief's **schema v1** exactly. No field names were changed.

Copy all of this into the root of your UI folder (next to `index.html`).

```
state.sample.json        one rich snapshot: 6 jails covering every state at once
fixtures/                one file per state the UI must handle
tools/fake-engine.sh     writes ./state.json every second, like the real engine will
```

## Quick start

```bash
chmod +x tools/fake-engine.sh
./tools/fake-engine.sh live           # terminal 1: live data
./serve.sh                            # terminal 2: the UI server (127.0.0.1 only)
# open http://127.0.0.1:8000
```

Note: a static copy of `state.sample.json` will always show "stale data", because its timestamp never changes. That is correct behaviour. For normal development, use the fake engine.

## What `live` mode plays (repeats every 45 s)

| Jail | What happens | What the UI must show |
|---|---|---|
| memhog (`mj-xxxx`) | Climbs from 12 MB to 256 MB in about 30 s, then the kernel kills it. It comes back with a **new id** in the next cycle | Amber near 21 s, red near 27 s, the **kill moment** at 30 s, jail removed/added animations |
| cpuhog `mj-9c2e` | Pinned at the 50% CPU limit | Throttle counters rising steadily |
| forkflood `mj-b710` | Appears 8 s in and fills all 64 PID slots | New jail appearing, `64/64`, `pids_max_hits` climbing |
| shell `mj-e5c3` | Idle `/bin/sh` with networking off | Empty `ip` → "no network" |
| oneshot `mj-71aa` | Exited job whose command contains `<b>hi</b>` | Exited badge, angle brackets shown as plain text |

The tests list starts at "4 of 8 passed". The CPU and PID tests flip to PASS around 20 s.

## Fixtures

Replay any fixture with a fresh timestamp every second: `./tools/fake-engine.sh fixture <name>`

| Name | Tests |
|---|---|
| `empty` | "No jails running" + the start command (M6) |
| `normal` | One healthy jail at 29% memory |
| `at-70` | Amber threshold |
| `at-92` | Red threshold |
| `killed` | Red "Killed by kernel: memory limit" banner (M4) |
| `exited` | Exited status |
| `throttled` | CPU at limit, throttle counters |
| `pids-max` | 64/64 processes, `pids_max_hits` |
| `no-network` | Empty `ip` |
| `many-jails` | 9 jails (layout stress test) + one FAIL test |
| `long-command` | Very long command and hostname (truncation) |
| `xss` | HTML/script in command, hostname, ip and test name. Must render as plain text with no alert |
| `edge-cases` | schema_version 2, unknown status, usage above the limit, nulls, missing fields, a zero limit. The UI must not crash |
| `stale` | Timestamp 1 hour old → "stale data" warning (written once, not refreshed) |
| `invalid` | Half-written JSON → no crash, keep the last good data (written once) |

`./tools/fake-engine.sh missing` deletes `state.json` to test "Engine not running" (M7).

## Notes for the engine owner

The fake engine shows the behaviour the real engine should copy:
- **Atomic writes:** write `state.json.tmp`, then `mv` it over `state.json`, so the UI never reads half a file.
- **Permissions:** `chmod 644`, so the UI (normal user) can read a file written by root.
- **Counters are cumulative** (they only go up for the life of a jail). The UI detects "something just happened" by comparing two polls.
- Memory "MB" in this kit means 1,048,576 bytes (so 268435456 = 256 MB, as in the brief).
