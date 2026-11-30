// validate.js: turns whatever is in state.json into a safe, complete object.
// It never throws. Missing or wrong values get defaults, so one bad field can
// never crash or blank the page (brief M7). Every string is capped in length.

export const DEFAULT_LIMITS = { memory_bytes: 268435456, cpu_percent: 50, pids: 64 };
const STATUSES = new Set(['running', 'exited', 'killed']);
const RESULTS = new Set(['PASS', 'FAIL', 'PENDING']);

const num = (v, d = 0) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : d;
};
const nonneg = (v, d = 0) => Math.max(0, num(v, d));
const str = (v, d = '') => (v == null ? d : String(v)).slice(0, 400);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function normalizeJail(raw, index, seen) {
  const j = obj(raw);
  let id = str(j.id).trim() || `jail-${index + 1}`;
  while (seen.has(id)) id += '*';
  seen.add(id);

  const l = obj(j.limits), u = obj(j.usage), e = obj(j.events);
  const limits = {
    memory_bytes: nonneg(l.memory_bytes),
    cpu_percent: nonneg(l.cpu_percent),
    pids: Math.round(nonneg(l.pids)),
  };
  // A zero/missing limit means "unknown": show ratios against the default, but label it.
  const effective = {
    memory_bytes: limits.memory_bytes || DEFAULT_LIMITS.memory_bytes,
    cpu_percent: limits.cpu_percent || DEFAULT_LIMITS.cpu_percent,
    pids: limits.pids || DEFAULT_LIMITS.pids,
  };
  const usage = {
    memory_bytes: nonneg(u.memory_bytes),
    memory_peak_bytes: nonneg(u.memory_peak_bytes),
    cpu_percent: nonneg(u.cpu_percent),
    pids: Math.round(nonneg(u.pids)),
  };
  usage.memory_peak_bytes = Math.max(usage.memory_peak_bytes, usage.memory_bytes);
  const status = STATUSES.has(str(j.status).toLowerCase()) ? str(j.status).toLowerCase() : 'unknown';
  const started = Date.parse(str(j.started_at));

  return {
    id,
    command: str(j.command, '(no command)') || '(no command)',
    hostname: str(j.hostname),
    status,
    started_at: Number.isFinite(started) ? started : null,
    uptime_sec: nonneg(j.uptime_sec),
    host_pid: j.host_pid == null || j.host_pid === '' ? null : Math.round(nonneg(j.host_pid)),
    ip: str(j.ip).trim(),
    limits,
    limitKnown: { memory: limits.memory_bytes > 0, cpu: limits.cpu_percent > 0, pids: limits.pids > 0 },
    effective,
    usage,
    events: {
      oom_kill: Math.round(nonneg(e.oom_kill)),
      cpu_nr_throttled: Math.round(nonneg(e.cpu_nr_throttled)),
      cpu_throttled_usec: nonneg(e.cpu_throttled_usec),
      pids_max_hits: Math.round(nonneg(e.pids_max_hits)),
    },
    // Ratios used by every visual. Allowed to go a little past 1 so "over the limit" is visible.
    memRatio: Math.min(usage.memory_bytes / effective.memory_bytes, 1.2),
    peakRatio: Math.min(usage.memory_peak_bytes / effective.memory_bytes, 1.2),
    cpuRatio: Math.min(usage.cpu_percent / effective.cpu_percent, 1.2),
    pidRatio: Math.min(usage.pids / effective.pids, 1.2),
  };
}

/** @returns {{ok: true, state, warnings: string[]} | {ok: false, error: string}} */
export function normalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'state.json is not a JSON object' };
  const warnings = [];

  const version = num(raw.schema_version, NaN);
  if (version !== 1) warnings.push(`The engine reports schema version ${Number.isNaN(version) ? 'missing' : version}. This UI was built for version 1, so some values may be missing.`);

  const generated = Date.parse(str(raw.generated_at));
  if (!Number.isFinite(generated)) warnings.push('The engine did not say when it wrote this data (generated_at is missing).');

  const h = obj(raw.host);
  const host = { hostname: str(h.hostname, 'unknown'), kernel: str(h.kernel, 'unknown'), cgroup: str(h.cgroup, 'unknown') };

  const seen = new Set();
  const jails = (Array.isArray(raw.jails) ? raw.jails : []).slice(0, 64).map((j, i) => normalizeJail(j, i, seen));

  const tests = (Array.isArray(raw.tests) ? raw.tests : []).slice(0, 200).map((t, i) => {
    const o = obj(t);
    const r = str(o.result).toUpperCase();
    return { name: str(o.name).trim() || `Test ${i + 1}`, result: RESULTS.has(r) ? r : 'UNKNOWN' };
  });

  return { ok: true, warnings, state: { version, generatedAt: Number.isFinite(generated) ? generated : null, host, jails, tests } };
}
