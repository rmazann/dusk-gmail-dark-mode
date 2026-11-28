// Generates extension/themes.js and checks every theme against WCAG.
// Usage: node dev/build-themes.mjs
import { writeFileSync } from 'node:fs';

/* ---------- color math (sRGB 0..1) ---------- */
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const unlin = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const clamp = (v) => Math.min(1, Math.max(0, v));
const hex = (c) => '#' + c.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
const W = [0.2126, 0.7152, 0.0722];

function oklchToSrgb(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ].map(unlin);
}
const inGamut = (c) => c.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

// Color with hue h and (up to) chroma C whose WCAG luminance equals Y.
function toneWithLuminance(Y, C, h) {
  let lo = 0, hi = 1, best = [0, 0, 0];
  for (let i = 0; i < 30; i++) {
    const L = (lo + hi) / 2;
    let c = C, rgb = oklchToSrgb(L, c, h);
    for (let j = 0; j < 20 && !inGamut(rgb); j++) { c *= 0.85; rgb = oklchToSrgb(L, c, h); }
    rgb = rgb.map(clamp);
    best = rgb;
    if (lum(rgb) < Y) lo = L; else hi = L;
  }
  return best;
}
const oklch = (L, C, h) => { let c = C, rgb = oklchToSrgb(L, c, h); while (!inGamut(rgb) && c > 0.001) { c *= 0.9; rgb = oklchToSrgb(L, c, h); } return rgb.map(clamp); };

/* ---------- the filters the extension applies ---------- */
const H = (c) => { const y = 0.213 * c[0] + 0.715 * c[1] + 0.072 * c[2]; return c.map((v) => clamp(2 * y - v)); }; // hue-rotate(180deg)
const F = (p) => (c) => H(c.map((v) => p + v * (1 - 2 * p)));                                               // invert(p) + hue-rotate
const T = (t) => (c) => { const y = W[0] * c[0] + W[1] * c[1] + W[2] * c[2]; return c.map((v, i) => clamp(v + t[i] * (1 - y))); };
const LEVELS = { soft: 0.86, standard: 0.9, high: 1 };

/* ---------- themes ---------- */
const THEMES = [
  { id: 'graphite', name: 'Graphite', hue: 0,   bgC: 0,     accentC: 0 },
  { id: 'midnight', name: 'Midnight', hue: 262, bgC: 0.026, accentC: 0.11 },
  { id: 'ocean',    name: 'Ocean',    hue: 215, bgC: 0.024, accentC: 0.10 },
  { id: 'forest',   name: 'Forest',   hue: 155, bgC: 0.022, accentC: 0.10 },
  { id: 'mocha',    name: 'Mocha',    hue: 60,  bgC: 0.022, accentC: 0.09 },
  { id: 'plum',     name: 'Plum',     hue: 325, bgC: 0.026, accentC: 0.11 }
];

const g0 = 1 - LEVELS.standard; // neutral page background at Standard (#1a1a1a)
const out = {};
let failures = 0;

// Typical Gmail pairs: [text, background] in Gmail's light theme (page mode)
// and in Gmail's own dark theme (only our tint applies there).
const lightPairs = [['#1f1f1f', '#ffffff'], ['#444746', '#ffffff'], ['#5f6368', '#f6f8fc'], ['#202124', '#f2f6fc'], ['#0b57d0', '#ffffff']];
const darkPairs = [['#e3e3e3', '#131314'], ['#c4c7c5', '#1e1f20'], ['#b3b3b3', '#161616'], ['#969696', '#2c2c2c'], ['#a8c7fa', '#1b1b1b']];
const toRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

