#!/usr/bin/env bash
# serve.sh: serves the MicroJail UI on http://127.0.0.1:8000
#
# Two security rules from the brief, enforced here:
#   1. Bind to 127.0.0.1 only (never 0.0.0.0), so other machines on the
#      network cannot see this host's data. Note: plain
#      "python3 -m http.server 8000" binds to 0.0.0.0, which is why we pass --bind.
#   2. Never run as root. Only the engine runs as root. If this server were
#      attacked, the attacker would not get root.

set -euo pipefail
PORT="${1:-8000}"
cd "$(dirname "${BASH_SOURCE[0]}")"

if [ "$(id -u)" -eq 0 ]; then
  echo "serve.sh: do not run the UI as root. Run it as your normal user." >&2
  exit 1
fi

if [ ! -f state.json ]; then
  echo "serve.sh: note: state.json is not here yet. The page will show 'Engine not running'"
  echo "          until the engine (or ./tools/fake-engine.sh live) writes it."
fi

# serve.py binds 127.0.0.1 too, and also tells the browser never to cache, so edits show up at once.
exec python3 serve.py "$PORT"
