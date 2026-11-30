#!/usr/bin/env bash
# =============================================================================
# mj-state-writer.sh: REFERENCE for the engine owner.
#
# Shows exactly how the engine can produce state.json (schema v1) from the
# real cgroup v2 files, so the UI works unchanged. It runs as part of the
# engine (as root), once per second.
#
# How the engine uses it:
#   1. When a jail starts, the engine writes one small registry file:
#        /run/microjail/jails/<id>.env   (see "REGISTRY FORMAT" below)
#   2. The engine starts the writer loop in the background:
#        STATE_FILE=/home/kali/microjail-ui/state.json ./tools/mj-state-writer.sh &
#      (or: source this file and call mj_state_loop &)
#   3. Test results (optional) go in /run/microjail/tests.tsv, one per line:
#        PASS<TAB>PID namespace: jail sees itself as PID 1
#
# REGISTRY FORMAT (/run/microjail/jails/<id>.env, plain KEY=value lines):
#   ID=mj-4f1a
#   CMD=/usr/bin/stress-ng --vm 1 --vm-bytes 400M
#   HOSTNAME=memhog
#   HOST_PID=41873                 # PID of the jailed program, as seen on the host
#   IP=10.200.1.2                  # empty if networking is off
#   CGROUP=/sys/fs/cgroup/microjail/mj-4f1a
#   STARTED=1764243600             # date +%s when it started
#
# Rules this script follows (the UI depends on them):
#   - Atomic write: temp file in the same folder, then mv. The UI never reads half a file.
#   - chmod 644, so the UI (a normal user) can read a file written by root.
#   - Counters (oom_kill, nr_throttled, ...) are cumulative; never reset them.
#   - A finished jail stays listed (status "killed" or "exited") for
#     KEEP_FINISHED seconds, so the UI can show the kill moment.
#   - If the cgroup is already removed by cleanup, the last values are reused.
# =============================================================================

set -u

MJ_RUN="${MJ_RUN:-/run/microjail}"
STATE_FILE="${STATE_FILE:-$MJ_RUN/state.json}"
KEEP_FINISHED="${KEEP_FINISHED:-120}"
TESTS_FILE="${TESTS_FILE:-$MJ_RUN/tests.tsv}"
JAILS_DIR="$MJ_RUN/jails"

declare -A PREV_USAGE PREV_T

