#!/usr/bin/env bash
# fake-engine.sh: pretends to be the MicroJail engine so the UI can be built and
# rehearsed without root, cgroups or the real engine. It writes state.json
# exactly like the real engine will: schema v1, once per second, atomically
# (write a temp file, then mv), and readable by everyone (0644).
#
#   ./tools/fake-engine.sh live              scripted live demo (default)
#   ./tools/fake-engine.sh fixture <name>    replay fixtures/<name>.json with a fresh timestamp each second
#   ./tools/fake-engine.sh missing           delete state.json ("Engine not running" test)
#   ./tools/fake-engine.sh once              write one live snapshot and exit
#   -o <path>                                write somewhere other than ./state.json
#
# Needs only bash, GNU date and sed (all standard on Kali). Runs as a normal user.

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
KIT_DIR=$(dirname "$SCRIPT_DIR")
OUT="$KIT_DIR/state.json"
FIXTURES="$KIT_DIR/fixtures"

LIMIT_MEM=268435456   # 256 MB
LIMIT_CPU=50          # 50% of one core
LIMIT_PIDS=64
MB=1048576

if [ "$(id -u)" -eq 0 ]; then
  echo "fake-engine: run this as a normal user, not root." >&2
  exit 1
fi

MODE="live"; FIXTURE=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT="$2"; shift 2 ;;
    live|once|missing) MODE="$1"; shift ;;
    fixture) MODE="fixture"; FIXTURE="${2:-}"; shift 2 || { echo "usage: fixture <name>" >&2; exit 1; } ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "fake-engine: unknown argument '$1' (try --help)" >&2; exit 1 ;;
  esac
done

cleanup() { rm -f "$OUT".tmp.* 2>/dev/null; echo; echo "fake-engine stopped."; exit 0; }
trap cleanup INT TERM

# Write stdin to $OUT atomically: the UI can never read a half-written file.
write_atomic() {
  local tmp="$OUT.tmp.$$"
  cat > "$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$OUT"
}

iso() { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }
dec() { printf '%d.%d' $(( $1 / 10 )) $(( $1 % 10 )); }   # tenths -> "49.6"
jitter() { echo $(( RANDOM % $1 )); }

# jail <id> <command(json-escaped)> <hostname> <status> <started_epoch> <uptime>
#      <host_pid> <ip> <mem_bytes> <peak_bytes> <cpu_tenths> <pids>
#      <oom> <throttled> <throttled_usec> <pids_max_hits>
jail() {
  cat <<EOF
    {
      "id": "$1",
      "command": "$2",
      "hostname": "$3",
      "status": "$4",
      "started_at": "$(iso "$5")",
      "uptime_sec": $6,
      "host_pid": $7,
      "ip": "$8",
      "limits": { "memory_bytes": $LIMIT_MEM, "cpu_percent": $LIMIT_CPU, "pids": $LIMIT_PIDS },
      "usage": { "memory_bytes": $9, "memory_peak_bytes": ${10}, "cpu_percent": $(dec "${11}"), "pids": ${12} },
      "events": { "oom_kill": ${13}, "cpu_nr_throttled": ${14}, "cpu_throttled_usec": ${15}, "pids_max_hits": ${16} }
    }
EOF
}

# ---------------------------------------------------------------------------
# Live scenario (repeats every 45 s):
#   memhog    climbs to 256 MB in about 30 s (amber near 21 s, red near 27 s), then
#             the kernel kills it. The next cycle it comes back with a new id,
#             so the UI also sees jails being added and removed.
#   cpuhog    pinned at the 50% CPU limit; the throttle counters keep rising.
#   forkflood appears 8 s in and fills all 64 PID slots; pids_max_hits climbs.
#   shell     an idle /bin/sh with networking off (empty ip).
#   oneshot   an exited job whose command contains angle brackets (text safety).
# ---------------------------------------------------------------------------
T0=$(date +%s)

