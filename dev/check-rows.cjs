// Checks the read / unread inbox rows (content.css) for every theme and level:
// each text color must stay >= 4.5:1 on its row background after the page
// filter + theme tint, and unread rows must stand out from read rows.
// Usage: node dev/check-rows.cjs
global.self = global;
require('../extension/themes.js');

const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const clamp = (v) => Math.min(1, Math.max(0, v));
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const hex = (c) => '#' + c.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
const W = [0.2126, 0.7152, 0.0722];

const H = (c) => { const y = 0.213 * c[0] + 0.715 * c[1] + 0.072 * c[2]; return c.map((v) => clamp(2 * y - v)); };
const F = (p) => (c) => H(c.map((v) => p + v * (1 - 2 * p)));
const T = (t) => (c) => { const y = W[0] * c[0] + W[1] * c[1] + W[2] * c[2]; return c.map((v, i) => clamp(v + t[i] * (1 - y))); };
const LEVELS = { soft: 0.86, standard: 0.9, high: 1 };

// Source colors from content.css.
const ROWS = {
  unread: { bg: '#f0f0f0', text: '#000000', snippet: '#444444' },
  read: { bg: '#ffffff', text: '#444444', snippet: '#5e5e5e' }
};

let failures = 0;
console.log('theme     level     unread bg/text/snip     read bg/text/snip       min    text Y unread:read');
for (const [id, theme] of Object.entries(self.DUSK_THEMES)) {
  for (const [level, p] of Object.entries(LEVELS)) {
    const show = (h) => T(theme.tint)(F(p)(rgb(h)));
    let min = Infinity;
    const cols = {};
    for (const [kind, row] of Object.entries(ROWS)) {
      const bg = show(row.bg);
      cols[kind] = [bg, show(row.text), show(row.snippet)];
      for (const fg of ['text', 'snippet']) {
        const r = ratio(show(row[fg]), bg);
        min = Math.min(min, r);
        if (r < 4.5) { failures++; console.log('  FAIL', id, level, kind, fg, r.toFixed(2)); }
      }
    }
    // Unread primary text must be clearly brighter than read primary text.
    const step = (lum(cols.unread[1]) + 0.05) / (lum(cols.read[1]) + 0.05);
    if (step < 1.5) { failures++; console.log('  FAIL', id, level, 'unread/read text step', step.toFixed(2)); }
    console.log(id.padEnd(9), level.padEnd(9), cols.unread.map(hex).join(' '), cols.read.map(hex).join(' '),
      min.toFixed(2).padStart(6), '  ', step.toFixed(2));
  }
}
console.log(failures ? `\n${failures} failures` : '\nAll row checks passed.');
process.exit(failures ? 1 : 0);