# Escape a string for JSON (backslash, quote and control characters).
json_escape() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  s=${s//$'\n'/\\n}
  s=${s//$'\r'/\\r}
  s=${s//$'\t'/\\t}
  printf '%s' "$s"
}

iso() { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }
int_or_zero() { [[ $1 =~ ^[0-9]+$ ]] && printf '%s' "$1" || printf '0'; }

# Value of a "key value" line in files like memory.events, cpu.stat, pids.events.
read_key() {
  local v
  v=$(awk -v k="$2" '$1 == k { print $2; exit }' "$1" 2>/dev/null)
  int_or_zero "$v"
}

# A single-value file; "max" (no limit) becomes 0, which the UI shows as unknown.
read_val() {
  local v=""
  [[ -r $1 ]] && v=$(<"$1")
  [[ $v == max ]] && v=0
  int_or_zero "$v"
}

is_alive() {
  local pid=$1
  [[ $pid =~ ^[0-9]+$ ]] || return 1
  [[ -d /proc/$pid ]] || return 1
  ! grep -q '^State:[[:space:]]*Z' "/proc/$pid/status" 2>/dev/null   # a zombie has finished
}

# Print one jail as a JSON object, or nothing if it should no longer be listed.
jail_json() {
  local reg=$1 key val
  local ID="" CMD="" HOSTNAME="" HOST_PID="" IP="" CGROUP="" STARTED=0
  # Parse KEY=value safely (no "source", so nothing in the file is executed).
  while IFS='=' read -r key val; do
    case $key in
      ID) ID=$val ;; CMD) CMD=$val ;; HOSTNAME) HOSTNAME=$val ;; HOST_PID) HOST_PID=$val ;;
      IP) IP=$val ;; CGROUP) CGROUP=$val ;; STARTED) STARTED=$val ;;
    esac
  done < "$reg"
  [[ -n $ID ]] || return 0
  STARTED=$(int_or_zero "$STARTED")

  local now cache="$JAILS_DIR/$ID.last" fin="$JAILS_DIR/$ID.finished"
  now=$(date +%s)

  local mem=0 peak=0 memmax=0 cpu_lim=0 pids=0 pidsmax=0 oom=0 thr=0 thrus=0 pmax=0 cpu="0.0"
  if [[ -d $CGROUP ]]; then
    mem=$(read_val "$CGROUP/memory.current")
    peak=$(read_val "$CGROUP/memory.peak")            # kernel 5.19+
    (( peak < mem )) && peak=$mem
    memmax=$(read_val "$CGROUP/memory.max")
    pids=$(read_val "$CGROUP/pids.current")
    pidsmax=$(read_val "$CGROUP/pids.max")
    oom=$(read_key "$CGROUP/memory.events" oom_kill)
    pmax=$(read_key "$CGROUP/pids.events" max)
    thr=$(read_key "$CGROUP/cpu.stat" nr_throttled)
    thrus=$(read_key "$CGROUP/cpu.stat" throttled_usec)
    local usage quota period t
    usage=$(read_key "$CGROUP/cpu.stat" usage_usec)
    if read -r quota period < "$CGROUP/cpu.max" 2>/dev/null && [[ $quota =~ ^[0-9]+$ && $period =~ ^[0-9]+$ && $period -gt 0 ]]; then
      cpu_lim=$(( quota * 100 / period ))             # "50000 100000" -> 50
    fi
    # CPU % = CPU time used since the last sample / wall time since the last sample.
    t=$(date +%s%6N)
    if [[ -n ${PREV_T[$ID]:-} ]] && (( t > PREV_T[$ID] )); then
      cpu=$(awk -v du=$(( usage - PREV_USAGE[$ID] )) -v dt=$(( t - PREV_T[$ID] )) 'BEGIN { v = du / dt * 100; if (v < 0) v = 0; printf "%.1f", v }')
    fi
    PREV_USAGE[$ID]=$usage
    PREV_T[$ID]=$t
    echo "$mem $peak $memmax $cpu_lim $pids $pidsmax $oom $thr $thrus $pmax" > "$cache"
  elif [[ -r $cache ]]; then
    # The cgroup was already cleaned up: reuse the last reading.
    read -r mem peak memmax cpu_lim pids pidsmax oom thr thrus pmax < "$cache"
  fi

  local status uptime
  if is_alive "$HOST_PID"; then
    status=running
    uptime=$(( now - STARTED ))
  else
    [[ -f $fin ]] || echo "$now" > "$fin"
    local ended; ended=$(int_or_zero "$(<"$fin")")
    (( now - ended > KEEP_FINISHED )) && return 0       # finished long ago: stop listing it
    (( oom > 0 )) && status=killed || status=exited
    uptime=$(( ended - STARTED ))
    mem=0; pids=0; cpu="0.0"                            # nothing is running any more
  fi
  (( uptime < 0 )) && uptime=0

  printf '    {\n'
  printf '      "id": "%s",\n' "$(json_escape "$ID")"
  printf '      "command": "%s",\n' "$(json_escape "$CMD")"
  printf '      "hostname": "%s",\n' "$(json_escape "$HOSTNAME")"
  printf '      "status": "%s",\n' "$status"
  printf '      "started_at": "%s",\n' "$(iso "$STARTED")"
  printf '      "uptime_sec": %d,\n' "$uptime"
  printf '      "host_pid": %d,\n' "$(int_or_zero "$HOST_PID")"
  printf '      "ip": "%s",\n' "$(json_escape "$IP")"
  printf '      "limits": { "memory_bytes": %d, "cpu_percent": %d, "pids": %d },\n' "$memmax" "$cpu_lim" "$pidsmax"
  printf '      "usage": { "memory_bytes": %d, "memory_peak_bytes": %d, "cpu_percent": %s, "pids": %d },\n' "$mem" "$peak" "$cpu" "$pids"
  printf '      "events": { "oom_kill": %d, "cpu_nr_throttled": %d, "cpu_throttled_usec": %d, "pids_max_hits": %d }\n' "$oom" "$thr" "$thrus" "$pmax"
  printf '    }'
}

mj_write_state() {
  local jails="" tests="" reg j line result name
  if [[ -d $JAILS_DIR ]]; then
    local out="$JAILS_DIR/.out.$$"
    for reg in "$JAILS_DIR"/*.env; do
      [[ -e $reg ]] || continue
      # Not j=$(jail_json ...): that would run in a subshell and lose the CPU history.
      jail_json "$reg" > "$out"
      j=$(<"$out")
      [[ -n $j ]] && jails+="${jails:+,$'\n'}$j"
    done
    rm -f -- "$out"
  fi
  if [[ -r $TESTS_FILE ]]; then
    while IFS=$'\t' read -r result name; do
      [[ -n $result && -n $name ]] || continue
      case $result in PASS|FAIL|PENDING) ;; *) result=PENDING ;; esac
      line=$(printf '    { "name": "%s", "result": "%s" }' "$(json_escape "$name")" "$result")
      tests+="${tests:+,$'\n'}$line"
    done < "$TESTS_FILE"
  fi
  local cg=v1
  [[ -f /sys/fs/cgroup/cgroup.controllers ]] && cg=v2

  local tmp="$STATE_FILE.tmp.$$"
  {
    printf '{\n  "schema_version": 1,\n  "generated_at": "%s",\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf '  "host": { "hostname": "%s", "kernel": "%s", "cgroup": "%s" },\n' "$(json_escape "$(hostname)")" "$(json_escape "$(uname -r)")" "$cg"
    printf '  "jails": [\n%s\n  ],\n' "$jails"
    printf '  "tests": [\n%s\n  ]\n}\n' "$tests"
  } > "$tmp" && chmod 644 "$tmp" && mv -f "$tmp" "$STATE_FILE"
}

mj_state_loop() {
  trap 'rm -f "$STATE_FILE".tmp.*; exit 0' INT TERM
  while :; do
    mj_write_state
    sleep 1
  done
}

# Run the loop when executed directly; do nothing extra when sourced.
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  if [[ ${1:-} == --once ]]; then mj_write_state; else mj_state_loop; fi
fi
