import { rollupColumns, promptColumns, taskColumns, TASK_NAMES, QUARTER, ACTIVE_NAMES } from './rollup.js';
import { contextWindow, priceFor } from './pricing.js';
import * as R from './flags.js';
import { asSql } from './sql.js';
import { WINNERS, daySplit, doneDays, pqReady, TOOL_CATEGORY, CATEGORIES } from './fast.js';
import { activeSegments, rhythm } from './forecast.js';
import { workDays, kindDays } from './mework.js';
import { sessionSegments, workTime, resolveHuman, attributeHuman, quarterSpread, workEventCols, toWorkEvent, WORK_NAMES, WINDOW as HUMAN_WINDOW } from './worktime.js';
import { workSegments, workReady, agentRuns, presenceOf, sessionScripted } from './worktable.js';
import { profile, commonFacts } from './insights-text.js';
import { planLabel, planTool, isRun, canonicalClient } from './agents.js';
import { mcpServer } from './cards/features.js';
import { SIDE, notSide } from './cards/count.js';
import linesCard from './cards/lines.js';
import toolsCard, { EDIT_TOOLS } from './cards/worktools.js';
import subsCard from './cards/subagents.js';
import totalsCard from './cards/totals.js';
import nowCard from './cards/presence.js';
import promptsCard, { asked, askedEvent, isCommand } from './cards/prompts.js';
import { union as unionSpans, clip, minus, byQuarter as quartersOf, countedIn, humanLeft, both, recordsOf, waitsOf, linesRow, costRows } from './explain.js';

const CLIENT = `COALESCE(s.entrypoint, s.terminal_type, 'unknown')`;
const HOUR = 3600_000;

const mcpByServer = (m) => {
  for (const [u, list] of m) {
    const by = new Map();
    for (const r of list) {
      const label = r.kind === 'mcp' ? mcpServer(r.label) : r.label, k = `${r.kind}|${label}|${r.agent ?? ''}`, o = by.get(k);
      if (o) o.n = Number(o.n) + Number(r.n); else by.set(k, { ...r, label, n: Number(r.n) });
    }
    m.set(u, [...by.values()].sort((a, b) => b.n - a.n || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)));
  }
  return m;
};

export function scopeClause(scope, alias, S, { ts = 'ts', org = null } = {}) {
  if (!scope.length) return { sql: '1 = 0', params: [] };
  const parts = scope.map((m) => {
    const p = [m.account_id, Math.floor(m.since || 0)];
    const head = `${alias}.user_key = ? AND ${alias}.${ts} >= ?`;
    if (m.all) return { sql: `(${head})`, p };
    const any = [];
    if (m.orgs?.length) { any.push(`${org || S.json(`${alias}.attrs_json`, 'context.org')} IN (${m.orgs.map(() => '?').join(', ')})`); p.push(...m.orgs); }
    const proj = m.projects || [];
    const repos = proj.filter((x) => x.startsWith('repo:')).map((x) => x.slice(5));
    const groups = proj.filter((x) => x.startsWith('group:')).map((x) => x.slice(6) + '/');
    const dirs = proj.filter((x) => x.startsWith('dir:')).map((x) => x.slice(4));
    const conds = [], cp = [];
    if (repos.length) { conds.push(`repo IN (${repos.map(() => '?').join(', ')})`); cp.push(...repos); }
    for (const g of groups) { conds.push(`substr(repo, 1, ${g.length}) = ?`); cp.push(g); }
    if (dirs.length) { conds.push(`(repo IS NULL AND folder IN (${dirs.map(() => '?').join(', ')}))`); cp.push(...dirs); }
    if (conds.length) { any.push(`${alias}.session_id IN (SELECT session_id FROM session_contexts WHERE account_id = ? AND (${conds.join(' OR ')}))`); p.push(m.account_id, ...cp); }
    return any.length ? { sql: `(${head} AND (${any.join(' OR ')}))`, p } : { sql: '1 = 0', p: [] };
  });
  return { sql: `(${parts.map((x) => x.sql).join(' OR ')})`, params: parts.flatMap((x) => x.p) };
}

function baseWhere(f, alias, { model = false, ts = 'ts', org = null } = {}, S = null) {
  const c = [`${alias}.${ts} >= ?`, `${alias}.${ts} < ?`,
    `NOT EXISTS (SELECT 1 FROM excluded_sessions xs WHERE xs.session_id = ${alias}.session_id)`];
  const p = [Math.floor(f.from), Math.ceil(f.to)];
  if (f.user) { c.push(`${alias}.user_key = ?`); p.push(f.user); }
  if (f.members) {
    if (!f.members.length) c.push('1 = 0');
    else { c.push(`${alias}.user_key IN (${f.members.map(() => '?').join(', ')})`); p.push(...f.members); }
  }
  if (f.client) {
    c.push(`${alias}.session_id IN (SELECT s.session_id FROM sessions s WHERE ${CLIENT} = ?)`);
    p.push(f.client);
  }
  if (model && f.model) { c.push(`${alias}.model = ?`); p.push(f.model); }
  if (f.scope) { const sc = scopeClause(f.scope, alias, S, { ts, org }); c.push(sc.sql); p.push(...sc.params); }
  return { sql: c.join(' AND '), params: p };
}

export function parseFilters(q) {
  const now = Date.now();
  const to = Number(q.get('to')) || now;
  const from = Number(q.get('from')) || to - 7 * 24 * HOUR;
  return {
    from, to,
    user: q.get('user') || null,
    client: q.get('client') || null,
    model: q.get('model') || null,
  };
}

export { TOOL_CATEGORY, CATEGORIES };
const laneStep = (span) => (span <= 26 * 36e5 ? 36e5 : span <= 8 * 864e5 ? 4 * 36e5 : 864e5);
const TOK = `COALESCE(input_tokens,0) + COALESCE(output_tokens,0) + COALESCE(cache_read,0) + COALESCE(cache_creation,0)`;

function tzOffset(fallbackMin) {
  const cache = new Map();
  return (ts, tz) => {
    if (!tz) return fallbackMin * 60_000;
    let fmt = cache.get(tz);
    if (fmt === undefined) { try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); } catch { fmt = null; } cache.set(tz, fmt); }
    if (!fmt) return fallbackMin * 60_000;
    const v = Object.fromEntries(fmt.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
    return Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute) - Math.floor(ts / 60_000) * 60_000;
  };
}

