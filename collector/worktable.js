import { sessionSegments, quarterSpread, AWAY, RUN_GAP } from './worktime.js';
import { isRun } from './agents.js';

export const WORK_VERSION = 3;
const NAMES = ['user_prompt', 'api_request', 'tool_result', 'tool_decision'].map((n) => `'${n}'`).join(', ');

export const workSchema = (dialect) => {
  const BIG = dialect === 'pg' ? 'BIGINT' : 'INTEGER';
  return `CREATE TABLE IF NOT EXISTS work_seg (user_key TEXT, session_id TEXT NOT NULL, kind TEXT NOT NULL, start_ts ${BIG} NOT NULL, end_ts ${BIG} NOT NULL, scripted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS work_seg_user_end ON work_seg(user_key, end_ts);
CREATE INDEX IF NOT EXISTS work_seg_session_end ON work_seg(session_id, end_ts);
CREATE TABLE IF NOT EXISTS work_q (session_id TEXT NOT NULL, user_key TEXT, q ${BIG} NOT NULL, you REAL, agent REAL, last ${BIG});
CREATE INDEX IF NOT EXISTS work_q_session ON work_q(session_id, q);
CREATE INDEX IF NOT EXISTS work_q_user ON work_q(user_key, q);
CREATE TABLE IF NOT EXISTS work_qu (user_key TEXT, q ${BIG} NOT NULL, you REAL, agent REAL, overlap REAL, agent_hours REAL, peak INTEGER);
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
  const mine = await segRows(S, 'session_id = ? AND end_ts > ?', [sid, lo]);
  await S.run(`DELETE FROM work_q WHERE session_id = ? AND q >= ?`, [sid, lo]);
  const last = new Map(); for (const g of mine) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
  await putRows(S, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], [...quarterSpread(mine, { from: lo })].map(([q, o]) => ({ session_id: sid, user_key: user, q, you: o.you, agent: o.agent, last: last.get(q) ?? null })));
  if (user == null) return;
  const hi = Math.ceil(Math.max(upto || 0, ...mine.map((g) => g.b), lo) / Q) * Q + Q;
  const all = await segRows(S, `user_key = ? AND end_ts > ? AND start_ts < ?`, [user, lo, hi]);
  await S.run(`DELETE FROM work_qu WHERE user_key = ? AND q >= ? AND q < ?`, [user, lo, hi]);
  await putRows(S, 'work_qu', ['user_key', 'q', 'you', 'agent', 'overlap', 'agent_hours', 'peak'], [...quarterSpread(all, { from: lo, to: hi })].map(([q, o]) => ({ user_key: user, q, you: o.you, agent: o.agent, overlap: o.both, agent_hours: o.agentHours, peak: o.peak })));
}

export async function fillQuarters(S, { most = 20 } = {}) {
  const st = String((await S.one(`SELECT v FROM rollup_state WHERE k = 'workq'`))?.v || '');
  if (st === 'done') return true;
  const put = (v) => S.run(`INSERT INTO rollup_state (k, v) VALUES ('workq', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [v]);
  const after = st.startsWith('at:') ? st.slice(3) : null;
  if (after == null) { await S.run(`DELETE FROM work_q`); await S.run(`DELETE FROM work_qu`); await put('at:'); }
  const users = await S.all(`SELECT DISTINCT user_key FROM work_seg WHERE user_key IS NOT NULL AND user_key > ? ORDER BY user_key LIMIT ?`, [after || '', most]);
  for (const { user_key: u } of users) {
    const segs = await segRows(S, 'user_key = ?', [u]);
    const by = new Map(); for (const g of segs) (by.get(g.session) || by.set(g.session, []).get(g.session)).push(g);
    const rows = [];
    for (const [sid, list] of by) {
      const last = new Map(); for (const g of list) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
      for (const [q, o] of quarterSpread(list)) rows.push({ session_id: sid, user_key: u, q, you: o.you, agent: o.agent, last: last.get(q) ?? null });
    }
    await S.run(`DELETE FROM work_q WHERE user_key = ?`, [u]);
    await putRows(S, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], rows);
    await S.run(`DELETE FROM work_qu WHERE user_key = ?`, [u]);
    await putRows(S, 'work_qu', ['user_key', 'q', 'you', 'agent', 'overlap', 'agent_hours', 'peak'], [...quarterSpread(segs)].map(([q, o]) => ({ user_key: u, q, you: o.you, agent: o.agent, overlap: o.both, agent_hours: o.agentHours, peak: o.peak })));
  }
  if (users.length < most) { await put('done'); return true; }
  await put(`at:${users.at(-1).user_key}`);
  return false;
}