snapshot() {
  local now t cycle ct id mem mem_peak cpu pids status oom up start
  now=$(date +%s); t=$(( now - T0 ))
  local -a parts=()

  # memhog
  cycle=$(( t / 45 )); ct=$(( t % 45 ))
  id=$(printf 'mj-%04x' $(( (0xa1f3 + cycle * 0x13b) & 0xffff )))
  start=$(( T0 + cycle * 45 ))
  if [ "$ct" -lt 30 ]; then
    mem=$(( 12 * MB + ct * 244 * MB / 30 + $(jitter 900000) ))
    mem_peak=$(( 12 * MB + ct * 244 * MB / 30 + 900000 ))   # the climb is steady, so the peak is "now"
    cpu=$(( 300 + $(jitter 150) )); pids=1; status="running"; oom=0; up=$ct
  else
    mem=0; mem_peak=$LIMIT_MEM; cpu=0; pids=0; status="killed"; oom=1; up=30
  fi
  parts+=("$(jail "$id" "/usr/bin/stress-ng --vm 1 --vm-bytes 400M --vm-keep" "memhog" \
    "$status" "$start" "$up" $(( 41800 + cycle )) "10.200.1.2" "$mem" "$mem_peak" "$cpu" "$pids" \
    "$oom" 0 0 0)")

  # cpuhog: throttled about 10 times a second, roughly 0.5 s of every second
  parts+=("$(jail "mj-9c2e" "/usr/bin/python3 -c 'while True: pass'" "cpuhog" "running" \
    $(( T0 - 300 )) $(( t + 300 )) 41120 "10.200.1.3" \
    $(( 9 * MB + $(jitter 500000) )) $(( 10 * MB )) $(( 470 + $(jitter 30) )) 1 \
    0 $(( 3000 + t * 10 )) $(( 150000000 + t * 500000 + $(jitter 9000) )) 0)")

  # forkflood: joins at t = 8 s
  if [ "$t" -ge 8 ]; then
    local ft=$(( t - 8 )) fp hits
    fp=$(( 2 + ft * 6 )); [ "$fp" -gt "$LIMIT_PIDS" ] && fp=$LIMIT_PIDS
    if [ "$fp" -eq "$LIMIT_PIDS" ]; then hits=$(( (ft - 10) * 37 + $(jitter 10) )); else hits=0; fi
    [ "$hits" -lt 0 ] && hits=0
    parts+=("$(jail "mj-b710" "/bin/sh /tests/fork_flood.sh" "forkflood" "running" \
      $(( T0 + 8 )) "$ft" 42011 "10.200.1.4" $(( fp * 3 * MB / 2 )) $(( fp * 3 * MB / 2 + MB )) \
      $(( 480 + $(jitter 20) )) "$fp" 0 $(( ft * 4 )) $(( ft * 200000 )) "$hits")")
  fi

  # shell: idle, networking off
  parts+=("$(jail "mj-e5c3" "/bin/sh" "shell" "running" $(( T0 - 1800 )) $(( t + 1800 )) 39904 "" \
    $(( 2 * MB + $(jitter 200000) )) $(( 3 * MB + MB / 2 )) $(jitter 6) $(( 1 + RANDOM % 2 )) 0 0 0 0)")

  # oneshot: exited, angle brackets in the command
  parts+=("$(jail "mj-71aa" "/bin/sh -c 'echo \\\"<b>hi</b>\\\" > /tmp/out'" "oneshot" "exited" \
    $(( T0 - 60 )) 1 39650 "10.200.1.6" 0 $(( MB + MB / 5 )) 0 0 0 0 0 0)")

  # tests: CPU and PID tests flip to PASS as the scenario proves them
  local cpu_res="PENDING" pid_res="PENDING"
  [ "$t" -ge 20 ] && cpu_res="PASS"
  [ "$t" -ge 19 ] && pid_res="PASS"

  local IFS=$'\n' joined="" p
  for p in "${parts[@]}"; do joined+="${joined:+,$'\n'}$p"; done
  cat <<EOF
{
  "schema_version": 1,
  "generated_at": "$(iso "$now")",
  "host": { "hostname": "$(hostname)", "kernel": "$(uname -r)", "cgroup": "v2" },
  "jails": [
$joined
  ],
  "tests": [
    { "name": "PID namespace: jail sees itself as PID 1", "result": "PASS" },
    { "name": "chroot: host files are not visible", "result": "PASS" },
    { "name": "UTS namespace: jail has its own hostname", "result": "PASS" },
    { "name": "Memory limit: kernel OOM-kills at 256 MB", "result": "PASS" },
    { "name": "CPU limit: throttled at 50% of one core", "result": "$cpu_res" },
    { "name": "PID limit: new processes blocked at 64", "result": "$pid_res" },
    { "name": "Network: veth + NAT reaches the outside", "result": "PENDING" },
    { "name": "Cleanup: cgroup, veth and mounts removed", "result": "PENDING" }
  ]
}
EOF
}

case "$MODE" in
  missing)
    rm -f "$OUT"; echo "fake-engine: removed $OUT (the UI should show 'Engine not running')."; exit 0 ;;
  once)
    snapshot | write_atomic; echo "fake-engine: wrote one snapshot to $OUT"; exit 0 ;;
  fixture)
    src="$FIXTURES/${FIXTURE%.json}.json"
    [ -f "$src" ] || { echo "fake-engine: no fixture '$FIXTURE'. Available:" >&2; ls "$FIXTURES" | sed 's/\.json$//;s/^/  /' >&2; exit 1; }
    case "${FIXTURE%.json}" in
      stale|invalid)   # these must keep their exact content to test the UI's error handling
        write_atomic < "$src"; echo "fake-engine: wrote fixture '${FIXTURE%.json}' once (left unchanged on purpose)."; exit 0 ;;
    esac
    echo "fake-engine: replaying '${FIXTURE%.json}' into $OUT every second (Ctrl+C to stop)"
    while true; do
      sed -E "s/\"generated_at\": \"[^\"]*\"/\"generated_at\": \"$(iso "$(date +%s)")\"/" "$src" | write_atomic \
        || echo "fake-engine: one write failed, trying again" >&2
      sleep 1
    done ;;
  live)
    echo "fake-engine: live scenario -> $OUT (1 write per second, Ctrl+C to stop)"
    # A single failed write (disk busy, file removed) must not stop the engine: report it and retry.
    while true; do snapshot | write_atomic || echo "fake-engine: one write failed, trying again" >&2; sleep 1; done ;;
esac
