#!/bin/bash
# demo.sh: one command for the demo.
# It starts the live dashboard, opens it in Firefox, counts down, then runs a jail,
# so the audience watches the jail appear on the dashboard.
#
#   ./demo.sh leak      memory leak that the kernel kills
#   ./demo.sh web       a web server inside the jail (fetched from the host)
#   ./demo.sh cpu       a CPU hog held at 20%
#   ./demo.sh tests     the full 13-test suite
#   ./demo.sh run [microjail run options] -- command ...
#
# Settings (optional):  DELAY=8  seconds to wait before the jail starts
cd "$(dirname "${BASH_SOURCE[0]}")" || exit 1
URL="http://127.0.0.1:8000/"
STATE="$PWD/ui/state.json"
DELAY="${DELAY:-8}"
PIDFILE=/tmp/mj_demo_writer.pid

[ "$(id -u)" -ne 0 ] || { echo "demo.sh: run it as your normal user (it asks for sudo itself)"; exit 1; }
[ -x ./microjail ] && [ -d ui ] || { echo "demo.sh: run it from inside the microjail folder"; exit 1; }
what=${1:-}
case "$what" in leak|web|cpu|tests|run) ;; *) echo "usage: ./demo.sh leak | web | cpu | tests | run [options] -- command"; exit 1;; esac

sudo -v || exit 1
( while true; do sudo -n true 2>/dev/null; sleep 40; done ) &
KEEPALIVE=$!
STARTED_WRITER=0; SERVER_PID=""

cleanup() {
  echo; echo "[demo] stopping the dashboard..."
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null
  if [ "$STARTED_WRITER" = 1 ] && [ -f "$PIDFILE" ]; then sudo kill "$(cat "$PIDFILE")" 2>/dev/null; sudo rm -f "$PIDFILE"; fi
  kill "$KEEPALIVE" 2>/dev/null
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# 1. the engine writer (writes ui/state.json every second)
if pgrep -f 'microjail stats --watch --out' >/dev/null; then
  echo "[demo] engine writer already running"
else
  sudo sh -c 'echo $$ > /tmp/mj_demo_writer.pid; exec ./microjail stats --watch --out "$1"' _ "$STATE" >/dev/null 2>&1 &
  STARTED_WRITER=1
  echo "[demo] engine writer started"
fi

# 2. the dashboard server (normal user)
OPEN_BROWSER=0
if curl -s -o /dev/null "$URL"; then
  echo "[demo] dashboard server already running"
else
  ( cd ui && exec ./serve.sh >/dev/null 2>&1 ) &
  SERVER_PID=$!
  for i in $(seq 1 20); do curl -s -o /dev/null "$URL" && break; sleep 0.5; done
  echo "[demo] dashboard server started"
  OPEN_BROWSER=1
fi
for i in $(seq 1 20); do [ -s "$STATE" ] && break; sleep 0.5; done

# 3. open the dashboard (only when we just started the server)
if [ "$OPEN_BROWSER" = 1 ] || [ -n "${OPEN:-}" ]; then
  for b in firefox-esr firefox xdg-open; do
    if command -v "$b" >/dev/null; then setsid "$b" "$URL" >/dev/null 2>&1 & break; fi
  done
fi

# 4. countdown: the audience sees "No jails running" first
echo "[demo] dashboard: $URL  (it says 'No jails running' right now)"
for ((i=DELAY; i>0; i--)); do printf '\r[demo] starting the jail in %2ds ' "$i"; sleep 1; done
printf '\r[demo] starting the jail now.          \n'
echo "[demo] please do not press Ctrl+C until the jail has finished."

# 5. the jail
RC=0
case "$what" in
  leak)  sudo ./microjail run --mem 64M --hostname leaky-svc -- /bin/sh /tmp/leaky_app.sh; RC=$?;;
  cpu)   sudo ./microjail run --cpu 20 --hostname cpuhog -- /bin/sh -c 'e=$(( $(date +%s)+30 )); while [ $(date +%s) -lt $e ]; do :; done'; RC=$?;;
  web)   sudo ./microjail run --mem 64M --pids 20 --hostname webapp -- /bin/sh /tmp/webapp.sh &
         JP=$!; sleep 4
         echo "[demo] asking the jail's own web server for its page:"
         curl -s --max-time 5 http://10.200.1.2:8080/; echo
         wait "$JP"; RC=$?;;
  tests) sudo ./tests/run_tests.sh; RC=$?;;
  run)   shift; sudo ./microjail run "$@"; RC=$?;;
esac

echo; echo "[demo] jail finished (exit code $RC). The dashboard keeps it on screen for 2 minutes."
read -r -p "[demo] press Enter to stop the dashboard (Ctrl+C is safe now): " _
