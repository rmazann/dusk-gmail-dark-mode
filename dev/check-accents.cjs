// Checks the selected-row case (Gmail .aps + 50% white text) for every theme.
// Usage: node dev/check-accents.cjs
global.self = {};
require(require('path').join(__dirname, '../extension/themes.js'));
const THEMES = self.DUSK_THEMES;
const W = [0.2126, 0.7152, 0.0722];
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const unlin = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);
function oklabChroma(c) { const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return Math.hypot(1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s); }
function oklchToRgb(L, C, hDeg) { const h = (hDeg * Math.PI) / 180, A = C * Math.cos(h), B = C * Math.sin(h); const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(unlin); }
const inGamut = (c) => c.every((v) => v >= -0.0005 && v <= 1.0005);
function tone(rgb, theme, nativeDark, p) {
  const t = theme.tint;
  const show = (x) => { let y = x; if (!nativeDark) { const v = x.map((ch) => p + ch * (1 - 2 * p)); y = [-0.574 * v[0] + 1.43 * v[1] + 0.144 * v[2], 0.426 * v[0] + 0.43 * v[1] + 0.144 * v[2], 0.426 * v[0] + 1.43 * v[1] - 0.856 * v[2]]; } const k = 1 - (W[0] * y[0] + W[1] * y[1] + W[2] * y[2]); return { mid: y, out: [y[0] + t[0] * k, y[1] + t[1] * k, y[2] + t[2] * k] }; };
  const fits = (x) => { const d = show(x); return inGamut(x) && inGamut(d.mid) && inGamut(d.out); };
  const shownLum = (x) => luminance(show(x).out.map(clamp01));
  const target = luminance(show(rgb).mid.map(clamp01));
  const maxChroma = theme.accentChroma ? Math.min(oklabChroma(rgb), 0.14) : 0;
  const cand = (L) => { let C = Math.min(maxChroma, 0.03 + 0.12 * L); let x = oklchToRgb(L, C, theme.hue || 0); for (let j = 0; j < 20 && C > 0.0005 && !fits(x); j++) { C *= 0.8; x = oklchToRgb(L, C, theme.hue || 0); } if (!fits(x)) x = oklchToRgb(L, 0, 0); return x.map(clamp01); };
  const rising = shownLum(cand(1)) > shownLum(cand(0));
  let lo = 0, hi = 1, best;
  for (let i = 0; i < 26; i++) { const L = (lo + hi) / 2; best = cand(L); if ((shownLum(best) < target) === rising) lo = L; else hi = L; }
  return best.map((v) => Math.round(v * 255) / 255);
}
const T = (t) => (c) => { const k = 1 - (W[0] * c[0] + W[1] * c[1] + W[2] * c[2]); return c.map((v, i) => clamp01(v + t[i] * k)); };
const over = (top, a, bottom) => top.map((v, i) => v * a + bottom[i] * (1 - a));
const under = [44 / 255, 44 / 255, 44 / 255];
const aps = [18 / 255, 44 / 255, 84 / 255];
const gmailBg = over(aps, 0.9, under), gmailFg = over([1, 1, 1], 0.5, gmailBg);
console.log('Gmail original (blue):', ratio(gmailFg, gmailBg).toFixed(2));
for (const [id, th] of Object.entries(THEMES)) {
  const bg = over(tone(aps, th, true, 0.9), 0.9, under);
  const fg = over([1, 1, 1], 0.5, bg);
  console.log(id.padEnd(9), 'shown', ratio(T(th.tint)(fg), T(th.tint)(bg)).toFixed(2));
}
// Old algorithm (equal luminance before tint, chroma up to 0.14) to validate the model.
function oldTone(rgb, theme) {
  const Y = luminance(rgb), chroma = Math.min(oklabChroma(rgb), 0.14);
  let lo = 0, hi = 1, best = rgb;
  for (let i = 0; i < 24; i++) { const L = (lo + hi) / 2; let C = chroma, c = oklchToRgb(L, C, theme.hue); for (let j = 0; j < 16 && !inGamut(c); j++) { C *= 0.8; c = oklchToRgb(L, C, theme.hue); } best = c.map(clamp01); if (luminance(best) < Y) lo = L; else hi = L; }
  return best.map((v) => Math.round(v * 255) / 255);
}
console.log('--- old algorithm (live measured: ocean 4.42, midnight 4.55, mocha 4.53, plum 4.52, forest 4.51)');
for (const [id, th] of Object.entries(THEMES)) {
  if (!th.accentChroma) continue;
  const bg = over(oldTone(aps, th), 0.9, under), fg = over([1, 1, 1], 0.5, bg);
  console.log(id.padEnd(9), 'shown', ratio(T(th.tint)(fg), T(th.tint)(bg)).toFixed(2));
}
