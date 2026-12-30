import { sessionSegments, quarterSpread, resolveHuman, attributeHuman, presenceIntervals, workEventCols, toWorkEvent, WORK_NAMES, WINDOW, RUN_GAP, STILL } from './worktime.js';
import { isRun } from './agents.js';

export const WORK_VERSION = 5;
export const QUARTERS = `workq${WORK_VERSION}.3`;
const OLDEST_READ = 4;
const olderWork = (v) => /^\d+$/.test(v ?? '') && Number(v) >= OLDEST_READ && Number(v) < WORK_VERSION;
export const workHeld = (v) => v === String(WORK_VERSION) || olderWork(v);
const NAMES = WORK_NAMES.map((n) => `'${n}'`).join(', ');

export async function presenceOf(S, user, from, to) {
  const rows = await S.all(`SELECT minute, present FROM presence_min WHERE user_key IN (?, '') AND minute >= ? AND minute < ?`, [user ?? '', Math.floor(from - STILL - 60_000), Math.ceil(to + STILL + 60_000)]).catch(() => []);
  return presenceIntervals(rows);
}
const OWNED = `NOT EXISTS (SELECT 1 FROM sessions s WHERE s.session_id = events.session_id AND s.user_key <> events.user_key)`;
export async function sessionScripted(S, sid) {
  const ep = (await S.one(`SELECT entrypoint FROM sessions WHERE session_id = ?`, [sid]))?.entrypoint;
  if (isRun(ep)) return true;
  if (ep) return false;
  return Boolean(await S.one(`SELECT 1 x FROM events WHERE session_id = ? AND name = 'api_request' AND ${S.json('attrs_json', 'query_source')} = 'sdk' AND ${OWNED} LIMIT 1`, [sid]));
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
const SEG = ['user_key', 'session_id', 'kind', 'start_ts', 'end_ts', 'scripted'], WQ = ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], WQU = ['user_key', 'q', 'you', 'agent', 'overlap', 'agent_hours', 'peak'];
const inserts = (table, cols, rows) => {
  const out = [];
  for (let i = 0; i < rows.length; i += 300) {
    const c = rows.slice(i, i + 300);
    out.push([`INSERT INTO ${table} (${cols.join(', ')}) VALUES ${c.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')}`, c.flatMap((r) => cols.map((k) => r[k] ?? null))]);
  }
  return out;
};
export async function writeWork(S, writes) { for (const [sql, params] of writes) await S.run(sql, params); }
const putRows = (S, table, cols, rows) => writeWork(S, inserts(table, cols, rows));

function byHolder(rows) {
  const owner = rows.findLast((r) => r.user_key != null)?.user_key ?? null, m = new Map();
  for (const r of rows) { const u = r.user_key ?? owner; (m.get(u) || m.set(u, []).get(u)).push(r); }
  return m;
}

async function planQuarters(S, sid, user, from, upto, own = null) {
  const lo = Math.floor(Math.max(0, from) / Q) * Q;
  const raw = own ? own.filter((g) => g.b > lo) : await segRows(S, `session_id = ? AND COALESCE(user_key, '') = ? AND end_ts > ?`, [sid, user ?? '', lo]);
  const span = highest(raw, (g) => g.b, Math.max(upto || 0, lo));
  const mine = resolveHuman(raw, await presenceOf(S, user, lo - WINDOW, span + Q));
  const last = new Map(); for (const g of mine) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
  const rows = [...quarterSpread(mine, { from: lo })].map(([q, o]) => ({ session_id: sid, user_key: user, q, you: o.you, agent: o.agent, last: last.get(q) ?? null }));
  const writes = [[`DELETE FROM work_q WHERE session_id = ? AND COALESCE(user_key, '') = ? AND q >= ?`, [sid, user ?? '', lo]], ...inserts('work_q', WQ, rows)];
  if (user == null) return writes;
  const hi = Math.ceil(highest(mine, (g) => g.b, Math.max(upto || 0, lo)) / Q) * Q + Q;
  return [...writes, ...await planUser(S, user, lo, hi, { sid, raw, rows })];
}

export const refreshQuarters = async (S, sid, user, from, upto) => writeWork(S, await planQuarters(S, sid, user, from, upto));

