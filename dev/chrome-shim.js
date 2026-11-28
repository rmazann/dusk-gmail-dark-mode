// Minimal chrome.* stand-in so content.js / popup.js can run on a plain test page.
(() => {
  const KEY = 'shim:settings';
  const listeners = [];
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const store = load();

  function get(defaults, cb) {
    const out = { ...(defaults || {}) };
    for (const k of Object.keys(store)) out[k] = store[k];
    if (cb) { setTimeout(() => cb(out), 0); return undefined; }
    return Promise.resolve(out);
  }
  function set(patch, cb) {
    const changes = {};
    for (const [k, v] of Object.entries(patch)) {
      changes[k] = { oldValue: store[k], newValue: v };
      store[k] = v;
    }
    localStorage.setItem(KEY, JSON.stringify(store));
    setTimeout(() => listeners.forEach((fn) => fn(changes, 'sync')), 0);
    if (cb) setTimeout(cb, 0);
    return Promise.resolve();
  }

  window.chrome = {
    storage: { sync: { get, set }, onChanged: { addListener: (fn) => listeners.push(fn) } },
    runtime: { lastError: undefined, onMessage: { addListener: () => {} } },
    commands: { getAll: async () => [{ name: 'toggle-dark-mode', shortcut: '⌥⇧D' }] },
    tabs: { query: async () => [], sendMessage: async () => null, create: () => {} }
  };
  // Simulates the keyboard shortcut (background.js does the same).
  window.__toggle = () => get({ enabled: true }).then((s) => set({ enabled: !s.enabled }));
  window.__set = (patch) => set(patch);
})();
