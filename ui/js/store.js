// store.js: reads state.json every 2 seconds and tells the UI what changed.
//
// Flow: fetch -> parse -> normalize -> diff against the previous snapshot ->
// emit events. The UI never re-renders wholesale; it reacts to these events
// and only touches the text that changed (brief M3: no flicker).

import { normalize } from './validate.js';
import { band } from './format.js';

const POLL_MS = 2000;
const TIMEOUT_MS = 1500;
const STALE_MS = 5000;   // brief: older than 5 s = stale
const HISTORY = 30;      // 30 polls x 2 s = the last 60 seconds (brief S1)
const FAILS_BEFORE_OFFLINE = 2; // one failed read (e.g. a half-written file) is ignored

export function createStore({ url = 'state.json' } = {}) {
  const listeners = new Map();
  const history = new Map(); // id -> { t: [], mem: [], cpu: [], peak: [] }
  let prev = null;           // previous normalized state
  let timer = null;
  let demo = null;           // demo generator when demo mode is on
  let failures = 0;
  let lastGenerated = null;

  const s = {
    state: null,       // last good normalized state
    warnings: [],
    connection: 'connecting', // connecting | live | stale | offline | demo
    receivedAt: 0,     // when the last good snapshot arrived (browser clock)
    lastError: '',
    source: 'engine',
  };

  function on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type).delete(fn);
  }
  function emit(type, payload) {
    for (const fn of listeners.get(type) || []) {
      try { fn(payload); } catch (err) { console.error(`[store] ${type} listener failed`, err); }
    }
  }

  function setConnection(c) {
    if (s.connection !== c) { s.connection = c; emit('connection', c); }
  }

  function evaluateStaleness() {
    if (s.source === 'demo') return setConnection('demo');
    if (!s.state || failures >= FAILS_BEFORE_OFFLINE) return;
    const g = s.state.generatedAt;
    setConnection(g != null && Date.now() - g > STALE_MS ? 'stale' : 'live');
  }

  async function read() {
    if (demo) return demo.next();
    const ctrl = new AbortController();
    const kill = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) throw new Error(res.status === 404 ? 'state.json was not found' : `HTTP ${res.status}`);
      const text = await res.text();
      try { return JSON.parse(text); } catch { throw new Error('state.json is not valid JSON (maybe half-written)'); }
    } finally {
      clearTimeout(kill);
    }
  }

  function pushHistory(state, now) {
    const alive = new Set();
    for (const j of state.jails) {
      alive.add(j.id);
      if (!history.has(j.id)) history.set(j.id, { t: [], mem: [], cpu: [], peak: [] });
      const h = history.get(j.id);
      h.t.push(now); h.mem.push(j.usage.memory_bytes); h.cpu.push(j.usage.cpu_percent); h.peak.push(j.usage.memory_peak_bytes);
      if (h.t.length > HISTORY) { h.t.shift(); h.mem.shift(); h.cpu.shift(); h.peak.shift(); }
    }
    for (const id of history.keys()) if (!alive.has(id)) history.delete(id);
  }

  function diff(a, b, initial) {
    const before = new Map((a ? a.jails : []).map((j) => [j.id, j]));
    const after = new Set();
    for (const j of b.jails) {
      after.add(j.id);
      const p = before.get(j.id);
      if (!p) { emit('jail:added', { jail: j, initial }); continue; }
      if (j.events.oom_kill > p.events.oom_kill) emit('oom', { jail: j, prev: p });
      if (j.events.cpu_nr_throttled > p.events.cpu_nr_throttled) emit('throttle', { jail: j, prev: p });
      if (j.events.pids_max_hits > p.events.pids_max_hits) emit('pidsmax', { jail: j, prev: p });
      const b1 = band(p.memRatio), b2 = band(j.memRatio);
      if (b1 !== b2) emit('threshold', { jail: j, from: b1, to: b2 });
      if (p.status !== j.status) emit('status', { jail: j, from: p.status, to: j.status });
    }
    for (const [id, j] of before) if (!after.has(id)) emit('jail:removed', { jail: j, id });
  }

  async function tick() {
    timer = null;
    try {
      const raw = await read();
      const result = normalize(raw);
      if (!result.ok) throw new Error(result.error);
      failures = 0;
      s.lastError = '';
      const state = result.state;
      const now = Date.now();
      const fresh = state.generatedAt == null || state.generatedAt !== lastGenerated;
      lastGenerated = state.generatedAt;
      s.warnings = result.warnings;
      s.state = state;
      s.receivedAt = now;
      if (fresh) pushHistory(state, now);
      const initial = prev == null;
      diff(prev, state, initial);
      prev = state;
      evaluateStaleness();
      emit('update', s);
    } catch (err) {
      failures += 1;
      s.lastError = err.name === 'AbortError' ? 'state.json took too long to load' : (err.message || String(err));
      if (failures >= FAILS_BEFORE_OFFLINE) setConnection('offline');
      emit('error', s);
    } finally {
      timer = setTimeout(tick, POLL_MS);
    }
  }

  // Re-check staleness every second so the "updated Ns ago" text stays honest between polls.
  setInterval(() => { evaluateStaleness(); emit('second', s); }, 1000);

  return {
    s,
    on,
    history: (id) => history.get(id),
    start() { if (!timer) tick(); },
    pollNow() { if (timer) { clearTimeout(timer); tick(); } },
    setDemo(generator) {
      demo = generator;
      s.source = generator ? 'demo' : 'engine';
      // Start clean so the new source animates in, and no fake "kill" fires from the switch.
      prev = null; lastGenerated = null; history.clear(); failures = 0;
      for (const fn of listeners.get('reset') || []) fn();
      setConnection(generator ? 'demo' : 'connecting');
      this.pollNow();
    },
  };
}