async function planUser(S, user, lo, hi, own = null) {
  const segs = await segRows(S, `user_key = ? AND end_ts > ? AND start_ts < ?`, [user, lo, hi]);
  const all = attributeHuman(resolveHuman(own ? [...segs.filter((g) => g.session !== own.sid), ...own.raw.filter((g) => g.a < hi)] : segs, await presenceOf(S, user, lo - WINDOW, hi)));
  return [[`DELETE FROM work_qu WHERE user_key = ? AND q >= ? AND q < ?`, [user, lo, hi]],
    ...inserts('work_qu', WQU, [...quarterSpread(all, { from: lo, to: hi })].map(([q, o]) => ({ user_key: user, q, you: o.you, agent: o.agent, overlap: o.both, agent_hours: o.agentHours, peak: o.peak }))),
    ...await planHuman(S, user, all, lo, hi, own)];
}

export const userQuarters = async (S, user, lo, hi) => writeWork(S, await planUser(S, user, lo, hi));

async function planHuman(S, user, segs, lo, hi, own) {
  const want = new Map();
  for (const g of segs) if (g.session != null) { const list = want.get(g.session) || want.set(g.session, []).get(g.session); if (g.kind === 'you') list.push(g); }
  const all = [...want.keys()], sids = own ? all.filter((sid) => sid !== own.sid) : all;
  if (!all.length) return [];
  for (const sid of all) want.set(sid, new Map([...quarterSpread(want.get(sid), { from: lo, to: hi })].map(([q, o]) => [q, o.you])));
  const have = own && want.has(own.sid) ? own.rows.filter((r) => r.q >= lo && r.q < hi) : [];
  for (let i = 0; i < sids.length; i += 300) {
    const part = sids.slice(i, i + 300);
    have.push(...await S.all(`SELECT session_id, user_key, q, you, agent, last FROM work_q WHERE session_id IN (${part.map(() => '?').join(', ')}) AND user_key = ? AND q >= ? AND q < ?`, [...part, user, lo, hi]));
  }
  const rows = new Map(have.map((r) => [`${r.session_id}|${Number(r.q)}`, { ...r, q: Number(r.q) }]));
  for (const [sid, qs] of want) for (const [q, you] of qs) if (you > 0 && !rows.has(`${sid}|${q}`)) rows.set(`${sid}|${q}`, { session_id: sid, user_key: user, q, you: 0, agent: 0, last: null, fresh: true });
  const changed = [];
  for (const r of rows.values()) {
    const you = want.get(r.session_id)?.get(r.q) || 0;
    if (r.fresh || Math.abs((Number(r.you) || 0) - you) > 1e-9) changed.push({ ...r, you });
  }
  const by = new Map(), writes = []; for (const r of changed) (by.get(r.session_id) || by.set(r.session_id, []).get(r.session_id)).push(r.q);
  for (const [sid, qs] of by) for (let i = 0; i < qs.length; i += 300) {
    const part = qs.slice(i, i + 300);
    writes.push([`DELETE FROM work_q WHERE session_id = ? AND user_key = ? AND q IN (${part.map(() => '?').join(', ')})`, [sid, user, ...part]]);
  }
  return [...writes, ...inserts('work_q', WQ, changed)];
}

export async function presenceChanged(S, user, from, to) {
  const lo = Math.floor((from - STILL) / Q) * Q, hi = Math.ceil((to + WINDOW) / Q) * Q;
  const sids = (await S.all(`SELECT DISTINCT session_id FROM work_seg WHERE user_key = ? AND kind IN ('you', 'youw') AND end_ts > ? AND start_ts < ?`, [user, lo, hi])).map((r) => r.session_id);
  for (const sid of sids) await refreshQuarters(S, sid, user, lo, hi);
  if (!sids.length) await userQuarters(S, user, lo, hi);
  return sids.length;
}

