import { sessionSegments, quarterSpread, resolveHuman, attributeHuman, presenceIntervals, workEventCols, toWorkEvent, WORK_NAMES, WINDOW, RUN_GAP } from './worktime.js';
import { isRun } from './agents.js';

export const WORK_VERSION = 4;
export const QUARTERS = `workq${WORK_VERSION}.2`;
const NAMES = WORK_NAMES.map((n) => `'${n}'`).join(', ');

export async function presenceOf(S, user, from, to) {
  const rows = await S.all(`SELECT minute, present FROM presence_min WHERE user_key IN (?, '') AND minute >= ? AND minute < ?`, [user ?? '', Math.floor(from), Math.ceil(to)]).catch(() => []);
  return presenceIntervals(rows);
}
export async function sessionScripted(S, sid) {
  const ep = (await S.one(`SELECT entrypoint FROM sessions WHERE session_id = ?`, [sid]))?.entrypoint;
  if (isRun(ep)) return true;
  if (ep) return false;
  return Boolean(await S.one(`SELECT 1 x FROM events WHERE session_id = ? AND name = 'api_request' AND ${S.json('attrs_json', 'query_source')} = 'sdk' LIMIT 1`, [sid]));
}

export const workSchema = (dialect) => {
  const BIG = dialect === 'pg' ? 'BIGINT' : 'INTEGER', REAL = dialect === 'pg' ? 'DOUBLE PRECISION' : 'REAL';
  return `CREATE TABLE IF NOT EXISTS work_seg (user_key TEXT, session_id TEXT NOT NULL, kind TEXT NOT NULL, start_ts ${BIG} NOT NULL, end_ts ${BIG} NOT NULL, scripted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS work_seg_user_end ON work_seg(user_key, end_ts);
CREATE INDEX IF NOT EXISTS work_seg_session_end ON work_seg(session_id, end_ts);
CREATE TABLE IF NOT EXISTS work_q (session_id TEXT NOT NULL, user_key TEXT, q ${BIG} NOT NULL, you ${REAL}, agent ${REAL}, last ${BIG});
CREATE INDEX IF NOT EXISTS work_q_session ON work_q(session_id, q);
CREATE INDEX IF NOT EXISTS work_q_user ON work_q(user_key, q);
CREATE TABLE IF NOT EXISTS work_qu (user_key TEXT, q ${BIG} NOT NULL, you ${REAL}, agent ${REAL}, overlap ${REAL}, agent_hours ${REAL}, peak INTEGER);
CREATE INDEX IF NOT EXISTS work_qu_user ON work_qu(user_key, q);`;
};


const Q = 900_000;
const segRows = async (S, where, params) => (await S.all(`SELECT user_key, session_id session, kind, start_ts a, end_ts b, scripted FROM work_seg WHERE ${where}`, params)).map((r) => ({ ...r, a: Number(r.a), b: Number(r.b) }));
async function putRows(S, table, cols, rows) {
  for (let i = 0; i < rows.length; i += 300) {
    const c = rows.slice(i, i + 300);
    await S.run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES ${c.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')}`, c.flatMap((r) => cols.map((k) => r[k] ?? null)));
  }
}

export async function refreshQuarters(S, sid, user, from, upto) {
  const lo = Math.floor(Math.max(0, from) / Q) * Q;
  const raw = await segRows(S, 'session_id = ? AND end_ts > ?', [sid, lo]);
  const span = Math.max(upto || 0, ...raw.map((g) => g.b), lo);
  const mine = resolveHuman(raw, await presenceOf(S, user, lo - WINDOW, span + Q));
  await S.run(`DELETE FROM work_q WHERE session_id = ? AND q >= ?`, [sid, lo]);
  const last = new Map(); for (const g of mine) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
  await putRows(S, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], [...quarterSpread(mine, { from: lo })].map(([q, o]) => ({ session_id: sid, user_key: user, q, you: o.you, agent: o.agent, last: last.get(q) ?? null })));
  if (user == null) return;
  const hi = Math.ceil(Math.max(upto || 0, ...mine.map((g) => g.b), lo) / Q) * Q + Q;
  await userQuarters(S, user, lo, hi);
}

