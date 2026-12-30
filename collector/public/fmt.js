(() => {
  if (globalThis.PuddleAsk) return;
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
  const letters = globalThis.Intl?.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const initial = (s) => { const t = String(s ?? '').trim(); return ((letters ? letters.segment(t)[Symbol.iterator]().next().value?.segment : [...t][0]) || '').toUpperCase(); };
  const IN = '<svg class="cr-in" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.6 2.8 10.8 8l-5.2 5.2"/></svg>';
  const go = (href, html) => (href ? `<a class="cr-go" href="${esc(href)}">${html}${IN}</a>` : html);
  globalThis.document?.addEventListener?.('click', (e) => { if (document.body.classList.contains('arranging') && e.target.closest?.('.cr-go')) e.preventDefault(); }, true);
  globalThis.PuddleFmt = { esc, pad, num, big, clock, hours, span, usd, ago, leaf, initial, go };

  const LIMIT = 45_000, MOST = 180_000, REST = 30_000;
  const wait = (n) => Math.min(REST, 1000 * 2 ** Math.min(n, 5));
  const early = new Map();
  const SPARE = globalThis.location?.protocol === 'https:' ? Infinity : 3;
  const hold = (u, p, c) => { const e = { p, c, at: Date.now(), ready: false }; p.then((r) => { e.ready = r.ok; }, () => {}); early.set(u, e); };
  const packed = (urls) => `/api/pack?${urls.map((u) => `of=${encodeURIComponent(u)}`).join('&')}`;
  function ahead(urls, most = SPARE) {
    for (const u of urls) {
      const list = [u].flat().filter((x) => !early.has(x));
      if (!list.length) continue;
      if (new Set([...early.values()].map((e) => e.c)).size >= most) return;
      const c = new AbortController(), { signal } = c;
      if (!Array.isArray(u)) { hold(u, get(u, { signal }), c); continue; }
      const all = one(packed(list), { signal }).catch((e) => { if (signal.aborted) throw e; return null; });
      list.forEach((x, i) => hold(x, all.then((r) => { const a = r?.data?.[i]; return a ? { ok: a[0] === 200, status: a[0], headers: r.headers, data: a[1] ?? null } : one(x, { signal }); }), c));
    }
  }
  const ready = (url) => Boolean(early.get(url)?.ready);
  function taken(url, signal) {
    const e = early.get(url);
    if (!e) return null;
    early.delete(url);
    if (Date.now() - e.at > LIMIT) return null;
    if (signal?.aborted) e.c.abort(signal.reason); else signal?.addEventListener('abort', () => e.c.abort(signal.reason), { once: true });
    return e.p;
  }
  async function get(url, { or = null, ...o } = {}) {
    const had = o.tries || o.headers ? null : taken(url, o.signal) || (or && taken(or, o.signal));
    return had || one(url, o);
  }
  async function one(url, { signal, tries = 0, ...init } = {}) {
    const c = new AbortController(), stop = () => c.abort(signal.reason);
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
    const t = setTimeout(() => c.abort(Object.assign(new Error('no answer in time'), { late: true })), Math.min(MOST, LIMIT * 2 ** tries));
    try {
      const r = await fetch(url, { ...init, signal: c.signal });
      return { ok: r.ok, status: r.status, headers: r.headers, data: r.ok ? await r.json() : null };
    } finally { clearTimeout(t); signal?.removeEventListener('abort', stop); }
  }
  function later(fn, ms) {
    const stop = () => { clearTimeout(t); document.removeEventListener('visibilitychange', seen); removeEventListener('puddle:online', go); };
    const go = () => { stop(); fn(); }, seen = () => { if (!document.hidden && due) go(); };
    let due = false;
    const t = setTimeout(() => { due = true; seen(); }, ms);
    document.addEventListener('visibilitychange', seen); addEventListener('puddle:online', go);
    return stop;
  }
  const TOUCHED = ['scroll', 'wheel', 'touchstart', 'pointermove', 'pointerdown', 'keydown', 'focusin', 'resize', 'beforeprint'];
  function rest(fn) {
    const go = () => { clearTimeout(t); for (const k of TOUCHED) removeEventListener(k, go, true); fn(); }, t = setTimeout(go, 1000);
    for (const k of TOUCHED) addEventListener(k, go, { capture: true, passive: true });
  }
  let leaving = false;
  function signIn(status = 401) {
    if (leaving) return;
    leaving = true;
    let app = null; try { app = sessionStorage.getItem('puddle-me'); } catch {}
    if (app && /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(app)) location.replace(`${app.replace(/\/$/, '')}/go?to=team`);
    else location.replace(status === 401 ? `/login?next=${encodeURIComponent(location.pathname + location.search)}` : '/?home=1');
  }
  globalThis.PuddleAsk = { get, ahead, ready, wait, later, rest, signIn, LIMIT };
})();
