import { isRun } from '../agents.js';
import { clocks } from './time.js';
import { HELD } from './clients.js';

const RUNS_PROJECT = 'Scripted runs';
const ID_LIKE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

const DAY = 864e5, QUARTER = 900_000;

const END = '\u001e', NONE = new Map(), NOTHING = { min: 0, today: 0, last: 0, days: NONE };
const inOrder = (a, b) => (a.user_key === b.user_key ? (a.session_id < b.session_id ? -1 : a.session_id > b.session_id ? 1 : 0) : (a.user_key ?? '') < (b.user_key ?? '') ? -1 : 1);

async function quarters(S, q, { from, to, users }) {
  const whose = users ? `user_key IN (${users.map(() => '?').join(', ') || 'NULL'})` : 'user_key IS NOT NULL', p = [...(users || []), from, to];
  const work = `FROM work_q WHERE (${whose} OR user_key IS NULL) AND q >= ? AND q < ? AND agent > 0`, packed = S.dialect === 'pg';
  const [rows, clock] = await Promise.all([
    S.all(packed ? `SELECT user_key, string_agg(concat_ws('${END}', q / ${QUARTER}, agent, COALESCE(CAST(last - q AS TEXT), ''), session_id), '${END}') body ${work} GROUP BY user_key` : `SELECT session_id, user_key, q, agent, last ${work}`, p),
    clocks(S, q, from, to, users).catch(() => new Map())]);
  const list = [], add = (sid, u, q, agent, last) => list.push({ sid, u, q, agent, last, x: null, o: null });
  for (const r of rows) {
    const u = r.user_key ?? null;
    if (!packed) { add(r.session_id, u, Number(r.q), Number(r.agent), r.last == null ? null : Number(r.last)); continue; }
    const n = r.body.split(END);
    for (let i = 0; i < n.length; i += 4) { const q = Number(n[i]) * QUARTER; add(n[i + 3], u, q, Number(n[i + 1]), n[i + 2] === '' ? null : q + Number(n[i + 2])); }
  }
  return { list, clock };
}

function shareOut(holds, { list, clock }, off, dayStart) {
  const owner = new Map(), held = new Map(), sums = new Map(), rows = [];
  for (const r of holds) if (r.session_id != null) {
    const u = r.user_key ?? null; owner.set(r.session_id, u ?? owner.get(r.session_id));
    (held.get(u) || held.set(u, new Map()).get(u)).set(r.session_id, { min: 0, today: 0, last: 0, days: NONE });
  }
  for (const r of list) {
    const u = r.u ?? owner.get(r.sid) ?? null, x = held.get(u)?.get(r.sid);
    if (!x) continue;
    const m = sums.get(u) || sums.set(u, new Map()).get(u), o = m.get(r.q);
    if (o) o.held += r.agent; else m.set(r.q, r.o = { held: r.agent, clock: 0 });
    if (o) r.o = o;
    r.u = u; r.x = x; rows.push(r);
  }
  for (const [u, m] of sums) for (const r of clock.get(u) || []) { const o = m.get(r.q); if (o) o.clock = r.agent; }
  for (const { u, x, o, q, agent, last } of rows) {
    const a = agent * (u != null && clock.has(u) ? o.clock / o.held : 1);
    x.min += a;
    if (q >= dayStart) x.today += a;
    if (a > 0) { if (last != null) x.last = Math.max(x.last, last); const d = Math.floor((q + off) / DAY); if (x.days === NONE) x.days = new Map(); x.days.set(d, (x.days.get(d) || 0) + a); }
  }
  return held;
}

async function heldRows(S, q) {
  const kept = await q.kept?.(q, HELD);
  if (!kept) return null;
  const ids = [...new Set(kept.flatMap((r) => r.ids))], known = new Map(), entry = new Map();
  if (ids.length) {
    const [ctx, ses] = await Promise.all([S.all(`SELECT session_id, account_id, repo, folder, title FROM session_contexts WHERE session_id = ANY(CAST(? AS TEXT[])) AND account_id = ANY(CAST(? AS TEXT[]))`, [ids, kept.map((r) => r.user_key)]),
      S.all(`SELECT session_id, entrypoint FROM sessions WHERE session_id = ANY(CAST(? AS TEXT[])) AND entrypoint IS NOT NULL`, [ids])]);
    for (const r of ctx) known.set(`${r.session_id}|${r.account_id}`, r);
    for (const r of ses) entry.set(r.session_id, r.entrypoint);
  }
  return kept.flatMap(({ user_key, ids: mine }) => mine.map((sid) => { const c = known.get(`${sid}|${user_key}`); return { user_key, session_id: sid, known: c ? sid : null, repo: c?.repo ?? null, folder: c?.folder ?? null, title: c?.title ?? null, entrypoint: entry.get(sid) ?? null }; }));
}

