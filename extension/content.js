/*
 * Dusk: dark mode for Gmail (content script)
 *
 * How it works
 * 1. Gmail's light theme: <html> gets `invert + hue-rotate`. The whole UI and
 *    every e-mail body turn dark; photos are turned back to their real colors.
 * 2. Gmail's own dark theme: only the parts that stayed light (the opened
 *    message area, white newsletter tables) get the same filter.
 * 3. Accessibility pass: for every piece of text inside an e-mail we compute
 *    the color the reader will actually see after darkening. If its contrast
 *    against its background is below WCAG AA (4.5:1, large text 3:1) — or AAA
 *    in "high" mode — the text color is corrected just enough to pass.
 *    The fix is display-only (a class + CSS variable) and never touches
 *    anything you write in Compose.
 * 4. Themed accents (optional): every blue tone in Gmail's own stylesheets is
 *    swapped for a color in the theme's hue (gray for Graphite) with exactly
 *    the same luminance. WCAG contrast depends only on luminance, so every
 *    contrast ratio stays identical.
 * 5. Theme tint: a luma-neutral color matrix (themes.js) tints the dark
 *    surfaces; text brightness is kept, so contrast moves by at most ~2%.
 *    The engine in (3) includes the tint, so mail text still meets WCAG.
 * 6. Image backgrounds with little text (video thumbnails, banners) keep
 *    their real colors, like photos.
 */