export async function refreshWork(S, sid, since = null) {
  let b = since == null ? -1 : Number(since) - AWAY - RUN_GAP;
  if (since != null) for (let i = 0; i < 50; i++) {
    const r = await S.one(`SELECT MIN(start_ts) b FROM work_seg WHERE session_id = ? AND end_ts > ?`, [sid, b]);
    const nb = r?.b == null ? b : Math.min(Number(r.b), b);
    if (nb >= b) break;
    b = nb;
  }
  const ev = await S.all(`SELECT e.user_key, e.ts, e.name, e.tool_name tool, e.duration_ms dur, COALESCE(${S.json('e.attrs_json', 'agent.id')}, ${S.json('e.attrs_json', 'agent.name')}) sub,
      CASE WHEN e.name = 'tool_decision' AND ${S.json('e.attrs_json', 'source')} LIKE 'user%' THEN 1 ELSE 0 END by_user
    FROM events e WHERE e.session_id = ? AND e.name IN (${NAMES}) AND e.ts >= ? ORDER BY e.ts, e.id`, [sid, b]);
  const was = await S.one(`SELECT MAX(end_ts) hi, MAX(user_key) u FROM work_seg WHERE session_id = ? AND end_ts > ?`, [sid, b]);
  await S.run(`DELETE FROM work_seg WHERE session_id = ? AND end_ts > ?`, [sid, b]);
  if (!ev.length) { if (was?.hi != null) await refreshQuarters(S, sid, was.u ?? null, Math.max(b, 0), Number(was.hi)); return 0; }
  const user = ev.findLast((r) => r.user_key != null)?.user_key ?? null;
  const scripted = isRun((await S.one(`SELECT entrypoint FROM sessions WHERE session_id = ?`, [sid]))?.entrypoint) ? 1 : 0;
  const segs = sessionSegments(ev.map((r) => ({ ts: r.ts, name: r.name, tool: r.tool, dur: r.dur, sub: r.sub ?? null, byUser: Number(r.by_user) === 1 })), { scripted: Boolean(scripted) });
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

export async function fillWork(S, { most = 50, per = 40, each = (fn) => fn(S) } = {}) {
  const st = String((await S.one(`SELECT v FROM rollup_state WHERE k = 'work'`))?.v || '');
  if (st === String(WORK_VERSION)) return true;
  const put = (v) => S.run(`INSERT INTO rollup_state (k, v) VALUES ('work', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [v]);
  const mark = st.startsWith(`${WORK_VERSION}:`) ? st.slice(String(WORK_VERSION).length + 1) : null;
  if (mark == null) await S.run(`DELETE FROM work_seg`);
  const before = mark?.startsWith('t') ? Number(mark.slice(1)) : Date.now() + 86_400_000;
  const edge = Number((await S.one(`SELECT ts FROM events WHERE session_id IS NOT NULL AND ts < ? ORDER BY ts DESC LIMIT 1 OFFSET ?`, [before, most * per]))?.ts);
  const from = Number.isFinite(edge) ? edge : 0;
  const seen = (await S.all(`SELECT DISTINCT session_id FROM events WHERE session_id IS NOT NULL AND ts >= ? AND ts < ?`, [from, before])).map((r) => r.session_id);
  for (const sid of seen) {
    if (await S.one(`SELECT 1 x FROM events WHERE session_id = ? AND ts >= ? LIMIT 1`, [sid, before])) continue;
    await each((T) => refreshWork(T, sid), sid);
  }
  if (!Number.isFinite(edge)) { await put(String(WORK_VERSION)); return true; }
  await put(`${WORK_VERSION}:t${edge}`);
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
