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
  const self = () => { try { return JSON.parse(localStorage.getItem('puddle-nav') || 'null')?.key ?? null; } catch { return null; } };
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
  function url(what, q, base = scope()) {
    const { from, to } = PuddleWhen.span(rkey(q.range));
    const u = new URLSearchParams({ from, to, tz: -new Date().getTimezoneOffset(), ...base });
    for (const k of ['person', 'project', 'session', 'sub', 'part', 'at', 'until']) if (q[k] != null) u.set(k, q[k]);
    if (q.all) u.set('all', '1');
    if (q.open) u.set('open', '1');
    if (q.beat) u.set('beat', q.beat);
    return `/api/work/${what}?${u}`;
  }
  const ALL = ['1d', '7d', '30d', '90d'];
  function openUrl(q, base = scope()) {
    const r = rkey(q.range), tight = q.person != null && q.project == null, wider = tight ? [] : ALL.slice(ALL.indexOf(r) + 1);
    const { from, to } = PuddleWhen.span(r), u = new URLSearchParams({ from, to, tz: -new Date().getTimezoneOffset(), ...base, range: r });
    if (wider.length) u.set('wider', wider.map((x) => { const s = PuddleWhen.span(x); return `${x}:${s.from}-${s.to}`; }).join(','));
    for (const k of ['person', 'project', 'session', 'sub']) if (q[k] != null) u.set(k, q[k]);
    return `/api/work/open?${u}`;
  }
  let mine = null;
  const get = (what, q, base = scope(), opt = {}) => PuddleAsk.get(url(what, q, base), { ...opt, or: mine != null && q.person === mine ? url(what, { ...q, person: 'me' }, base) : null });
  function provider({ only = null, scope: base = scope() } = {}) {
    const subs = new Set(), lives = new Set(), stale = new WeakSet();
    const ask = async (what, q) => {
      const r = await (what === 'open' ? PuddleAsk.get(openUrl(q, base), { tries: q.tries }) : get(what, q, base, { tries: q.tries }));
      if (!r.ok) {
        if (!base.demo && !local() && !document.documentElement.classList.contains('embed') && (r.status === 401 || (r.status === 404 && base.team && what === 'tree' && q.person == null))) PuddleAsk.signIn(r.status);
        throw Object.assign(new Error(`work ${r.status}`), { status: r.status });
      }
      const d = r.data;
      if (d && typeof d === 'object' && r.headers.has('x-puddle-stale')) stale.add(d);
      return d;
    };
    return {
      get keep() { return keep(base, only); },
      stale: (d) => Boolean(d && typeof d === 'object' && stale.has(d)),
      async tree(q) { const d = await ask('tree', q); if (!(only != null && q.person == null && d?.rows)) return d; const x = { ...d, rows: d.rows.filter((y) => y.key === only) }; if (stale.has(d)) stale.add(x); return x; },
      series: (q) => ask('series', q),
      tools: (q) => ask('tools', q),
      why: (q) => ask('explain', q),
      open: (q) => ask('open', q),
      mine: (person) => !base.demo && (local() || (person != null && self() === person)),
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
  function reports(person = null) {
    const base = scope();
    if (local()) return '/api/reports/index';
    if (base.demo) return `/api/demo/releases?${new URLSearchParams(base)}`;
    if (base.team) return `/api/releases/index?${new URLSearchParams(base)}`;
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return null;
    const u = new URLSearchParams(person != null ? { user: person } : {}).toString();
    return `/api/dev/reports${u ? `?${u}` : ''}`;
  }
  function reportsOf(person = null) {
    const url = reports(person);
    return [url, person != null && /\/index\?/.test(url || '') ? `${url}&${new URLSearchParams({ person })}` : null].filter(Boolean);
  }
  function releases({ person, to, from, scope: base = scope() } = {}) {
    const u = new URLSearchParams(base);
    if (person != null) u.set('person', person);
    const q = [u.toString(), from ? globalThis.PuddleBar?.from(from) : ''].filter(Boolean).join('&');
    return `/releases${q ? `?${q}` : ''}${to ? `#p=${encodeURIComponent(to.replace(/^p\|/, ''))}` : ''}`;
  }
  const MINE = 'puddle-person:me';
  const me = (key) => { if (key != null) mine = key; if (!local()) return self(); try { if (key != null) localStorage.setItem(MINE, key); return localStorage.getItem(MINE); } catch { return null; } };
  globalThis.PuddleWorkSite = { provider, keep, href, reports, reportsOf, releases, scope, url, openUrl, get, me };
})();