(() => {
  'use strict';
  if (window.__gdmLoaded) return;
  window.__gdmLoaded = true;

  const DEFAULTS = { enabled: true, contrast: 'standard', theme: 'graphite', dimImages: true, fixContrast: true, neutralGray: true };
  const THEMES = self.DUSK_THEMES || { graphite: { hue: 0, accentChroma: 0, tint: [0, 0, 0] } };
  const W = [0.2126, 0.7152, 0.0722]; // luma weights used by the tint matrix
  const LEVELS = {
    soft:     { invert: 0.86, ratio: 4.5, large: 3 },
    standard: { invert: 0.90, ratio: 4.5, large: 3 },
    high:     { invert: 1.00, ratio: 7,   large: 4.5 }
  };
  const CACHE_KEY = 'gdm:v1';
  const BODY_CLASS = 'a3s'; // Gmail's message body container
  const BODY_SELECTOR = '.' + BODY_CLASS;
  const SKIP_TAGS = new Set(['STYLE', 'SCRIPT', 'NOSCRIPT', 'TEMPLATE', 'TITLE']);
  const UNKNOWN = Object.freeze({ unknown: true });

  const html = document.documentElement;
  const bodies = document.getElementsByClassName(BODY_CLASS); // live collection
  const dirty = new Set();

  let settings = { ...DEFAULTS };
  let nativeDark = false;
  let signature = '';
  let scanQueued = false;
  let lastDetect = 0;

  /* ---------------------------------------------------------------- settings */

  function sanitize(s) {
    return {
      enabled: s.enabled !== false,
      contrast: Object.prototype.hasOwnProperty.call(LEVELS, s.contrast) ? s.contrast : 'standard',
      theme: Object.prototype.hasOwnProperty.call(THEMES, s.theme) ? s.theme : 'graphite',
      dimImages: s.dimImages !== false,
      fixContrast: s.fixContrast !== false,
      neutralGray: s.neutralGray !== false
    };
  }

  // A synchronous copy in localStorage lets us darken the very first paint,
  // so there is no white flash while Gmail loads.
  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (_) { return {}; }
  }
  function writeCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ...settings, nativeDark })); } catch (_) { /* ignore */ }
  }

  function apply() {
    const on = settings.enabled;
    html.classList.toggle('gdm-on', on);
    html.classList.toggle('gdm-page', on && !nativeDark);
    html.classList.toggle('gdm-islands', on && nativeDark);
    html.classList.toggle('gdm-soft', settings.contrast === 'soft');
    html.classList.toggle('gdm-high', settings.contrast === 'high');
    html.classList.toggle('gdm-nodim', !settings.dimImages);
    const tinted = applyTint(on ? currentTheme().tint : null);
    html.classList.toggle('gdm-tinted', on && tinted);
    html.classList.toggle('gdm-neutral', on && settings.neutralGray);
    if (neutralKey !== neutralKeyNow()) restoreNeutral(); // accents follow theme, level and mode
    if (on && settings.neutralGray) neutralizeSheets(); else restoreNeutral();

    const sig = [settings.contrast, settings.theme, settings.fixContrast, nativeDark].join('|');
    if (sig !== signature) {
      signature = sig;
      if (!nativeDark) clearIslands();
    }
    scheduleScan();
  }

  function update(partial, fromUser) {
    const wasEnabled = settings.enabled;
    settings = sanitize({ ...settings, ...partial });
    apply();
    writeCache();
    if (fromUser && wasEnabled !== settings.enabled && document.visibilityState === 'visible') {
      announce(settings.enabled ? 'Dark mode on' : 'Dark mode off');
    }
  }

  /* ------------------------------------------------------------ color math */

  function parseColor(str) {
    const m = /^rgba?\(([^)]+)\)$/.exec((str || '').trim());
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.slice(0, 3).some(Number.isNaN)) return null;
    return { rgb: [p[0] / 255, p[1] / 255, p[2] / 255], a: p.length > 3 && !Number.isNaN(p[3]) ? p[3] : 1 };
  }

  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const luminance = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const toCss = (c) => `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
  const identity = (c) => c;

  // Same math the browser uses for `invert(p) hue-rotate(180deg)`,
  // so we know the exact color the reader will see.
  function darkTransform(p) {
    const k = 1 - 2 * p;
    return (c) => {
      const r = p + c[0] * k;
      const g = p + c[1] * k;
      const b = p + c[2] * k;
      return [
        clamp01(-0.574 * r + 1.43 * g + 0.144 * b),
        clamp01(0.426 * r + 0.43 * g + 0.144 * b),
        clamp01(0.426 * r + 1.43 * g - 0.856 * b)
      ];
    };
  }

  /* ------------------------------------------------------------ theme tint */

  const currentTheme = () => THEMES[settings.theme] || THEMES.graphite;

  // T(x) = x + t * (1 - luma(x)): tints dark surfaces, leaves white alone.
  function tintTransform(t) {
    if (!t || (!t[0] && !t[1] && !t[2])) return identity;
    return (c) => {
      const k = 1 - (W[0] * c[0] + W[1] * c[1] + W[2] * c[2]);
      return [clamp01(c[0] + t[0] * k), clamp01(c[1] + t[1] * k), clamp01(c[2] + t[2] * k)];
    };
  }

  // The same matrix as an SVG filter (plus its exact inverse for media).
  let tintSvg = null;
  function applyTint(t) {
    const active = !!t && (t[0] !== 0 || t[1] !== 0 || t[2] !== 0);
    if (!active) return false;
    const row = (i, sign) => [0, 1, 2].map((j) => (i === j ? 1 : 0) - sign * t[i] * W[j]).concat(0, sign * t[i]).join(' ');
    const values = (sign) => `${row(0, sign)} ${row(1, sign)} ${row(2, sign)} 0 0 0 1 0`;
    if (!tintSvg) {
      const NS = 'http://www.w3.org/2000/svg';
      tintSvg = document.createElementNS(NS, 'svg');
      tintSvg.setAttribute('aria-hidden', 'true');
      tintSvg.setAttribute('focusable', 'false');
      tintSvg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
      for (const id of ['gdm-tint', 'gdm-untint']) {
        const filter = document.createElementNS(NS, 'filter');
        filter.id = id;
        filter.setAttribute('color-interpolation-filters', 'sRGB');
        const matrix = document.createElementNS(NS, 'feColorMatrix');
        matrix.setAttribute('type', 'matrix');
        filter.appendChild(matrix);
        tintSvg.appendChild(filter);
      }
    }
    tintSvg.querySelector('#gdm-tint feColorMatrix').setAttribute('values', values(1));
    tintSvg.querySelector('#gdm-untint feColorMatrix').setAttribute('values', values(-1));
    if (!tintSvg.isConnected) html.appendChild(tintSvg);
    return true;
  }

  // Smallest change to `fg` (moving toward black or white, keeping its hue)
  // that makes the *displayed* text reach `target` contrast.
  function correctedColor(fg, bgShown, transform, target) {
    if (contrast(transform(fg), bgShown) >= target) return null;
    const black = [0, 0, 0];
    const white = [1, 1, 1];
    const toward = contrast(transform(black), bgShown) >= contrast(transform(white), bgShown) ? black : white;
    if (contrast(transform(toward), bgShown) < target) return toward; // best possible
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (contrast(transform(mix(fg, toward, mid)), bgShown) >= target) hi = mid; else lo = mid;
    }
    return mix(fg, toward, hi);
  }

  /* ------------------------------------------------- neutral gray UI tones */

  // Gmail's UI accents (selected row, nav highlight, chips, focus rings, the
  // Material 3 color tokens) are blue. We rewrite those declarations in
  // Gmail's own stylesheets in place, so the cascade (hover, focus, selected
  // states) keeps working exactly as before — only the hue changes.
  const COLOR_RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\([^)]*\)/gi;
  const LINK_SELECTOR = /(^|[\s>+~,(])a(?=$|[.:#[\s,>+~)])|:link|:visited/;
  let neutralEdits = [];             // [style, property, originalValue, priority]
  let neutralDone = new WeakSet();   // stylesheets already processed
  let neutralSheetCount = -1;
  let neutralKey = null;             // theme|contrast|mode the edits were made for

  function parseAnyColor(s) {
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length <= 4) h = Array.from(h, (ch) => ch + ch).join('');
      const n = parseInt(h.slice(0, 6), 16);
      return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
    }
    const p = s.slice(s.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3) return null;
    const num = (x, max) => (x.endsWith('%') ? (parseFloat(x) * max) / 100 : parseFloat(x));
    const c = { r: num(p[0], 255), g: num(p[1], 255), b: num(p[2], 255), a: p[3] !== undefined ? num(p[3], 1) : 1 };
    return [c.r, c.g, c.b, c.a].some(Number.isNaN) ? null : c;
  }

  function isBluish({ r, g, b }) {
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (chroma < 3) return false;
    let h = max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    h = (h * 60 + 360) % 360;
    return h >= 180 && h <= 265; // cyan-blue to blue; purple, green, red, yellow stay
  }

  // OKLab <-> sRGB (0..1), used to move a color to the theme's hue.
  const unlin = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);
  function oklabChroma(c) {
    const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return Math.hypot(A, B);
  }
  function oklchToRgb(L, C, hDeg) {
    const h = (hDeg * Math.PI) / 180;
    const A = C * Math.cos(h), B = C * Math.sin(h);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ].map(unlin);
  }
  const inGamut = (c) => c.every((v) => v >= -0.0005 && v <= 1.0005);

  // A color in the theme's hue (gray for Graphite) that is *displayed* with
  // exactly the same luminance as Gmail's original color, after our page
  // filter and the theme tint. WCAG contrast depends only on luminance, so
  // contrast against Gmail's text stays as Gmail designed it.
  const neutralKeyNow = () => [settings.theme, settings.contrast, nativeDark].join('|');
  const toneCache = new Map();
  function themedTone(c) {
    const theme = currentTheme();
    const key = `${neutralKeyNow()}|${c.r},${c.g},${c.b}`;
    let out = toneCache.get(key);
    if (out) return out;

    const p = LEVELS[settings.contrast].invert;
    const t = theme.tint || [0, 0, 0];
    // Unclamped display path: page filter (Gmail light theme only), then tint.
    const show = (x) => {
      let y = x;
      if (!nativeDark) {
        const v = x.map((ch) => p + ch * (1 - 2 * p));
        y = [-0.574 * v[0] + 1.43 * v[1] + 0.144 * v[2], 0.426 * v[0] + 0.43 * v[1] + 0.144 * v[2], 0.426 * v[0] + 1.43 * v[1] - 0.856 * v[2]];
      }
      const k = 1 - (W[0] * y[0] + W[1] * y[1] + W[2] * y[2]);
      return { mid: y, out: [y[0] + t[0] * k, y[1] + t[1] * k, y[2] + t[2] * k] };
    };
    const fits = (x) => { const d = show(x); return inGamut(x) && inGamut(d.mid) && inGamut(d.out); };
    const shownLum = (x) => luminance(show(x).out.map(clamp01));

    const rgb = [c.r / 255, c.g / 255, c.b / 255];
    const base = show(rgb).mid.map(clamp01);  // what the reader sees today (without tint)
    const target = luminance(base);
    const maxChroma = theme.accentChroma ? Math.min(oklabChroma(rgb), 0.14) : 0;
    const candidate = (L) => {
      // Dark accent surfaces get less chroma: calmer, and the tint never clips.
      let C = Math.min(maxChroma, 0.03 + 0.12 * L);
      let x = oklchToRgb(L, C, theme.hue || 0);
      for (let j = 0; j < 20 && C > 0.0005 && !fits(x); j++) { C *= 0.8; x = oklchToRgb(L, C, theme.hue || 0); }
      if (!fits(x)) x = oklchToRgb(L, 0, 0);
      return x.map(clamp01);
    };
    // Displayed luminance is monotonic in L (falling in page mode, rising otherwise).
    const rising = shownLum(candidate(1)) > shownLum(candidate(0));
    let lo = 0, hi = 1, best = candidate(0.5);
    for (let i = 0; i < 26; i++) {
      const L = (lo + hi) / 2;
      best = candidate(L);
      if ((shownLum(best) < target) === rising) lo = L; else hi = L;
    }
    out = best.map((v) => Math.round(v * 255));
    if (toneCache.size > 4000) toneCache.clear();
    toneCache.set(key, out);
    return out;
  }

  function neutralizeValue(value) {
    let changed = false;
    const next = value.replace(COLOR_RE, (m) => {
      const c = parseAnyColor(m);
      if (!c || !isBluish(c)) return m;
      changed = true;
      const [r, g, b] = themedTone(c);
      return c.a < 1 ? `rgba(${r}, ${g}, ${b}, ${+c.a.toFixed(3)})` : `rgb(${r}, ${g}, ${b})`;
    });
    return changed ? next : null;
  }

  function neutralizeRules(rules) {
    for (const rule of rules) {
      if (rule.cssRules && rule.cssRules.length) neutralizeRules(rule.cssRules); // @media, nesting
      const style = rule.style;
      if (!style || !rule.selectorText) continue;
      const isLink = LINK_SELECTOR.test(rule.selectorText); // links keep their blue: easier to recognize
      for (let i = 0; i < style.length; i++) {
        const prop = style[i];
        if (prop === 'color' && isLink) continue;
        const value = style.getPropertyValue(prop);
        if (!value || !/#|rgb/i.test(value)) continue;
        const next = neutralizeValue(value);
        if (next === null) continue;
        const priority = style.getPropertyPriority(prop);
        neutralEdits.push([style, prop, value, priority]);
        style.setProperty(prop, next, priority);
      }
    }
  }

  function neutralizeSheets() {
    const sheets = document.styleSheets;
    if (sheets.length === neutralSheetCount) return;
    neutralSheetCount = sheets.length;
    neutralKey = neutralKeyNow();
    for (const sheet of Array.from(sheets)) {
      if (neutralDone.has(sheet)) continue;
      neutralDone.add(sheet);
      const owner = sheet.ownerNode;
      if (owner && owner.closest && owner.closest('.ii, ' + BODY_SELECTOR)) continue; // an e-mail's own CSS
      let rules;
      try { rules = sheet.cssRules; } catch (_) { continue; } // cross-origin sheet
      neutralizeRules(rules);
    }
  }

  function restoreNeutral() {
    if (!neutralEdits.length) return;
    for (const [style, prop, value, priority] of neutralEdits) style.setProperty(prop, value, priority);
    neutralEdits = [];
    neutralDone = new WeakSet();
    neutralSheetCount = -1;
    neutralKey = null;
  }

  /* ------------------------------------------------- per-message processing */

  function bgKind(el) {
    const c = parseColor(getComputedStyle(el).backgroundColor);
    if (!c || c.a < 0.95) return 'none';
    return luminance(c.rgb) > 0.45 ? 'light' : 'dark';
  }

  function clearIslands() {
    for (const el of Array.from(document.getElementsByClassName('gdm-island'))) el.classList.remove('gdm-island');
  }

  // Gmail dark theme only: find what is still light and darken just that.
  function markIslands(rootEl) {
    for (const el of Array.from(rootEl.getElementsByClassName('gdm-island'))) el.classList.remove('gdm-island');
    if (rootEl.closest('.gdm-island')) return;

    // 1) The light message card around the body (stop at Gmail's main area).
    const stop = rootEl.closest('[role="main"]');
    let card = null;
    for (let el = rootEl; el && el !== stop && el !== document.body; el = el.parentElement) {
      const kind = bgKind(el);
      if (kind === 'light') card = el;
      else if (kind === 'dark') break;
    }
    if (card) {
      card.classList.add('gdm-island');
      return;
    }

    // 2) Otherwise, light blocks inside the e-mail (e.g. white newsletter tables).
    const stack = [rootEl];
    while (stack.length) {
      const el = stack.pop();
      if (bgKind(el) === 'light') {
        el.classList.add('gdm-island');
        continue;
      }
      for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i]);
    }
  }

  function makeBgResolver(rootEl) {
    const cache = new Map();
    const resolve = (el) => {
      if (!el) return { rgb: [1, 1, 1], own: false }; // browser canvas
      const hit = cache.get(el);
      if (hit) return hit;
      const cs = getComputedStyle(el);
      let info;
      if (cs.backgroundImage && cs.backgroundImage !== 'none') {
        info = UNKNOWN; // text on an image/gradient: we can't know the real background
      } else {
        const c = parseColor(cs.backgroundColor);
        if (c && c.a >= 0.95) {
          info = { rgb: c.rgb, own: rootEl.contains(el), owner: el };
        } else {
          const parent = resolve(el.parentElement);
          if (parent === UNKNOWN) info = UNKNOWN;
          else if (c && c.a > 0) info = { rgb: mix(parent.rgb, c.rgb, c.a), own: parent.own || rootEl.contains(el), owner: null };
          else info = parent;
        }
      }
      cache.set(el, info);
      return info;
    };
    return resolve;
  }

  function textElements(rootEl) {
    const set = new Set();
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!/\S/.test(n.data)) continue;
      const el = n.parentElement;
      if (el && !SKIP_TAGS.has(el.tagName)) set.add(el);
    }
    return set;
  }

  function clearFixes(rootEl) {
    for (const cls of ['gdm-fix', 'gdm-fixbg']) {
      const fixed = Array.from(rootEl.getElementsByClassName(cls));
      if (rootEl.classList.contains(cls)) fixed.push(rootEl);
      for (const el of fixed) el.classList.remove(cls);
    }
    for (const el of Array.from(rootEl.querySelectorAll('[style*="--gdm-"]'))) {
      el.style.removeProperty('--gdm-fg');
      el.style.removeProperty('--gdm-bg');
    }
  }

  /* ---------------------------------------------- transparent logos/icons */

  // Photos keep their real colors, but a dark logo on a transparent background
  // would then vanish on the dark page. Gmail's image proxy allows reading
  // pixels, so we check: transparent + few flat colors = graphic, which is
  // darkened together with the text instead.
  const graphicCache = new Map(); // src -> boolean

  function looksLikeGraphic(im) {
    const w = Math.min(64, im.naturalWidth);
    const h = Math.min(64, im.naturalHeight);
    if (!w || !h) return false;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(im, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data; // throws if not readable
    let transparent = 0;
    const colors = new Set();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 250) { transparent++; continue; }
      colors.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4));
    }
    return transparent / (w * h) >= 0.05 && colors.size <= 24;
  }

  function classifyImage(img) {
    if (img.dataset.gdmImg) return;
    const src = img.currentSrc || img.src;
    if (!src) return;
    img.dataset.gdmImg = '1';
    const mark = (isGraphic) => { if (isGraphic) img.classList.add('gdm-graphic'); };
    if (graphicCache.has(src)) { mark(graphicCache.get(src)); return; }
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.referrerPolicy = 'no-referrer';
    probe.onload = () => {
      let result = false;
      try { result = probe.naturalWidth <= 800 && probe.naturalHeight <= 800 && looksLikeGraphic(probe); } catch (_) { /* not readable */ }
      if (graphicCache.size > 500) graphicCache.clear();
      graphicCache.set(src, result);
      mark(result);
    };
    probe.src = src;
  }

  function processImages(rootEl) {
    for (const img of Array.from(rootEl.getElementsByTagName('img'))) {
      if (img.complete) classifyImage(img);
      else img.addEventListener('load', () => classifyImage(img), { once: true });
    }
  }

  // Video thumbnails and banners are often a CSS background image with a
  // play button or a short title on top. Those keep their real colors too.
  // Large textured backgrounds behind whole e-mails (lots of text) are left
  // dark, so the e-mail itself stays readable.
  function processImageBackgrounds(rootEl) {
    for (const el of Array.from(rootEl.getElementsByClassName('gdm-bgimg'))) el.classList.remove('gdm-bgimg');
    const found = [];
    for (const el of [rootEl, ...rootEl.getElementsByTagName('*')]) {
      if (SKIP_TAGS.has(el.tagName)) continue;
      if (!/url\(/.test(getComputedStyle(el).backgroundImage)) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 48 || box.height < 48) continue;                 // small icons: leave them
      if ((el.textContent || '').replace(/\s+/g, ' ').trim().length > 80) continue;
      found.push(el);
    }
    for (const el of found) el.classList.add('gdm-bgimg');
  }

  function processRoot(rootEl) {
    clearFixes(rootEl);
    if (nativeDark) markIslands(rootEl);
    processImages(rootEl);
    processImageBackgrounds(rootEl);

    if (settings.fixContrast) {
      const level = LEVELS[settings.contrast];
      const tint = tintTransform(currentTheme().tint);
      const invert = darkTransform(level.invert);
      const dark = (c) => tint(invert(c)); // exactly what the reader sees
      const outside = tint;               // Gmail dark theme: only the tint applies
      const resolveBg = makeBgResolver(rootEl);
      const fixes = [];
      const bgFixes = new Map();

      // Read everything first, then write, to avoid layout thrashing.
      for (const el of textElements(rootEl)) {
        const cs = getComputedStyle(el);
        const fontSize = parseFloat(cs.fontSize) || 16;
        if (fontSize < 6 || cs.visibility === 'hidden' || cs.opacity === '0') continue;
        const fg = parseColor(cs.color);
        if (!fg || fg.a === 0) continue;
        const bg = resolveBg(el);
        if (bg === UNKNOWN) continue;
        const fgRgb = fg.a < 1 ? mix(bg.rgb, fg.rgb, fg.a) : fg.rgb;
        if (el.closest('.gdm-bgimg')) continue; // shown in original colors
        const transform = !nativeDark || el.closest('.gdm-island') ? dark : outside;
        // Text the sender made the same color as the background is hidden on
        // purpose (preheaders, tracking text) — revealing it would only add noise.
        // (Not applied on Gmail's dark-theme surface, which the sender never saw.)
        if ((bg.own || transform === dark) && contrast(fgRgb, bg.rgb) < 1.1) continue;

        const weight = parseInt(cs.fontWeight, 10) || 400;
        const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
        const target = (large ? level.large : level.ratio) + 0.15; // small safety margin
        const bgShown = transform(bg.rgb);
        const fixedColor = correctedColor(fgRgb, bgShown, transform, target);
        if (!fixedColor) continue;
        fixes.push([el, toCss(fixedColor)]);

        // Mid-tone backgrounds (e.g. a green button) can't reach the target by
        // changing the text alone, so nudge that element's background as well.
        if (contrast(transform(fixedColor), bgShown) < target &&
            bg.owner && bg.own && bg.owner !== rootEl && !bgFixes.has(bg.owner)) {
          const fixedBg = correctedColor(bg.rgb, transform(fixedColor), transform, target);
          if (fixedBg) bgFixes.set(bg.owner, toCss(fixedBg));
        }
      }

      for (const [el, color] of fixes) {
        el.style.setProperty('--gdm-fg', color);
        el.classList.add('gdm-fix');
      }
      for (const [el, color] of bgFixes) {
        el.style.setProperty('--gdm-bg', color);
        el.classList.add('gdm-fixbg');
      }
    }
    rootEl.dataset.gdmSig = signature;
  }

  /* ------------------------------------------------ Gmail theme detection */

  // Gmail's own dark theme uses light text in the left navigation.
  function detectNativeDark() {
    const nav = document.querySelector('[role="navigation"]');
    if (!nav) return null;
    const walker = document.createTreeWalker(nav, NodeFilter.SHOW_TEXT);
    const samples = [];
    for (let n = walker.nextNode(); n && samples.length < 9; n = walker.nextNode()) {
      if (!/\S/.test(n.data) || !n.parentElement) continue;
      const c = parseColor(getComputedStyle(n.parentElement).color);
      if (c && c.a > 0.5) samples.push(luminance(c.rgb));
    }
    if (samples.length < 3) return null;
    samples.sort((a, b) => a - b);
    return samples[samples.length >> 1] > 0.35;
  }

  function validateIslands() {
    for (const el of Array.from(document.getElementsByClassName('gdm-island'))) {
      if (el.closest(BODY_SELECTOR)) continue; // inner blocks live and die with their message
      const inner = Array.from(el.getElementsByClassName(BODY_CLASS));
      if (!inner.some((b) => b.getClientRects().length > 0)) {
        el.classList.remove('gdm-island');
        for (const b of inner) delete b.dataset.gdmSig; // redo when it is shown again
      }
    }
  }

  /* ------------------------------------------------------------ scheduling */

  function scheduleScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(runScan); // before the next paint: no flash
    setTimeout(runScan, 250);       // fallback where frames are paused (background tabs)
  }

  function runScan() {
    if (scanQueued) scan();
  }

  function scan() {
    scanQueued = false;
    if (!settings.enabled) return;
    if (settings.neutralGray) neutralizeSheets(); // Gmail loads more CSS as you use it
    if (tintSvg && !tintSvg.isConnected && html.classList.contains('gdm-tinted')) html.appendChild(tintSvg);

    const now = performance.now();
    if (now - lastDetect > 1000) {
      lastDetect = now;
      const detected = detectNativeDark();
      if (detected !== null && detected !== nativeDark) {
        nativeDark = detected;
        writeCache();
        apply();
      }
      if (nativeDark) validateIslands();
    }

    for (const body of Array.from(bodies)) {
      if (body.dataset.gdmSig === signature && !dirty.has(body)) continue;
      if (body.isContentEditable) continue; // never touch Compose
      if (body.parentElement && body.parentElement.closest(BODY_SELECTOR)) continue; // nested
      if (nativeDark && body.getClientRects().length === 0) continue; // hidden view
      processRoot(body);
    }
    dirty.clear();
  }

  function onMutations(records) {
    if (!settings.enabled) return;
    for (const r of records) {
      if (!r.addedNodes.length || r.target.nodeType !== 1) continue;
      const body = r.target.closest(BODY_SELECTOR);
      if (body && body.dataset.gdmSig) dirty.add(body);
    }
    scheduleScan();
  }

  /* ----------------------------------------------------- toast / live region */

  let toast = null;
  let toastTimer = 0;

  function ensureToast() {
    if (toast && toast.isConnected) return toast;
    if (!document.body) return null;
    toast = document.createElement('div');
    toast.className = 'gdm-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
    return toast;
  }

  function announce(text) {
    const el = ensureToast();
    if (!el) return;
    el.textContent = text;
    el.classList.add('gdm-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('gdm-show');
      setTimeout(() => { if (!el.classList.contains('gdm-show')) el.textContent = ''; }, 250);
    }, 1800);
  }

  /* ------------------------------------------------------------------ init */

  const cached = readCache();
  settings = sanitize({ ...DEFAULTS, ...cached });
  nativeDark = cached.nativeDark === true;
  apply();

  new MutationObserver(onMutations).observe(html, { childList: true, subtree: true });
  // Re-apply our classes if Gmail ever rewrites <html class="">.
  new MutationObserver(() => {
    if (html.classList.contains('gdm-on') !== settings.enabled) apply();
  }).observe(html, { attributes: true, attributeFilter: ['class'] });

  window.addEventListener('hashchange', () => { lastDetect = 0; scheduleScan(); });
  document.addEventListener('DOMContentLoaded', () => { ensureToast(); scheduleScan(); });

  try {
    chrome.storage.sync.get(DEFAULTS, (stored) => {
      if (chrome.runtime.lastError) return;
      update(stored, false);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      const next = {};
      for (const key of Object.keys(DEFAULTS)) if (changes[key]) next[key] = changes[key].newValue;
      if (Object.keys(next).length) update(next, 'enabled' in next);
    });
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === 'gdm:status') {
        sendResponse({ enabled: settings.enabled, nativeDark });
      }
    });
  } catch (_) {
    // Extension was reloaded; this old copy keeps the last known state.
  }
})();