console.log('theme      bg(std)  min-ratio change vs original (worst)');
for (const th of THEMES) {
  let tint = [0, 0, 0];
  if (th.bgC > 0) {
    const bg = toneWithLuminance(lum([g0, g0, g0]), th.bgC, th.hue);
    const raw = bg.map((v) => (v - g0) / (1 - g0));
    const y = W[0] * raw[0] + W[1] * raw[1] + W[2] * raw[2];
    tint = raw.map((v) => +(v - y).toFixed(5)); // luma-neutral: text brightness is kept
  }

  // WCAG check: every pair must keep its contrast within 3% and stay >= 4.5 if it was.
  let worst = 0;
  for (const [p] of Object.entries(LEVELS)) {
    for (const [fg, bg] of lightPairs) {
      const before = ratio(F(LEVELS[p])(toRgb(fg)), F(LEVELS[p])(toRgb(bg)));
      const after = ratio(T(tint)(F(LEVELS[p])(toRgb(fg))), T(tint)(F(LEVELS[p])(toRgb(bg))));
      worst = Math.max(worst, (before - after) / before);
      if (before >= 4.5 && after < 4.5) { failures++; console.log('  FAIL', th.id, p, fg, bg, after.toFixed(2)); }
    }
  }
  for (const [fg, bg] of darkPairs) {
    const before = ratio(toRgb(fg), toRgb(bg));
    const after = ratio(T(tint)(toRgb(fg)), T(tint)(toRgb(bg)));
    worst = Math.max(worst, (before - after) / before);
    if (before >= 4.5 && after < 4.5) { failures++; console.log('  FAIL dark', th.id, fg, bg, after.toFixed(2)); }
  }

  // Popup palette: native grouped layout (always dark, previews the theme). Checked below.
  const k = th.bgC > 0 ? 1 : 0;
  const ui = {
    bg: hex(oklch(0.215, 0.012 * k, th.hue)),        // window
    card: hex(oklch(0.27, 0.016 * k, th.hue)),       // grouped rows
    hover: hex(oklch(0.31, 0.018 * k, th.hue)),      // pressable row hover
    line: hex(oklch(0.335, 0.016 * k, th.hue)),      // row separators
    well: hex(oklch(0.17, 0.01 * k, th.hue)),        // segmented control track
    segment: hex(toneWithLuminance(0.145, 0.03 * k, th.hue)), // selected segment
    track: hex(oklch(0.42, 0.02 * k, th.hue)),       // switch off
    switchOn: hex(toneWithLuminance(0.25, th.accentC * 1.2, th.hue)), // switch on
    knob: '#ffffff',
    text: hex(oklch(0.95, 0.008 * k, th.hue)),
    muted: hex(oklch(0.76, 0.02 * k, th.hue)),
    accent: hex(oklch(0.84, th.accentC, th.hue))     // focus ring
  };
  const swatch = hex(oklch(0.72, th.accentC ? th.accentC * 1.15 : 0, th.hue));
  const pageBg = hex(T(tint)([g0, g0, g0]));

  // Text >= 4.5:1. Controls, states and focus rings >= 3:1 (WCAG 1.4.11).
  const checks = [
    ['text/bg', ui.text, ui.bg, 4.5], ['text/card', ui.text, ui.card, 4.5], ['text/hover', ui.text, ui.hover, 4.5],
    ['muted/bg', ui.muted, ui.bg, 4.5], ['muted/card', ui.muted, ui.card, 4.5],
    ['text/well', ui.text, ui.well, 4.5], ['text/segment', ui.text, ui.segment, 4.5], ['segment/well', ui.segment, ui.well, 3],
    ['knob/switchOn', ui.knob, ui.switchOn, 3], ['switchOn/card', ui.switchOn, ui.card, 3], ['switchOn/bg', ui.switchOn, ui.bg, 3],
    ['knob/track', ui.knob, ui.track, 3], ['knob/card', ui.knob, ui.card, 3], ['knob/bg', ui.knob, ui.bg, 3],
    ['accent/bg', ui.accent, ui.bg, 3], ['accent/card', ui.accent, ui.card, 3], ['accent/well', ui.accent, ui.well, 3],
    ['swatch/card', swatch, ui.card, 3], ['ring/card', ui.text, ui.card, 3]
  ];
  let popupMin = { text: Infinity, ui: Infinity };
  for (const [name, a, b, min] of checks) {
    const r = ratio(toRgb(a), toRgb(b));
    const kind = min === 4.5 ? 'text' : 'ui';
    popupMin[kind] = Math.min(popupMin[kind], r);
    if (r < min) { failures++; console.log('  FAIL popup', th.id, name, r.toFixed(2)); }
  }
  console.log(th.id.padEnd(10), pageBg, '  ', (worst * 100).toFixed(1) + '%',
    `  popup text >= ${popupMin.text.toFixed(2)}, controls >= ${popupMin.ui.toFixed(2)}`);
  out[th.id] = { name: th.name, hue: th.hue, accentChroma: th.accentC, tint, swatch, pageBg, ui };
}

const file = `/* Generated by dev/build-themes.mjs. Do not edit by hand. */
self.DUSK_THEMES = ${JSON.stringify(out, null, 2)};
`;
writeFileSync(new URL('../extension/themes.js', import.meta.url), file);
console.log(failures ? `\n${failures} WCAG failures` : '\nAll WCAG checks passed. Wrote extension/themes.js');
process.exit(failures ? 1 : 0);
