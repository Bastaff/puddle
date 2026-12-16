import { isRun } from '../agents.js';

const RUNS_PROJECT = 'Scripted runs';
const ID_LIKE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

async function clockShare(S, t, w, from, to) {
  const owner = new Map();
  for (const r of await S.all(`SELECT DISTINCT c.user_key, c.session_id FROM ${t} c WHERE ${w.sql}`, w.params)) if (r.session_id != null) owner.set(r.session_id, r.user_key);
  const ids = [...owner.keys()], users = [...new Set(owner.values())].filter((u) => u != null), sum = new Map(), each = [], clock = new Map(), timed = new Set();
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    for (const r of await S.all(`SELECT session_id, q, agent FROM work_q WHERE session_id IN (${part.map(() => '?').join(', ')}) AND q >= ? AND q < ? AND agent > 0`, [...part, from, to])) {
      const k = `${owner.get(r.session_id)}|${Number(r.q)}`;
      sum.set(k, (sum.get(k) || 0) + Number(r.agent)); each.push([r.session_id, Number(r.q), k]);
    }
  }
  for (let i = 0; i < users.length; i += 500) {
    const part = users.slice(i, i + 500);
    for (const r of await S.all(`SELECT user_key, q, agent FROM work_qu WHERE user_key IN (${part.map(() => '?').join(', ')}) AND q >= ? AND q < ?`, [...part, from, to])) { clock.set(`${r.user_key}|${Number(r.q)}`, Number(r.agent) || 0); timed.add(r.user_key); }
  }
  return new Map(each.filter(([sid]) => timed.has(owner.get(sid))).map(([sid, at, k]) => [`${sid}|${at}`, sum.get(k) ? (clock.get(k) || 0) / sum.get(k) : 0]));
}

export default {
  name: 'work',
  reader: true,
  async read(S, q) {
    const now = q.now ?? Date.now(), tz = q.tz || 0, t = q.tableOf('clients'), w = q.where('c');
    const dayStart = Date.parse(new Date(now + Math.round(tz) * 60_000).toISOString().slice(0, 10)) - Math.round(tz) * 60_000;
    let rows;
    try {
      rows = q.contexts
        ? (await S.all(`SELECT DISTINCT c.user_key, c.session_id, s.entrypoint FROM ${t} c LEFT JOIN sessions s ON s.session_id = c.session_id WHERE ${w.sql}`, w.params))
          .flatMap((r) => { const x = q.contexts.get(r.session_id); return x ? [{ ...r, repo: x.repo || null, folder: x.folder || null, title: x.title || null }] : []; })
        : await S.all(`SELECT DISTINCT c.user_key, c.session_id, sc.repo, sc.folder, sc.title, s.entrypoint FROM ${t} c JOIN session_contexts sc ON sc.session_id = c.session_id
        LEFT JOIN sessions s ON s.session_id = c.session_id WHERE ${w.sql}`, w.params);
    } catch { return { projectTime: [], recent: [], people: [] }; }
    rows = rows.flatMap(({ entrypoint, ...r }) => (isRun(entrypoint) ? [{ ...r, repo: null, folder: RUNS_PROJECT }] : !r.repo && ID_LIKE.test(String(r.folder || '')) ? [] : [r]));
    const sids = [...new Set(rows.map((r) => r.session_id))], off = Math.round(tz) * 60_000, q0 = Math.floor(q.from / 900_000) * 900_000;
    const share = await clockShare(S, t, w, q0, q.to).catch(() => new Map());
    const min = new Map(), today = new Map(), last = new Map(), days = new Map();
    for (let i = 0; i < sids.length; i += 500) {
      const part = sids.slice(i, i + 500);
      for (const r of await S.all(`SELECT session_id, q, agent, last FROM work_q WHERE session_id IN (${part.map(() => '?').join(', ')}) AND q >= ? AND q < ?`, [...part, q0, q.to])) {
        const sid = r.session_id, t = Number(r.q), a = (Number(r.agent) || 0) * (share.get(`${sid}|${t}`) ?? 1);
        min.set(sid, (min.get(sid) || 0) + a);
        if (t >= dayStart) today.set(sid, (today.get(sid) || 0) + a);
        if (r.last != null && a > 0) last.set(sid, Math.max(last.get(sid) || 0, Number(r.last)));
        if (a > 0) { const d = new Date(t + off).toISOString().slice(0, 10), m = days.get(sid) || days.set(sid, new Map()).get(sid); m.set(d, (m.get(d) || 0) + a); }
      }
    }
    for (const [sid, m] of days) days.set(sid, [...m]);
    const proj = new Map(), recentBy = new Map();
    for (const r of rows) {
      const name = r.repo || r.folder; if (!name) continue;
      const m = min.get(r.session_id) || 0;
      const p = proj.get(name) || proj.set(name, { name, repo: Boolean(r.repo), minutes: 0, last: 0, by: new Map(), days: new Map() }).get(name);
      p.minutes += m; p.last = Math.max(p.last, last.get(r.session_id) || 0); p.by.set(r.user_key, (p.by.get(r.user_key) || 0) + m);
      for (const [d, v] of days.get(r.session_id) || []) p.days.set(d, (p.days.get(d) || 0) + v);
      const rb = recentBy.get(r.user_key) || recentBy.set(r.user_key, new Map()).get(r.user_key), x = rb.get(name) || rb.set(name, { name, minutes: 0, today: 0, last: 0 }).get(name);
      x.minutes += m; x.today += today.get(r.session_id) || 0; x.last = Math.max(x.last, last.get(r.session_id) || 0);
    }
    const projectTime = [...proj.values()].filter((x) => x.minutes >= 0.5).sort((a, b) => b.minutes - a.minutes).slice(0, 12)
      .map((x) => ({ name: x.name, repo: x.repo, minutes: Math.round(x.minutes), last: x.last, byPerson: [...x.by].filter(([, v]) => v >= 0.5).map(([u, v]) => [u, Math.round(v)]).sort((a, b) => b[1] - a[1]), days: [...x.days].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, v]) => [d, Math.round(v)]) }));
    const seen = new Set();
    const recent = rows.filter((r) => (r.repo || r.folder) && !seen.has(r.session_id) && seen.add(r.session_id))
      .map((r) => ({ user_key: r.user_key, session_id: r.session_id, title: r.title || null, project: r.repo || r.folder, last: last.get(r.session_id) || null, minutes: Math.round(min.get(r.session_id) || 0) }))
      .filter((c) => c.last && c.minutes >= 1).sort((a, b) => b.last - a.last);
    return { projectTime, recent: q.user ? recent.slice(0, q.most || 50) : recent,
      people: [...recentBy].map(([u, m]) => ({ user_key: u, recent: [...m.values()].map((x) => ({ ...x, minutes: Math.round(x.minutes), today: Math.round(x.today * 10) / 10 })).sort((a, b) => b.last - a.last).slice(0, 3) })) };
  },
};
