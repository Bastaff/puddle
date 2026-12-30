export const DAY = 86_400_000;
export const SIDE = 'side';
export const COVERED = 'covered_request';
export const isSide = (e) => e.a.query_source === SIDE;
export const notSide = (J, a = '') => `COALESCE(${J(`${a}attrs_json`, 'query_source')}, '') <> '${SIDE}'`;

export function grouped(dims, measures, { max = [], min = [], first = [] } = {}) {
  return (events) => {
    const by = new Map();
    for (const e of events) {
      const d = dims(e); if (!d) continue;
      const m = measures(e); if (!m) continue;
      const row = { org: e.a['context.org'] ?? null, ...d };
      const k = JSON.stringify(row);
      const o = by.get(k) || by.set(k, { ...row }).get(k);
      for (const [x, v] of Object.entries(m)) {
        if (v == null) continue;
        o[x] = o[x] == null ? v : max.includes(x) ? Math.max(o[x], v) : min.includes(x) ? Math.min(o[x], v) : first.includes(x) ? o[x] : o[x] + v;
      }
    }
    return [...by.values()];
  };
}

export const num = (v) => Number(v) || 0;
export const dayExpr = (q, col = 'c.bucket') => `CAST((${col} + ${Math.round((q.tz || 0) * 60_000)}) / ${DAY} AS INTEGER)`;
export const byUser = (rows, f) => { const m = new Map(); for (const r of rows) { if (!m.has(r.user_key)) m.set(r.user_key, []); m.get(r.user_key).push(f ? f(r) : r); } return m; };
export const people = (m, f) => [...m].map(([user_key, v]) => ({ user_key, ...f(v) }));
