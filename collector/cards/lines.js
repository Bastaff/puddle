import { grouped, num, dayExpr } from './count.js';

const isoDay = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);

export default {
  name: 'lines',
  version: 1,
  consumes: ['code_lines'],
  columns: { org: 'TEXT', added: 'BIG', removed: 'BIG' },
  fold: grouped((e) => (e.name === 'code_lines' ? {} : null), (e) => ({ added: parseInt(e.a.added, 10) || 0, removed: parseInt(e.a.removed, 10) || 0 })),
  async read(S, q) {
    const w = q.where('c');
    const rows = await S.all(`SELECT ${dayExpr(q)} d, c.session_id, SUM(added) added, SUM(removed) removed FROM ${q.table} c WHERE ${w.sql} GROUP BY 1, 2`, w.params);
    const projectOf = q.projectOf || await sessionProjects(S, rows.map((r) => r.session_id));
    const by = new Map();
    for (const r of rows) {
      const name = projectOf(r.session_id) || 'Other', p = by.get(name) || by.set(name, { name, added: 0, removed: 0, days: new Map() }).get(name), day = isoDay(Number(r.d));
      const d = p.days.get(day) || p.days.set(day, { day, added: 0, removed: 0 }).get(day);
      d.added += num(r.added); d.removed += num(r.removed); p.added += num(r.added); p.removed += num(r.removed);
    }
    const pin = q.pin || new Set();
    const all = [...by.values()].sort((a, b) => (b.added + b.removed) - (a.added + a.removed));
    const named = all.filter((p) => p.name !== 'Other'), fresh = named.filter((p) => pin.has(p.name)).slice(0, 2);
    const top = [...fresh, ...named.filter((p) => !fresh.includes(p))].slice(0, 5).sort((a, b) => (b.added + b.removed) - (a.added + a.removed)), rest = all.filter((p) => !top.includes(p));
    if (rest.length) {
      const o = { name: 'Other', added: 0, removed: 0, days: new Map() };
      for (const p of rest) { o.added += p.added; o.removed += p.removed; for (const d of p.days.values()) { const x = o.days.get(d.day) || o.days.set(d.day, { day: d.day, added: 0, removed: 0 }).get(d.day); x.added += d.added; x.removed += d.removed; } }
      top.push(o);
    }
    const mine = await S.all(`SELECT c.user_key, SUM(added) added, SUM(removed) removed FROM ${q.table} c WHERE ${w.sql} GROUP BY 1`, w.params);
    return { people: mine.map((r) => ({ user_key: r.user_key, output: { added: num(r.added), removed: num(r.removed) } })), codeLines: top.map((p) => ({ ...p, days: [...p.days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)) })) };
  },
};

export async function sessionProjects(S, sids) {
  const ids = [...new Set(sids.filter(Boolean))], m = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    try { for (const r of await S.all(`SELECT session_id, repo, folder FROM session_contexts WHERE session_id IN (${part.map(() => '?').join(', ')})`, part)) m.set(r.session_id, r.repo || r.folder || null); } catch { return () => null; }
  }
  return (sid) => m.get(sid) || null;
}
