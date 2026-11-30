#!/usr/bin/env bash
# Start the MicroJail UI and open it in your browser (Linux / macOS).
cd "$(dirname "${BASH_SOURCE[0]}")"
exec python3 serve.py --open "$@"
