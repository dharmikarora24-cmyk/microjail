// format.js: turns raw numbers into the words and units shown on screen.

export const MB = 1048576; // the brief: 268435456 bytes = 256 MB (binary megabytes)

export const mb = (bytes, digits = 1) => (bytes / MB).toFixed(digits);
export const mbRound = (bytes) => {
  const v = bytes / MB;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};
export const pct = (v, digits = 0) => v.toFixed(digits);
export const int = (v) => Math.round(v).toLocaleString('en-US');
export const seconds = (usec) => {
  const s = usec / 1e6;
  return s < 10 ? s.toFixed(2) : s < 100 ? s.toFixed(1) : int(s);
};

export function uptime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  if (d) return `${d}d ${p(h)}h ${p(m)}m`;
  if (h) return `${h}h ${p(m)}m ${p(s)}s`;
  if (m) return `${m}m ${p(s)}s`;
  return `${s}s`;
}

export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function clockTime(ms) {
  if (!Number.isFinite(ms)) return 'unknown';
  return new Date(ms).toLocaleTimeString('en-GB', { hour12: false });
}

/** Colour band for a usage ratio: the brief's 70% and 90% thresholds. */
export function band(ratio) {
  if (ratio >= 0.9) return 'kill';
  if (ratio >= 0.7) return 'warn';
  return 'ok';
}

export const STATUS_LABEL = { running: 'Running', exited: 'Exited', killed: 'Killed', unknown: 'Unknown' };

/**
 * The program a jail runs, in a word people recognise:
 *   "/usr/bin/stress-ng --vm 1"      -> "stress-ng"
 *   "/bin/sh /tests/fork_flood.sh"  -> "fork_flood.sh"
 *   "/usr/bin/python3 -c '...'"     -> "python3"
 */
const INTERPRETERS = new Set(['sh', 'bash', 'dash', 'zsh', 'python', 'python3', 'perl', 'node', 'ruby']);
export function programName(command) {
  const tokens = String(command || '').trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < tokens.length && (tokens[i] === 'sudo' || tokens[i] === 'env' || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]))) i++;
  const base = (t) => (t || '').replace(/^['"]|['"]$/g, '').split('/').filter(Boolean).pop() || t || '';
  const first = base(tokens[i]);
  const next = tokens[i + 1];
  if (INTERPRETERS.has(first) && next && !next.startsWith('-')) return base(next).slice(0, 24);
  return (first || 'program').slice(0, 24);
}

/** What is happening to a jail right now, in a few plain words (shown under its 3D box). */
export function statePhrase(j) {
  if (j.status === 'killed') return j.events.oom_kill > 0 ? 'killed: used too much memory' : 'killed';
  if (j.status === 'exited') return 'finished';
  if (j.status !== 'running') return 'state unknown';
  if (j.memRatio >= 0.9) return `memory ${Math.round(j.memRatio * 100)}%: near the limit`;
  if (j.pidRatio >= 1) return `process limit full (${j.usage.pids})`;
  if (j.memRatio >= 0.7) return `memory ${Math.round(j.memRatio * 100)}% of limit`;
  if (j.cpuRatio >= 0.95) return 'CPU held at its limit';
  return 'running, within limits';
}
