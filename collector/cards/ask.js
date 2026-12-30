import { dayExpr } from './count.js';

const pairs = (o) => Object.entries(o || {});
export const partsOf = (a) => ({ by: pairs(a.by), sum: pairs(a.sum), max: pairs(a.max), set: pairs(a.set), day: pairs(a.day), exact: new Set(a.exact), first: a.first || null });
export const exactSum = (x) => `SUM(CAST(${x} AS NUMERIC))`;
const cond = (a) => (a.where ? `${a.where} AND ` : '');

export function askSql(a, table, w, q, dialect) {
  const p = partsOf(a), keys = ['c.user_key', ...p.by.map(([, x]) => x), ...(a.days ? [dayExpr(q)] : [])], names = ['user_key', ...p.by.map(([k]) => k), ...(a.days ? ['d'] : [])];
  if (p.first) return `SELECT user_key, ${p.first.cols.join(', ')} FROM (SELECT c.user_key, ${p.first.cols.map((c) => `c.${c}`).join(', ')}, ROW_NUMBER() OVER (PARTITION BY c.user_key ORDER BY c.${p.first.most} DESC, c.${p.first.then}) rn FROM ${table} c WHERE ${cond(a)}${w.sql}) x WHERE rn = 1`;
  return `SELECT ${[...keys.map((x, i) => `${x} ${names[i]}`), ...p.sum.map(([k, x]) => `${dialect === 'pg' && p.exact.has(k) ? exactSum(x) : `SUM(${x})`} ${k}`), ...p.max.map(([k, x]) => `MAX(${x}) ${k}`),
    ...p.set.map(([k, [x, when]]) => `COUNT(DISTINCT CASE WHEN ${when} THEN ${x} END) ${k}`), ...p.day.map(([k, when]) => `COUNT(DISTINCT CASE WHEN ${when} THEN ${dayExpr(q)} END) ${k}`)].join(', ')}
    FROM ${table} c WHERE ${cond(a)}${w.sql} GROUP BY ${keys.map((_, i) => i + 1).join(', ')}`;
}

export async function ask(S, q, a) {
  const kept = await q.kept?.(q, a);
  if (kept) return kept;
  const w = q.where('c');
  return S.all(askSql(a, q.tableOf(a.from), w, q, S.dialect), w.params);
}

const rank = (v) => (v == null ? 0 : typeof v === 'number' ? 1 : 2);
const cmp = (a, b) => rank(a) - rank(b) || (a == null ? 0 : a < b ? -1 : a > b ? 1 : 0);
export const sorted = (rows, ...by) => [...rows].sort((a, b) => { for (const k of by) { const d = k[0] === '-' ? cmp(b[k.slice(1)], a[k.slice(1)]) : cmp(a[k], b[k]); if (d) return d; } return 0; });
