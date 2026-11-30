#!/bin/bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MJ="$HERE/microjail"
RUNDIR="${MJ_RUNDIR:-/run/microjail}"
CGROOT="${MJ_CGROOT:-/sys/fs/cgroup}"

[ "$EUID" -eq 0 ] || { echo "run as root: sudo ./tests/run_tests.sh"; exit 1; }
[ -x "$MJ" ] || { echo "microjail not found at $MJ"; exit 1; }
"$MJ" clean >/dev/null 2>&1

if [ -t 1 ]; then G=$'\e[32m'; R=$'\e[31m'; N=$'\e[0m'; else G=""; R=""; N=""; fi
PASS=0; FAIL=0; SKIP=0; JSON=""
FWD0=$(cat /proc/sys/net/ipv4/ip_forward)

record() {
  local name=$1 res=$2 esc
  if [ "$res" = PASS ]; then
    PASS=$((PASS+1)); printf '  [%sPASS%s] %s\n' "$G" "$N" "$name"
  elif [ "$res" = PENDING ]; then
    SKIP=$((SKIP+1)); printf '  [SKIP] %s\n' "$name"
  else
    FAIL=$((FAIL+1)); printf '  [%sFAIL%s] %s\n' "$R" "$N" "$name"
  fi
  esc=${name//\"/\\\"}
  JSON="${JSON:+$JSON, }{ \"name\": \"$esc\", \"result\": \"$res\" }"
}
check() { local name=$1; shift; if "$@"; then record "$name" PASS; else record "$name" FAIL; fi; }

t_badinput()  { "$MJ" run --cpu 500 2>&1 | grep -q "must be from 1 to 100"; }
t_pid()       { [ "$("$MJ" run -- /bin/sh -c 'echo $$' 2>/dev/null)" = "1" ]; }
t_ps()        { local n; n=$("$MJ" run -- /bin/sh -c 'ps | wc -l' 2>/dev/null); [ "${n:-99}" -lt 10 ]; }
t_hostname()  { [ "$("$MJ" run --hostname test-box -- /bin/sh -c hostname 2>/dev/null)" = "test-box" ] && [ "$(hostname)" != "test-box" ]; }
t_fs()        { [ "$("$MJ" run -- /bin/sh -c '[ ! -e /home ] && [ ! -e /etc/shadow ] && echo ok' 2>/dev/null)" = "ok" ]; }
t_memkill()   { "$MJ" run --mem 64M -- /bin/sh -c 'awk "BEGIN{s=\"x\"; while(1) s=s s}"; echo "rc=$?"' 2>/dev/null | grep -q 'rc=137'; }
t_oomcount() {
  "$MJ" run --mem 64M -- /bin/sh -c 'awk "BEGIN{s=\"x\"; while(1) s=s s}"; sleep 6' >/dev/null 2>&1 &
  local pid=$! j
  sleep 3
  j=$("$MJ" stats --json 2>/dev/null)
  wait "$pid" 2>/dev/null
  echo "$j" | grep -Eq '"oom_kill": [1-9]'
}
t_cpu() {
  "$MJ" run --cpu 20 -- /bin/sh -c 'e=$(( $(date +%s)+12 )); while [ $(date +%s) -lt $e ]; do :; done' >/dev/null 2>&1 &
  local pid=$! j
  sleep 5
  j=$("$MJ" stats --json 2>/dev/null)
  wait "$pid" 2>/dev/null
  echo "$j" | grep -Eq '"cpu_nr_throttled": [1-9]'
}
t_pids()      { "$MJ" run --pids 10 -- /bin/sh -c 'i=0; while [ $i -lt 30 ]; do sleep 3 & i=$((i+1)); done' 2>&1 | grep -q "can't fork"; }
t_ip()        { "$MJ" run -- /bin/sh -c 'ip addr' 2>/dev/null | grep -q '10.200.1.2'; }
t_nethost()   { "$MJ" run -- /bin/sh -c 'ping -c 2 -W 3 10.200.1.1' 2>/dev/null | grep -q '0% packet loss'; }
t_netnet()    { "$MJ" run -- /bin/sh -c 'ping -c 2 -W 3 8.8.8.8' 2>/dev/null | grep -q '0% packet loss'; }
t_cleanup() {
  [ -z "$(ip netns list 2>/dev/null | grep '^mj-')" ] &&
  [ -z "$(ip -o link show 2>/dev/null | grep -E ' vh[0-9]')" ] &&
  [ -z "$(ls "$CGROOT" 2>/dev/null | grep '^microjail-')" ] &&
  [ -z "$(iptables -t nat -S 2>/dev/null | grep '10.200.1')" ] &&
  [ "$(cat /proc/sys/net/ipv4/ip_forward)" = "$FWD0" ]
}

echo
echo "MicroJail test run  ($(date '+%Y-%m-%d %H:%M:%S'))"
echo "This takes about 1 minute. Please wait."
echo
echo "Input handling"
check "Bad input is rejected with a clear message (--cpu 500)"     t_badinput
echo "Isolation (namespaces + chroot)"
check "PID isolation: the jail's first process is PID 1"          t_pid
check "Process isolation: ps shows only jail processes"           t_ps
check "Hostname isolation: jail name differs from host name"      t_hostname
check "Filesystem jail: /home and /etc/shadow are not visible"    t_fs
echo "Resource limits (cgroups v2)"
check "Memory limit: program using over 64 MB is killed (137)"    t_memkill
check "Memory limit: kernel counter oom_kill is 1 or more"        t_oomcount
if [ -n "$SKIP_CPU" ]; then record "CPU limit: kernel throttled a CPU hog at 20%" PENDING; else check "CPU limit: kernel throttled a CPU hog at 20%" t_cpu; fi
check "Process limit: fork is refused at --pids 10"               t_pids
echo "Network"
check "Jail has its own IP (10.200.1.2)"                          t_ip
check "Jail reaches the host over the veth cable (10.200.1.1)"    t_nethost
check "Jail reaches the internet through NAT (8.8.8.8)"           t_netnet
echo "Cleanup"
check "Nothing left behind: netns, veth, cgroup, iptables, forwarding" t_cleanup

TOTAL=$((PASS+FAIL+SKIP))
echo
echo "Result: $PASS of $TOTAL passed${SKIP:+ ($SKIP skipped)}"
mkdir -p "$RUNDIR"
printf '[ %s ]\n' "$JSON" > "$RUNDIR/tests.json"
chmod 755 "$RUNDIR"; chmod 644 "$RUNDIR/tests.json"
[ "$FAIL" -eq 0 ]