export async function userQuarters(S, user, lo, hi) {
  const all = attributeHuman(resolveHuman(await segRows(S, `user_key = ? AND end_ts > ? AND start_ts < ?`, [user, lo, hi]), await presenceOf(S, user, lo - WINDOW, hi)));
  await S.run(`DELETE FROM work_qu WHERE user_key = ? AND q >= ? AND q < ?`, [user, lo, hi]);
  await putRows(S, 'work_qu', ['user_key', 'q', 'you', 'agent', 'overlap', 'agent_hours', 'peak'], [...quarterSpread(all, { from: lo, to: hi })].map(([q, o]) => ({ user_key: user, q, you: o.you, agent: o.agent, overlap: o.both, agent_hours: o.agentHours, peak: o.peak })));
  await humanQuarters(S, user, all, lo, hi);
}

async function humanQuarters(S, user, segs, lo, hi) {
  const want = new Map();
  for (const g of segs) if (g.session != null) want.set(g.session, null);
  const sids = [...want.keys()];
  if (!sids.length) return;
  for (const sid of sids) want.set(sid, new Map([...quarterSpread(segs.filter((g) => g.session === sid && g.kind === 'you'), { from: lo, to: hi })].map(([q, o]) => [q, o.you])));
  const have = [];
  for (let i = 0; i < sids.length; i += 300) {
    const part = sids.slice(i, i + 300);
    have.push(...await S.all(`SELECT session_id, user_key, q, you, agent, last FROM work_q WHERE session_id IN (${part.map(() => '?').join(', ')}) AND q >= ? AND q < ?`, [...part, lo, hi]));
  }
  const rows = new Map(have.map((r) => [`${r.session_id}|${Number(r.q)}`, { ...r, q: Number(r.q) }]));
  for (const [sid, qs] of want) for (const [q, you] of qs) if (you > 0 && !rows.has(`${sid}|${q}`)) rows.set(`${sid}|${q}`, { session_id: sid, user_key: user, q, you: 0, agent: 0, last: null, fresh: true });
  const changed = [];
  for (const r of rows.values()) {
    const you = want.get(r.session_id)?.get(r.q) || 0;
    if (r.fresh || Math.abs((Number(r.you) || 0) - you) > 1e-9) changed.push({ ...r, you });
  }
  if (!changed.length) return;
  const by = new Map(); for (const r of changed) (by.get(r.session_id) || by.set(r.session_id, []).get(r.session_id)).push(r.q);
  for (const [sid, qs] of by) for (let i = 0; i < qs.length; i += 300) {
    const part = qs.slice(i, i + 300);
    await S.run(`DELETE FROM work_q WHERE session_id = ? AND q IN (${part.map(() => '?').join(', ')})`, [sid, ...part]);
  }
  await putRows(S, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], changed);
}

export async function presenceChanged(S, user, from, to) {
  const lo = Math.floor(from / Q) * Q, hi = Math.ceil((to + WINDOW) / Q) * Q;
  const sids = (await S.all(`SELECT DISTINCT session_id FROM work_seg WHERE user_key = ? AND kind IN ('you', 'youw') AND end_ts > ? AND start_ts < ?`, [user, lo, hi])).map((r) => r.session_id);
  for (const sid of sids) await refreshQuarters(S, sid, user, lo, hi);
  if (!sids.length) await userQuarters(S, user, lo, hi);
  return sids.length;
}

