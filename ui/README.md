# MicroJail monitor (UI)

A read-only, offline, 3D monitoring page for MicroJail (CSET-213 mini-project).
It reads one file, `state.json`, every 2 seconds and shows what the engine is
doing: memory filling up, the kernel throttling CPU, the 64-process limit, and
the moment the kernel kills a jail.

## Quickest way to look at it

- **Windows:** unzip, open the `microjail-ui` folder, double-click **START-HERE.bat**.
- **Kali / Linux / macOS:** unzip, then run `./start.sh`.

Your browser opens the page by itself. Without the engine it shows demo data. Keep the
black window open while you use the page.

## Run it (3 commands)

```bash
cd microjail-ui
./tools/fake-engine.sh live        # terminal 1: test data (skip when the real engine runs)
./serve.sh                         # terminal 2: serves on http://127.0.0.1:8000 (normal user, not root)
```
Open **http://127.0.0.1:8000** in Firefox. Never open index.html by double-clicking: browsers block
the page's scripts on `file://` (the page then shows a message explaining this).

No Bash (Windows, macOS)? Use `python3 serve.py` instead of `./serve.sh`, and press `D` in the
page for demo data instead of running the fake engine.

## What is in the folder

| Path | What it is |
|---|---|
| `index.html` | The page. Has a strict Content-Security-Policy and a no-JavaScript fallback message |
| `serve.sh`, `serve.py` | Local server on 127.0.0.1 (Bash, or Python for any OS) |
| `css/tokens.css` | Every colour, font and size. Change the palette here only |
| `css/app.css` | Layout and components |
| `js/main.js` | Start-up, routing, settings, shortcuts |
| `js/store.js` | Reads state.json every 2 s, detects changes (kill, throttle, ...) |
| `js/validate.js` | Makes any state.json safe: defaults, caps, never throws |
| `js/ui/*` | The pages: dashboard, card, detail, tests, how it works |
| `js/three/*` | The 3D layer: one WebGL renderer, the cell, the host scene |
| `js/ui/hero2d.js` | Live SVG host drawing when 3D is off |
| `js/ui/intro.js`, `js/three/intro3d.js`, `js/introAudio.js` | The intro: scene, timing, synthesized sound |
| `js/cellview.js` | Picks 3D or the 2D fallback for each cell |
| `vendor/three/` | three.js r187 (MIT), stored locally: no internet needed |
| `fonts/` | IBM Plex and Big Shoulders Stencil (both OFL), stored locally |
| `tools/fake-engine.sh` | Pretend engine for development and rehearsal |
| `tools/mj-state-writer.sh` | Reference for the real engine: cgroup files to state.json |
| `tools/check-state.py` | Checks the engine's state.json against everything the UI needs (`--watch` for timing rules) |
| `schema/state.schema.json` | Formal JSON Schema of state.json v1 |
| `fixtures/` | One file per state to test (empty, killed, stale, xss, ...) |

## The intro

Opening the site shows a short intro every time: click (or press any key)
and steel bars slam into a concrete slab with dust and sound, then the wall lights reveal
MICROJAIL behind the bars and the page flows into the dashboard. The click is needed
because browsers only allow sound after one. `Esc` skips it, `I` or the **Intro** button in
the header replays it, and `?intro=off` in the address turns it off. If the computer asks
for less motion (Windows: animation effects off), a calm version plays without shaking.

## Keyboard

`1` Jails, `2` Tests, `3` How it works, `T` theme, `S` sound, `P` presentation
mode, `F` full screen, `D` demo mode, `Q` 3D quality, `I` replay intro, `Esc` back, `?` help.

## Demo script

1. Open the dashboard: the pill says **Live**.
2. Start a memory hog: `sudo ./microjail run -- <memhog>`. A new cell builds itself.
3. Watch the liquid rise: amber at 70%, red and turbulent at 90%.
4. At 256 MB the kernel kills it: the scene freezes, the cell shatters, and
   **Killed by kernel: memory limit** appears.
5. Open the jail: the 60-second chart shows the climb and the drop.
6. Tests page, then How it works to explain the four walls.
7. If the engine fails on stage, press `D` (demo mode, clearly labelled).

## Why it is built this way (viva points)

- **Read-only.** The engine runs as root. A page that could start jails would
  let anyone reach root commands, so the UI has no controls that change a jail.
- **127.0.0.1 only, never root.** `serve.sh` binds to 127.0.0.1 (plain
  `python3 -m http.server` would bind to 0.0.0.0) and refuses to run as root.
- **Untrusted data.** All values go in with `textContent`, never `innerHTML`, and
  the CSP blocks inline scripts. The `xss` fixture proves it.
- **One file is the contract.** The engine and the UI share no code.
  `state.json` is written atomically (temp file, then `mv`).
- **Works offline and on a weak VM.** All libraries are local. The 3D quality is
  chosen from the graphics driver and lowered automatically if it is slow. With
  no WebGL, it falls back to 2D. It never shows a blank page.
