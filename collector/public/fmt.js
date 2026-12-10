(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const num = (n) => Math.round(n || 0).toLocaleString();
  const trim = (v) => v.toFixed(1).replace(/\.0$/, '');
  const big = (n) => (n >= 1e9 ? `${trim(n / 1e9)}B` : n >= 1e6 ? `${trim(n / 1e6)}M` : n >= 1e4 ? `${trim(n / 1e3)}K` : num(n));
  const clock = (min) => { min = Math.max(0, Math.round(min || 0)); return `${Math.floor(min / 60)}:${pad(min % 60)}`; };
  const hours = (m) => (m >= 60 ? `${(m / 60).toFixed(m >= 600 ? 0 : 1).replace(/\.0$/, '')} h` : `${Math.round(m)} min`);
  const span = (m) => { m = Math.round(m || 0); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
  const usd = (v) => { const x = Number(v) || 0; return `$${x < 10 ? x.toFixed(2) : num(x)}`; };
  const ago = (t) => { if (!t) return ''; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; };
  const leaf = (n) => (/^[a-z0-9.-]+\.[a-z]+\/.+\/.+/i.test(n) ? n.split('/').pop() : n);
  globalThis.PuddleFmt = { esc, pad, num, big, clock, hours, span, usd, ago, leaf };
})();
