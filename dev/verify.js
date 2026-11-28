// Paste into the mock page console: lists every visible text run in mail bodies
// with the color the reader actually sees and its WCAG contrast.
window.__verify = (p = 0.9, mode = 'page') => {
  const parse = s => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const q = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { rgb: [q[0]/255,q[1]/255,q[2]/255], a: q.length>3?q[3]:1 }; };
  const lin = v => v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4;
  const L = c => 0.2126*lin(c[0])+0.7152*lin(c[1])+0.0722*lin(c[2]);
  const cr = (a,b) => { const x=L(a), y=L(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
  const c01 = v => Math.max(0, Math.min(1, v));
  const F = c => { const [r,g,b] = c.map(v => p + v*(1-2*p)); return [c01(-0.574*r+1.43*g+0.144*b), c01(0.426*r+0.43*g+0.144*b), c01(0.426*r+1.43*g-0.856*b)]; };
  const T = el => (mode === 'page' || el.closest('.gdm-island')) ? F : (c => c);
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') return null; const c = parse(cs.backgroundColor); if (c && c.a > 0.95) return c.rgb; } return [1,1,1]; };
  const hex = c => '#' + c.map(v => Math.round(v*255).toString(16).padStart(2,'0')).join('');
  const out = [];
  for (const root of document.querySelectorAll('.a3s')) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const seen = new Set();
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!/\S/.test(n.data)) continue; const el = n.parentElement; if (seen.has(el)) continue; seen.add(el);
      if (!el.getClientRects().length) continue;
      const fg = parse(getComputedStyle(el).color).rgb, bg = bgOf(el); if (!bg) continue;
      const t = T(el);
      out.push({ text: n.data.trim().slice(0, 26), fg: hex(t(fg)), bg: hex(t(bg)), ratio: +cr(t(fg), t(bg)).toFixed(2), fix: el.classList.contains('gdm-fix') });
    }
  }
  return out;
};
