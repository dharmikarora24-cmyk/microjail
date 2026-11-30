// prefs.js: remembers the viewer's UI settings in this browser only.
// Storage can be unavailable (private mode, locked down browsers), so every
// access is wrapped and falls back to defaults.

const KEY = 'microjail-ui-prefs';
const DEFAULTS = { theme: 'dark', sound: false, quality: 'auto', present: false };

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return { ...DEFAULTS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

const prefs = load();

// A ?quality=low|medium|high|2d URL override wins for this visit (handy on a weak VM).
try {
  const q = new URLSearchParams(location.search).get('quality');
  if (['auto', 'high', 'medium', 'low', '2d'].includes(q)) prefs.quality = q;
} catch { /* ignore */ }

export function get(key) { return prefs[key]; }
export function set(key, value) {
  prefs[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* not persisted, still works */ }
}