export default {
  name: 'work',
  uses: ['clients', 'work_q', 'work_qu'],
  reader: true,
  async read(S, q) {
    const now = q.now ?? Date.now(), tz = q.tz || 0, t = q.tableOf('clients'), w = q.where('c');
    const dayStart = Date.parse(new Date(now + Math.round(tz) * 60_000).toISOString().slice(0, 10)) - Math.round(tz) * 60_000;
    const off = Math.round(tz) * 60_000, q0 = Math.floor(q.from / QUARTER) * QUARTER, sessions = `SELECT DISTINCT c.user_key, c.session_id FROM ${t} c WHERE ${w.sql}`;
    const users = q.user ? [q.user] : q.members || (q.scope ? q.scope.map((m) => m.account_id) : null);
    const spent = quarters(S, q, { from: q0, to: q.to, users });
    spent.catch(() => {});
    let holds, rows;
    try {
      holds = q.contexts
        ? await S.all(`SELECT c.user_key, c.session_id, s.entrypoint FROM (${sessions}) c LEFT JOIN sessions s ON s.session_id = c.session_id`, w.params)
        : await heldRows(S, q) || await S.all(`SELECT c.user_key, c.session_id, sc.session_id known, sc.repo, sc.folder, sc.title, s.entrypoint FROM (${sessions}) c
        LEFT JOIN session_contexts sc ON sc.session_id = c.session_id AND sc.account_id = c.user_key LEFT JOIN sessions s ON s.session_id = c.session_id`, w.params);
      holds.sort(inOrder);
    } catch { return { projectTime: [], recent: [], people: [] }; }
    rows = q.contexts ? holds.flatMap((r) => { const x = q.contexts.get(r.session_id); return x ? [{ ...r, repo: x.repo || null, folder: x.folder || null, title: x.title || null }] : []; })
      : holds.flatMap(({ known, ...r }) => (known == null ? [] : [r]));
    rows = rows.flatMap(({ entrypoint, ...r }) => (isRun(entrypoint) ? [{ ...r, repo: null, folder: RUNS_PROJECT }] : !r.repo && ID_LIKE.test(String(r.folder || '')) ? [] : [r]));
    const owner = new Map(rows.map((r) => [r.session_id, r.user_key])), held = rows.length ? shareOut(holds, await spent, off, dayStart) : new Map();
    const of = (r) => held.get(r.user_key ?? owner.get(r.session_id) ?? null)?.get(r.session_id) || NOTHING;
    const names = new Map(), nameOf = (n) => names.get(n) || names.set(n, new Date(n * DAY).toISOString().slice(0, 10)).get(n);
    const proj = new Map(), recentBy = new Map();
    for (const r of rows) {
      const name = r.repo || r.folder; if (!name) continue;
      const x0 = of(r), m = x0.min;
      const p = proj.get(name) || proj.set(name, { name, repo: Boolean(r.repo), minutes: 0, last: 0, by: new Map(), days: new Map() }).get(name);
      p.minutes += m; p.last = Math.max(p.last, x0.last); p.by.set(r.user_key, (p.by.get(r.user_key) || 0) + m);
      for (const [d, v] of x0.days) p.days.set(d, (p.days.get(d) || 0) + v);
      const rb = recentBy.get(r.user_key) || recentBy.set(r.user_key, new Map()).get(r.user_key), x = rb.get(name) || rb.set(name, { name, minutes: 0, today: 0, last: 0 }).get(name);
      x.minutes += m; x.today += x0.today; x.last = Math.max(x.last, x0.last);
    }
    const projectTime = [...proj.values()].filter((x) => x.minutes >= 0.5).sort((a, b) => b.minutes - a.minutes).slice(0, 12)
      .map((x) => ({ name: x.name, repo: x.repo, minutes: Math.round(x.minutes), last: x.last, byPerson: [...x.by].filter(([, v]) => v >= 0.5).map(([u, v]) => [u, Math.round(v)]).sort((a, b) => b[1] - a[1]), days: [...x.days].sort((a, b) => a[0] - b[0]).map(([d, v]) => [nameOf(d), Math.round(v)]) }));
    const recent = [], seen = new Set();
    for (const r of rows) {
      const x = of(r);
      if (!(r.repo || r.folder) || !x.last || seen.has(x)) continue;
      seen.add(x); recent.push({ user_key: r.user_key, session_id: r.session_id, title: r.title || null, project: r.repo || r.folder, last: x.last, minutes: Math.round(x.min) });
    }
    const latest = recent.filter((c) => c.minutes >= 1).sort((a, b) => b.last - a.last);
    return { projectTime, recent: q.user ? latest.slice(0, q.most || 50) : latest,
      people: [...recentBy].map(([u, m]) => ({ user_key: u, recent: [...m.values()].map((x) => ({ ...x, minutes: Math.round(x.minutes), today: Math.round(x.today * 10) / 10 })).sort((a, b) => b.last - a.last).slice(0, 3) })) };
  },
};
