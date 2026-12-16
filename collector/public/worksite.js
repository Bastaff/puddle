(() => {
  const KIND = (t) => (t === 'Bash' ? 'commands' : ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(t) ? 'edit' : ['Read', 'Grep', 'Glob'].includes(t) ? 'read'
    : /Browser|chrome/.test(t) ? 'browser' : t === 'WebFetch' || t === 'WebSearch' ? 'web' : /Simulator/.test(t) ? 'simulator' : null);
  const rkey = (r) => `${parseInt(String(r), 10) || 7}d`;
  const scope = () => {
    const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search), out = {};
    if (q.get('demo') === '1') { out.demo = '1'; if (q.get('crew')) out.crew = q.get('crew'); } else if (q.get('team')) out.team = q.get('team');
    return out;
  };
  const PRE = 'puddle-work:';
  const local = () => document.body?.classList.contains('personal') || (!('PUDDLE_Q' in globalThis) && /^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin));
  const viewer = () => { try { return JSON.parse(localStorage.getItem('puddle-nav') || 'null')?.email || ''; } catch { return ''; } };
  try {
    const nav = performance.getEntriesByType('navigation')[0]?.type, from = document.referrer ? new URL(document.referrer) : null;
    const kept = from && ((from.origin === location.origin && !/^\/(login|auth\/)/.test(from.pathname)) || from.hostname === '127.0.0.1');
    if (!local() && nav === 'navigate' && !kept) for (const k of Object.keys(sessionStorage)) if (k.startsWith(PRE)) sessionStorage.removeItem(k);
  } catch {}
  function keep(base, only) {
    if (document.documentElement.classList.contains('embed')) return null;
    const mine = local(), who = mine ? 'mac' : viewer();
    if (!who) return null;
    let store = null; try { store = mine ? localStorage : sessionStorage; } catch { return null; }
    return { store, key: `${PRE}${who}|${JSON.stringify(base)}|${only ?? ''}`, ttl: mine ? 7 * 864e5 : 30 * 60_000 };
  }
  function provider({ only = null, scope: base = scope() } = {}) {
    const subs = new Set(), lives = new Set(), stale = new WeakSet();
    const ask = async (what, q) => {
      const { from, to } = PuddleWhen.span(rkey(q.range));
      const u = new URLSearchParams({ from, to, tz: -new Date().getTimezoneOffset(), ...base });
      for (const k of ['person', 'project', 'session', 'sub']) if (q[k] != null) u.set(k, q[k]);
      if (q.all) u.set('all', '1');
      if (q.open) u.set('open', '1');
      if (q.beat) u.set('beat', q.beat);
      const r = await fetch(`/api/work/${what}?${u}`);
      if (!r.ok) throw new Error(`work ${r.status}`);
      const d = await r.json();
      if (d && typeof d === 'object' && r.headers.has('x-puddle-stale')) stale.add(d);
      return d;
    };
    return {
      get keep() { return keep(base, only); },
      stale: (d) => Boolean(d && typeof d === 'object' && stale.has(d)),
      async tree(q) { const d = await ask('tree', q); if (!(only != null && q.person == null && d?.rows)) return d; const x = { ...d, rows: d.rows.filter((y) => y.key === only) }; if (stale.has(d)) stale.add(x); return x; },
      series: (q) => ask('series', q),
      tools: (q) => ask('tools', q),
      onTool(cb) { subs.add(cb); return () => subs.delete(cb); },
      onLive(cb) { lives.add(cb); return () => lives.delete(cb); },
      feed(rows) {
        const mine = (rows || []).filter((r) => r.user_key != null && (only == null || r.user_key === only));
        if (mine.length) for (const cb of lives) cb(mine);
        if (!subs.size) return;
        for (const r of mine) {
          const tool = r.name === 'tool_result' && r.session_id ? KIND(r.tool_name) : null;
          if (tool) for (const cb of subs) cb({ person: r.user_key, session: r.session_id, tool });
        }
      },
    };
  }
  function href({ person, range, project, session, sub, from, scope: base = scope() }) {
    const u = new URLSearchParams(base);
    if (person != null) u.set('person', person);
    u.set('range', rkey(range));
    if (project != null) u.set('project', project);
    if (session != null) u.set('session', session);
    if (sub != null) u.set('sub', sub);
    const back = from ? globalThis.PuddleBar?.from(from) : '';
    return `/work?${u}${back ? `&${back}` : ''}`;
  }
  globalThis.PuddleWorkSite = { provider, href, scope };
})();