export async function fillQuarters(S, { most = 20 } = {}) {
  const st = String((await S.one(`SELECT v FROM rollup_state WHERE k = ?`, [QUARTERS]))?.v || '');
  if (st === 'done') return true;
  const put = (v) => S.run(`INSERT INTO rollup_state (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [QUARTERS, v]);
  const after = st.startsWith('at:') ? st.slice(3) : null;
  if (after == null) await put('at:');
  const users = await S.all(`SELECT DISTINCT user_key FROM work_seg WHERE user_key IS NOT NULL AND user_key > ? ORDER BY user_key LIMIT ?`, [after || '', most]);
  for (const { user_key: u } of users) {
    const raw = await segRows(S, 'user_key = ?', [u]);
    const segs = attributeHuman(resolveHuman(raw, raw.length ? await presenceOf(S, u, lowest(raw, (g) => g.a) - WINDOW, highest(raw, (g) => g.b) + Q) : null));
    const by = new Map(); for (const g of segs) (by.get(g.session) || by.set(g.session, []).get(g.session)).push(g);
    const rows = [];
    for (const [sid, list] of by) {
      const last = new Map(); for (const g of list) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
      for (const [q, o] of quarterSpread(list)) rows.push({ session_id: sid, user_key: u, q, you: o.you, agent: o.agent, last: last.get(q) ?? null });
    }
    const sids = [...by.keys()];
    for (let i = 0; i < sids.length; i += 300) { const part = sids.slice(i, i + 300); await S.run(`DELETE FROM work_q WHERE session_id IN (${part.map(() => '?').join(', ')})`, part); }
    await putRows(S, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], rows);
    await S.run(`DELETE FROM work_qu WHERE user_key = ?`, [u]);
    await putRows(S, 'work_qu', ['user_key', 'q', 'you', 'agent', 'overlap', 'agent_hours', 'peak'], [...quarterSpread(segs)].map(([q, o]) => ({ user_key: u, q, you: o.you, agent: o.agent, overlap: o.both, agent_hours: o.agentHours, peak: o.peak })));
  }
  if (users.length < most) { await put('done'); return true; }
  await put(`at:${users.at(-1).user_key}`);
  return false;
}

export async function refreshWork(S, sid, since = null) {
  let b = since == null ? -1 : Number(since) - WINDOW - RUN_GAP;
  if (since != null) for (let i = 0; i < 50; i++) {
    const r = await S.one(`SELECT MIN(start_ts) b FROM work_seg WHERE session_id = ? AND end_ts > ?`, [sid, b]);
    const nb = r?.b == null ? b : Math.min(Number(r.b), b);
    if (nb >= b) break;
    b = nb;
  }
  const ev = await S.all(`SELECT ${workEventCols((c, k) => S.json(c, k))}
    FROM events e WHERE e.session_id = ? AND e.name IN (${NAMES}) AND e.ts >= ? ORDER BY e.ts, e.id`, [sid, b < 0 ? b : b - WINDOW]);
  const was = await S.one(`SELECT MAX(end_ts) hi, MAX(user_key) u FROM work_seg WHERE session_id = ? AND end_ts > ?`, [sid, b]);
  await S.run(`DELETE FROM work_seg WHERE session_id = ? AND end_ts > ?`, [sid, b]);
  if (!ev.some((r) => Number(r.ts) >= b)) { if (was?.hi != null) await refreshQuarters(S, sid, was.u ?? null, Math.max(b, 0), Number(was.hi)); return 0; }
  const user = ev.findLast((r) => r.user_key != null)?.user_key ?? null;
  const scripted = (await sessionScripted(S, sid)) ? 1 : 0;
  const segs = sessionSegments(ev.map(toWorkEvent), { scripted: Boolean(scripted) }).filter((x) => x.b > b);
  for (let i = 0; i < segs.length; i += 200) {
    const c = segs.slice(i, i + 200);
    await S.run(`INSERT INTO work_seg (user_key, session_id, kind, start_ts, end_ts, scripted) VALUES ${c.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`,
      c.flatMap((s) => [user, sid, s.kind, Math.round(s.a), Math.round(s.b), scripted]));
  }
  await refreshQuarters(S, sid, user, b >= 0 ? b : segs.length ? Math.min(...segs.map((x) => x.a)) : Number(was?.hi) || 0, Number(was?.hi) || 0);
  return segs.length;
}

export async function workReady(S) {
  return (await S.one(`SELECT v FROM rollup_state WHERE k = 'work'`).catch(() => null))?.v === String(WORK_VERSION);
}

const marks = (n) => Array(n).fill('?').join(', ');
const MOST_ROWS = 20_000, MOST_SIDS = 60, BIG_SESSION = 5000;
const breathe = () => new Promise((ok) => setImmediate(ok));
const lowest = (list, f, start = Infinity) => list.reduce((m, x) => Math.min(m, f(x)), start);
const highest = (list, f, start = -Infinity) => list.reduce((m, x) => Math.max(m, f(x)), start);

export async function rebuildSessions(S, sids) {
  const In = marks(sids.length);
  const ev = await S.all(`SELECT e.session_id sid, ${workEventCols((c, k) => S.json(c, k))}
    FROM events e WHERE e.session_id IN (${In}) AND e.name IN (${NAMES}) ORDER BY e.session_id, e.ts, e.id`, sids);
  const eps = new Map((await S.all(`SELECT session_id, entrypoint FROM sessions WHERE session_id IN (${In})`, sids)).map((r) => [r.session_id, r.entrypoint]));
  const bare = sids.filter((x) => !eps.get(x));
  const sdk = new Set(bare.length ? (await S.all(`SELECT DISTINCT session_id FROM events WHERE session_id IN (${marks(bare.length)}) AND name = 'api_request' AND ${S.json('attrs_json', 'query_source')} = 'sdk'`, bare)).map((r) => r.session_id) : []);
  const was = new Map((await S.all(`SELECT session_id, MAX(end_ts) hi, MAX(user_key) u FROM work_seg WHERE session_id IN (${In}) GROUP BY session_id`, sids)).map((r) => [r.session_id, r]));
  await S.run(`DELETE FROM work_seg WHERE session_id IN (${In})`, sids);
  await S.run(`DELETE FROM work_q WHERE session_id IN (${In})`, sids);
  const by = new Map(); for (const r of ev) (by.get(r.sid) || by.set(r.sid, []).get(r.sid)).push(r);
  const built = [], spans = new Map();
  const span = (u, lo, hi) => { if (u == null) return; const x = spans.get(u); if (x) { x.lo = Math.min(x.lo, lo); x.hi = Math.max(x.hi, hi); } else spans.set(u, { lo, hi }); };
  let n = 0;
  for (const sid of sids) {
    await breathe();
    const rows = by.get(sid) || [], old = was.get(sid), oldHi = Number(old?.hi) || 0;
    if (!rows.length) { if (old?.hi != null) span(old.u ?? null, 0, Math.ceil(oldHi / Q) * Q + Q); continue; }
    const user = rows.findLast((r) => r.user_key != null)?.user_key ?? null;
    const ep = eps.get(sid), scripted = (isRun(ep) || (!ep && sdk.has(sid))) ? 1 : 0;
    const segs = sessionSegments(rows.map(toWorkEvent), { scripted: Boolean(scripted) }).map((x) => ({ user_key: user, session_id: sid, session: sid, kind: x.kind, a: Math.round(x.a), b: Math.round(x.b), start_ts: Math.round(x.a), end_ts: Math.round(x.b), scripted }));
    n += segs.length;
    const lo = Math.floor(Math.max(0, segs.length ? lowest(segs, (x) => x.a) : oldHi) / Q) * Q;
    built.push({ sid, user, segs, lo, top: Math.max(oldHi, highest(segs, (x) => x.b), lo) });
  }
  await putRows(S, 'work_seg', ['user_key', 'session_id', 'kind', 'start_ts', 'end_ts', 'scripted'], built.flatMap((x) => x.segs));
  const quarters = [];
  for (const x of built) {
    await breathe();
    const mine = resolveHuman(x.segs, await presenceOf(S, x.user, x.lo - WINDOW, x.top + Q));
    const last = new Map(); for (const g of mine) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
    for (const [q, o] of quarterSpread(mine, { from: x.lo })) quarters.push({ session_id: x.sid, user_key: x.user, q, you: o.you, agent: o.agent, last: last.get(q) ?? null });
    span(x.user, x.lo, Math.ceil(Math.max(x.top, highest(mine, (g) => g.b)) / Q) * Q + Q);
  }
  await putRows(S, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], quarters);
  for (const [u, r] of spans) await userQuarters(S, u, r.lo, r.hi);
  return n;
}

export async function fillWork(S, { most = 50, per = 40, all = (fn) => fn(S) } = {}) {
  const st = String((await S.one(`SELECT v FROM rollup_state WHERE k = 'work'`))?.v || '');
  if (st === String(WORK_VERSION)) return true;
  const put = (v) => S.run(`INSERT INTO rollup_state (k, v) VALUES ('work', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [v]);
  const m = st.startsWith(`${WORK_VERSION}:t`) ? [st, ...st.slice(String(WORK_VERSION).length + 2).split(':s')] : null;
  if (!m) await S.run(`DELETE FROM work_seg`);
  const began = m ? Number(m[2]) || Infinity : Date.now();
  const before = m ? Number(m[1]) : began + 86_400_000;
  const edge = Number((await S.one(`SELECT ts FROM events WHERE ts < ? ORDER BY ts DESC LIMIT 1 OFFSET ?`, [before, most * per]))?.ts);
  const from = Number.isFinite(edge) ? edge : 0;
  const seen = await S.all(`SELECT e.session_id sid, (SELECT COUNT(*) FROM (SELECT 1 FROM events x WHERE x.session_id = e.session_id LIMIT ${BIG_SESSION}) c) n,
      (SELECT 1 FROM events x WHERE x.session_id = e.session_id AND x.ts >= ? AND x.ts < ? LIMIT 1) done
    FROM (SELECT DISTINCT session_id FROM events WHERE session_id IS NOT NULL AND ts >= ? AND ts < ?) e`, [before, Number.isFinite(began) ? began : 9e15, from, before]);
  let part = [], rows = 0;
  const flush = async () => { if (part.length) { const sids = part; part = []; rows = 0; await all((T) => rebuildSessions(T, sids), sids); } };
  for (const r of seen) {
    if (r.done) continue;
    if (part.length && (Number(r.n) >= BIG_SESSION || rows + Number(r.n) > MOST_ROWS || part.length >= MOST_SIDS)) await flush();
    part.push(r.sid); rows += Number(r.n);
    if (Number(r.n) >= BIG_SESSION) await flush();
  }
  await flush();
  if (!Number.isFinite(edge)) { await put(String(WORK_VERSION)); return true; }
  await put(`${WORK_VERSION}:t${edge}${Number.isFinite(began) ? `:s${began}` : ''}`);
  return false;
}

export async function agentRuns(S, user, from, to) {
  return (await S.all(`SELECT start_ts AS start, end_ts AS "end" FROM work_seg w WHERE user_key = ? AND kind IN ('agent', 'sub') AND end_ts >= ? AND start_ts < ?
    AND NOT EXISTS (SELECT 1 FROM excluded_sessions xs WHERE xs.session_id = w.session_id)`, [user, from, to])).map((r) => ({ start: Number(r.start), end: Number(r.end) }));
}

export async function workSegments(S, { from, to, members = null, user = null }) {
  const c = ['end_ts >= ?', 'start_ts < ?'], p = [Math.floor(from), Math.ceil(to)];
  if (user) { c.push('user_key = ?'); p.push(user); }
  if (members) { if (!members.length) return []; c.push(`user_key IN (${members.map(() => '?').join(', ')})`); p.push(...members); }
  c.push('NOT EXISTS (SELECT 1 FROM excluded_sessions xs WHERE xs.session_id = w.session_id)');
  return (await S.all(`SELECT user_key, session_id session, kind, start_ts a, end_ts b, scripted FROM work_seg w WHERE ${c.join(' AND ')}`, p))
    .map((r) => ({ ...r, a: Number(r.a), b: Number(r.b), scripted: Number(r.scripted) === 1 }));
}
