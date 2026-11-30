#!/usr/bin/env python3
"""serve.py: serves the MicroJail UI on http://127.0.0.1 (any OS).

  python serve.py            serve on port 8000 (or the next free port)
  python serve.py --open     also open the page in your browser
  python serve.py 8080       use a specific port

Same rules as serve.sh:
  1. Bind to 127.0.0.1 only, never 0.0.0.0, so other machines can't see the data.
  2. Refuse to run as root/administrator on Linux and macOS.
If state.json is missing (no engine, e.g. on Windows), --open starts the page in demo mode.
"""
import functools
import http.server
import os
import sys
import threading
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith('--')]
OPEN = '--open' in sys.argv
WANTED = int(args[0]) if args else 8000

if hasattr(os, 'geteuid') and os.geteuid() == 0:
    sys.exit('serve.py: do not run the UI as root. Run it as your normal user.')


class Handler(http.server.SimpleHTTPRequestHandler):
    # Correct types for module scripts on systems with an incomplete MIME table (Windows).
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
                      '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')  # always fresh state.json and code
        super().end_headers()

    def log_message(self, fmt, *args):  # keep the terminal quiet: only show real errors
        if len(args) > 1 and str(args[1]).startswith(('4', '5')) and 'state.json' not in str(args[0]):
            super().log_message(fmt, *args)


# Use the wanted port, or the next free one (another server may already be on 8000).
server = None
for port in range(WANTED, WANTED + 20):
    try:
        server = http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(Handler, directory=HERE))
        break
    except OSError:
        continue
if server is None:
    sys.exit(f'serve.py: ports {WANTED}-{WANTED + 19} are all busy. Close other servers and try again.')

has_engine = os.path.exists(os.path.join(HERE, 'state.json'))
url = f'http://127.0.0.1:{port}/' + ('' if has_engine else '?demo=1')
print(f'MicroJail UI is running at {url}')
if not has_engine:
    print('No state.json here (no engine running), so the page opens in demo mode.')
print('Keep this window open while you use the page. Close it (or press Ctrl+C) to stop.')
if OPEN:
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    print('\nstopped.')