export async function fillQuarters(S, { most = 20, one = (fn) => fn(S) } = {}) {
  const st = String((await S.one(`SELECT v FROM rollup_state WHERE k = ?`, [QUARTERS]))?.v || '');
  if (st === 'done') return true;
  const put = (v) => S.run(`INSERT INTO rollup_state (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [QUARTERS, v]);
  const after = st.startsWith('at:') ? st.slice(3) : null;
  if (after == null) await put('at:');
  const users = await S.all(`SELECT DISTINCT user_key FROM work_seg WHERE user_key IS NOT NULL AND user_key > ? ORDER BY user_key LIMIT ?`, [after || '', most]);
  for (const { user_key: u } of users) await one(async (T) => {
    const raw = await segRows(T, 'user_key = ?', [u]);
    const segs = attributeHuman(resolveHuman(raw, raw.length ? await presenceOf(T, u, lowest(raw, (g) => g.a) - WINDOW, highest(raw, (g) => g.b) + Q) : null));
    const by = new Map(); for (const g of segs) (by.get(g.session) || by.set(g.session, []).get(g.session)).push(g);
    const rows = [];
    for (const [sid, list] of by) {
      const last = new Map(); for (const g of list) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
      for (const [q, o] of quarterSpread(list)) rows.push({ session_id: sid, user_key: u, q, you: o.you, agent: o.agent, last: last.get(q) ?? null });
    }
    const sids = [...by.keys()];
    for (let i = 0; i < sids.length; i += 300) { const part = sids.slice(i, i + 300); await T.run(`DELETE FROM work_q WHERE user_key = ? AND session_id IN (${part.map(() => '?').join(', ')})`, [u, ...part]); }
    await putRows(T, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], rows);
    await T.run(`DELETE FROM work_qu WHERE user_key = ?`, [u]);
    await putRows(T, 'work_qu', ['user_key', 'q', 'you', 'agent', 'overlap', 'agent_hours', 'peak'], [...quarterSpread(segs)].map(([q, o]) => ({ user_key: u, q, you: o.you, agent: o.agent, overlap: o.both, agent_hours: o.agentHours, peak: o.peak })));
  }, u);
  if (users.length < most) { await put('done'); return true; }
  await put(`at:${users.at(-1).user_key}`);
  return false;
}

const segChanges = (was, now) => {
  const ends = new Map(), count = (g, n) => { const m = ends.get(g.end_ts) || ends.set(g.end_ts, new Map()).get(g.end_ts), k = JSON.stringify([g.user_key ?? null, g.kind, g.start_ts, g.scripted]); m.set(k, (m.get(k) || 0) + n); };
  for (const g of was) count(g, -1);
  for (const g of now) count(g, 1);
  return [...ends].filter(([, m]) => [...m.values()].some(Boolean)).map(([end]) => end);
};

export function keptEvents() {
  const kept = new Map();
  return {
    async rows(sid, from, since, read) {
      const had = since == null ? null : kept.get(sid), warm = had && had.from <= from;
      const rows = warm ? [...had.rows.filter((r) => Number(r.ts) >= from && Number(r.ts) < since), ...await read(since)] : await read(from);
      for (const [k, x] of kept) if (Date.now() - x.used > Q) kept.delete(k);
      if (since != null) kept.set(sid, { from, rows, used: Date.now() });
      return rows;
    },
    forget: (sid) => kept.delete(sid),
  };
}

export async function planWork(S, sid, since = null, memory = null) {
  let b = since == null ? -1 : Number(since) - WINDOW - RUN_GAP;
  if (since != null) for (let i = 0; i < 50; i++) {
    const r = await S.one(`SELECT MIN(start_ts) b FROM work_seg WHERE session_id = ? AND end_ts > ?`, [sid, b]);
    const nb = r?.b == null ? b : Math.min(Number(r.b), b);
    if (nb >= b) break;
    b = nb;
  }
  const read = (from) => S.all(`SELECT ${workEventCols((c, k) => S.json(c, k))}
    FROM events e WHERE e.session_id = ? AND e.name IN (${NAMES}) AND e.ts >= ? ORDER BY e.ts, e.id`, [sid, from]);
  const from = b < 0 ? b : b - WINDOW, ev = memory ? await memory.rows(sid, from, since == null ? null : Number(since), read) : await read(from);
  const lo = Math.floor(Math.max(b, 0) / Q) * Q;
  const old = await segRows(S, 'session_id = ? AND end_ts > ?', [sid, lo]), was = new Map(), kept = new Map();
  for (const g of old) {
    const u = g.user_key ?? null;
    was.set(u, Math.max(was.get(u) || 0, g.b));
    if (g.b <= b) (kept.get(u) || kept.set(u, []).get(u)).push(g);
  }
  const now = [], writes = [['DELETE FROM work_q WHERE session_id = ? AND q >= ?', [sid, lo]]];
  const held = [...byHolder(ev)].filter(([, list]) => list.some((r) => Number(r.ts) >= b)), scripted = held.length && (await sessionScripted(S, sid)) ? 1 : 0;
  let n = 0;
  for (const [user, list] of held) {
    const segs = sessionSegments(list.map(toWorkEvent), { scripted: Boolean(scripted) }).filter((x) => x.b > b), hi = was.get(user) || 0;
    const rows = segs.map((s) => ({ user_key: user, session_id: sid, session: sid, kind: s.kind, a: Math.round(s.a), b: Math.round(s.b), start_ts: Math.round(s.a), end_ts: Math.round(s.b), scripted }));
    now.push(...rows.filter((g) => g.end_ts > b));
    writes.push(...await planQuarters(S, sid, user, b >= 0 ? b : segs.length ? lowest(segs, (x) => x.a) : hi, hi, [...(kept.get(user) || []), ...rows]));
    was.delete(user); n += segs.length;
  }
  for (const [user, hi] of was) writes.push(...await planQuarters(S, sid, user, Math.max(b, 0), hi, kept.get(user) || []));
  const ends = segChanges(old.filter((g) => g.b > b).map((g) => ({ ...g, start_ts: g.a, end_ts: g.b, scripted: Number(g.scripted) })), now), moved = new Set(ends);
  for (let i = 0; i < ends.length; i += 300) { const part = ends.slice(i, i + 300); writes.push([`DELETE FROM work_seg WHERE session_id = ? AND end_ts IN (${marks(part.length)})`, [sid, ...part]]); }
  writes.push(...inserts('work_seg', SEG, now.filter((g) => moved.has(g.end_ts))));
  return { writes, n };
}

export async function refreshWork(S, sid, since = null) {
  const { writes, n } = await planWork(S, sid, since);
  await writeWork(S, writes);
  return n;
}

export async function workSettled(S) {
  const st = new Map((await S.all(`SELECT k, v FROM rollup_state WHERE k IN ('work', ?)`, [QUARTERS]).catch(() => [])).map((r) => [r.k, r.v]));
  return st.get('work') === String(WORK_VERSION) && st.get(QUARTERS) === 'done';
}

export async function workReady(S) {
  return workHeld((await S.one(`SELECT v FROM rollup_state WHERE k = 'work'`).catch(() => null))?.v);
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
  const sdk = new Set(bare.length ? (await S.all(`SELECT DISTINCT session_id FROM events WHERE session_id IN (${marks(bare.length)}) AND name = 'api_request' AND ${S.json('attrs_json', 'query_source')} = 'sdk' AND ${OWNED}`, bare)).map((r) => r.session_id) : []);
  const was = new Map();
  for (const r of await S.all(`SELECT session_id, user_key, MIN(start_ts) lo, MAX(end_ts) hi FROM work_seg WHERE session_id IN (${In}) GROUP BY session_id, user_key`, sids)) (was.get(r.session_id) || was.set(r.session_id, new Map()).get(r.session_id)).set(r.user_key ?? null, { lo: Math.floor(Number(r.lo) / Q) * Q, hi: Number(r.hi) });
  await S.run(`DELETE FROM work_seg WHERE session_id IN (${In})`, sids);
  await S.run(`DELETE FROM work_q WHERE session_id IN (${In})`, sids);
  const by = new Map(); for (const r of ev) (by.get(r.sid) || by.set(r.sid, []).get(r.sid)).push(r);
  const built = [], spans = new Map();
  const span = (u, lo, hi) => { if (u == null) return; const x = spans.get(u); if (x) { x.lo = Math.min(x.lo, lo); x.hi = Math.max(x.hi, hi); } else spans.set(u, { lo, hi }); };
  let n = 0;
  for (const sid of sids) {
    await breathe();
    const held = byHolder(by.get(sid) || []), old = was.get(sid) || new Map();
    for (const [u, { hi }] of old) if (!held.has(u)) span(u, 0, Math.ceil(hi / Q) * Q + Q);
    const ep = eps.get(sid), scripted = (isRun(ep) || (!ep && sdk.has(sid))) ? 1 : 0;
    for (const [user, rows] of held) {
      const { lo: oldLo = Infinity, hi: oldHi = 0 } = old.get(user) || {};
      const segs = sessionSegments(rows.map(toWorkEvent), { scripted: Boolean(scripted) }).map((x) => ({ user_key: user, session_id: sid, session: sid, kind: x.kind, a: Math.round(x.a), b: Math.round(x.b), start_ts: Math.round(x.a), end_ts: Math.round(x.b), scripted }));
      n += segs.length;
      const lo = Math.floor(Math.max(0, segs.length ? lowest(segs, (x) => x.a) : oldHi) / Q) * Q;
      built.push({ sid, user, segs, lo, from: Math.min(lo, oldLo), top: Math.max(oldHi, highest(segs, (x) => x.b), lo) });
    }
  }
  await putRows(S, 'work_seg', ['user_key', 'session_id', 'kind', 'start_ts', 'end_ts', 'scripted'], built.flatMap((x) => x.segs));
  const quarters = [];
  for (const x of built) {
    await breathe();
    const mine = resolveHuman(x.segs, await presenceOf(S, x.user, x.lo - WINDOW, x.top + Q));
    const last = new Map(); for (const g of mine) for (let q = Math.floor(g.a / Q) * Q; q < g.b; q += Q) last.set(q, Math.max(last.get(q) || 0, Math.min(g.b, q + Q)));
    for (const [q, o] of quarterSpread(mine, { from: x.lo })) quarters.push({ session_id: x.sid, user_key: x.user, q, you: o.you, agent: o.agent, last: last.get(q) ?? null });
    span(x.user, x.from, Math.ceil(Math.max(x.top, highest(mine, (g) => g.b)) / Q) * Q + Q);
  }
  await putRows(S, 'work_q', ['session_id', 'user_key', 'q', 'you', 'agent', 'last'], quarters);
  for (const [u, r] of spans) await userQuarters(S, u, r.lo, r.hi);
  return n;
}

export const forgetFill = (S) => S.run(`DELETE FROM rollup_state WHERE k = 'work_next' OR (k = 'work' AND v LIKE ?)`, [`${WORK_VERSION}:%`]);

export async function fillWork(S, { most = 50, per = 40, all = (fn) => fn(S), sure = async () => true } = {}) {
  const state = new Map((await S.all(`SELECT k, v FROM rollup_state WHERE k IN ('work', 'work_next')`)).map((r) => [r.k, String(r.v || '')]));
  const held = state.get('work') || '', key = olderWork(held) ? 'work_next' : 'work', st = state.get(key) || '';
  const put = (v, k = key) => S.run(`INSERT INTO rollup_state (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [k, v]);
  const clear = () => S.run(`DELETE FROM rollup_state WHERE k = 'work_next'`);
  if (held === String(WORK_VERSION)) { if (state.has('work_next')) await clear(); return true; }
  const finish = async () => { if (!(await sure())) return false; await clear(); await put(String(WORK_VERSION), 'work'); return true; };
  const counted = `(SELECT COUNT(*) FROM (SELECT 1 FROM events x WHERE x.session_id = e.session_id LIMIT ${BIG_SESSION}) c) n`;
  let part = [], rows = 0;
  const flush = async () => { if (part.length) { const sids = part; part = []; rows = 0; await all((T) => rebuildSessions(T, sids), sids); } };
  const rebuild = async (list) => {
    for (const r of list) {
      if (part.length && (Number(r.n) >= BIG_SESSION || rows + Number(r.n) > MOST_ROWS || part.length >= MOST_SIDS)) await flush();
      part.push(r.sid); rows += Number(r.n);
      if (Number(r.n) >= BIG_SESSION) await flush();
    }
    await flush();
  };
  if (st.startsWith(`${WORK_VERSION}:n`)) {
    const at = Number(st.slice(String(WORK_VERSION).length + 2)), top = (await S.one(`SELECT id FROM events WHERE id > ? ORDER BY id LIMIT 1 OFFSET ?`, [at, most * per - 1]))?.id;
    await rebuild(await S.all(`SELECT e.session_id sid, ${counted} FROM (SELECT DISTINCT session_id FROM events WHERE session_id IS NOT NULL AND id > ?${top == null ? '' : ' AND id <= ?'}) e`, top == null ? [at] : [at, top]));
    if (top == null) return finish();
    await put(`${WORK_VERSION}:n${top}`);
    return false;
  }
  const newest = async () => Number((await S.one(`SELECT MAX(id) id FROM events`))?.id) || 0;
  const m = new RegExp(`^${WORK_VERSION}:t([^:]+)(?::s([^:]+))?(?::i(\\d+))?$`).exec(st), first = m ? (m[3] == null ? null : Number(m[3])) : await newest();
  if (!m) await S.run(`DELETE FROM rollup_state WHERE k = ?`, [QUARTERS]);
  const began = m ? Number(m[2]) || Infinity : Date.now();
  const before = m ? Number(m[1]) : began + 86_400_000;
  const edge = Number((await S.one(`SELECT ts FROM events WHERE ts < ? ORDER BY ts DESC LIMIT 1 OFFSET ?`, [before, most * per]))?.ts);
  const from = Number.isFinite(edge) ? edge : 0;
  const seen = await S.all(`SELECT e.session_id sid, ${counted},
      (SELECT 1 FROM events x WHERE x.session_id = e.session_id AND x.ts >= ? AND x.ts < ? LIMIT 1) done
    FROM (SELECT DISTINCT session_id FROM events WHERE session_id IS NOT NULL AND ts >= ? AND ts < ?) e`, [before, Number.isFinite(began) ? began : 9e15, from, before]);
  await rebuild(seen.filter((r) => !r.done));
  if (!Number.isFinite(edge)) {
    if (first == null || await newest() <= first) return finish();
    await put(`${WORK_VERSION}:n${first}`);
    return false;
  }
  await put(`${WORK_VERSION}:t${edge}${Number.isFinite(began) ? `:s${began}` : ''}${first == null ? '' : `:i${first}`}`);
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