const WINDOW = { five: 5 * 3600_000, week: 7 * 864e5, month: 31 * 864e5 };
const startedOver = (r, k, now) => { const reset = r[k + '_reset'] == null ? null : Number(r[k + '_reset']); return reset ? reset <= now : now - Number(r[k + '_ts'] ?? r.ts) > WINDOW[k]; };
const orgOf = (r) => r.org || r.org_hash || '';
export function planAccounts(rows) {
  const known = new Map();
  for (const r of rows) if (orgOf(r)) known.set(planTool(r.agent), Math.max(known.get(planTool(r.agent)) || 0, Number(r.ts)));
  const groups = new Map();
  for (const r of rows) {
    if (!orgOf(r) && known.get(planTool(r.agent)) >= Number(r.ts)) continue;
    const k = `${planTool(r.agent)}|${orgOf(r)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups.values()].map((list) => {
    list.sort((a, b) => Number(b.ts) - Number(a.ts));
    const out = { agent: list[0].agent, label: list.find((r) => r.label)?.label || null, ts: Number(list[0].ts) };
    for (const k of ['five', 'week', 'month']) {
      const r = list.find((x) => x[k + '_pct'] != null);
      Object.assign(out, { [k + '_pct']: r ? r[k + '_pct'] : null, [k + '_reset']: r ? r[k + '_reset'] ?? null : null, [k + '_ts']: r ? Number(r.ts) : null, [k + '_from']: r?.agent || null });
    }
    return out;
  });
}
export function planNow(rows, now = Date.now()) {
  if (!rows || !rows.length) return null;
  const seen = Math.max(...rows.map((r) => Number(r.ts) || 0));
  rows = planAccounts(rows);
  const pick = (k) => {
    let best = null;
    for (const r of rows) {
      if (r[k + '_pct'] == null) continue;
      if (startedOver(r, k, now)) continue;
      const reset = r[k + '_reset'] == null ? null : Number(r[k + '_reset']), v = Number(r[k + '_pct']);
      if (!best || v > best.pct) best = { pct: v, reset: reset && reset > now ? reset : null };
    }
    return best;
  };
  const five = pick('five'), week = pick('week'), month = pick('month');
  if (!rows.some((r) => r.five_pct != null || r.week_pct != null || r.month_pct != null)) return null;
  return { stale: !five && !week && !month, five_pct: five?.pct ?? null, five_reset: five?.reset ?? null, week_pct: week?.pct ?? null, week_reset: week?.reset ?? null,
    month_pct: month?.pct ?? null, month_reset: month?.reset ?? null,
    seen,
    agents: rows.map((r) => ({ agent: r.agent, label: r.label || null, five_ts: r.five_ts, week_ts: r.week_ts, month_ts: r.month_ts, month_from: r.month_from,
      five_pct: r.five_pct == null || startedOver(r, 'five', now) ? null : Number(r.five_pct), five_reset: r.five_reset && Number(r.five_reset) > now ? Number(r.five_reset) : null,
      week_pct: r.week_pct == null || startedOver(r, 'week', now) ? null : Number(r.week_pct), week_reset: r.week_reset && Number(r.week_reset) > now ? Number(r.week_reset) : null,
      month_pct: r.month_pct == null || startedOver(r, 'month', now) ? null : Number(r.month_pct), month_reset: r.month_reset && Number(r.month_reset) > now ? Number(r.month_reset) : null,
      ts: Number(r.ts) })) };
}

export function topConversations(list, n = 8) {
  const all = [...list].sort((a, b) => b.minutes - a.minutes), rest = all.slice(n);
  return { conversations: all.slice(0, n), more: rest.length ? { count: rest.length, minutes: Math.round(rest.reduce((a, c) => a + c.minutes, 0)) } : null };
}

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : null);

export const RUNS_PROJECT = 'Scripted runs';
const ID_LIKE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;
const projectOf = (rows) => ((m) => (sid, user) => m.get(`${sid}|${user}`) || null)(new Map(rows.map((r) => [`${r.session_id}|${r.user_key}`, r.repo || r.folder || null])));

export function makeQueries(db, { now: clock = () => Date.now(), rollup = () => false, fast = (label) => WINNERS.has(label) } = {}) {
  const S = asSql(db);
  const { all, one } = S;
  const workCache = new Map(), pluginCache = new Map(), treeCache = new Map();
  let workAt = null;
  const cardAt = new Map();
  const tablesReady = async () => {
    if (!rollup()) return false;
    if (!workAt || Date.now() - workAt.at > 60_000) workAt = { at: Date.now(), v: workReady(S).catch(() => false) };
    return workAt.v;
  };
  const LINES = `card_lines_v${linesCard.version}`, TOOLS = `card_${toolsCard.name}_v${toolsCard.version}`, SUBS = `card_${subsCard.name}_v${subsCard.version}`, TOTALS = `card_${totalsCard.name}_v${totalsCard.version}`, NOW = `card_${nowCard.name}_v${nowCard.version}`, PROMPTS = `card_${promptsCard.name}_v${promptsCard.version}`;
  const cardReady = async (card) => {
    if (!rollup()) return false;
    let at = cardAt.get(card.name);
    if (!at || Date.now() - at.at > 60_000) cardAt.set(card.name, at = { at: Date.now(), v: one(`SELECT ready FROM card_state WHERE name = ? AND version = ?`, [card.name, card.version]).then((r) => Number(r?.ready) === 1, () => false) });
    return at.v;
  };
  const linesReady = () => cardReady(linesCard);
  const where = (f, alias, opts = {}) => baseWhere(f, alias, opts, S);
  const n = S.count, J = S.json, T = S.time;
  const ASKED = (a = '') => askedEvent(J, a);
  const RC = rollupColumns(S, 'x');
  const RAW = [...Object.entries(RC.dims).filter(([k]) => k !== 'bucket').map(([k, v]) => `${v} AS ${k}`), 'x.ts AS ts', 'x.ts AS max_ts',
    ...Object.entries(RC.measures).filter(([k]) => k !== 'min_ts' && k !== 'max_ts').map(([k, [v]]) => `${v} AS ${k}`)].join(', ');
  const summed = (a) => [...Object.keys(RC.dims).filter((k) => k !== 'bucket').map((k) => `${a}.${k}`), `${a}.bucket AS ts`, `${a}.max_ts`,
    ...Object.keys(RC.measures).filter((k) => k !== 'min_ts' && k !== 'max_ts').map((k) => `${a}.${k}`)].join(', ');
  const SUMMED = summed('r');
  const RAW_AS = [...Object.entries(RC.dims).filter(([k]) => k !== 'bucket').map(([k, v]) => [k, `${v} AS ${k}`]), ['ts', 'x.ts AS ts'], ['max_ts', 'x.ts AS max_ts'],
    ...Object.entries(RC.measures).filter(([k]) => k !== 'min_ts' && k !== 'max_ts').map(([k, [v]]) => [k, `${v} AS ${k}`])];
  const SUM_AS = (a) => RAW_AS.map(([k]) => [k, k === 'ts' ? `${a}.bucket AS ts` : `${a}.${k}`]);
  const narrow = (list, only) => list.filter(([k]) => only.includes(k)).map(([, x]) => x).join(', ');
  const withDays = async (f, labels) => (rollup() && labels.some((l) => fast(l)) && f.members?.length ? { ...f, done: await doneDays(S, f.members, f.from, f.to) } : f);
  const PC = promptColumns(S, 'x');
  const RAWP = [...Object.entries(PC.dims).filter(([k]) => k !== 'bucket').map(([k, v]) => `${v} AS ${k}`), ...Object.entries(PC.measures).map(([k, [v]]) => `${v} AS ${k}`)].join(', ');
  const SUMP = [...Object.keys(PC.dims).filter((k) => k !== 'bucket').map((k) => `r.${k}`), ...Object.keys(PC.measures).map((k) => `r.${k}`)].join(', ');
  const promptSource = (f) => {
    const raw = (from, to) => { const w = where({ ...f, from, to }, 'x'); return { sql: `SELECT ${RAWP} FROM events x WHERE x.prompt_id IS NOT NULL AND ${w.sql}`, params: w.params }; };
    const A = Math.ceil(f.from / QUARTER) * QUARTER, B = Math.floor(f.to / QUARTER) * QUARTER;
    if (!rollup() || A >= B) { const r = raw(f.from, f.to); return { sql: `(${r.sql}) e`, params: r.params }; }
    const head = raw(f.from, A), tail = raw(B, f.to), w = where({ ...f, from: A, to: B }, 'r', { ts: 'bucket', org: 'r.org' });
    return { sql: `(${head.sql} UNION ALL SELECT ${SUMP} FROM prompt_rollup r WHERE ${w.sql} UNION ALL ${tail.sql}) e`, params: [...head.params, ...w.params, ...tail.params] };
  };
  const TC = taskColumns(S, 'x');
  const RAWT = [...Object.entries(TC.dims).filter(([k]) => k !== 'bucket').map(([k, v]) => `${v} AS ${k}`), ...Object.entries(TC.measures).map(([k, [v]]) => `${v} AS ${k}`)].join(', ');
  const SUMT = [...Object.keys(TC.dims).filter((k) => k !== 'bucket').map((k) => `r.${k}`), ...Object.keys(TC.measures).map((k) => `r.${k}`)].join(', ');
  const TASK_IN = TASK_NAMES.map((x) => `'${x}'`).join(', ');
  const taskSource = (f) => {
    const raw = (from, to) => { const w = where({ ...f, from, to }, 'x'); return { sql: `SELECT ${RAWT} FROM events x WHERE x.prompt_id IS NOT NULL AND x.name IN (${TASK_IN}) AND ${w.sql}`, params: w.params }; };
    const A = Math.ceil(f.from / QUARTER) * QUARTER, B = Math.floor(f.to / QUARTER) * QUARTER;
    if (!rollup() || A >= B) { const r = raw(f.from, f.to); return { sql: `(${r.sql}) e`, params: r.params }; }
    const head = raw(f.from, A), tail = raw(B, f.to), w = where({ ...f, from: A, to: B }, 'r', { ts: 'bucket', org: 'r.org' });
    return { sql: `(${head.sql} UNION ALL SELECT ${SUMT} FROM task_rollup r WHERE ${w.sql} UNION ALL ${tail.sql}) e`, params: [...head.params, ...w.params, ...tail.params] };
  };
  const perPrompt = (src) => all(`SELECT e.user_key, e.session_id, e.prompt_id, SUM(e.cost) cost, SUM(CASE WHEN e.part LIKE 'agent:%' THEN e.cost END) agent_cost, SUM(e.agents) agents,
      SUM(CASE WHEN e.part = 'main' THEN e.cache_read END) main_read, SUM(CASE WHEN e.part = 'main' THEN e.calls END) main_calls,
      SUM(CASE WHEN e.part = 'main' THEN COALESCE(e.input, 0) + COALESCE(e.cache_read, 0) + COALESCE(e.cache_creation, 0) END) main_in,
      SUM(COALESCE(e.input, 0) + COALESCE(e.output, 0) + COALESCE(e.cache_read, 0) + COALESCE(e.cache_creation, 0)) tok, SUM(e.calls) calls, MIN(e.min_ts) t0,
      SUM(e.input) inp, SUM(e.output) out, SUM(e.cache_read) cr, SUM(e.cache_creation) cw
    FROM ${src.sql} GROUP BY 1, 2, 3`, src.params);
  const promptPoint = (r) => ({ t: Number(r.t0) || 0, cost: Math.round((Number(r.cost) || 0) * 1000) / 1000, ctx: Number(r.main_calls) ? Math.round(Number(r.main_in) / Number(r.main_calls)) : null,
    tok: Number(r.tok) || 0, calls: Number(r.calls) || 0, agents: Number(r.agents) || 0, u: r.user_key, s: r.session_id,
    inp: Number(r.inp) || 0, out: Number(r.out) || 0, cr: Number(r.cr) || 0, cw: Number(r.cw) || 0 });
  const activeRuns = async (f) => {
    const from = Math.floor(f.from), to = Math.ceil(f.to);
    const plain = !f.client && !f.model && !(f.scope && f.scope.some((m) => !m.all));
    const since = new Map((f.scope || []).map((m) => [m.account_id, Math.floor(m.since || 0)]));
    const segs = plain && await tablesReady()
      ? await workSegments(S, { from, to, members: f.members || (f.scope ? [...since.keys()] : null), user: f.user })
      : await rawSegments(f);
    const out = new Map();
    for (const s of segs) {
      if (s.kind !== 'agent' && s.kind !== 'sub') continue;
      const a = Math.max(s.a, from, since.get(s.user_key) || 0), b = Math.min(s.b, to);
      if (b > a) (out.get(s.user_key) || out.set(s.user_key, []).get(s.user_key)).push({ session: s.session, a, b });
    }
    return out;
  };
  const rawSegments = async (f) => {
    const w = where({ ...f, from: f.from - HUMAN_WINDOW }, 'e');
    const rows = await all(`SELECT e.session_id, ${workEventCols(J)}
      FROM events e WHERE e.session_id IS NOT NULL AND e.name IN (${WORK_NAMES.map((n) => `'${n}'`).join(', ')}) AND ${w.sql}
      ORDER BY e.ts, e.id`, w.params);
    const by = new Map(); for (const r of rows) (by.get(r.session_id) || by.set(r.session_id, []).get(r.session_id)).push(r);
    const out = [];
    for (const [sid, ev] of by) {
      const scripted = await sessionScripted(S, sid);
      for (const x of sessionSegments(ev.map(toWorkEvent), { scripted })) out.push({ ...x, session: sid, user_key: ev.findLast((r) => r.user_key != null)?.user_key ?? null, scripted });
    }
    return out;
  };
  const unionRuns = (list) => {
    const segs = (list || []).filter((x) => x.b > x.a).map((x) => [x.a, x.b]).sort((x, y) => x[0] - y[0]), out = [];
    for (const s1 of segs) { const last = out[out.length - 1]; if (last && s1[0] <= last[1]) last[1] = Math.max(last[1], s1[1]); else out.push([...s1]); }
    return out;
  };
  const sessionTimes = (runs, rows, since = Infinity) => {
    const min = new Map(), last = new Map(), today = new Map(), by = new Map();
    for (const [u, list] of runs || rows || new Map()) for (const r of list) { const k = heldKey(r.session, u); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    for (const [sid, list] of by) {
      const segs = runs ? unionRuns(list) : activeSegments(list);
      min.set(sid, segs.reduce((a, [x, y]) => a + (y - x) / 60_000, 0));
      today.set(sid, segs.reduce((a, [x, y]) => a + Math.max(0, y - Math.max(x, since)) / 60_000, 0));
      last.set(sid, list.reduce((m, x) => Math.max(m, runs ? x.b : Number(x.ts)), 0));
    }
    return { min, last, today };
  };
  const sessionTimesIn = async (f) => {
    return sessionTimes(await activeRuns(f), null);
  };

  const source = (f, { names = null, model = false, cuts = [], rawOnly = false, day = null, edges = false, only = null } = {}) => {
    const nm = (a) => (names ? ` AND ${a}.name IN (${names.map((x) => `'${x}'`).join(', ')})` : '');
    const RAWC = only ? narrow(RAW_AS, only) : RAW, SUMC = (a) => (only ? narrow(SUM_AS(a), only) : a === 'r' ? SUMMED : summed(a));
    const raw = (from, to) => { const w = where({ ...f, from, to }, 'x', { model }); return { sql: `SELECT ${RAWC} FROM events x WHERE ${w.sql}${nm('x')}`, params: w.params }; };
    const A = Math.ceil(f.from / QUARTER) * QUARTER, B = Math.floor(f.to / QUARTER) * QUARTER;
    if (rawOnly || !rollup() || A >= B) { const r = raw(f.from, f.to); return { sql: `(${r.sql}) e`, params: r.params }; }
    const dz = day && fast(day) && !cuts.length ? daySplit(f, f.done, A, B) : null;
    if (dz) {
      const head = raw(f.from, A), tail = raw(B, f.to);
      const wq = where({ ...f, from: A, to: B }, 'r', { model, ts: 'bucket', org: 'r.org' }), wd = where({ ...f, from: A, to: B }, 'd', { model, ts: 'bucket', org: 'd.org' });
      const runs = (a, list) => (list.length ? `(${list.map(() => `(${a}.user_key = ? AND ${a}.bucket >= ? AND ${a}.bucket < ?)`).join(' OR ')})` : '1 = 0');
      return { sql: `(${head.sql} UNION ALL ${tail.sql} UNION ALL SELECT ${SUMC('r')} FROM event_rollup r WHERE ${wq.sql} AND ${runs('r', dz.quarter)}${nm('r')}
        UNION ALL SELECT ${SUMC('d')} FROM event_day d WHERE ${wd.sql} AND ${runs('d', dz.day)}${nm('d')}) e`,
      params: [...head.params, ...tail.params, ...wq.params, ...dz.quarter.flat(), ...wd.params, ...dz.day.flat()] };
    }
    const split = [...new Set(cuts.filter((t) => t % QUARTER !== 0).map((t) => t - (t % QUARTER)))].filter((q) => q >= A && q < B).sort((a, b) => a - b);
    const parts = [raw(f.from, A), ...split.map((q) => raw(q, q + QUARTER)), raw(B, f.to)];
    if (edges) return { sql: `(${parts.map((x) => x.sql).join(' UNION ALL ')}) e`, params: parts.flatMap((x) => x.params), A, B, split };
    const w = where({ ...f, from: A, to: B }, 'r', { model, ts: 'bucket', org: 'r.org' });
    const skip = split.length ? ` AND r.bucket NOT IN (${split.join(', ')})` : '';
    return { sql: `(${parts.map((x) => x.sql).join(' UNION ALL ')} UNION ALL SELECT ${SUMC('r')} FROM event_rollup r WHERE ${w.sql}${nm('r')}${skip}) e`,
      params: [...parts.flatMap((x) => x.params), ...w.params] };
  };

  const LIVE_MS = 10 * 60_000, r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;
  const chunked = async (ids, make) => { const out = []; for (let i = 0; i < ids.length; i += 500) { const part = ids.slice(i, i + 500); out.push(...await make(part, part.map(() => '?').join(', '))); } return out; };
  const whoOf = (f) => f.members || (f.scope ? f.scope.map((m) => m.account_id) : null);
  const kept = (key, make, who = null) => {
    const now = Date.now(); let hit = treeCache.get(key);
    if (!hit || now - hit.at > 30_000) {
      hit = { at: now, who, list: make() }; treeCache.set(key, hit);
      for (const [k, v] of treeCache) if (now - v.at > 30_000 || treeCache.size > 40) treeCache.delete(k); else break;
      hit.list.catch(() => { if (treeCache.get(key) === hit) treeCache.delete(key); });
    }
    return hit.list;
  };
  const EDITS = EDIT_TOOLS.map((x) => `'${x}'`).join(', ');
  const toolKind = (tool, ck, ext) => (tool === 'Bash' ? (ck && ck !== 'other' ? ck : 'commands') : EDIT_TOOLS.includes(tool) ? `edit ${ext && ext !== 'other' ? ext : 'files'}`
    : ['Read', 'Grep', 'Glob'].includes(tool) ? 'read' : /Browser|chrome/.test(tool) ? 'browser' : tool === 'WebFetch' || tool === 'WebSearch' ? 'web' : /Simulator/.test(tool) ? 'simulator' : null);
  const HAS_AID = `e.attrs_json LIKE '%"agent.id"%'`, hasAid = (a) => `${a}.attrs_json LIKE '%"agent.id"%' AND ${J(`${a}.attrs_json`, 'agent.id')} IS NOT NULL`;
  const byQuarter = (f, raw, table, upto = Infinity, starts = true) => {
    const A = Math.ceil(f.from / QUARTER) * QUARTER, B = Math.floor(Math.min(f.to, upto) / QUARTER) * QUARTER;
    const cut = A >= B || !starts ? [] : [...new Set((f.scope || []).map((m) => Math.floor(m.since || 0)).filter((t) => t % QUARTER && t > A && t < B).map((t) => t - (t % QUARTER)))].sort((a, b) => a - b);
    const parts = (A >= B ? [[f.from, f.to]] : [[f.from, A], ...cut.map((q) => [q, q + QUARTER]), [B, f.to]]).filter(([a, b]) => b > a).map(([a, b]) => raw(where({ ...f, from: a, to: b }, 'x')));
    if (A < B) { const w = where({ ...f, from: A, to: B }, 'c', { ts: 'bucket', org: 'c.org' }), t = table(w); parts.push({ sql: `${t.sql}${cut.length ? ` AND c.bucket NOT IN (${cut.join(', ')})` : ''}`, params: t.params }); }
    return { sql: `(${parts.map((x) => x.sql).join(' UNION ALL ')}) e`, params: parts.flatMap((x) => x.params) };
  };
  const askedSource = async (f) => {
    const raw = (w) => ({ sql: `SELECT x.user_key, x.session_id, x.prompt_id, x.ts, x.prompt_length len FROM events x WHERE ${ASKED('x.')} AND ${w.sql}`, params: w.params });
    if (!(await cardReady(promptsCard))) { const r = raw(where(f, 'x')); return { sql: `(${r.sql}) e`, params: r.params }; }
    return byQuarter(f, raw, (w) => ({ sql: `SELECT c.user_key, c.session_id, c.prompt_id, c.ts, c.len FROM ${PROMPTS} c WHERE c.up > 0 AND ${asked('c.')} AND ${w.sql}`, params: w.params }));
  };
  const askedCount = async (f, ...cols) => { const src = await askedSource(f); return all(`SELECT ${cols.join(', ')}, COUNT(*) n FROM ${src.sql} GROUP BY ${cols.map((_, i) => i + 1).join(', ')} ORDER BY ${cols.map((_, i) => i + 1).join(', ')}`, src.params); };
  const askedBy = async (f) => new Map((await askedCount(f, 'e.user_key')).map((r) => [r.user_key, Number(r.n)]));
  const subsKept = new WeakMap();
  const subsOf = (f, base, key, ids) => {
    const m = subsKept.get(base) || subsKept.set(base, new Map()).get(base);
    if (!m.has(key)) {
      const aid = J('e.attrs_json', 'agent.id'), p = cardReady(subsCard).then((on) => chunked(ids, (part, q) => {
        if (on) {
          const src = byQuarter(f, (w) => ({ sql: `SELECT x.session_id, ${J('x.attrs_json', 'agent.id')} id FROM events x WHERE x.name = 'api_request' AND x.session_id IN (${q}) AND ${hasAid('x')} AND ${w.sql}`, params: [...part, ...w.params] }),
            (w) => ({ sql: `SELECT c.session_id, c.agent_id id FROM ${SUBS} c WHERE c.session_id IN (${q}) AND ${w.sql}`, params: [...part, ...w.params] }));
          return all(`SELECT e.session_id, COUNT(DISTINCT e.id) n FROM ${src.sql} GROUP BY 1`, src.params);
        }
        const w = where(f, 'e'); return all(`SELECT e.session_id, COUNT(DISTINCT ${aid}) n FROM events e
        WHERE e.name = 'api_request' AND e.session_id IN (${q}) AND ${HAS_AID} AND ${aid} IS NOT NULL AND ${w.sql} GROUP BY 1`, [...part, ...w.params]); })).then((rs) => new Map(rs.map((r) => [r.session_id, Number(r.n)])));
      m.set(key, p); p.catch(() => { if (m.get(key) === p) m.delete(key); });
    }
    return m.get(key);
  };
  const heldKey = (sid, user) => `${sid}|${user ?? ''}`;
  const heldIn = async (f) => {
    const order = `ORDER BY e.session_id, CASE WHEN e.user_key IS NULL THEN 1 ELSE 0 END, e.user_key`, names = `('user_prompt', 'api_request', 'tool_result')`;
    if (!(await cardReady(totalsCard) && await cardReady(nowCard))) {
      const src = source(f, { names: ['user_prompt', 'api_request', 'tool_result'], only: ['session_id', 'user_key', 'agent', 'name', 'cost', 'tok'] });
      return all(`SELECT e.session_id, e.user_key, MAX(e.agent) agent,
        SUM(CASE WHEN e.name = 'api_request' THEN e.cost ELSE 0 END) cost, SUM(CASE WHEN e.name = 'api_request' THEN e.tok ELSE 0 END) tokens FROM ${src.sql} WHERE e.session_id IS NOT NULL GROUP BY e.session_id, e.user_key ${order}`, src.params);
    }
    const sums = byQuarter(f, (w) => ({ sql: `SELECT x.session_id, x.user_key, CASE WHEN x.name = 'api_request' THEN x.cost_usd END cost, CASE WHEN x.name = 'api_request' THEN ${TOK} END tokens FROM events x WHERE x.session_id IS NOT NULL AND x.name IN ${names} AND ${w.sql}`, params: w.params }),
      (w) => ({ sql: `SELECT c.session_id, c.user_key, c.cost, c.tokens FROM ${TOTALS} c WHERE c.session_id IS NOT NULL AND c.last_active IS NOT NULL AND ${w.sql}`, params: w.params }), Infinity, false);
    const who = byQuarter(f, (w) => ({ sql: `SELECT x.session_id, x.user_key, x.agent FROM events x WHERE x.session_id IS NOT NULL AND x.name IN ${names} AND ${w.sql}`, params: w.params }),
      (w) => ({ sql: `SELECT c.session_id, c.user_key, c.agent FROM ${NOW} c WHERE c.session_id IS NOT NULL AND ${w.sql}`, params: w.params }), Infinity, false);
    const [rows, agents] = await Promise.all([all(`SELECT e.session_id, e.user_key, SUM(e.cost) cost, SUM(e.tokens) tokens FROM ${sums.sql} GROUP BY e.session_id, e.user_key ${order}`, sums.params),
      all(`SELECT e.session_id, e.user_key, MAX(e.agent) agent FROM ${who.sql} GROUP BY e.session_id, e.user_key`, who.params)]);
    const by = new Map(agents.map((r) => [heldKey(r.session_id, r.user_key), r.agent]));
    return rows.map((r) => ({ ...r, agent: by.get(heldKey(r.session_id, r.user_key)) ?? null }));
  };
  const workBase = (f, tz = 0, contexts = null) => kept(JSON.stringify(['base', { ...f, from: Math.floor(f.from / 30_000), to: Math.floor(f.to / 30_000) }, Math.round(tz), ...(contexts ? ['ctx'] : [])]), async () => {
    const off = Math.round(tz) * 60_000;
    const [rows, mine] = await Promise.all([heldIn(f), askedCount(f, 'e.session_id', 'e.user_key')]);
    const askedIn = new Map(mine.map((r) => [heldKey(r.session_id, r.user_key), Number(r.n)]));
    const sessions = new Map(), holders = new Map();
    for (const r of rows) {
      const list = holders.get(r.session_id) || holders.set(r.session_id, []).get(r.session_id), n = { prompts: askedIn.get(heldKey(r.session_id, r.user_key)) || 0, cost: Number(r.cost) || 0, tokens: Number(r.tokens) || 0 };
      if (r.user_key == null && list.length) { const s = list[0]; s.agent ||= r.agent || null; for (const k of Object.keys(n)) s[k] += n[k]; continue; }
      const s = { session: r.session_id, user: r.user_key, agent: r.agent || null, ...n, project: 'Other', title: null, branch: null, minutes: 0, you: 0, last: 0, days: new Set(), qs: [] };
      list.push(s); sessions.set(heldKey(r.session_id, r.user_key), s);
    }
    const ids = [...holders.keys()];
    const ctxOf = (cols) => chunked(ids, (part, m) => all(`SELECT s.session_id, s.entrypoint${cols ? `, sc.account_id, ${cols} FROM sessions s LEFT JOIN session_contexts sc ON sc.session_id = s.session_id` : ' FROM sessions s'} WHERE s.session_id IN (${m})`, part));
    const ctx = contexts ? await ctxOf('').then((rs) => { const ep = new Map(rs.map((r) => [r.session_id, r.entrypoint])); return ids.map((id) => ({ ...contexts.get(id), session_id: id, entrypoint: ep.get(id) })); })
      : await ctxOf('sc.repo, sc.folder, sc.title, sc.branch').catch(() => ctxOf('sc.repo, sc.folder, sc.title')).catch(() => ctxOf(''));
    for (const r of ctx) {
      for (const s of holders.get(r.session_id) || []) {
        if (isRun(r.entrypoint)) s.project = RUNS_PROJECT;
        if (!contexts && r.account_id !== s.user) continue;
        if (!isRun(r.entrypoint)) s.project = r.repo || (r.folder && !ID_LIKE.test(String(r.folder)) ? r.folder : 'Other');
        s.title = r.title || null; s.branch = r.branch || null;
      }
    }
    const users = [...new Set(rows.map((r) => r.user_key).filter((u) => u != null))], q0 = Math.floor(f.from / QUARTER) * QUARTER, um = users.map(() => '?').join(', ');
    const table = Boolean(users.length) && await tablesReady();
    const [wq, wu] = !users.length ? [[], []] : table ? await Promise.all([
      all(`SELECT session_id, user_key, q, you, agent, last FROM work_q WHERE user_key IN (${um}) AND q >= ? AND q < ?`, [...users, q0, f.to]).catch(() => []),
      all(`SELECT user_key, q, you, agent FROM work_qu WHERE user_key IN (${um}) AND q >= ? AND q < ?`, [...users, q0, f.to]).catch(() => [])]) : await (async () => {
      const segs = new Map(), wq = [], wu = [];
      for (const g of await rawSegments({ ...f, from: q0 })) if (g.user_key != null) (segs.get(g.user_key) || segs.set(g.user_key, []).get(g.user_key)).push(g);
      for (const [u, raw] of segs) {
        const list = attributeHuman(resolveHuman(raw, await presenceOf(S, u, q0 - HUMAN_WINDOW, f.to + QUARTER))), by = new Map();
        for (const [q, o] of quarterSpread(list, { from: q0, to: f.to })) wu.push({ user_key: u, q, you: o.you, agent: o.agent });
        for (const g of list) (by.get(g.session) || by.set(g.session, []).get(g.session)).push(g);
        for (const [sid, gs] of by) {
          const last = new Map(); for (const g of gs) for (let q = Math.floor(g.a / QUARTER) * QUARTER; q < g.b; q += QUARTER) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + QUARTER)));
          for (const [q, o] of quarterSpread(gs, { from: q0, to: f.to })) wq.push({ session_id: sid, user_key: u, q, you: o.you, agent: o.agent, last: last.get(q) ?? null });
        }
      }
      return [wq, wu];
    })();
    const sum = new Map(), clockOf = new Map(), people = new Map();
    for (const r of wq) if (Number(r.agent) > 0) { const k = `${r.user_key}|${Number(r.q)}`; sum.set(k, (sum.get(k) || 0) + Number(r.agent)); }
    for (const r of wu) {
      const u = r.user_key, t = Number(r.q), p = people.get(u) || people.set(u, { you: 0, qs: [] }).get(u);
      clockOf.set(`${u}|${t}`, Number(r.agent) || 0); p.you += Number(r.you) || 0; p.qs.push([t, Number(r.agent) || 0, Number(r.you) || 0]);
    }
    for (const r of wq) {
      const s = sessions.get(heldKey(r.session_id, r.user_key)); if (!s) continue;
      const t = Number(r.q), k = `${r.user_key}|${t}`, y = Number(r.you) || 0;
      const a = (Number(r.agent) || 0) * (people.has(r.user_key) ? (sum.get(k) ? (clockOf.get(k) || 0) / sum.get(k) : 0) : 1);
      s.minutes += a; s.you += y; s.qs.push([t, a, y]);
      if (r.last != null && a > 0) s.last = Math.max(s.last, Number(r.last));
      if (a > 0) s.days.add(Math.floor((t + off) / 864e5));
    }
    if (table) for (const m of f.scope || []) {
      const p = !m.all && people.get(m.account_id); if (!p) continue;
      const ys = new Map();
      for (const s of sessions.values()) if (s.user === m.account_id) for (const [t, , y] of s.qs) ys.set(t, (ys.get(t) || 0) + y);
      p.you = [...ys.values()].reduce((a, y) => a + y, 0); p.qs = p.qs.map(([t, a]) => [t, a, ys.get(t) || 0]);
    }
    return { sessions, holders, people };
  }, whoOf(f));

  return {
    sql: S,

    async summary(f) {
      const w = where(f, 'e', { model: true });
      const api = await one(`SELECT ${n(notSide(J))} requests, SUM(cost_usd) cost, SUM(input_tokens) input, SUM(output_tokens) output,
          SUM(cache_read) cache_read, SUM(cache_creation) cache_creation
        FROM events e WHERE name = 'api_request' AND ${w.sql}`, w.params);
      const we = where(f, 'e');
      const ev = await one(`SELECT
          ${n(ASKED())} prompts,
          AVG(CASE WHEN ${ASKED()} THEN prompt_length END) avg_prompt_len,
          ${n(`name = 'tool_result'`)} tool_calls,
          ${n(`name = 'tool_result' AND success = 0`)} tool_failures,
          ${n(`name = 'api_error'`)} api_errors,
          COUNT(DISTINCT CASE WHEN name = 'user_prompt' THEN session_id END) sessions,
          ${n(`source = 'transcript'`)} recovered
        FROM events e WHERE ${we.sql}`, we.params);
      const wm = where(f, 'm');
      const metrics = {};
      for (const r of await all(`SELECT name, type, SUM(value) v FROM metric_points m WHERE ${wm.sql} GROUP BY name, type`, wm.params)) {
        metrics[`${r.name}${r.type ? '.' + r.type : ''}`] = r.v;
      }
      return {
        cost: api.cost || 0,
        requests: api.requests || 0,
        tokens: { input: api.input || 0, output: api.output || 0, cacheRead: api.cache_read || 0, cacheCreation: api.cache_creation || 0 },
        prompts: ev.prompts || 0,
        avgPromptLength: ev.avg_prompt_len ? Math.round(ev.avg_prompt_len) : null,
        toolCalls: ev.tool_calls || 0,
        toolFailures: ev.tool_failures || 0,
        apiErrors: ev.api_errors || 0,
        sessions: ev.sessions || 0,
        recovered: ev.recovered || 0,
        activeSeconds: { user: metrics['active_time.total.user'] || 0, cli: metrics['active_time.total.cli'] || 0 },
        lines: { added: metrics['lines_of_code.count.added'] || 0, removed: metrics['lines_of_code.count.removed'] || 0 },
        commits: metrics['commit.count'] || 0,
        pullRequests: metrics['pull_request.count'] || 0,
      };
    },

    async timeseries(f) {
      const hourly = f.to - f.from <= 48 * HOUR, step = hourly ? HOUR : 24 * HOUR, from = Math.floor(f.from / QUARTER) * QUARTER;
      const bucket = `CAST((ts - ${from}) / ${step} AS INTEGER)`;
      const w = source(f, { names: ['api_request'], model: true });
      const rowsP = all(`SELECT ${bucket} bucket,
          SUM(input) input, SUM(output) output, SUM(cache_read) "cacheRead", SUM(cache_creation) "cacheCreation",
          SUM(cost) cost, SUM(n) requests, COUNT(DISTINCT session_id) sessions
        FROM ${w.sql} GROUP BY bucket ORDER BY bucket`, w.params);
      const [rows, prompts] = await Promise.all([rowsP, askedCount(f, `${bucket} bucket`)]);
      const num = (rs) => rs.map((r) => ({ ...r, bucket: Number(r.bucket) }));
      return { granularity: hourly ? 'hour' : 'day', from, step, rows: num(rows), prompts: num(prompts) };
    },

    async models(f) {
      const w = where(f, 'e', { model: true });
      return all(`SELECT COALESCE(model, 'unknown') model, ${n(notSide(J))} requests, SUM(cost_usd) cost, SUM(${TOK}) tokens
        FROM events e WHERE name = 'api_request' AND ${w.sql} GROUP BY 1 ORDER BY cost DESC NULLS LAST, 1`, w.params);
    },

    async tools(f) {
      const st = source(f, { names: ['tool_result'] });
      const by = new Map();
      for (const r of await all(`SELECT tool_name, SUM(n) calls, SUM(fails) fails FROM ${st.sql} GROUP BY 1`, st.params)) {
        const k = r.tool_name || 'unknown', t = by.get(k) || { tool: k, calls: 0, failures: 0, d: [] };
        t.calls += Number(r.calls) || 0; t.failures += Number(r.fails) || 0; by.set(k, t);
      }
      const w = where(f, 'e');
      for (const r of await all(`SELECT tool_name, duration_ms FROM events e WHERE name = 'tool_result' AND duration_ms IS NOT NULL AND ${w.sql} ORDER BY ts DESC LIMIT 5000`, w.params)) {
        const t = by.get(r.tool_name || 'unknown'); if (t) t.d.push(r.duration_ms);
      }
      const sd = source(f, { names: ['tool_decision'] });
      const dec = await all(`SELECT tool_name, decision, SUM(n) n FROM ${sd.sql} GROUP BY 1, 2`, sd.params);
      const out = [...by.values()].map((t) => {
        t.d.sort((a, b) => a - b);
        return { tool: t.tool, calls: t.calls, failures: t.failures, p50: pct(t.d, 50), p95: pct(t.d, 95), accepted: 0, rejected: 0 };
      });
      for (const d of dec) {
        let r = out.find((x) => x.tool === (d.tool_name || 'unknown'));
        if (!r) { r = { tool: d.tool_name || 'unknown', calls: 0, failures: 0, p50: null, p95: null, accepted: 0, rejected: 0 }; out.push(r); }
        if (/accept/i.test(d.decision || '')) r.accepted += d.n; else r.rejected += d.n;
      }
      return out.sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool));
    },

    async users(f) {
      const w = where(f, 'e');
      return all(`SELECT u.user_key, u.email, u.organization_id, u.last_seen, u.name, u.country, u.timezone, u.first_seen,
          (SELECT MAX(x.ts) FROM events x WHERE x.user_key = u.user_key AND x.name IN ('user_prompt', 'api_request', 'tool_result')) last_active,
          (SELECT sl.five_pct FROM statusline_samples sl JOIN sessions ss ON ss.session_id = sl.session_id
             WHERE ss.user_key = u.user_key AND sl.five_pct IS NOT NULL ORDER BY sl.ts DESC LIMIT 1) five_pct,
          (SELECT sl.week_pct FROM statusline_samples sl JOIN sessions ss ON ss.session_id = sl.session_id
             WHERE ss.user_key = u.user_key AND sl.week_pct IS NOT NULL ORDER BY sl.ts DESC LIMIT 1) week_pct,
          SUM(CASE WHEN e.name = 'api_request' THEN e.cost_usd END) cost,
          SUM(CASE WHEN e.name = 'api_request' THEN ${TOK} END) tokens,
          ${n(ASKED('e.'))} prompts,
          COUNT(DISTINCT e.session_id) sessions
        FROM users u LEFT JOIN events e ON e.user_key = u.user_key AND ${w.sql}
        GROUP BY u.user_key ORDER BY cost DESC NULLS LAST, u.last_seen DESC, u.user_key`, w.params);
    },

    async feed(f, limit = 60) {
      const w = where(f, 'e');
      return all(`SELECT f.*, u.email, s.entrypoint client FROM (
          SELECT e.id, e.ts, e.name, e.tool_name, e.success, e.duration_ms, e.model, e.cost_usd,
            e.input_tokens, e.output_tokens, e.cache_read, e.cache_creation, e.prompt_length, e.decision, e.error, e.user_key, e.session_id, e.source, e.agent, CASE WHEN ${ASKED('e.')} THEN 1 ELSE 0 END asked
          FROM events e WHERE ${w.sql} ORDER BY e.ts DESC, e.id DESC LIMIT ?) f
        LEFT JOIN users u ON u.user_key = f.user_key LEFT JOIN sessions s ON s.session_id = f.session_id
        ORDER BY f.ts DESC, f.id DESC`, [...w.params, limit]);
    },

    async live(f) {
      const now = clock();
      const lf = { ...f, from: Math.max(now - 60 * 60_000, f.floor || 0), to: now + 60_000 };
      const w = where(lf, 'e', { model: true });
      const minute = T('ts', 'minute', { local: true });
      const minutes = await all(`SELECT ${minute} bucket,
          SUM(CASE WHEN name = 'api_request' THEN input_tokens END) input, SUM(CASE WHEN name = 'api_request' THEN output_tokens END) output,
          SUM(CASE WHEN name = 'api_request' THEN cache_read END) "cacheRead", SUM(CASE WHEN name = 'api_request' THEN cache_creation END) "cacheCreation",
          SUM(CASE WHEN name = 'api_request' THEN cost_usd END) cost, ${n(`name = 'api_request' AND ${notSide(J)}`)} requests,
          ${n(ASKED())} prompts, ${n(`name = 'tool_result'`)} tools
        FROM events e WHERE ${w.sql} GROUP BY bucket ORDER BY bucket`, w.params);
      const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
      const wt = where({ ...f, from: midnight.getTime(), to: now + 60_000 }, 'e', { model: true });
      const today = await one(`SELECT SUM(cost_usd) cost, SUM(${TOK}) tokens,
          ${n(notSide(J))} requests FROM events e WHERE name = 'api_request' AND ${wt.sql}`, wt.params);
      const wtp = where({ ...f, from: midnight.getTime(), to: now + 60_000 }, 'e');
      const todayPrompts = (await one(`SELECT COUNT(*) n FROM events e WHERE ${ASKED()} AND ${wtp.sql}`, wtp.params)).n;
      const wa = where({ ...f, from: now - 15 * 60_000, to: now + 60_000 }, 'e');
      const active = await all(`SELECT e.session_id, e.user_key, MAX(e.ts) last_ts, CASE WHEN s.user_key IS NOT DISTINCT FROM e.user_key THEN ${CLIENT} ELSE 'unknown' END client, u.email,
          CASE WHEN s.user_key IS NOT DISTINCT FROM e.user_key THEN s.first_seen ELSE (SELECT MIN(x.ts) FROM events x WHERE x.session_id = e.session_id AND x.user_key IS NOT DISTINCT FROM e.user_key) END first_seen,
          (SELECT model FROM events x WHERE x.session_id = e.session_id AND x.user_key IS NOT DISTINCT FROM e.user_key AND x.name = 'api_request' ORDER BY x.ts DESC LIMIT 1) model,
          (SELECT name || '|' || COALESCE(tool_name, '') FROM events x WHERE x.session_id = e.session_id AND x.user_key IS NOT DISTINCT FROM e.user_key AND x.name IN ('user_prompt', 'api_request', 'tool_result', 'api_error') ORDER BY x.ts DESC, x.id DESC LIMIT 1) last_event
        FROM events e JOIN sessions s ON s.session_id = e.session_id LEFT JOIN users u ON u.user_key = e.user_key
        WHERE e.name IN ('user_prompt', 'api_request', 'tool_result') AND ${wa.sql}
        GROUP BY e.session_id, s.session_id, e.user_key, u.email ORDER BY last_ts DESC LIMIT 12`, wa.params);
      for (const { user_key, ...a } of active.splice(0)) {
        active.push(a);
        Object.assign(a, await one(`SELECT SUM(CASE WHEN name = 'api_request' THEN cost_usd END) cost,
            SUM(CASE WHEN name = 'api_request' THEN ${TOK} END) tokens,
            ${n(ASKED())} prompts, ${n(`name = 'tool_result'`)} tools, ${n(`name = 'api_request' AND ${notSide(J)}`)} requests
          FROM events WHERE session_id = ? AND user_key IS NOT DISTINCT FROM ?`, [a.session_id, user_key]));
      }
      return { minutes, today: { ...today, prompts: todayPrompts }, active, now };
    },

    async insights(f) {
      const w = where(f, 'e');
      const heat = await all(`SELECT ${T('ts', 'dow', { local: true })} AS dow, ${T('ts', 'hourOfDay', { local: true })} AS hour,
          ${n(ASKED())} prompts, ${n(`name = 'api_request' AND ${notSide(J)}`)} requests,
          SUM(CASE WHEN name = 'api_request' THEN ${TOK} END) tokens,
          SUM(CASE WHEN name = 'api_request' THEN cost_usd END) cost
        FROM events e WHERE name IN ('user_prompt', 'api_request') AND ${w.sql} GROUP BY 1, 2 ORDER BY 1, 2`, w.params);

      const promptLengths = (await all(`SELECT prompt_length FROM events e WHERE ${ASKED()} AND prompt_length IS NOT NULL AND ${w.sql} ORDER BY ts, id`, w.params))
        .map((r) => r.prompt_length);

      const wpq = where(f, 'p');
      const turns = (await all(`SELECT p.prompt_id, p.ts start, p.session_id,
          (SELECT MAX(a.ts) FROM events a WHERE a.prompt_id = p.prompt_id AND a.user_key IS NOT DISTINCT FROM p.user_key AND a.name IN ('api_request', 'assistant_response', 'tool_result')) end_ts,
          (SELECT SUM(t.duration_ms) FROM events t WHERE t.prompt_id = p.prompt_id AND t.user_key IS NOT DISTINCT FROM p.user_key AND t.name = 'tool_result') tool_ms,
          (SELECT ${J('a.attrs_json', 'ttft_ms', 'float')} FROM events a WHERE a.prompt_id = p.prompt_id AND a.user_key IS NOT DISTINCT FROM p.user_key AND a.name = 'api_request' ORDER BY a.ts LIMIT 1) ttft_ms,
          (SELECT COUNT(*) FROM events a WHERE a.prompt_id = p.prompt_id AND a.user_key IS NOT DISTINCT FROM p.user_key AND a.name = 'api_request') requests
        FROM events p WHERE ${ASKED('p.')} AND p.prompt_id IS NOT NULL AND ${wpq.sql}
        ORDER BY p.ts, p.id`, wpq.params))
        .filter((t) => t.end_ts && t.end_ts >= t.start)
        .map((t) => {
          const wall = t.end_ts - t.start;
          const tool = Math.min(wall, t.tool_ms || 0);
          return { start: t.start, wall_ms: wall, tool_ms: tool, claude_ms: wall - tool, ttft_ms: t.ttft_ms, requests: t.requests };
        });

      const wm = where(f, 'e', { model: true });
      const ctx = (await all(`SELECT ts, session_id, user_key, model,
          COALESCE(input_tokens,0) + COALESCE(cache_read,0) + COALESCE(cache_creation,0) ctx
        FROM events e WHERE name = 'api_request' AND ${wm.sql}
          AND COALESCE(${J('attrs_json', 'query_source')}, 'main') NOT IN ('compact', '${SIDE}')
        ORDER BY ts, id`, wm.params)).map((r) => ({ ...r, window: contextWindow(r.model) }));
      const bySession = new Map();
      for (const r of ctx) {
        if (!bySession.has(r.session_id)) bySession.set(r.session_id, []);
        bySession.get(r.session_id).push([r.ts, r.ctx, r.window]);
      }
      const sessions = [...bySession.entries()]
        .map(([id, pts]) => ({ session_id: id, last: pts[pts.length - 1][0], points: pts.slice(-200) }))
        .sort((a, b) => b.last - a.last).slice(0, 6);
      for (const s1 of sessions) s1.client = (await one(`SELECT ${CLIENT} client FROM sessions s WHERE s.session_id = ? AND s.user_key IS NOT DISTINCT FROM ?`, [s1.session_id, ctx.findLast((r) => r.session_id === s1.session_id)?.user_key ?? null]))?.client || 'unknown';

      const nowS = Math.floor(clock() / 1000);
      const latest = (col, reset) => one(`SELECT ts, ${col} pct, ${reset} reset FROM statusline_samples
          WHERE ${col} IS NOT NULL AND (${reset} IS NULL OR ${reset} > ?) ORDER BY ts DESC LIMIT 1`, [nowS]);
      const limitTrend = await all(`SELECT ts, five_pct, week_pct FROM statusline_samples
          WHERE (five_pct IS NOT NULL OR week_pct IS NOT NULL) AND ts > ? ORDER BY ts`, [clock() - 7 * 86400_000]);
      const statusline = await one(`SELECT COUNT(*) n, MAX(ts) last FROM statusline_samples`, []);
      for (const s1 of sessions) s1.exact = await one(`SELECT ctx_pct, ctx_size FROM statusline_samples WHERE session_id = ? AND ctx_pct IS NOT NULL ORDER BY ts DESC LIMIT 1`, [s1.session_id]);
      return {
        heat, promptLengths, turns, contextSessions: sessions,
        limits: { five: await latest('five_pct', 'five_reset'), week: await latest('week_pct', 'week_reset'), trend: limitTrend, statusline },
      };
    },

    async timeline(f, bucketMin, tzMin, fit = false) {
      let fitted = false;
      if (fit) {
        const wf = where(f, 'e');
        const first = (await one(`SELECT MIN(ts) t FROM events e WHERE name IN ('api_request', 'user_prompt', 'tool_result') AND ${wf.sql}`, wf.params)).t;
        if (first && f.to - first < 0.6 * (f.to - f.from)) {
          const lead = Math.max(10 * 60_000, 0.08 * (f.to - first));
          const from = Math.max(f.from, Math.min(first - lead, f.to - 30 * 60_000));
          if (from > f.from) { f = { ...f, from: Math.floor(from) }; fitted = true; }
        }
      }
      if (!bucketMin) bucketMin = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].find((m) => (f.to - f.from) / (m * 60_000) <= 120) || 1440;
      const B = Math.max(1, Math.round(bucketMin)) * 60_000, off = Math.round(tzMin || 0) * 60_000;
      const bucket = `(CAST((ts + ${off}) / ${B} AS BIGINT) * ${B} - ${off})`;
      const w = where(f, 'e', { model: true });
      const buckets = await all(`SELECT ${bucket} t,
          SUM(CASE WHEN name = 'api_request' THEN input_tokens END) input, SUM(CASE WHEN name = 'api_request' THEN output_tokens END) output,
          SUM(CASE WHEN name = 'api_request' THEN cache_read END) "cacheRead", SUM(CASE WHEN name = 'api_request' THEN cache_creation END) "cacheCreation",
          SUM(CASE WHEN name = 'api_request' THEN cost_usd END) cost, ${n(`name = 'api_request' AND ${notSide(J)}`)} requests,
          ${n(ASKED())} prompts, ${n(`name = 'tool_result'`)} tools,
          ${n(`(name = 'tool_result' AND success = 0) OR name = 'api_error'`)} fails
        FROM events e WHERE name IN ('api_request', 'user_prompt', 'tool_result', 'api_error') AND ${w.sql}
        GROUP BY 1 ORDER BY 1`, w.params);
      const byUser = await all(`SELECT ${bucket} t, user_key, SUM(${TOK}) tokens
        FROM events e WHERE name = 'api_request' AND ${w.sql} GROUP BY 1, 2 ORDER BY 1, 2`, w.params);
      const we = where(f, 'e');
      const events = await all(`SELECT ts, name, success, user_key, tool_name FROM events e
        WHERE name IN ('user_prompt', 'tool_result', 'api_error') AND ${we.sql} ORDER BY ts, id LIMIT 5000`, we.params);
      const sessions = await all(`SELECT e.session_id, e.user_key, ${CLIENT} client, MIN(e.ts) start, MAX(e.ts) "end",
          ${n(ASKED('e.'))} prompts, ${n(`e.name = 'tool_result'`)} tools,
          SUM(CASE WHEN e.name = 'api_request' THEN e.cost_usd END) cost
        FROM events e JOIN sessions s ON s.session_id = e.session_id
        WHERE e.name IN ('user_prompt', 'api_request', 'tool_result') AND ${we.sql}
        GROUP BY e.session_id, s.session_id, e.user_key ORDER BY start, e.session_id LIMIT 60`, we.params);
      return { bucketMs: B, from: f.from, to: f.to, fitted, buckets, byUser, events, sessions };
    },

    async daysByUser(f, tzMin) {
      const day = T('ts', 'day', { offSec: Math.round(tzMin || 0) * 60 });
      const w = where(f, 'e');
      const src = source(f, { names: ['api_request'] });
      return all(`SELECT ${day} AS day, user_key, SUM(tok) tokens FROM ${src.sql} GROUP BY 1, 2 HAVING SUM(tok) > 0 ORDER BY 1`, src.params);
    },

    async codeLines(f, tzMin, projectOf = () => null, pin = new Set()) {
      const day = T('ts', 'day', { offSec: Math.round(tzMin || 0) * 60 });
      const w = where(f, 'e');
      const rows = await all(`SELECT ${day} AS day, e.session_id, e.user_key, SUM(${J('attrs_json', 'added', 'int')}) added, SUM(${J('attrs_json', 'removed', 'int')}) removed
        FROM events e WHERE e.name = 'code_lines' AND ${w.sql} GROUP BY 1, 2, 3`, w.params);
      const by = new Map();
      for (const r of rows) {
        const name = projectOf(r.session_id, r.user_key) || 'Other', p = by.get(name) || { name, added: 0, removed: 0, days: new Map() };
        const d = p.days.get(r.day) || { day: r.day, added: 0, removed: 0 };
        d.added += Number(r.added) || 0; d.removed += Number(r.removed) || 0; p.days.set(r.day, d);
        p.added += Number(r.added) || 0; p.removed += Number(r.removed) || 0; by.set(name, p);
      }
      const all5 = [...by.values()].sort((a, b) => (b.added + b.removed) - (a.added + a.removed));
      const named = all5.filter((p) => p.name !== 'Other'), fresh = named.filter((p) => pin.has(p.name)).slice(0, 2), top = [...fresh, ...named.filter((p) => !fresh.includes(p))].slice(0, 5).sort((a, b) => (b.added + b.removed) - (a.added + a.removed)), rest = all5.filter((p) => !top.includes(p));
      if (rest.length) {
        const o = { name: 'Other', added: 0, removed: 0, days: new Map() };
        for (const p of rest) { o.added += p.added; o.removed += p.removed; for (const d of p.days.values()) { const x = o.days.get(d.day) || { day: d.day, added: 0, removed: 0 }; x.added += d.added; x.removed += d.removed; o.days.set(d.day, x); } }
        if (rest.some((p) => p.name !== 'Other')) o.rest = rest.map(({ name, added, removed }) => ({ name, added, removed }));
        top.push(o);
      }
      return top.map((p) => ({ ...p, days: [...p.days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)) }));
    },

    async days(f, tzMin) {
      const day = T('ts', 'day', { offSec: Math.round(tzMin || 0) * 60 });
      const w = where(f, 'e');
      const src = source(f, { names: ['user_prompt', 'api_request', 'tool_result'] });
      const [rows, mine] = await Promise.all([all(`SELECT ${day} AS day, SUM(CASE WHEN name = 'tool_result' THEN n ELSE 0 END) tools,
          SUM(CASE WHEN name = 'api_request' THEN tok END) tokens,
          COUNT(DISTINCT CASE WHEN name IN ('user_prompt', 'api_request') THEN session_id END) sessions,
          ${CATEGORIES.map((c) => `SUM(CASE WHEN name = 'tool_result' AND ${TOOL_CATEGORY} = '${c}' THEN n ELSE 0 END) c_${c}`).join(', ')}
        FROM ${src.sql} GROUP BY 1 ORDER BY 1`, src.params), askedCount(f, `${day} AS day`)]);
      const by = new Map(mine.map((r) => [r.day, Number(r.n)]));
      return rows.map(({ day, ...r }) => ({ day, prompts: by.get(day) || 0, ...r }));
    },

    async meWork(f, tzMin) {
      const w = where(f, 'e');
      const rows = await all(`SELECT e.ts, e.session_id, e.name, e.tool_name, ${J('e.attrs_json', 'cmd_kind')} cmd_kind, ${J('e.attrs_json', 'ext')} ext
        FROM events e WHERE e.name IN ('user_prompt', 'api_request', 'tool_result') AND ${w.sql}`, w.params);
      const old = workDays(rows, { tzMin }), time = (await this.workTime(f, tzMin)).all, by = new Map(time.days.map((d) => [d.day, d]));
      const blank = { you: 0, agent: 0, both: 0, agentHours: 0, peak: 0 };
      const days = [...new Set([...old.days.map((d) => d.day), ...by.keys()])].sort().map((k) => {
        const d = old.days.find((x) => x.day === k) || { day: k, kinds: {}, cmd: {}, ext: {} }, t = by.get(k) || blank;
        return { ...d, ...t, day: k, working: t.agent, waiting: t.you };
      });
      return { days, actions: old.actions, time: { you: time.you, agent: time.agent, both: time.both, agentHours: time.agentHours, peak: time.peak, hours: time.hours } };
    },

    async workTime(f, tzMin = 0) {
      const plain = !f.client && !(f.scope && f.scope.some((m) => !m.all));
      let segs;
      if (plain && rollup() && await workReady(S)) {
        const since = new Map((f.scope || []).map((m) => [m.account_id, Math.floor(m.since || 0)]));
        segs = (await workSegments(S, { from: f.from, to: f.to, members: f.members || (f.scope ? [...since.keys()] : null), user: f.user }))
          .map((s) => (since.has(s.user_key) ? { ...s, a: Math.max(s.a, since.get(s.user_key)) } : s)).filter((s) => s.b > s.a);
      } else segs = await rawSegments(f);
      const range = { from: f.from, to: f.to, tzMin }, groups = new Map();
      for (const s of segs) (groups.get(s.user_key) || groups.set(s.user_key, []).get(s.user_key)).push(s);
      for (const [u, list] of groups) groups.set(u, resolveHuman(list, list.some((x) => x.kind === 'youw') ? await presenceOf(S, u, f.from - HUMAN_WINDOW, f.to) : null));
      segs = [...groups.values()].flat();
      const scripted = (list) => workTime(list.filter((s) => s.scripted), range).agent;
      return { all: { ...workTime(segs, range), scripted: scripted(segs) }, byUser: new Map([...groups].map(([u, list]) => [u, { ...workTime(list, range), scripted: scripted(list) }])) };
    },

    async workKinds(f, tzMin) {
      if (!rollup()) return kindDays((await all(`SELECT e.session_id, e.ts, e.name, e.tool_name, 1 n FROM events e WHERE e.name IN ('api_request', 'tool_result') AND ${where(f, 'e').sql}`, where(f, 'e').params)), { tzMin });
      const w = where({ ...f, from: Math.floor(f.from / QUARTER) * QUARTER }, 'r', { ts: 'bucket', org: 'r.org' });
      return kindDays(await all(`SELECT r.session_id, r.bucket ts, r.name, r.tool_name, SUM(r.n) n FROM event_rollup r WHERE r.name IN ('api_request', 'tool_result') AND ${w.sql} GROUP BY 1, 2, 3, 4`, w.params), { tzMin });
    },

    async team(f, tzMin = 0, { single = false, parts = 'all', skip = [] } = {}) {
      f = await withDays(f, ['team.requests', 'team.features', 'team.tools', 'team.hooks', 'team.errors', 'team.asks', 'team.compactions']);
      const core = parts === 'core', skips = new Set(skip);
      const day = T('ts', 'day', { offSec: Math.round(tzMin) * 60 });
      const len = f.to - f.from;
      const w = where(f, 'e');
      const wp = where({ ...f, from: f.from - len, to: f.from }, 'e');
      const users = (await all(`SELECT user_key, email, name, country, timezone, first_seen FROM users ORDER BY first_seen, user_key`, []))
        .filter((u) => !f.members || f.members.includes(u.user_key));
      const per = async (sql, params) => { const m = new Map(); for (const r of await all(sql, params)) m.set(r.user_key, r); return m; };
      const group = async (sql, params) => { const m = new Map(); for (const r of await all(sql, params)) { if (!m.has(r.user_key)) m.set(r.user_key, []); m.get(r.user_key).push(r); } return m; };
      const latestPer = (cols, from, cond, params) => per(`SELECT ${cols} FROM (SELECT ${cols}, ROW_NUMBER() OVER (PARTITION BY user_key ORDER BY ts DESC, id DESC) rn
          FROM ${from} WHERE ${cond}) x WHERE rn = 1`, params);

      const sw = source(f), sp = source({ ...f, from: f.from - len, to: f.from });
      const add = (cond, col = 'n') => `SUM(CASE WHEN ${cond} THEN ${col} ELSE 0 END)`;
      const statSlow = () => per(`SELECT e.user_key,
          COUNT(DISTINCT CASE WHEN name = 'user_prompt' THEN session_id END) sessions,
          ${add(`name = 'api_request'`)} requests,
          ${add(`name = 'api_request' AND sub = 0`)} main_requests,
          SUM(CASE WHEN name = 'api_request' THEN tok END) tokens,
          SUM(CASE WHEN name = 'api_request' THEN cost END) cost,
          SUM(CASE WHEN name = 'api_request' THEN cache_read END) cache_read,
          SUM(CASE WHEN name = 'api_request' THEN input_all END) input_all,
          ${add(`name = 'tool_result'`)} tools, ${add(`name = 'tool_result'`, 'fails')} tool_fail,
          ${add(`name = 'api_error'`)} api_errors,
          ${add(`name = 'tool_decision' AND by_user = 1`)} asks,
          ${add(`name = 'tool_decision' AND by_user = 1 AND decision LIKE '%reject%'`)} rejects,
          ${add(`name = 'tool_decision' AND by_user = 0 AND decision LIKE '%reject%'`)} blocked,
          ${add(`name = 'tool_decision'`)} decisions,
          ${add(`name = 'skill_activated'`)} skills,
          ${add(`name = 'subagent_completed'`)} subagents,
          ${add(`name = 'tool_result' AND tool_name IN ('WebFetch', 'WebSearch')`)} web,
          ${add(`name = 'tool_result' AND tool_name IN ('Edit', 'Write', 'MultiEdit', 'NotebookEdit')`)} edits,
          ${add(`name = 'at_mention'`)} mentions,
          ${add(`name = 'tool_result' AND substr(tool_name, 1, 5) = 'mcp__'`)} mcp,
          ${add(`name = 'compaction'`)} compactions,
          MAX(CASE WHEN name IN ('user_prompt', 'api_request', 'tool_result') THEN max_ts END) last_active,
          COUNT(DISTINCT CASE WHEN name = 'user_prompt' THEN ${day} END) active_days
        FROM ${sw.sql} GROUP BY e.user_key`, sw.params);
      const prevSlow = () => per(`SELECT e.user_key, SUM(CASE WHEN name = 'api_request' THEN tok END) tokens,
          COUNT(DISTINCT CASE WHEN name = 'user_prompt' THEN session_id END) sessions
        FROM ${sp.sql} GROUP BY e.user_key`, sp.params);
      const pqOk = fast('team.totals') && rollup() && f.members?.length && !f.client && !f.user && (!f.scope || f.scope.every((m) => m.all)) ? pqReady(S) : Promise.resolve(false);
      const sumIn = (a, b) => (a == null ? b ?? null : b == null ? a : Number(a) + Number(b));
      const fat = async (g, cols, edgeSql) => {
        const ed = source(g, { edges: true });
        const since = new Map((g.scope || []).map((m) => [m.account_id, Number(m.since) || 0]));
        const who = g.members.map(() => '(q.user_key = ? AND q.bucket >= ?)').join(' OR ');
        const [mid, edge] = await Promise.all([
          ed.A ? all(`SELECT q.user_key, ${Object.entries(cols).map(([k, c]) => `${c === 'last_active' ? 'MAX' : 'SUM'}(q.${c}) ${k}`).join(', ')} FROM person_quarter q
            WHERE (${who}) AND q.bucket >= ? AND q.bucket < ? GROUP BY 1`, [...g.members.flatMap((u) => [u, since.get(u) || 0]), ed.A, ed.B]) : [],
          all(`SELECT e.user_key, ${edgeSql} FROM ${ed.sql} GROUP BY e.user_key`, ed.params)]);
        const m = new Map();
        for (const r of [...mid, ...edge]) {
          const o = m.get(r.user_key);
          if (!o) { m.set(r.user_key, { ...r }); continue; }
          for (const k of Object.keys(cols)) o[k] = k === 'last_active' ? (o[k] == null ? r[k] : r[k] == null ? o[k] : Math.max(Number(o[k]), Number(r[k]))) : sumIn(o[k], r[k]);
        }
        return m;
      };
      const distinct = async (g, cols) => { const s1 = source(g, { names: ['user_prompt'] }); return per(`SELECT e.user_key, ${cols} FROM ${s1.sql} GROUP BY e.user_key`, s1.params); };
      const STAT_COLS = { requests: 'requests', main_requests: 'main_requests', tokens: 'tok', cost: 'cost', cache_read: 'cache_read', input_all: 'input_all',
        tools: 'tools', tool_fail: 'tool_fails', api_errors: 'api_errors', asks: 'asks', rejects: 'rejects', blocked: 'blocked', decisions: 'decisions',
        skills: 'skills', subagents: 'subagents', web: 'c_web', edits: 'c_edit', mentions: 'mentions', mcp: 'mcp', compactions: 'compactions', last_active: 'last_active' };
      const STAT_EDGE = `${add(`name = 'api_request'`)} requests, ${add(`name = 'api_request' AND sub = 0`)} main_requests,
          SUM(CASE WHEN name = 'api_request' THEN tok END) tokens, SUM(CASE WHEN name = 'api_request' THEN cost END) cost,
          SUM(CASE WHEN name = 'api_request' THEN cache_read END) cache_read, SUM(CASE WHEN name = 'api_request' THEN input_all END) input_all,
          ${add(`name = 'tool_result'`)} tools, ${add(`name = 'tool_result'`, 'fails')} tool_fail, ${add(`name = 'api_error'`)} api_errors,
          ${add(`name = 'tool_decision' AND by_user = 1`)} asks, ${add(`name = 'tool_decision' AND by_user = 1 AND decision LIKE '%reject%'`)} rejects,
          ${add(`name = 'tool_decision' AND by_user = 0 AND decision LIKE '%reject%'`)} blocked, ${add(`name = 'tool_decision'`)} decisions,
          ${add(`name = 'skill_activated'`)} skills, ${add(`name = 'subagent_completed'`)} subagents,
          ${add(`name = 'tool_result' AND tool_name IN ('WebFetch', 'WebSearch')`)} web, ${add(`name = 'tool_result' AND tool_name IN ('Edit', 'Write', 'MultiEdit', 'NotebookEdit')`)} edits,
          ${add(`name = 'at_mention'`)} mentions, ${add(`name = 'tool_result' AND substr(tool_name, 1, 5) = 'mcp__'`)} mcp, ${add(`name = 'compaction'`)} compactions,
          MAX(CASE WHEN name IN ('user_prompt', 'api_request', 'tool_result') THEN max_ts END) last_active`;
      const stat$ = (async () => {
        if (!(await pqOk)) return statSlow();
        const [t, d] = await Promise.all([fat(f, STAT_COLS, STAT_EDGE), distinct(f, `COUNT(DISTINCT session_id) sessions, COUNT(DISTINCT ${day}) active_days`)]);
        for (const [u, r] of t) {
          const x = d.get(u);
          r.sessions = x ? Number(x.sessions) : 0; r.active_days = x ? Number(x.active_days) : 0;
        }
        return t;
      })();
      const prev$ = (async () => {
        if (!(await pqOk)) return prevSlow();
        const g = { ...f, from: f.from - len, to: f.from };
        const [t, d] = await Promise.all([fat(g, { tokens: 'tok' }, `SUM(CASE WHEN name = 'api_request' THEN tok END) tokens`),
          distinct(g, 'COUNT(DISTINCT session_id) sessions')]);
        for (const [u, r] of t) { const x = d.get(u); r.sessions = x ? Number(x.sessions) : 0; }
        return t;
      })();
      const sReq = source(f, { names: ['api_request'] });
      const sReqD = source(f, { names: ['api_request'], day: 'team.requests' });
      const models$ = group(`SELECT e.user_key, model, SUM(tok) tokens FROM ${sReqD.sql} GROUP BY 1, 2 ORDER BY 3 DESC, 2`, sReqD.params);
      const effort$ = group(`SELECT e.user_key, COALESCE(effort, 'default') effort, SUM(n) n FROM ${sReqD.sql} GROUP BY 1, 2 ORDER BY 1, 2`, sReqD.params);
      const sPr = source(f, { names: ['user_prompt'] }), sPrReq = source(f, { names: ['user_prompt', 'api_request'] });
      const clients$ = group(`SELECT e.user_key, ${CLIENT} client, COUNT(DISTINCT e.session_id) n FROM ${sPr.sql} JOIN sessions s ON s.session_id = e.session_id
          GROUP BY 1, 2 ORDER BY 3 DESC, 2`, sPr.params);
      const clientNow$ = per(`SELECT user_key, client FROM (SELECT e.user_key, ${CLIENT} client, MAX(e.max_ts) t FROM ${sPrReq.sql} JOIN sessions s ON s.session_id = e.session_id
          GROUP BY 1, 2) x ORDER BY t`, sPrReq.params);
      const effortNow$ = per(`SELECT user_key, effort FROM (SELECT e.user_key, effort, MAX(e.max_ts) t FROM ${sReqD.sql} WHERE effort IS NOT NULL GROUP BY 1, 2) x ORDER BY t`, sReqD.params);
      const ctxRows$ = group(`SELECT e.user_key, e.session_id, e.model, MAX(ctx_max) used, MAX(win_max) win FROM ${sReq.sql} WHERE compact = 0 GROUP BY 1, 2, 3`, sReq.params);
      const contextOf = (k) => {
        const peaks = (ctxRows.get(k) || []).map((r) => Math.min(1, Number(r.used) / (Number(r.win) || contextWindow(r.model)))).filter((x) => x > 0).sort((a, b) => a - b);
        if (!peaks.length) return null;
        return { typical: Math.round(peaks[Math.floor((peaks.length - 1) / 2)] * 100), max: Math.round(peaks[peaks.length - 1] * 100), full: peaks.filter((x) => x >= 0.9).length, sessions: peaks.length,
          fills: peaks.length <= 60 ? peaks.map((x) => Math.round(x * 100)) : Array.from({ length: 60 }, (_, i) => Math.round(peaks[Math.round((i / 59) * (peaks.length - 1))] * 100)) };
      };
      const sNames = source(f, { names: ['skill_activated', 'tool_result', 'subagent_completed'], day: 'team.features' });
      const names$ = skips.has('features') ? Promise.resolve(new Map()) : group(`SELECT e.user_key, CASE name WHEN 'skill_activated' THEN 'skill' WHEN 'tool_result' THEN 'mcp' ELSE 'agent' END kind,
          CASE WHEN name = 'tool_result' THEN tool_name ELSE label END label, e.agent agent, SUM(n) n
          FROM ${sNames.sql} WHERE (name = 'tool_result' AND substr(tool_name, 1, 5) = 'mcp__') OR (name <> 'tool_result' AND label IS NOT NULL) GROUP BY 1, 2, 3, 4`, sNames.params).then(mcpByServer);
      const mem = f.members ? { sql: `user_key IN (${f.members.map(() => '?').join(', ') || 'NULL'})`, p: f.members } : { sql: '1 = 1', p: [] };
      const plugins$ = skips.has('features') ? Promise.resolve(new Map()) : (() => {
        const key = `${mem.p.join(',')}|${Math.floor(f.from / 6e5)}|${Math.floor(f.to / 6e5)}`, hit = pluginCache.get(key);
        if (hit && clock() - hit.at < 600_000) return hit.p;
        const p = group(`SELECT user_key, ${J('attrs_json', 'plugin.name')} label, agent, MAX(ts) ts FROM events
          WHERE name = 'plugin_loaded' AND ts >= ? AND ts < ? AND ${mem.sql} GROUP BY 1, 2, 3 ORDER BY 1, 2`, [Math.floor(f.from), Math.ceil(f.to), ...mem.p]);
        pluginCache.set(key, { at: clock(), p });
        p.catch(() => pluginCache.delete(key));
        if (pluginCache.size > 200) pluginCache.delete(pluginCache.keys().next().value);
        return p;
      })();
      const metricsRaw = (g) => { const w = where(g, 'm'); return { sql: `SELECT m.user_key, m.name, m.type, m.value v FROM metric_points m WHERE ${w.sql}`, params: w.params }; };
      const metrics$ = (async () => {
        const A = Math.ceil(f.from / QUARTER) * QUARTER, B = Math.floor(f.to / QUARTER) * QUARTER;
        const quick = fast('team.metrics') && rollup() && A < B && f.members?.length && !f.client && !f.user
          && (!f.scope || f.scope.every((m) => m.all && (Number(m.since) || 0) % QUARTER === 0)) && await pqReady(S);
        if (!quick) { const r = metricsRaw(f); return group(`SELECT e.user_key, name, type, SUM(v) v FROM (${r.sql}) e GROUP BY 1, 2, 3`, r.params); }
        const since = new Map((f.scope || []).map((m) => [m.account_id, Number(m.since) || 0]));
        const head = metricsRaw({ ...f, to: A }), tail = metricsRaw({ ...f, from: B });
        const who = f.members.map(() => '(q.user_key = ? AND q.bucket >= ?)').join(' OR ');
        return group(`SELECT e.user_key, name, type, SUM(v) v FROM (${head.sql} UNION ALL ${tail.sql}
            UNION ALL SELECT q.user_key, q.name, q.type, q.v FROM metric_quarter q WHERE (${who}) AND q.bucket >= ? AND q.bucket < ?) e GROUP BY 1, 2, 3`,
        [...head.params, ...tail.params, ...f.members.flatMap((u) => [u, since.get(u) || 0]), A, B]);
      })();
      const pfOk = rollup() && f.members?.length && !f.client && !f.user && (!f.scope || f.scope.every((m) => m.all && (Number(m.since) || 0) % QUARTER === 0)) ? pqReady(S) : Promise.resolve(false);
      const facts = async (g) => {
        if (!(await pfOk)) return null;
        const since = new Map((f.scope || []).map((m) => [m.account_id, Number(m.since) || 0]));
        const who = f.members.map(() => '(pf.user_key = ? AND pf.t >= ?)').join(' OR '), wp2 = f.members.flatMap((u) => [u, since.get(u) || 0]);
        const twice = await one(`SELECT 1 x FROM prompt_facts pf WHERE (${who}) AND pf.ups > 1 AND pf.up_max >= ? AND pf.t < ? LIMIT 1`, [...wp2, Math.floor(g.from) - QUARTER, Math.ceil(g.to)]);
        if (twice) return null;
        return { sql: `(SELECT pf.user_key, pf.t AS ts, 1 AS up, pf.prompt_id, pf.ans_max FROM prompt_facts pf WHERE (${who}) AND pf.ups = 1 AND pf.t >= ? AND pf.t < ?) e`, params: [...wp2, Math.floor(g.from), Math.ceil(g.to)] };
      };
      const promptedSlow = (g) => { const src = promptSource(g); return { sql: `(SELECT e.user_key, e.up_min AS ts, e.up FROM ${src.sql} WHERE e.up > 0) e`, params: src.params }; };
      const asked$ = (async () => { const src = await askedSource(f); return all(`SELECT e.user_key, e.prompt_id, e.len FROM ${src.sql}`, src.params); })();
      const askedIds$ = asked$.then((rows) => new Set(rows.map((r) => r.prompt_id)));
      const prompted = async (g) => (fast('team.prompts') && await facts(g)) || promptedSlow(g);
      const days$ = (async () => { const p7 = await askedSource({ ...f, from: clock() - 7 * 86400_000, to: clock() + 60_000 });
        return group(`SELECT e.user_key, ${day} AS day, COUNT(*) prompts FROM ${p7.sql} GROUP BY 1, 2 ORDER BY 1, 2`, p7.params); })();
      const wpp = where(f, 'p');
      const waitsRaw = (extra = '', ps = []) => all(`SELECT p.user_key, MAX(a.ts) - p.ts wall FROM events p JOIN events a ON a.prompt_id = p.prompt_id AND a.user_key IS NOT DISTINCT FROM p.user_key
          AND a.name IN ('api_request', 'assistant_response', 'tool_result')
          WHERE ${ASKED('p.')} AND p.prompt_id IS NOT NULL AND ${wpp.sql}${extra} GROUP BY p.id, p.user_key, p.ts`, [...wpp.params, ...ps]);
      const waits$ = (async () => {
      let waitRows;
      const askedIds = await askedIds$;
      const quickWaits = fast('team.waits') && rollup() ? await facts(f) : null;
      if (!rollup()) waitRows = await waitsRaw();
      else if (quickWaits) waitRows = (await all(`SELECT e.user_key, e.prompt_id, e.ans_max - e.ts wall FROM ${quickWaits.sql} WHERE e.ans_max IS NOT NULL`, quickWaits.params)).filter((r) => askedIds.has(r.prompt_id)).map((r) => ({ user_key: r.user_key, wall: Number(r.wall) }));
      else {
        const sw2 = promptSource(f);
        const per1 = await all(`SELECT p.user_key, p.prompt_id, p.ups, p.t, MAX(q.ans_max) a FROM (SELECT e.user_key, e.prompt_id, SUM(up) ups, MIN(up_min) t FROM ${sw2.sql}
            GROUP BY 1, 2 HAVING SUM(up) > 0) p JOIN prompt_rollup q ON q.prompt_id = p.prompt_id AND q.user_key IS NOT DISTINCT FROM p.user_key GROUP BY p.user_key, p.prompt_id, p.ups, p.t`, sw2.params);
        const twice = per1.filter((r) => Number(r.ups) > 1).map((r) => r.prompt_id);
        waitRows = per1.filter((r) => Number(r.ups) === 1 && r.a != null && askedIds.has(r.prompt_id)).map((r) => ({ user_key: r.user_key, wall: Number(r.a) - Number(r.t) }));
        if (twice.length) waitRows.push(...await waitsRaw(` AND p.prompt_id IN (${twice.map(() => '?').join(', ')})`, twice));
      }
      const waits = new Map(); for (const r of waitRows) { if (!waits.has(r.user_key)) waits.set(r.user_key, []); waits.get(r.user_key).push(r); }
      return waits;
      })();
      const limits$ = per(`SELECT ss.user_key,
          (SELECT sl.five_pct FROM statusline_samples sl JOIN sessions s2 ON s2.session_id = sl.session_id WHERE s2.user_key = ss.user_key AND sl.five_pct IS NOT NULL ORDER BY sl.ts DESC LIMIT 1) five_pct,
          (SELECT sl.week_pct FROM statusline_samples sl JOIN sessions s2 ON s2.session_id = sl.session_id WHERE s2.user_key = ss.user_key AND sl.week_pct IS NOT NULL ORDER BY sl.ts DESC LIMIT 1) week_pct
        FROM (SELECT DISTINCT user_key FROM sessions WHERE ${mem.sql}) ss`, mem.p);
      const planRows = new Map(), planOf = (k) => planNow(planRows.get(k), clock());
      const shares = new Map((f.scope || []).map((m) => [m.account_id, m]));
      const plan$ = (async () => {
      let accRows = []; try { accRows = await all(`SELECT account_id, org_hash, label FROM device_accounts`, []); } catch {  }
      const accName = new Map(accRows.map((r) => [`${r.account_id}|${r.org_hash}`, r.label]));
      for (const r of await all(`SELECT * FROM plan_limits WHERE ts > ?${f.members ? ` AND user_key IN (${f.members.map(() => '?').join(',') || 'NULL'})` : ''}`, [clock() - 8 * 864e5, ...(f.members || [])])) {
        const m = shares.get(r.user_key);
        if (m && !m.all && !(r.org_hash && (m.orgs || []).includes(r.org_hash))) continue;
        const name = accName.get(`${r.user_key}|${r.org_hash}`);
        if (!planRows.has(r.user_key)) planRows.set(r.user_key, []);
        planRows.get(r.user_key).push({ ...r, label: name || planLabel(r.agent) });
      }
      })();

      const sTool = source(f, { names: ['tool_result'], day: 'team.tools' });
      const mix$ = group(`SELECT e.user_key, ${TOOL_CATEGORY} cat, SUM(n) n FROM ${sTool.sql} GROUP BY 1, 2`, sTool.params);
      const size = laneStep(f.to - f.from);
      const wn = where({ ...f, from: clock() - 2 * 86400_000, to: clock() + 60_000 }, 'e');
      const everything = !f.scope || f.scope.every((m) => m.all);
      const latestRowOf = (names, cols) => (async () => {
        const m = new Map();
        const since = clock() - 2 * 86400_000;
        const each = names.map(() => `SELECT * FROM (SELECT user_key, ts, id, ${cols} FROM events WHERE user_key = ? AND name = ? AND ts >= ? ORDER BY ts DESC, id DESC LIMIT 1) x`).join(' UNION ALL ');
        const rows = await Promise.all(f.members.map((u) => all(each, names.flatMap((k) => [u, k, since]))));
        for (const r of rows.flat()) { const b = m.get(r.user_key); if (!b || Number(r.ts) > Number(b.ts) || (Number(r.ts) === Number(b.ts) && Number(r.id) > Number(b.id))) m.set(r.user_key, r); }
        return m;
      })();
      const lastEv$ = f.members && everything ? latestRowOf(['user_prompt', 'api_request', 'tool_result', 'tool_decision'], 'name, tool_name')
        : latestPer('user_key, ts, id, name, tool_name', 'events e', `name IN ('user_prompt', 'api_request', 'tool_result', 'tool_decision') AND ${wn.sql}`, wn.params);
      const wa = where({ ...f, from: clock() - 10 * 60_000, to: clock() + 60_000 }, 'e');
      const active$ = group(`SELECT e.user_key, e.session_id, e.agent, s.entrypoint, MAX(e.ts) ts FROM events e LEFT JOIN sessions s ON s.session_id = e.session_id
          WHERE e.session_id IS NOT NULL AND e.name IN ('user_prompt', 'api_request', 'tool_result', 'tool_decision') AND ${wa.sql} GROUP BY 1, 2, 3, 4`, wa.params);
      const lastTool$ = f.members && everything ? latestRowOf(['tool_result', 'tool_decision'], `tool_name, ${TOOL_CATEGORY} cat`)
        : latestPer('user_key, ts, id, cat, tool_name', `(SELECT e.*, ${TOOL_CATEGORY} cat FROM events e WHERE name IN ('tool_result', 'tool_decision') AND ${wn.sql}) e`, '1 = 1', wn.params);
      const ever = new Map();
      const ever$ = (async () => {
        if (f.members) {
          const probes = f.members.flatMap((u) => ['user_prompt', 'api_request', 'tool_result'].map((k) => one(`SELECT MAX(ts) ts FROM events WHERE user_key = ? AND name = ?`, [u, k]).then((r) => [u, r])));
          for (const [u, r] of await Promise.all(probes)) if (r?.ts != null && Number(r.ts) > (ever.get(u)?.ts || 0)) ever.set(u, { user_key: u, ts: Number(r.ts) });
        } else for (const [k, v] of await per(`SELECT user_key, MAX(ts) ts FROM events WHERE name IN ('user_prompt', 'api_request', 'tool_result') GROUP BY user_key`, [])) ever.set(k, v);
      })();
      const wb = where({ ...f, from: f.from - 28 * 86400_000, to: f.from }, 'e');
      const sb = source({ ...f, from: f.from - 28 * 86400_000, to: f.from });
      const usualSlow = () => per(`SELECT e.user_key, SUM(CASE WHEN name = 'api_request' THEN tok END) tokens,
          COUNT(DISTINCT CASE WHEN name = 'user_prompt' THEN ${day} END) days
        FROM ${sb.sql} GROUP BY e.user_key`, sb.params);
      const usual$ = (async () => {
        if (!(await pqOk)) return usualSlow();
        const g = { ...f, from: f.from - 28 * 86400_000, to: f.from };
        const [t, d] = await Promise.all([fat(g, { tokens: 'tok' }, `SUM(CASE WHEN name = 'api_request' THEN tok END) tokens`),
          distinct(g, `COUNT(DISTINCT ${day}) days`)]);
        for (const [u, r] of t) { const x = d.get(u); r.days = x ? Number(x.days) : 0; }
        return t;
      })();
      const toolStats$ = group(`SELECT e.user_key, tool_name tool, SUM(n) calls, SUM(fails) fails FROM ${sTool.sql} GROUP BY 1, 2 ORDER BY 1, 2`, sTool.params);
      const sStuck = promptSource(f);
      const streaks = new Map();
      const stuck$ = (async () => {
      const own = await askedSource(f);
      const stuckPrompts = (await all(`SELECT prompt_id FROM ${sStuck.sql} WHERE prompt_id IN (SELECT e.prompt_id FROM ${own.sql}) GROUP BY prompt_id HAVING SUM(fails) >= 4 ORDER BY MAX(ans_max) DESC LIMIT 50`, [...sStuck.params, ...own.params])).map((r) => r.prompt_id);
      if (stuckPrompts.length) {
        const rowsS = await all(`SELECT user_key, prompt_id, tool_name, success FROM events WHERE name = 'tool_result' AND prompt_id IN (${stuckPrompts.map(() => '?').join(',')}) ORDER BY prompt_id, ts, id`, stuckPrompts);
        let cur = null, len2 = 0;
        const best = new Map();
        for (const r of rowsS) {
          const k = r.prompt_id + '|' + r.tool_name;
          if (r.success === 0 && cur === k) len2++; else if (r.success === 0) { cur = k; len2 = 1; } else { cur = null; len2 = 0; }
          const b = best.get(r.prompt_id);
          if (len2 >= 4 && (!b || len2 > b.length)) best.set(r.prompt_id, { user: r.user_key, prompt: r.prompt_id, tool: r.tool_name, length: len2 });
        }
        for (const s1 of best.values()) { if (!streaks.has(s1.user)) streaks.set(s1.user, []); streaks.get(s1.user).push(s1); }
      }
      })();
      const sHook = source(f, { names: ['hook_execution_complete'], day: 'team.hooks' });
      const hooks$ = group(`SELECT e.user_key, label name, SUM(n) runs, SUM(hook_err) errors FROM ${sHook.sql} GROUP BY 1, 2 ORDER BY 1, 2`, sHook.params);
      const sErr = source(f, { names: ['api_error'], day: 'team.errors' });
      const apiErr$ = group(`SELECT e.user_key, CAST(label AS INTEGER) code, SUM(n) n FROM ${sErr.sql} GROUP BY 1, 2`, sErr.params);
      const sDec = source(f, { names: ['tool_decision'], day: 'team.asks' });
      const asksBy$ = group(`SELECT e.user_key, tool_name tool, ${add('by_user = 1')} n, ${add(`by_user = 1 AND decision LIKE '%reject%'`)} rej
        FROM ${sDec.sql} GROUP BY 1, 2 ORDER BY 1, 2`, sDec.params);
      const sCmp = source(f, { names: ['compaction'], day: 'team.compactions' });
      const compactAuto$ = per(`SELECT e.user_key, SUM(n) n FROM ${sCmp.sql} WHERE label = 'auto' GROUP BY 1`, sCmp.params);
      const versions$ = group(`SELECT user_key, app_version v FROM sessions WHERE app_version IS NOT NULL AND last_seen > ? GROUP BY 1, 2 ORDER BY 1, 2`, [clock() - 14 * 86400_000]);
      const promptTimes$ = (async () => { const p60 = await prompted({ ...f, from: clock() - 60 * 86400_000, to: clock() + 60_000 });
        return group(`SELECT e.user_key, ts FROM ${p60.sql} ORDER BY ts`, p60.params); })();
      const fb$ = all(`SELECT user_key, kind, verdict, ts FROM (SELECT user_key, kind, verdict, ts,
          ROW_NUMBER() OVER (PARTITION BY user_key, kind ORDER BY ts DESC, id DESC) rn FROM flag_feedback WHERE ts > ?) x WHERE rn = 1`, [clock() - 14 * 86400_000]);
      const fbOf = (u, k) => fb.find((r) => r.user_key === u && r.kind === k);
      const DEFAULT_FAIL = { read: 0.02, edit: 0.05, run: 0.08, web: 0.06, agent: 0.03, mcp: 0.05, other: 0.03 };
      const catOf = (t) => /^(Read|Grep|Glob|LS|NotebookRead)$/.test(t) ? 'read' : /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t) ? 'edit'
        : /^(Bash|BashOutput|KillShell|KillBash|Monitor)$/.test(t) ? 'run' : /^(WebFetch|WebSearch)$/.test(t) ? 'web'
        : /^(Agent|Task|Skill|Workflow)$/.test(t) ? 'agent' : /^mcp(__|_tool$)/.test(String(t)) ? 'mcp' : 'other';
      const lastPrompt$ = (async () => { const p2 = await askedSource({ ...f, from: clock() - 2 * 86400_000, to: clock() + 60_000 });
        return per(`SELECT e.user_key, MAX(ts) ts FROM ${p2.sql} GROUP BY e.user_key`, p2.params); })();

      const sPrompt = promptSource(f);
      const runsBy$ = group(`SELECT e.user_key, e.prompt_id, SUM(up) up, SUM(steps) steps, SUM(fails) fails FROM ${sPrompt.sql} GROUP BY 1, 2`, sPrompt.params);
      const act$ = Promise.all([activeRuns(f), activeRuns({ ...f, from: f.from - len, to: f.from }), null, null]);
      const segsOf = (u) => (runsNow ? unionRuns(runsNow.get(u)) : activeSegments(actRows.get(u) || []));
      const offsetOf = tzOffset(tzMin);
      const hoursOf = (segs, tz) => {
        const h = { total: 0, day: 0, evening: 0, night: 0, weekend: 0, outside: 0 };
        for (let [a, b] of segs) {
          const off = offsetOf(a, tz);
          for (; a < b; a += 60_000) {
            const m = Math.min(1, (b - a) / 60_000), d = new Date(a + off), hr = d.getUTCHours(), wd = d.getUTCDay();
            h.total += m;
            if (wd === 0 || wd === 6) h.weekend += m; else if (hr >= 8 && hr < 19) h.day += m; else if (hr >= 19) h.evening += m; else h.night += m;
          }
        }
        h.outside = h.total - h.day;
        for (const k of Object.keys(h)) h[k] = Math.round(h[k]);
        return h;
      };
      const projectRows$ = skips.has('recent') && core ? Promise.resolve([]) : this.sessionProjects(f);

      const tsrc = taskSource(f);
      const promptRows = [];
      const taskFacts$ = (async () => {
        const m = new Map();
        for (const r of await perPrompt(tsrc)) {
          promptRows.push(r);
          const x = m.get(r.user_key) || { top: null, mainRead: 0, mainCalls: 0 };
          x.mainRead += Number(r.main_read) || 0; x.mainCalls += Number(r.main_calls) || 0;
          const cost = Number(r.cost) || 0;
          if (!x.top || cost > x.top.cost) x.top = { prompt_id: r.prompt_id, cost, agentCost: Number(r.agent_cost) || 0, agents: Number(r.agents) || 0 };
          m.set(r.user_key, x);
        }
        for (const x of m.values()) x.rereadPerCall = x.mainCalls ? x.mainRead / x.mainCalls : 0;
        return m;
      })();
      const [stat, prev, models, effort, clients, clientNow, effortNow, ctxRows, names, plugins, metrics, days, limits, mix, lastEv, lastTool, usual, toolStats, hooks, apiErr, asksBy, compactAuto, versions, promptTimes, fb, lastPrompt, runsBy, projectRows, [runsNow, runsPrev, actRows, prevRows], waits, , , , taskFacts, activeNow, askedRows, askedIds, askedPrev, askedUsual] = await Promise.all([
        stat$, prev$, models$, effort$, clients$, clientNow$, effortNow$, ctxRows$, names$, plugins$, metrics$, days$, limits$, mix$, lastEv$, lastTool$, usual$, toolStats$, hooks$, apiErr$, asksBy$, compactAuto$, versions$, promptTimes$, fb$, lastPrompt$, runsBy$, projectRows$, act$, waits$, plan$, ever$, stuck$, taskFacts$, active$, asked$, askedIds$, askedBy({ ...f, from: f.from - len, to: f.from }), askedBy({ ...f, from: f.from - 28 * 86400_000, to: f.from })]);
      for (const [m, by] of [[prev, askedPrev], [usual, askedUsual]]) for (const [u, r] of m) r.prompts = by.get(u) || 0;
      const askedLens = new Map();
      for (const r of askedRows) { const x = askedLens.get(r.user_key) || askedLens.set(r.user_key, { n: 0, len: 0, lens: 0 }).get(r.user_key); x.n++; if (r.len != null) { x.len += Number(r.len); x.lens++; } }
      const rereads = [...taskFacts.values()].filter((x) => x.mainCalls >= 50).map((x) => x.rereadPerCall).sort((a, b) => a - b);
      const teamTool = new Map();
      for (const rows of toolStats.values()) for (const r of rows) { const t = teamTool.get(r.tool) || { calls: 0, fails: 0 }; t.calls += r.calls; t.fails += r.fails; teamTool.set(r.tool, t); }
      if (f.members) for (const k of [...versions.keys()]) if (!f.members.includes(k)) versions.delete(k);
      const newestOf = (vs) => vs.map((r) => r.v).filter((v) => R.parseVersion(v)).sort((a, b) => { const x = R.parseVersion(a), y = R.parseVersion(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }).pop() || null;
      const teamNewest = newestOf([...versions.values()].flat());

      const med = (a) => { const v = a.filter((x) => x != null && x >= 0).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
      const now = clock();
      const workAll = await this.workTime(f, tzMin), workBy = workAll.byUser;
      const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
      for (const wt of workBy.values()) for (const h of wt.hours) { const L = new Date(h.hour + Math.round(tzMin) * 60_000); heat[(L.getUTCDay() + 6) % 7][L.getUTCHours()] += h.agent; }
      const byHour = Array.from({ length: 24 }, (_, h) => heat.reduce((a, row) => a + row[h], 0));
      const when = { heat, byHour, peakHours: byHour.map((v, h) => [h, v]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([h]) => h) };
      const people = users.map((u) => {
        const s1 = stat.get(u.user_key) || {}, p1 = prev.get(u.user_key) || {};
        const mt = {}; for (const r of metrics.get(u.user_key) || []) mt[`${r.name}${r.type ? '.' + r.type : ''}`] = r.v;
        const nm = (kind) => (names.get(u.user_key) || []).filter((r) => r.kind === kind).map((r) => ({ label: r.label, n: r.n, agent: r.agent }));
        const own = askedLens.get(u.user_key) || { n: 0, len: 0, lens: 0 }, prompts = own.n;
        const row = {
          ...u,
          prompts, sessions: s1.sessions || 0, requests: s1.requests || 0, tokens: s1.tokens || 0, cost: s1.cost || 0,
          prev: { prompts: p1.prompts || 0, tokens: p1.tokens || 0, sessions: p1.sessions || 0 },
          avgPrompt: own.lens ? Math.round(own.len / own.lens) : null,
          autonomy: prompts ? (s1.main_requests || 0) / prompts : null,
          toolsPerPrompt: prompts ? (s1.tools || 0) / prompts : null,
          tools: s1.tools || 0, toolFail: s1.tool_fail || 0, apiErrors: s1.api_errors || 0,
          failRate: s1.tools ? (s1.tool_fail || 0) / s1.tools : null,
          asks: s1.asks || 0, rejects: s1.rejects || 0, blocked: s1.blocked || 0, decisions: s1.decisions || 0,
          autoApproved: s1.decisions ? 1 - ((s1.rejects || 0) + (s1.blocked || 0)) / s1.decisions : null,
          hours: hoursOf(segsOf(u.user_key), u.timezone),
          runs: (() => {
            const r = (runsBy.get(u.user_key) || []).filter((x) => x.up > 0 && askedIds.has(x.prompt_id));
            return { prompts: r.length, long: r.filter((x) => x.steps >= 20).length, chat: r.filter((x) => !x.steps).length,
              smooth: r.filter((x) => !x.fails).length, longest: Math.max(0, ...r.map((x) => x.steps)) };
          })(),
          cacheHit: s1.input_all ? (s1.cache_read || 0) / s1.input_all : null,
          features: { skills: s1.skills || 0, mcp: s1.mcp || 0, subagents: s1.subagents || 0, web: s1.web || 0, edits: s1.edits || 0, mentions: s1.mentions || 0, plugins: (plugins.get(u.user_key) || []).length },
          featureNames: { skills: nm('skill'), mcp: nm('mcp'), subagents: nm('agent'), plugins: (plugins.get(u.user_key) || []).map((r) => ({ label: r.label, agent: r.agent })) },
          compactions: s1.compactions || 0,
          models: (models.get(u.user_key) || []).map((r) => ({ model: r.model, tokens: r.tokens })),
          effort: Object.fromEntries((effort.get(u.user_key) || []).map((r) => [r.effort, r.n])),
          clients: (clients.get(u.user_key) || []).map((r) => ({ client: r.client, sessions: r.n })),
          client: clientNow.get(u.user_key)?.client || null,
          effortNow: effortNow.get(u.user_key)?.effort || null,
          context: contextOf(u.user_key),
          output: { added: mt['lines_of_code.count.added'] || 0, removed: mt['lines_of_code.count.removed'] || 0, commits: mt['commit.count'] || 0, prs: mt['pull_request.count'] || 0 },
          activeTime: { user: mt['active_time.total.user'] || 0, cli: mt['active_time.total.cli'] || 0 },
          days: Object.fromEntries((days.get(u.user_key) || []).map((r) => [r.day, r.prompts])),
          medianWait: med((waits.get(u.user_key) || []).map((r) => r.wall)),
          activeDays: s1.active_days || 0,
          lastActive: s1.last_active || null,
          plan: planOf(u.user_key),
          five_pct: planOf(u.user_key)?.five_pct ?? limits.get(u.user_key)?.five_pct ?? null,
          week_pct: planOf(u.user_key)?.week_pct ?? limits.get(u.user_key)?.week_pct ?? null,
          mix: Object.fromEntries(CATEGORIES.map((c) => [c, (mix.get(u.user_key) || []).find((r) => r.cat === c)?.n || 0])),
          now: {
            lastTs: lastEv.get(u.user_key)?.ts ?? null, last: lastEv.get(u.user_key)?.name ?? null,
            toolTs: lastTool.get(u.user_key)?.ts ?? null, doing: lastTool.get(u.user_key)?.cat ?? null, tool: lastTool.get(u.user_key)?.tool_name ?? null,
            promptTs: lastPrompt.get(u.user_key)?.ts ?? null, everTs: ever.get(u.user_key)?.ts ?? null,
            sessions: (activeNow.get(u.user_key) || []).map((r) => ({ id: r.session_id, agent: r.agent, client: canonicalClient(r.entrypoint) || null, ts: Number(r.ts) })),
          },
        };
        const k = u.user_key;
        const mine = (toolStats.get(k) || []).map((r) => ({ tool: r.tool || 'unknown', calls: r.calls, fails: r.fails }));
        const ref = (tool) => {
          const t = teamTool.get(tool) || { calls: 0, fails: 0 }, me = mine.find((x) => x.tool === tool) || { calls: 0, fails: 0 };
          return ((t.fails - me.fails) + 20 * DEFAULT_FAIL[catOf(tool)]) / ((t.calls - me.calls) + 20);
        };
        const asks = asksBy.get(k) || [];
        const nAsks = asks.reduce((a, r) => a + r.n, 0), nRej = asks.reduce((a, r) => a + r.rej, 0);
        const byStatus = Object.fromEntries((apiErr.get(k) || []).map((r) => [r.code, r.n]));
        const flags = [
          R.quietRule((promptTimes.get(k) || []).map((r) => r.ts), u.timezone, now),
          ...R.failureRules(mine, ref),
          R.stuckRule(streaks.get(k) || []),
          R.hookRule(hooks.get(k) || []),
          ...R.apiErrorRule(byStatus, row.requests),
          R.limitRule(row.five_pct, row.week_pct, row.plan, tzMin),
          R.frictionRule(prompts, asks.map((r) => ({ tool: r.tool, n: r.n }))),
          R.rejectRule(nAsks, nRej),
          R.contextRule(compactAuto.get(k)?.n || 0, row.sessions),
          R.heavyRule({ prompts, tokens: row.tokens }, usual.get(k)),
          ...R.taskRules(taskFacts.get(k), rereads),
          R.versionRule(newestOf(versions.get(k) || []), teamNewest, [...versions.keys()].length),
          R.reportRule(f.setup?.byUser?.get(k)?.report?.reported, (promptTimes.get(k) || []).map((r) => Number(r.ts)), now),
          ...(f.setup ? R.setupRules(f.setup.byUser?.get(k), row, { latest: f.setup.latest, now, tzMin }) : []),
        ].filter(Boolean);
        row.hiddenFlags = flags.filter((fl) => fbOf(k, fl.kind)?.verdict === 'no').map((fl) => fl.kind);
        const shown = flags.filter((fl) => fbOf(k, fl.kind)?.verdict !== 'no')
          .map((fl) => ({ ...fl, acknowledged: fbOf(k, fl.kind)?.verdict === 'yes' }))
          .sort((a, b) => (a.acknowledged - b.acknowledged) || R.LEVEL_RANK[a.level] - R.LEVEL_RANK[b.level]);
        row.flags = shown;
        const mac = f.setup?.byUser?.get(k);
        row.mac = mac?.alive ? { alive: mac.alive, gone: mac.gone || null } : null;
        row.topTools = [...mine].sort((a, b) => b.calls - a.calls).slice(0, 4).map((r) => ({ tool: r.tool, calls: r.calls, fails: r.fails, cat: catOf(r.tool) }));
        const wt = workBy.get(k);
        row.work = { you: wt?.you || 0, agent: wt?.agent || 0, agentHours: wt?.agentHours || 0, both: wt?.both || 0, peak: wt?.peak || 0, scripted: wt?.scripted || 0, days: (wt?.days || []).map((d) => [d.day, d.agent, d.you]) };
        row.activeMinutes = wt ? wt.agent : row.hours.total;
        row.today = (() => {
          const L = (t) => new Date(t + Math.round(tzMin) * 60_000), dayOf = (t) => L(t).toISOString().slice(0, 10), td = dayOf(now);
          const byHour = Array(24).fill(0), you = Array(24).fill(0), typ = Array(24).fill(0), typY = Array(24).fill(0), past = new Set();
          for (const h of wt?.hours || []) { const d = dayOf(h.hour), hr = L(h.hour).getUTCHours(); if (d === td) { byHour[hr] += h.agent; you[hr] += h.you; } else if (h.agent > 0 || h.you > 0) { typ[hr] += h.agent; typY[hr] += h.you; past.add(d); } }
          const n = past.size, minutes = Math.round(byHour.reduce((x, v) => x + v, 0));
          return { minutes, you: Math.round(you.reduce((x, v) => x + v, 0)), byHour: byHour.map(Math.round), youByHour: you.map(Math.round), usual: n ? Math.round(typ.reduce((x, v) => x + v, 0) / n) : 0, typicalDay: typ.map((v) => (n ? Math.round(v / n) : 0)), usualYou: n ? Math.round(typY.reduce((x, v) => x + v, 0) / n) : 0, typicalYou: typY.map((v) => (n ? Math.round(v / n) : 0)) };
        })();
        row.profile = profile(row);
        return row;
      });
      const common = commonFacts(people);
      if (common.size) for (const p of people) p.profile = profile(p, { common });
      const worked = (p) => p.sessions > 0 || p.tokens > 0, active = people.filter(worked);
      const sum = (k, arr = people) => arr.reduce((a, p) => a + (k(p) || 0), 0);
      const fbWhere = f.members ? `WHERE user_key IN (${f.members.map(() => '?').join(',') || 'NULL'})` : '';
      const dayStart = Date.parse(new Date(now + Math.round(tzMin) * 60_000).toISOString().slice(0, 10)) - Math.round(tzMin) * 60_000;
      const { min: sessionMin, last: sessionLast, today: sessionToday } = sessionTimes(runsNow, actRows, dayStart);
      const projMap = new Map();
      for (const r of projectRows) {
        const name = r.repo || (r.folder ? r.folder : null); if (!name) continue;
        const pr = projMap.get(name) || { name, repo: Boolean(r.repo), minutes: 0, sessions: 0, people: new Set(), conversations: [] };
        const at = heldKey(r.session_id, r.user_key), m = sessionMin.get(at) || 0;
        pr.minutes += m; pr.sessions++; pr.people.add(r.user_key);
        pr.conversations.push({ title: r.title || null, user_key: r.user_key, minutes: Math.round(m), today: sessionToday.get(at) || 0, last: sessionLast.get(at) || null });
        projMap.set(name, pr);
      }
      const recentBy = new Map();
      for (const pr of projMap.values()) for (const c of pr.conversations) {
        const m = recentBy.get(c.user_key) || recentBy.set(c.user_key, new Map()).get(c.user_key), x = m.get(pr.name) || { name: pr.name, minutes: 0, today: 0, last: 0 };
        x.minutes += c.minutes; x.today += c.today; x.last = Math.max(x.last, c.last || 0); m.set(pr.name, x);
      }
      for (const p of people) p.recent = [...(recentBy.get(p.user_key)?.values() || [])].map((x) => ({ ...x, today: Math.round(x.today * 10) / 10 })).sort((a, b) => b.last - a.last).slice(0, 3);
      const projectOfSession = projectOf(projectRows);
      const seriesOf = new Map();
      for (const r of promptRows) { const n = projectOfSession(r.session_id, r.user_key); if (!n || !askedIds.has(r.prompt_id)) continue; if (!seriesOf.has(n)) seriesOf.set(n, []); seriesOf.get(n).push(promptPoint(r)); }
      const byPersonOf = (cs) => { const m = new Map(); for (const c of cs) m.set(c.user_key, (m.get(c.user_key) || 0) + c.minutes); return [...m].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]); };
      const all$ = [...projMap.values()].map((x) => ({ ...x, minutes: Math.round(x.minutes), people: [...x.people], byPerson: byPersonOf(x.conversations), last: Math.max(0, ...x.conversations.map((c) => c.last || 0)),
        series: (seriesOf.get(x.name) || []).sort((a, b) => a.t - b.t).slice(-40).map(({ inp, out, cr, cw, ...pt }) => pt), ...topConversations(x.conversations) }));
      const shown = new Set();
      if (single) for (const x of [...all$].sort((a, b) => b.last - a.last).slice(0, 6)) shown.add(x.name);
      else for (const u of new Set(projectRows.map((r) => r.user_key))) {
        const last = (x) => Math.max(0, ...x.conversations.filter((c) => c.user_key === u).map((c) => c.last || 0));
        for (const x of all$.filter((x) => x.people.includes(u)).sort((a, b) => last(b) - last(a)).slice(0, 3)) shown.add(x.name);
      }
      const projects = all$.filter((x) => shown.has(x.name)).sort((a, b) => b.last - a.last);
      const seenConv = new Set(), seenPerson = new Set();
      const at = (r) => heldKey(r.session_id, r.user_key), convs = projectRows.filter((r) => (r.repo || r.folder) && !seenConv.has(at(r)) && seenConv.add(at(r)))
        .map((r) => ({ user_key: r.user_key, session_id: r.session_id, title: r.title || null, project: r.repo || r.folder, last: sessionLast.get(at(r)) || null, minutes: Math.round(sessionMin.get(at(r)) || 0) }))
        .filter((c) => c.last && c.minutes >= 1).sort((a, b) => b.last - a.last);
      const recent = single ? convs.slice(0, 5) : convs.filter((c) => !seenPerson.has(c.user_key) && seenPerson.add(c.user_key));
      const cal = { ...f, from: Math.min(f.from, clock() - 366 * 864e5), to: Math.max(f.to, clock() + 60_000) };
      const prevMinutes = (runsPrev ? [...runsPrev.values()].map(unionRuns) : [...prevRows.values()].map((rows) => activeSegments(rows)))
        .reduce((a, segs) => a + segs.reduce((x, [p, q]) => x + (q - p) / 60_000, 0), 0);
      const dayOf = (t) => new Date(t + Math.round(tzMin || 0) * 60_000).toISOString().slice(0, 10);
      const daysOf = (cs) => { const m = new Map(); for (const c of cs) if (c.last && c.minutes > 0) { const k = dayOf(c.last); m.set(k, (m.get(k) || 0) + c.minutes); } return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)); };
      const kw = where(f, 'e'), traitRows = await all(`SELECT e.user_key, e.session_id, e.ts, COALESCE(${J('e.attrs_json', 'prompt.mode')}, ${J('e.attrs_json', 'permission_mode')}) mode, COALESCE(${J('e.attrs_json', 'prompt.images')}, ${J('e.attrs_json', 'images')}) images, ${J('e.attrs_json', 'prompt.command')} command, ${J('e.attrs_json', 'prompt.source')} source, CASE WHEN ${ASKED('e.')} THEN 1 ELSE 0 END asked, ${J('e.attrs_json', 'prompt.interrupted')} interrupted, ${J('e.attrs_json', 'prompt.queued')} queued, e.prompt_length len, e.prompt_id pid FROM events e WHERE e.name = 'user_prompt' AND ${kw.sql} ORDER BY e.session_id, e.ts`, kw.params);
      const pcost = new Map((await all(`SELECT e.prompt_id pid, SUM(e.cost_usd) c FROM events e WHERE e.name = 'api_request' AND e.prompt_id IS NOT NULL AND ${kw.sql} GROUP BY e.prompt_id`, kw.params)).map((r) => [r.pid, Number(r.c) || 0]));
      const tokRows = await all(`SELECT e.user_key, e.agent, e.model, e.ts, COALESCE(e.input_tokens, 0) fresh, COALESCE(e.cache_read, 0) rd, COALESCE(e.cache_creation, 0) wr, COALESCE(e.output_tokens, 0) out, COALESCE(CAST(${J('e.attrs_json', 'thinking_tokens')} AS INTEGER), CAST(${J('e.attrs_json', 'reasoning_tokens')} AS INTEGER), 0) think, COALESCE(e.cost_usd, 0) cost FROM events e WHERE e.name = 'api_request' AND ${kw.sql}`, kw.params);
      const TK = ['fresh', 'read', 'write', 'output', 'thinking'], tz0 = () => ({ calls: 0, tok: Object.fromEntries(TK.map((k) => [k, 0])), cost: { fresh: 0, read: 0, write: 0, output: 0 } });
      const tAll = tz0(), tAgent = new Map(), tModel = new Map(), tPerson = new Map(), tDay = new Map();
      for (const r of tokRows) {
        const t = { fresh: Number(r.fresh), read: Number(r.rd), write: Number(r.wr), output: Number(r.out), thinking: Math.min(Number(r.think) || 0, Number(r.out)) };
        const pr = priceFor(r.model, Number(r.ts)), [, pin, pout, prd] = pr || [null, 0, 0, 0];
        const raw = { fresh: t.fresh * pin, read: t.read * prd, write: t.write * pin * 1.25, output: t.output * pout }, rs = raw.fresh + raw.read + raw.write + raw.output, c = Number(r.cost) || 0;
        const k = rs > 0 && c > 0 ? c / rs : 1e-6;
        for (const m of [tAll, tAgent.get(r.agent) || tAgent.set(r.agent, tz0()).get(r.agent), tModel.get(r.model || '?') || tModel.set(r.model || '?', tz0()).get(r.model || '?'), tPerson.get(r.user_key) || tPerson.set(r.user_key, tz0()).get(r.user_key), tDay.get(dayOf(Number(r.ts))) || tDay.set(dayOf(Number(r.ts)), tz0()).get(dayOf(Number(r.ts)))]) {
          m.calls++; for (const x of TK) m.tok[x] += t[x]; for (const x of ['fresh', 'read', 'write', 'output']) m.cost[x] += raw[x] * k;
        }
      }
      const tokenMix = { ...tAll, byAgent: [...tAgent].sort((a, b) => (a[0] < b[0] ? -1 : 1)), byModel: [...tModel].sort((a, b) => b[1].calls - a[1].calls || (a[0] < b[0] ? -1 : 1)), byPerson: [...tPerson].sort((a, b) => (a[0] < b[0] ? -1 : 1)), byDay: [...tDay].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
      const LBIN = [80, 300, 1000, 4000], lbin = (n) => { const i = LBIN.findIndex((b) => n <= b); return i < 0 ? 4 : i; }, TR = ['plan', 'image', 'opener', 'interrupt', 'queued'];
      const tw = () => ({ n: 0, known: 0, len: [0, 0, 0, 0, 0], lens: [], plan: 0, image: 0, command: 0, sent: 0, scheduled: 0, opener: 0, interrupt: 0, queued: 0, gaps: [], tl: Object.fromEntries(TR.map((k) => [k, []])), cost: { plan: [0, 0], other: [0, 0] } });
      const trAll = tw(), trBy = new Map(), opened = new Map(), openedBy = new Set();
      for (const r of traitRows) {
        const n = r.len == null ? null : Number(r.len), prevTs = opened.get(r.session_id); opened.set(r.session_id, Number(r.ts));
        const own = trBy.get(r.user_key) || trBy.set(r.user_key, tw()).get(r.user_key);
        const command = isCommand(r.source, r.command);
        for (const t of [trAll, own]) { if (r.source === 'scheduled') t.scheduled++; if (command) t.command++; if (command || Number(r.asked)) t.sent++; }
        if (!Number(r.asked)) continue;
        const first = !openedBy.has(r.session_id); openedBy.add(r.session_id);
        const has = { plan: r.mode === 'plan', image: Number(r.images) > 0, opener: first, interrupt: Number(r.interrupted) > 0, queued: Number(r.queued) > 0 };
        for (const t of [trAll, own]) {
          t.n++; if (r.mode != null) { t.known++; const c = pcost.get(r.pid); if (c != null) { const b = t.cost[has.plan ? 'plan' : 'other']; b[0] += c; b[1]++; } } if (prevTs != null && Number(r.ts) - prevTs < 4 * 3600_000) t.gaps.push(Number(r.ts) - prevTs); if (n != null) { t.len[lbin(n)]++; t.lens.push(n); }
          for (const k of TR) if (has[k] && (k === 'opener' || r.mode != null)) { t[k]++; if (n != null) t.tl[k].push(n); }
        }
      }
      const medOf = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
      const trOut = (t) => ({ n: t.n, known: t.known, len: t.len, median: medOf(t.lens), gap: medOf(t.gaps), cost: t.cost, command: t.command, sent: t.sent, scheduled: t.scheduled, ...Object.fromEntries(TR.map((k) => [k, t[k]])), medians: Object.fromEntries(TR.map((k) => [k, medOf(t.tl[k])])) });
      const promptTraits = trAll.n ? { ...trOut(trAll), bins: LBIN, byPerson: [...trBy].filter(([, t]) => t.n).map(([u, t]) => [u, trOut(t)]).sort((a, b) => b[1].n - a[1].n) } : null;
      const projectTime = all$.filter((x) => x.minutes > 0).sort((a, b) => b.minutes - a.minutes).slice(0, 12).map((x) => ({ name: x.name, repo: x.repo, minutes: x.minutes, last: x.last, byPerson: x.byPerson, days: daysOf(x.conversations) }));
      return {
        projects, recent, projectTime, promptTraits, tokenMix, when,
        ...(core ? {} : {
          codeLines: await this.codeLines(f, tzMin, projectOf(projectRows)),
          daily: await this.days(cal, tzMin),
          dailyByUser: f.scope && !single ? await this.daysByUser(cal, tzMin) : [],
        }),
        headline: {
          people: people.length,
          activeMinutes: sum((p) => p.activeMinutes), prevMinutes: Math.round(prevMinutes),
          youMinutes: sum((p) => p.work.you), agentHours: sum((p) => p.work.agentHours), scriptedMinutes: sum((p) => p.work.scripted),
          longRuns: sum((p) => p.runs.long), runPrompts: sum((p) => p.runs.prompts), smoothPrompts: sum((p) => p.runs.smooth),
          outsideMinutes: sum((p) => p.hours.outside),
          nearLimit: people.filter((p) => p.week_pct >= 80 || p.five_pct >= 80).length,
          active: active.length,
          activeNow: people.filter((p) => p.lastActive && now - p.lastActive < 3 * 60_000).length,
          prompts: sum((p) => p.prompts), prevPrompts: sum((p) => p.prev.prompts),
          tokens: sum((p) => p.tokens), prevTokens: sum((p) => p.prev.tokens),
          sessions: sum((p) => p.sessions), prevSessions: sum((p) => p.prev.sessions),
          prevActive: people.filter((p) => worked(p.prev)).length,
          promptsPerActive: active.length ? sum((p) => p.prompts) / active.length : 0,
          medianWait: med(people.flatMap((p) => (waits.get(p.user_key) || []).map((r) => r.wall))),
          output: { added: sum((p) => p.output.added), removed: sum((p) => p.output.removed), commits: sum((p) => p.output.commits), prs: sum((p) => p.output.prs) },
        },
        people,
        lane: { from: f.from, size, categories: CATEGORIES },
        feedback: await all(`SELECT kind, ${n(`verdict = 'yes'`)} yes, ${n(`verdict = 'no'`)} no FROM flag_feedback ${fbWhere} GROUP BY kind ORDER BY kind`, f.members || []),
        now: clock(),
      };
    },

    async project(f, name) {
      const sp = (await this.sessionProjects(f)).filter((r) => (r.repo || r.folder) === name);
      if (!sp.length) return null;
      const held = (r) => heldKey(r.session_id, r.user_key), sessions = new Map(sp.map((r) => [held(r), r]));
      const src = await askedSource(f), key = (r) => `${held(r)}|${r.prompt_id}`;
      const [tasks, own] = await Promise.all([perPrompt(taskSource(f)), all(`SELECT e.user_key, e.session_id, e.prompt_id, e.ts FROM ${src.sql} ORDER BY e.ts`, src.params)]);
      const spent = tasks.filter((r) => sessions.has(held(r)) && Number(r.calls)), taskOf = new Map(spent.map((r) => [key(r), r]));
      const points = spent.map(promptPoint).sort((a, b) => a.t - b.t);
      const prompts = own.filter((r) => sessions.has(held(r))).map((r) => ({ ...promptPoint({ ...taskOf.get(key(r)), user_key: r.user_key, session_id: r.session_id }), t: Number(r.ts) }));
      const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
      const sum = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0);
      const conv = new Map();
      const convOf = (x) => { const k = heldKey(x.s, x.u); return conv.get(k) || conv.set(k, { list: [], ts: [], prompts: 0 }).get(k); };
      for (const x of points) { const c = convOf(x); c.list.push(x); c.ts.push(x.t); }
      for (const x of prompts) { const c = convOf(x); c.prompts++; c.ts.push(x.t); }
      const conversations = [...conv].map(([k, { list, ts, prompts: n }]) => ({ session_id: sessions.get(k).session_id, title: sessions.get(k).title || null, user_key: sessions.get(k).user_key || null,
        first: Math.min(...ts), last: Math.max(...ts), cost: Math.round(sum(list, 'cost') * 100) / 100, tok: sum(list, 'tok'), prompts: n, ctx: med(list.map((x) => x.ctx)),
        inp: sum(list, 'inp'), out: sum(list, 'out'), cr: sum(list, 'cr'), cw: sum(list, 'cw') }))
        .sort((a, b) => b.last - a.last);
      const people = new Map(), personOf = (u) => people.get(u) || people.set(u, { user_key: u, cost: 0, prompts: 0 }).get(u);
      for (const x of points) personOf(x.u).cost += x.cost;
      for (const x of prompts) personOf(x.u).prompts++;
      const team = (await this.people(f)).map((u) => ({ user_key: u.user_key, name: u.name || (u.email ? u.email.split('@')[0] : 'someone') }));
      return { name, repo: Boolean(sp[0].repo), range: { from: f.from, to: f.to }, team,
        totals: { cost: Math.round(sum(points, 'cost') * 100) / 100, tok: sum(points, 'tok'), prompts: prompts.length, conversations: conversations.length,
          ctx: med(points.map((x) => x.ctx)), perPrompt: med(prompts.filter((x) => x.calls).map((x) => x.cost)), inp: sum(points, 'inp'), out: sum(points, 'out'), cr: sum(points, 'cr'), cw: sum(points, 'cw') },
        prompt: ['t', 'cost', 'ctx', 'tok', 'calls', 'agents', 'u', 's', 'inp', 'out', 'cr', 'cw'],
        prompts: prompts.map((x) => [x.t, x.cost, x.ctx, x.tok, x.calls, x.agents, team.findIndex((m) => m.user_key === x.u), conversations.findIndex((c) => c.session_id === x.s && c.user_key === (x.u ?? null)), x.inp, x.out, x.cr, x.cw]),
        conversations, people: [...people.values()].map((p) => ({ ...p, cost: Math.round(p.cost * 100) / 100 })).sort((a, b) => b.cost - a.cost) };
    },

    changed(userKey = null) {
      if (userKey == null) { workCache.clear(); treeCache.clear(); return; }
      for (const c of [workCache, treeCache]) for (const [k, v] of c) if (!v.who || v.who.includes(userKey)) c.delete(k);
    },
    async work(f, { page = 1, per = 25, person = null, project = null, sort = 'recent' } = {}) {
      const key = JSON.stringify({ ...f, from: Math.floor(f.from / 30_000), to: Math.floor(f.to / 30_000) }), now = Date.now();
      let hit = workCache.get(key);
      if (!hit || now - hit.at > 30_000) {
        hit = { at: now, who: whoOf(f), list: this.workList(f) };
        workCache.set(key, hit);
        for (const [k, v] of workCache) if (now - v.at > 30_000 || workCache.size > 20) workCache.delete(k); else break;
        hit.list.catch(() => { if (workCache.get(key) === hit) workCache.delete(key); });
      }
      const { list: all, team } = await hit.list;
      const list = [...all];
      const by = { time: 'minutes', tokens: 'tok', cost: 'cost' }[sort];
      if (by) list.sort((a, b) => b[by] - a[by] || (b.last || 0) - (a.last || 0));
      const people = team.filter((u) => list.some((x) => x.user_key === u.user_key)).map((u) => u.user_key);
      const projects = [...new Set(list.map((x) => x.project))].sort((a, b) => a.localeCompare(b));
      const rows = list.filter((x) => (!person || x.user_key === person) && (!project || x.project === project));
      const pages = Math.max(1, Math.ceil(rows.length / per)), at = Math.min(Math.max(1, Math.floor(Number(page)) || 1), pages);
      return { total: rows.length, page: at, per, pages, team, people, projects, rows: rows.slice((at - 1) * per, at * per) };
    },
    async workList(f) {
      const [sp, times, promptRows, filt, own] = await Promise.all([this.sessionProjects(f), sessionTimesIn(f), perPrompt(taskSource(f)), this.people(f), askedCount(f, 'e.session_id', 'e.user_key')]);
      const at = (r) => heldKey(r.session_id, r.user_key), spent = new Map(), askedIn = new Map(own.map((r) => [at(r), Number(r.n)]));
      for (const r of promptRows) {
        if (!Number(r.calls)) continue;
        const x = spent.get(at(r)) || { cost: 0, tok: 0 };
        x.cost += Number(r.cost) || 0; x.tok += Number(r.tok) || 0;
        spent.set(at(r), x);
      }
      const seen = new Set();
      const list = sp.filter((r) => (r.repo || r.folder) && !seen.has(at(r)) && seen.add(at(r))).map((r) => {
        const s = spent.get(at(r)) || { cost: 0, tok: 0 };
        return { session_id: r.session_id, title: r.title || null, branch: r.branch || null, user_key: r.user_key, project: r.repo || r.folder, last: times.last.get(at(r)) || null,
          minutes: Math.round(times.min.get(at(r)) || 0), cost: Math.round(s.cost * 100) / 100, tok: s.tok, prompts: askedIn.get(at(r)) || 0 };
      }).sort((a, b) => (b.last || 0) - (a.last || 0));
      const team = filt.map((u) => ({ user_key: u.user_key, name: u.name || (u.email ? u.email.split('@')[0] : 'someone') }));
      return { list, team };
    },

    async sessionProjects(f) {
      const src = promptSource(f);
      const pick = (cols) => all(`SELECT DISTINCT e.user_key, e.session_id, ${cols}, sc.ts, s.entrypoint FROM ${src.sql} JOIN session_contexts sc ON sc.session_id = e.session_id AND sc.account_id = e.user_key
          LEFT JOIN sessions s ON s.session_id = e.session_id WHERE e.up > 0`, src.params);
      let rows;
      try { rows = await pick('sc.repo, sc.folder, sc.title, sc.branch').catch(() => pick('sc.repo, sc.folder, sc.title')); } catch { return []; }
      return rows.flatMap(({ entrypoint, ...r }) => (isRun(entrypoint) ? [{ ...r, repo: null, folder: RUNS_PROJECT }]
        : !r.repo && ID_LIKE.test(String(r.folder || '')) ? [] : [r]));
    },
    async workTree(f, { person = null, project = null, session = null, all: every = false, open = false, tz = 0, contexts = null } = {}) {
      if (person && f.members && !f.members.includes(person)) return null;
      const base = await workBase(f, tz, contexts), { sessions, holders, people } = base, now = clock(), fw = where(f, 'e');
      const freshAt = new Map(), fresh = new Map(session ? [] : (await all(`SELECT e.session_id s, e.user_key u, MAX(e.ts) t FROM events e WHERE e.ts > ? AND e.session_id IS NOT NULL AND ${fw.sql} GROUP BY 1, 2`, [now - LIVE_MS, ...fw.params]).catch(() => [])).map((r) => { freshAt.set(r.s, Math.max(freshAt.get(r.s) || 0, Number(r.t) || 0)); return [heldKey(r.s, r.u), [r.s, r.u]]; }));
      const live = (x) => Boolean((x.last && now - x.last < LIVE_MS) || fresh.has(heldKey(x.session, x.user)) || fresh.has(heldKey(x.session, null)));
      const liveAt = (x) => Math.max(x.last || 0, freshAt.get(x.session) || 0);
      const early = [...fresh.values()].filter(([id, u]) => u != null && !(sessions.get(heldKey(id, u))?.minutes > 0 || sessions.get(heldKey(id, u))?.you > 0) && (!person || u === person));
      const earlyCtx = async () => (!early.length ? new Map() : contexts ? new Map(early.map(([id, u]) => [heldKey(id, u), contexts.get(id)])) : new Map((await all(`SELECT session_id, account_id, repo, folder, title FROM session_contexts WHERE session_id IN (${early.map(() => '?').join(', ')})`, early.map(([id]) => id)).catch(() => [])).map((r) => [heldKey(r.session_id, r.account_id), r])));
      const folderOf = (c) => c?.repo || (c?.folder && !ID_LIKE.test(String(c.folder)) ? c.folder : 'Other');
      const top = (list, n, whole = every) => { const rows = whole ? list : list.slice(0, n), cut = list.slice(rows.length); return { rows, rest: { count: cut.length, minutes: r1(cut.reduce((a, x) => a + x.minutes, 0)), tokens: cut.reduce((a, x) => a + (x.tokens || 0), 0), ...(cut.some((x) => 'human' in x || 'you' in x) ? { human: r1(cut.reduce((a, x) => a + (x.human ?? x.you ?? 0), 0)) } : {}) } }; };
      const convs = [...sessions.values()].filter((s) => (s.minutes > 0 || s.you > 0) && (!person || s.user === person));
      if (session) {
        const held = holders.get(session) || [], s = held.find((x) => !person || x.user === person), g = held.length > 1 ? { ...f, members: [s?.user], user: null } : f;
        if (!s) return null;
        return kept(JSON.stringify(['parts', { ...f, from: Math.floor(f.from / 30_000), to: Math.floor(f.to / 30_000) }, Math.round(tz), session, s.user, every, ...(contexts ? ['ctx'] : [])]), async () => {
          const w = where(g, 'e'), aid = J('e.attrs_json', 'agent.id');
          const src = await cardReady(subsCard) && byQuarter(g, (w) => ({ sql: `SELECT ${J('x.attrs_json', 'agent.id')} id, x.model, ${J('x.attrs_json', 'agent.title')} title, ${J('x.attrs_json', 'agent.name')} type, 1 n, x.ts t0, x.ts t1, x.cost_usd cost, ${TOK} tokens
            FROM events x WHERE x.session_id = ? AND x.name = 'api_request' AND ${hasAid('x')} AND ${w.sql}`, params: [session, ...w.params] }),
          (w) => ({ sql: `SELECT c.agent_id id, c.model, c.title, c.type, c.n, c.t0, c.t1, c.cost, c.tokens FROM ${SUBS} c WHERE c.session_id = ? AND ${w.sql}`, params: [session, ...w.params] }));
          const rows = src ? await all(`SELECT e.id, e.model, MAX(e.title) title, MAX(e.type) type, SUM(e.n) n, MIN(e.t0) t0, MAX(e.t1) t1, SUM(e.cost) cost, SUM(e.tokens) tokens FROM ${src.sql} GROUP BY 1, 2`, src.params)
            : await all(`SELECT ${aid} id, e.model, MAX(${J('e.attrs_json', 'agent.title')}) title, MAX(${J('e.attrs_json', 'agent.name')}) type, COUNT(*) n, MIN(e.ts) t0, MAX(e.ts) t1, SUM(e.cost_usd) cost, SUM(${TOK}) tokens
            FROM events e WHERE e.session_id = ? AND e.name = 'api_request' AND ${HAS_AID} AND ${aid} IS NOT NULL AND ${w.sql} GROUP BY 1, 2`, [session, ...w.params]);
          const by = new Map();
          for (const r of rows) {
            const x = by.get(r.id) || by.set(r.id, { id: r.id, title: null, type: null, model: null, most: 0, t0: Infinity, t1: 0, cost: 0, tokens: 0 }).get(r.id);
            if (Number(r.n) > x.most && r.model) { x.model = r.model; x.most = Number(r.n); }
            x.title = x.title || r.title || null; x.type = x.type || r.type || null; x.t0 = Math.min(x.t0, Number(r.t0)); x.t1 = Math.max(x.t1, Number(r.t1)); x.cost += Number(r.cost) || 0; x.tokens += Number(r.tokens) || 0;
          }
          const segs = await tablesReady() ? (await all(`SELECT start_ts a, end_ts b FROM work_seg WHERE session_id = ? AND COALESCE(user_key, '') = ? AND kind = 'sub' AND end_ts > ? AND start_ts < ?`, [session, s.user ?? '', Math.floor(f.from), Math.ceil(f.to)]).catch(() => []))
            : (await rawSegments({ ...f, members: [s.user], user: null })).filter((g) => g.session === session && g.kind === 'sub');
          const cap = Math.min(s.minutes, segs.reduce((a, g) => a + Math.max(0, Math.min(Number(g.b), f.to) - Math.max(Number(g.a), f.from)) / 60_000, 0));
          const span = [...by.values()].reduce((a, x) => a + (x.t1 - x.t0), 0) || 1;
          return { level: 'parts', ...top([...by.values()].map((x) => ({ id: x.id, title: x.title, type: x.type, model: x.model, minutes: r1((cap * (x.t1 - x.t0)) / span), cost: r2(x.cost), tokens: x.tokens }))
            .sort((a, b) => b.minutes - a.minutes || b.cost - a.cost), 5) };
        }, whoOf(f));
      }
      const convLevel = async (name, whole = every) => {
        const { rows, rest } = top(convs.filter((s) => s.project === name).sort((a, b) => b.minutes - a.minutes), 5, whole);
        const subs = await subsOf(f, base, person ?? `p:${name}`, (person ? convs : convs.filter((s) => s.project === name)).map((s) => s.session));
        return { level: 'convs', rows: rows.map((s) => ({ session: s.session, title: s.title, branch: s.branch, agent: s.agent, minutes: r1(s.minutes), human: r1(s.you), last: s.last || null, live: live(s), ...(live(s) ? { at: liveAt(s) } : {}),
          subs: subs.get(s.session) || 0, prompts: s.prompts, cost: r2(s.cost), tokens: s.tokens, days: s.days.size })), rest };
      };
      if (project) return convLevel(project);
      if (person) {
        const by = new Map();
        for (const s of convs) {
          const p = by.get(s.project) || by.set(s.project, { name: s.project, minutes: 0, human: 0, tokens: 0, last: 0, convs: 0, live: null }).get(s.project); p.minutes += s.minutes; p.human += s.you; p.tokens += s.tokens; p.last = Math.max(p.last, s.last); p.convs++;
          if (live(s)) { const lv = p.live ||= { title: null, session: null, n: 0, at: 0 }; lv.n++; if (liveAt(s) >= lv.at) Object.assign(lv, { title: s.title, session: s.session, at: liveAt(s) }); }
        }
        const ectx = await earlyCtx();
        for (const [id, u] of early) {
          const c = ectx.get(heldKey(id, u)), name = folderOf(c), p = by.get(name) || by.set(name, { name, minutes: 0, human: 0, tokens: 0, last: 0, convs: 0, live: null, early: true }).get(name);
          const lv = p.live ||= { title: null, session: null, n: 0, at: 0 }; lv.n++; if (freshAt.get(id) >= lv.at) Object.assign(lv, { title: c?.title || null, session: id, at: freshAt.get(id) });
        }
        const list = [...by.values()], { rows, rest } = top(list.filter((p) => !p.early).sort((a, b) => b.minutes - a.minutes), 8);
        const out = [...rows, ...list.filter((p) => p.early)].map(({ early: _, ...p }) => ({ ...p, minutes: r1(p.minutes), human: r1(p.human), last: p.last || null, live: p.live && { title: p.live.title, session: p.live.session, n: p.live.n, at: p.live.at } }));
        return { level: 'projects', rows: out, rest, ...(open ? { open: Object.fromEntries(await Promise.all(out.map(async (p) => [p.name, await convLevel(p.name, false)]))) } : {}) };
      }
      const names = new Map((await this.people(f)).map((u) => [u.user_key, u.name || (u.email ? u.email.split('@')[0] : 'someone')])), by = new Map(), toks = new Map();
      for (const s of sessions.values()) if (s.tokens) toks.set(s.user, (toks.get(s.user) || 0) + s.tokens);
      for (const s of convs) {
        const p = by.get(s.user) || by.set(s.user, { minutes: 0, last: 0, projects: new Set(), convs: 0, live: null }).get(s.user);
        p.minutes += s.minutes; p.projects.add(s.project); p.convs++;
        if (live(s)) { p.nl = (p.nl || 0) + 1; p.at = Math.max(p.at || 0, liveAt(s)); if (s.last > p.last || !p.live) p.live = { project: s.project, title: s.title, session: s.session }; }
        p.last = Math.max(p.last, s.last);
      }
      if (early.length) {
        const ctx = await earlyCtx();
        for (const [id, u] of early) {
          const p = by.get(u) || by.set(u, { minutes: 0, last: 0, projects: new Set(), convs: 0, live: null }).get(u), c = ctx.get(heldKey(id, u));
          p.nl = (p.nl || 0) + 1; p.last = Math.max(p.last, now); p.at = Math.max(p.at || 0, freshAt.get(id) || 0);
          if (!p.live) p.live = { project: folderOf(c), title: c?.title || null, session: id };
        }
      }
      const rows = [...new Set([...by.keys(), ...people.keys()])].filter((u) => u != null && (!f.members || f.members.includes(u))).map((u) => {
        const p = by.get(u) || { minutes: 0, last: 0, projects: new Set(), convs: 0, live: null };
        return { key: u, name: names.get(u) || 'someone', minutes: r1(p.minutes), tokens: toks.get(u) || 0, human: r1(people.get(u)?.you || 0), last: p.last || null, projects: p.projects.size, convs: p.convs, live: p.live && { ...p.live, n: p.nl, at: p.at || null } };
      }).filter((p) => p.minutes > 0 || p.human > 0 || p.live).sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
      return { level: 'people', rows, rest: { count: 0, minutes: 0 } };
    },
    async workSeries(f, { person = null, project = null, session = null, sub = null, tz = 0, contexts = null } = {}) {
      if (person && f.members && !f.members.includes(person)) return null;
      const now = clock(), off = Math.round(tz) * 60_000, hourly = f.to - f.from <= 26 * HOUR, step = hourly ? HOUR : 24 * HOUR;
      const start = Math.floor((f.from + off) / step) * step - off, slices = Math.max(1, Math.ceil((f.to - start - (hourly ? 0 : HOUR)) / step));
      const g = { ...f, ...(person ? { members: [person], user: null } : {}) };
      const { sessions, people } = await workBase(f, tz, contexts);
      const src = source(g, { names: ['user_prompt', 'tool_result', 'api_request'], only: ['session_id', 'ts', 'name', 'n', 'cost', 'ctx_max'] });
      const [counts, mine] = await Promise.all([all(`SELECT e.session_id, e.ts - (e.ts % ${QUARTER}) b, e.name, SUM(e.n) n, SUM(e.cost) cost, MAX(e.ctx_max) ctx FROM ${src.sql} GROUP BY 1, 2, 3`, src.params), askedCount(g, 'e.session_id', `e.ts - (e.ts % ${QUARTER}) b`)]);
      const seen = new Set(counts.map((r) => r.session_id));
      const pick = [...sessions.values()].filter((s) => seen.has(s.session) && (!person || s.user === person) && (!project || s.project === project) && (!session || s.session === session));
      const ids = new Set(pick.map((s) => s.session)), whole = !project && !session;
      const at = (t) => (t >= Math.floor(f.from / QUARTER) * QUARTER && t < f.to && t <= now ? Math.max(0, Math.min(slices - 1, Math.floor((t - start) / step))) : -1);
      const z = () => Array(slices).fill(0), out = { slices, start, step, a: z(), y: z(), p: z(), t: z(), c: z(), x: z(), l: z(), r: z() };
      const add = (k, t, v) => { const i = at(t); if (i >= 0) out[k][i] += v; }, peak = (t, v) => { const i = at(t); if (i >= 0) out.x[i] = Math.max(out.x[i], v); };
      const done = (o) => ({ ...o, a: o.a.map(r2), y: o.y && o.y.map(r2), c: o.c.map((v) => Math.round(v * 1000) / 1000) });
      if (sub) {
        const none = { ...out, y: null, p: null, t: null, l: null, r: null };
        if (!session || !ids.has(session)) return done(none);
        const w = where(g, 'e');
        const src = off % QUARTER === 0 && await cardReady(subsCard) && byQuarter(g, (w) => ({ sql: `SELECT x.ts, x.ts t1, x.cost_usd cost, COALESCE(x.input_tokens, 0) + COALESCE(x.cache_read, 0) + COALESCE(x.cache_creation, 0) ctx FROM events x
          WHERE x.session_id = ? AND x.name = 'api_request' AND x.attrs_json LIKE '%"agent.id"%' AND ${J('x.attrs_json', 'agent.id')} = ? AND ${w.sql}`, params: [session, sub, ...w.params] }),
        (w) => ({ sql: `SELECT c.t0 ts, c.t1, c.cost, c.ctx FROM ${SUBS} c WHERE c.session_id = ? AND c.agent_id = ? AND ${w.sql}`, params: [session, sub, ...w.params] }), now);
        const rows = src ? await all(`SELECT e.ts, e.t1, e.cost, e.ctx FROM ${src.sql}`, src.params) : await all(`SELECT e.ts, e.cost_usd cost, COALESCE(e.input_tokens, 0) + COALESCE(e.cache_read, 0) + COALESCE(e.cache_creation, 0) ctx FROM events e
          WHERE e.session_id = ? AND e.name = 'api_request' AND ${HAS_AID} AND ${J('e.attrs_json', 'agent.id')} = ? AND ${w.sql}`, [session, sub, ...w.params]);
        for (const r of rows) { add('c', Number(r.ts), Number(r.cost) || 0); peak(Number(r.ts), Number(r.ctx) || 0); }
        const m = (await this.workTree(g, { session, tz, all: true, contexts }))?.rows.find((x) => x.id === sub)?.minutes || 0;
        if (m && rows.length) {
          const t0 = Math.min(...rows.map((r) => Number(r.ts))), t1 = Math.max(...rows.map((r) => Number(r.t1 ?? r.ts)));
          if (t1 <= t0) add('a', t0, m);
          else for (let i = 0; i < slices; i++) { const a = start + i * step, b = a + step; none.a[i] += (m * Math.max(0, Math.min(b, t1) - Math.max(a, t0))) / (t1 - t0); }
        }
        return done(none);
      }
      for (const s of pick) for (const [t, a, y] of s.qs) { add('a', t, a); if (!whole) add('y', t, y); }
      if (whole) for (const [u, p] of people) if (!person || u === person) for (const [t, , y] of p.qs) add('y', t, y);
      const wl = await linesReady() ? where({ ...g, from: Math.floor(f.from / QUARTER) * QUARTER }, 'c', { ts: 'bucket', org: 'c.org' }) : null, w = where(g, 'e');
      const lines = wl ? await all(`SELECT c.session_id, c.bucket ts, SUM(c.added) added, SUM(c.removed) removed FROM ${LINES} c WHERE ${wl.sql} GROUP BY 1, 2`, wl.params)
        : await all(`SELECT e.session_id, e.ts, ${J('e.attrs_json', 'added', 'int')} added, ${J('e.attrs_json', 'removed', 'int')} removed FROM events e WHERE e.name = 'code_lines' AND ${w.sql}`, w.params);
      for (const r of counts) {
        if (!ids.has(r.session_id)) continue;
        const t = Number(r.b);
        if (r.name === 'user_prompt') continue;
        if (r.name === 'tool_result') add('t', t, Number(r.n) || 0);
        else { add('c', t, Number(r.cost) || 0); peak(t, Number(r.ctx) || 0); }
      }
      for (const r of mine) if (ids.has(r.session_id)) add('p', Number(r.b), Number(r.n) || 0);
      for (const r of lines) if (ids.has(r.session_id)) { add('l', Number(r.ts), Number(r.added) || 0); add('r', Number(r.ts), Number(r.removed) || 0); }
      return done(out);
    },
    async workExplain(f, { person = null, session = null, part = 'time', at = null, until = null, tz = 0, contexts = null } = {}) {
      if (!person || !session || (f.members && !f.members.includes(person))) return null;
      const s = (await workBase(f, tz, contexts)).sessions.get(heldKey(session, person));
      if (!s) return null;
      const g = { ...f, members: [person], user: null }, attr = (k, as) => J('e.attrs_json', k, as), since = Math.floor((f.scope || []).find((m) => m.account_id === person)?.since || 0), whole = !(f.scope || []).some((m) => !m.all), from0 = Math.max(Math.floor(f.from / QUARTER) * QUARTER, since), to0 = Math.ceil(f.to / QUARTER) * QUARTER;
      const rowsOf = (cols, names, from, to) => { const w = where({ ...g, from, to }, 'e'); return all(`SELECT e.id, ${cols} FROM events e WHERE e.session_id = ? AND e.name IN (${names.map((x) => `'${x}'`).join(', ')}) AND ${w.sql} ORDER BY e.ts, e.id`, [session, ...w.params]); };
      const TOKENS = 'e.model, e.input_tokens input, e.output_tokens output, e.cache_read, e.cache_creation, e.cost_usd cost', SRC = `${attr('query_source')} query_source`, LINE = `${attr('added', 'int')} added, ${attr('removed', 'int')} removed, ${attr('rebuilt', 'int')} rebuilt, ${attr('removed_unknown', 'int')} removed_unknown`;
      if (part === 'cost') {
        const rows = await rowsOf(`e.ts, e.agent, ${TOKENS}, ${SRC}, ${['cache_1h', 'speed', 'service_tier', 'inference_geo', 'input_fresh', 'web_searches'].map((k) => `${attr(k)} ${k}`).join(', ')}`, ['api_request'], f.from, f.to);
        return { level: 'cost', cost: r2(s.cost), tokens: s.tokens, requests: rows.filter((r) => r.query_source !== SIDE).length, ...costRows(rows) };
      }
      if (part === 'code') {
        const rows = (await rowsOf(`e.ts, ${LINE}`, ['code_lines'], f.from, f.to)).map((r) => ({ id: Number(r.id), at: Number(r.ts), ...linesRow(r) }));
        return { level: 'code', added: rows.reduce((a, r) => a + r.added, 0), removed: rows.reduce((a, r) => a + (r.removed || 0), 0), rows };
      }
      const narrow = at != null && until != null && until > at, lo = narrow ? Math.max(from0, Math.floor(at / QUARTER) * QUARTER) : from0, hi = narrow ? Math.min(to0, Math.ceil(until / QUARTER) * QUARTER) : to0;
      if (hi <= lo) return null;
      const segs = whole && await tablesReady() ? (await all(`SELECT session_id session, kind, start_ts a, end_ts b FROM work_seg WHERE user_key = ? AND end_ts > ? AND start_ts < ? AND (session_id = ? OR kind IN ('you', 'youw'))`, [person, lo, hi, session])).map((r) => ({ ...r, user_key: person, a: Number(r.a), b: Number(r.b) }))
        : (await rawSegments({ ...g, from: from0 })).filter((r) => r.user_key === person && r.b > lo && r.a < hi);
      const isYou = (x) => x.kind === 'you' || x.kind === 'youw', presence = segs.some(isYou) ? await presenceOf(S, person, lo - HUMAN_WINDOW, hi + QUARTER) : null;
      const own = clip(unionSpans(segs.filter((x) => x.session === session && !isYou(x)).map((x) => [x.a, x.b])), lo, hi), ownQ = quartersOf(own);
      const shares = new Map(s.qs.map(([q, a]) => [q, ownQ.get(q) ? (a * 60_000) / ownQ.get(q) : 1]));
      const you = attributeHuman(resolveHuman(segs.filter(isYou), presence)), mine = clip(you.filter((x) => x.session === session && x.kind === 'you').map((x) => [x.a, x.b, x.act ?? x.b]), lo, hi).sort((x, y) => x[0] - y[0]);
      const left = clip(humanLeft(segs.filter((x) => x.session === session && isYou(x)), mine, unionSpans(you.filter((x) => x.session !== session && x.kind === 'you').map((x) => [x.a, x.b])), presence), lo, hi);
      const near = 2 * HUMAN_WINDOW, full = narrow && hi - lo <= HOUR, names = full ? [...WORK_NAMES, 'code_lines'] : ['tool_result', 'tool_decision', 'user_prompt'];
      const rows = await rowsOf(`${workEventCols(J)}, e.success, e.decision, ${attr('wait_ms')} wait, ${attr('prompt.source')} src, ${attr('prompt.command')} command${full ? `, ${TOKENS}, ${SRC}, ${attr('agent.title')} title, ${attr('agent.name')} type, ${LINE}` : ''}`, names, lo - near, hi + near);
      const records = recordsOf(rows, { scripted: await sessionScripted(S, session) }), waits = clip(waitsOf(records, own), lo, hi), ms = (list) => Math.round(list.reduce((a, x) => a + x[1] - x[0], 0));
      const spans = countedIn(own, shares), inside = (x) => x.at >= lo && x.at < hi, auto = records.filter((x) => x.kind === 'prompt' && !x.counted && x.word !== 'command' && inside(x));
      if (!narrow) {
        const by = new Map(), put = (list, i) => { for (const [q, v] of quartersOf(list)) (by.get(q) || by.set(q, [q, 0, 0, 0, 0]).get(q))[i] += v; };
        for (const [q, v] of ownQ) { const n = v * (shares.get(q) ?? 1); by.set(q, [q, n, 0, v - n, 0]); }
        put(mine, 2); put(waits, 3); put(left, 4);
        const sum = (why) => ms(left.filter((x) => x[2] === why));
        return { level: 'time', from: lo, to: hi, minutes: r1(s.minutes), human: r1(s.you), prompts: s.prompts, auto: auto.length, qs: [...by.values()].sort((a, b) => a[0] - b[0]).map((x) => x.map((v) => Math.round(v))),
          left: { shared: Math.round(ms(own) - spans.reduce((a, x) => a + x[2], 0)), wait: ms(waits), other: sum('other'), away: sum('away'), over: sum('over') } };
      }
      const acts = new Set(mine.map((x) => x[2]));
      return { level: 'marks', from: lo, to: hi, spans: spans.map(([a, b, n]) => [a, b, Math.round(n)]), human: mine, still: both(unionSpans(mine.map((x) => x.slice(0, 2))), presence?.still || []), left: [...waits, ...left], auto: auto.map((x) => [x.at, x.word]),
        ...(full ? { records: records.filter((x) => inside(x) || acts.has(x.act) || x.spans.some(([a, b]) => b > lo && a < hi)) } : {}) };
    },
    async workTools(f, { person = null, project = null, session = null, tz = 0, contexts = null } = {}) {
      if (person && f.members && !f.members.includes(person)) return null;
      const { sessions } = await workBase(f, tz, contexts), g = person ? { ...f, members: [person], user: null } : f;
      const ids = new Set([...sessions.values()].filter((s) => (!person || s.user === person) && (!project || s.project === project) && (!session || s.session === session)).map((s) => s.session));
      if (!ids.size) return [];
      return kept(JSON.stringify(['tools', { ...f, from: Math.floor(f.from / 30_000), to: Math.floor(f.to / 30_000) }, Math.round(tz), person, project, session, ...(contexts ? ['ctx'] : [])]), async () => {
        const w = where(g, 'e'), by = new Map(), one = session ? ' AND e.session_id = ?' : '', sp = session ? [session] : [];
        const src = await cardReady(toolsCard) && byQuarter(g, (w) => ({ sql: `SELECT x.session_id, x.tool_name, CASE WHEN x.tool_name = 'Bash' THEN ${J('x.attrs_json', 'cmd_kind')} END ck, CASE WHEN x.tool_name IN (${EDITS}) THEN ${J('x.attrs_json', 'ext')} END ext, 1 n, x.duration_ms ms
            FROM events x WHERE x.name = 'tool_result'${one.replace('e.', 'x.')} AND ${w.sql}`, params: [...sp, ...w.params] }),
          (w) => ({ sql: `SELECT c.session_id, c.tool_name, c.ck, c.ext, c.n, c.ms FROM ${TOOLS} c WHERE ${w.sql}${one.replace('e.', 'c.')}`, params: [...w.params, ...sp] }));
        const rows = src ? await all(`SELECT e.session_id, e.tool_name, e.ck, e.ext, SUM(e.n) n, SUM(e.ms) ms FROM ${src.sql} GROUP BY 1, 2, 3, 4`, src.params)
          : await all(`SELECT e.session_id, e.tool_name, CASE WHEN e.tool_name = 'Bash' THEN ${J('e.attrs_json', 'cmd_kind')} END ck, CASE WHEN e.tool_name IN (${EDITS}) THEN ${J('e.attrs_json', 'ext')} END ext, COUNT(*) n, SUM(e.duration_ms) ms
            FROM events e WHERE e.name = 'tool_result'${one} AND ${w.sql} GROUP BY 1, 2, 3, 4`, [...sp, ...w.params]);
        for (const r of rows) {
          if (!ids.has(r.session_id)) continue;
          const k = toolKind(r.tool_name || '', r.ck, r.ext); if (!k) continue;
          const x = by.get(k) || by.set(k, { name: k, n: 0, minutes: 0 }).get(k); x.n += Number(r.n) || 0; x.minutes += (Number(r.ms) || 0) / 60_000;
        }
        return [...by.values()].map((x) => ({ ...x, minutes: r1(x.minutes) })).sort((a, b) => b.minutes - a.minutes || b.n - a.n);
      }, whoOf(f));
    },
    async teamCalendar(f, tzMin = 0, { byUser = Boolean(f.scope) } = {}) {
      const cal = { ...f, from: Math.min(f.from, clock() - 366 * 864e5), to: Math.max(f.to, clock() + 60_000) };
      return { daily: await this.days(cal, tzMin), dailyByUser: byUser ? await this.daysByUser(cal, tzMin) : [] };
    },
    async teamDaily(f, tzMin = 0) {
      return { daily: await this.days(f, tzMin), dailyByUser: f.user ? [] : await this.daysByUser(f, tzMin) };
    },
    async teamLines(f, tzMin = 0) {
      const rows = await this.sessionProjects({ ...f, from: f.from - 365 * 864e5 }), first = new Map();
      for (const x of rows) { const k = x.repo || x.folder; if (k && x.ts && !(first.get(k) <= x.ts)) first.set(k, Number(x.ts)); }
      const older = Math.min(Infinity, ...first.values()) < f.from, fresh = new Set(older ? [...first].filter(([, t]) => t >= f.from).map(([k]) => k) : []);
      return { codeLines: (await this.codeLines(f, tzMin, projectOf(rows), fresh)).map((x) => (fresh.has(x.name) ? { ...x, first: first.get(x.name) } : x)) };
    },

    async person(f, tzMin, userKey, { parts = 'all', skip = [] } = {}) {
      if (!userKey || (f.members && !f.members.includes(userKey))) return null;
      const one = { ...f, members: [userKey], user: null };
      const t = await this.team(one, tzMin, { single: true, parts, skip });
      const row = t.people.find((p) => p.user_key === userKey);
      if (!row) return null;
      const now = clock();
      let rows;
      if (rollup() && !one.scope?.some((m) => !m.all) && !one.client && await workReady(S)) rows = { runs: await agentRuns(S, row.user_key, now - 90 * 86400_000, now + 60_000) };
      else if (!one.scope?.some((m) => !m.all) && !one.client) rows = { runs: (await rawSegments({ ...one, user: row.user_key, from: now - 90 * 86400_000, to: now + 60_000 })).filter((x) => x.kind === 'agent' || x.kind === 'sub').map((x) => ({ start: x.a, end: x.b })) };
      else if (rollup()) {
        const w = where({ ...one, from: 0, to: 8.64e15 }, 'r', { ts: 'start_ts', org: 'r.org' });
        rows = { runs: await all(`SELECT r.start_ts AS start, r.end_ts AS "end" FROM active_run r WHERE r.end_ts >= ? AND r.start_ts < ? AND ${w.sql}`, [now - 90 * 86400_000, now + 60_000, ...w.params]) };
      } else {
        const w = where({ ...one, from: now - 90 * 86400_000, to: now + 60_000 }, 'e');
        rows = await all(`SELECT e.session_id AS session, e.ts FROM events e WHERE e.session_id IS NOT NULL AND e.name IN ('user_prompt', 'api_request', 'tool_result') AND ${w.sql}`, w.params);
      }
      const tools = await this.tools(one);
      return { person: row, rhythm: rhythm(rows, { now, tz: tzMin }), tools, range: { from: f.from, to: f.to }, projects: t.projects, recent: t.recent, projectTime: t.projectTime, promptTraits: t.promptTraits, tokenMix: t.tokenMix, when: t.when, ...(parts === 'core' ? {} : { daily: t.daily, codeLines: t.codeLines }) };
    },

    async prompts(f) {
      const w = where(f, 'p');
      const asked = await all(`SELECT p.id, p.ts, p.user_key, p.agent, p.prompt_length len, p.prompt_id FROM events p
        WHERE ${ASKED('p.')} AND p.prompt_id IS NOT NULL AND ${w.sql} ORDER BY p.ts, p.id`, w.params);
      const ids = [...new Set(asked.map((r) => r.prompt_id))], calls = new Map(), steps = new Map();
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500), marks = chunk.map(() => '?').join(', ');
        for (const r of await all(`SELECT prompt_id, SUM(COALESCE(input_tokens,0) + COALESCE(output_tokens,0) + COALESCE(cache_read,0) + COALESCE(cache_creation,0)) tokens,
            SUM(output_tokens) output, MAX(COALESCE(input_tokens,0) + COALESCE(cache_read,0) + COALESCE(cache_creation,0)) ctx,
            MAX(model) model, COUNT(*) requests, SUM(cost_usd) cost, MAX(ts) end_ts
          FROM events WHERE name = 'api_request' AND prompt_id IN (${marks}) GROUP BY prompt_id`, chunk)) calls.set(r.prompt_id, r);
        for (const r of await all(`SELECT prompt_id, COUNT(*) n FROM events WHERE name = 'tool_result' AND prompt_id IN (${marks}) GROUP BY prompt_id`, chunk)) steps.set(r.prompt_id, r.n);
      }
      const none = { tokens: 0, output: null, ctx: 0, model: null, requests: 0, cost: null, end_ts: null };
      const rows = asked.map((p) => ({ ...none, ...calls.get(p.prompt_id), ...p, steps: steps.get(p.prompt_id) || 0 }));
      return rows.map((r) => {
        const ts = Number(r.ts), win = contextWindow(r.model), ctx = Number(r.ctx) || 0;
        return { ts, user: r.user_key, agent: r.agent, model: r.model || null, tokens: Number(r.tokens) || 0, output: Number(r.output) || 0,
          context: ctx ? Math.min(100, Math.round((ctx / win) * 100)) : null, window: win, requests: Number(r.requests) || 0,
          steps: Number(r.steps) || 0, cost: r.cost == null ? null : Number(r.cost), len: r.len == null ? null : Number(r.len),
          took: r.end_ts ? Math.max(0, Number(r.end_ts) - ts) : 0 };
      });
    },

    async people(f = {}) {
      if (f.members && !f.members.length) return [];
      return all(`SELECT user_key, email, name, country, last_seen FROM users${f.members ? ` WHERE user_key IN (${f.members.map(() => '?').join(', ')})` : ''} ORDER BY first_seen, user_key`, f.members || []);
    },

    async filters(f = {}) {
      const m = f.members ? where({ from: 0, to: 8.64e15, members: f.members }, 'e') : null;
      return {
        users: await this.people(f),
        models: (await all(`SELECT DISTINCT model FROM events e WHERE model IS NOT NULL ${m ? 'AND ' + m.sql : ''} ORDER BY 1`, m ? m.params : [])).map((r) => r.model),
        clients: (await all(`SELECT DISTINCT ${CLIENT} client FROM sessions s ${f.members ? `WHERE s.user_key IN (${f.members.map(() => '?').join(',') || 'NULL'})` : ''} ORDER BY 1`, f.members || [])).map((r) => r.client),
      };
    },

    async health(f = {}) {
      const m = where({ from: 0, to: 8.64e15, members: f.members }, 'e');
      const mm = where({ from: 0, to: 8.64e15, members: f.members }, 'm');
      const ever = source(await withDays({ from: 0, to: 8.64e15, members: f.members }, ['health.ever']), { day: 'health.ever' }), hour = source({ from: clock() - 3600_000 + 1, to: 8.64e15, members: f.members });
      const bySource = await all(`SELECT source, SUM(n) n, MAX(max_ts) t FROM ${ever.sql} GROUP BY source`, ever.params);
      return {
        lastEvent: bySource.reduce((a, r) => (a == null || (r.t != null && r.t > a) ? r.t : a), null),
        lastMetric: f.members?.length
          ? (await Promise.all(f.members.map((u) => one(`SELECT m.ts t FROM metric_points m WHERE m.user_key = ?
              AND (m.session_id IS NULL OR m.session_id NOT IN (SELECT xs.session_id FROM excluded_sessions xs WHERE xs.session_id IS NOT NULL)) ORDER BY m.ts DESC LIMIT 1`, [u])))).reduce((a, r) => (r?.t != null && (a == null || Number(r.t) > Number(a)) ? r.t : a), null)
          : (await one(`SELECT MAX(ts) t FROM metric_points m WHERE ${mm.sql}`, mm.params)).t,
        events: bySource.reduce((a, r) => a + Number(r.n), 0),
        bySource: Object.fromEntries(bySource.map((r) => [r.source, Number(r.n)])),
        lastHour: Number((await one(`SELECT SUM(n) n FROM ${hour.sql}`, hour.params))?.n) || 0,
        users: f.members ? [] : (await all(`SELECT email FROM users WHERE email IS NOT NULL ORDER BY last_seen DESC`, [])).map((r) => r.email),
      };
    },

    async exportEvents(f) {
      const w = where(f, 'e');
      return all(`SELECT ${T('e.ts', 'datetime')} ts_utc, e.name, u.email, e.session_id, e.prompt_id, e.tool_name,
          e.success, e.duration_ms, e.model, e.input_tokens, e.output_tokens, e.cache_read, e.cache_creation,
          e.cost_usd, e.prompt_length, e.decision, e.error, e.source
        FROM events e LEFT JOIN users u ON u.user_key = e.user_key WHERE ${w.sql} ORDER BY e.ts, e.id`, w.params);
    },
  };
}
