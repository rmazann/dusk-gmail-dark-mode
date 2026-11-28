// chrome.* stand-in for store screenshots: settings come from the URL
// (?enabled=0&theme=ocean&contrast=high) and are never persisted, so several
// frames on one page can show different states side by side.
(() => {
  const q = new URLSearchParams(window.__SHIM_Q || location.search);
  const store = {};
  if (q.has('enabled')) store.enabled = q.get('enabled') !== '0';
  if (q.has('theme')) store.theme = q.get('theme');
  if (q.has('contrast')) store.contrast = q.get('contrast');

  function get(defaults, cb) {
    const out = { ...(defaults || {}), ...store };
    if (cb) { setTimeout(() => cb(out), 0); return undefined; }
    return Promise.resolve(out);
  }
  window.chrome = {
    storage: { sync: { get, set: () => Promise.resolve() }, onChanged: { addListener: () => {} } },
    runtime: { lastError: undefined, onMessage: { addListener: () => {} } },
    commands: { getAll: async () => [{ name: 'toggle-dark-mode', shortcut: '⌥⇧D' }] },
    tabs: { query: async () => [], sendMessage: async () => null, create: () => {} }
  };
})();
