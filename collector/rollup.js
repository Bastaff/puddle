import { workSchema, refreshWork, fillWork } from './worktable.js';
import { fastSchema, unmarkSessionRun, unmarkUser, pqSessionRun, pqUser, pfRefresh, promptIdsOf, PQ_KEY } from './fast.js';
import { SIDE } from './cards/count.js';

export const QUARTER = 900_000;
export const ROLLUP_VERSION = 4;

export function rollupColumns(S, e = 'e') {
  const J = (key, as) => S.json(`${e}.attrs_json`, key, as);
  const dims = {
    user_key: `${e}.user_key`,
    session_id: `${e}.session_id`,
    bucket: `(${e}.ts - (${e}.ts % ${QUARTER}))`,
    name: `${e}.name`,
    agent: `${e}.agent`,
    tool_name: `${e}.tool_name`,
    model: `${e}.model`,
    decision: `${e}.decision`,
    source: `${e}.source`,
    org: J('context.org'),
    effort: `CASE WHEN ${e}.name = 'api_request' THEN ${J('effort')} END`,
    sub: `CASE WHEN ${e}.name = 'api_request' AND ${J('agent.name')} IS NOT NULL THEN 1 ELSE 0 END`,
    label: `CASE ${e}.name WHEN 'skill_activated' THEN ${J('skill.name')} WHEN 'api_request' THEN ${J('mcp_server.name')}
      WHEN 'subagent_completed' THEN ${J('agent_type')} WHEN 'hook_execution_complete' THEN ${J('hook_name')}
      WHEN 'api_error' THEN CAST(${J('status_code', 'int')} AS TEXT) WHEN 'compaction' THEN ${J('trigger')} END`,
    by_user: `CASE WHEN ${e}.name = 'tool_decision' AND ${J('source')} LIKE 'user%' THEN 1 ELSE 0 END`,
    compact: `CASE WHEN ${e}.name = 'api_request' AND COALESCE(${J('query_source')}, '') IN ('compact', '${SIDE}') THEN 1 ELSE 0 END`,
  };
  const inputAll = `COALESCE(${e}.input_tokens,0) + COALESCE(${e}.cache_read,0) + COALESCE(${e}.cache_creation,0)`;
  const measures = {
    n: [`CASE WHEN ${e}.name = 'api_request' AND COALESCE(${J('query_source')}, '') = '${SIDE}' THEN 0 ELSE 1 END`, 'SUM'],
    fails: [`CASE WHEN ${e}.success = 0 THEN 1 ELSE 0 END`, 'SUM'],
    tok: [`${inputAll} + COALESCE(${e}.output_tokens,0)`, 'SUM'],
    cost: [`${e}.cost_usd`, 'SUM'],
    cache_read: [`${e}.cache_read`, 'SUM'],
    input: [`${e}.input_tokens`, 'SUM'],
    output: [`${e}.output_tokens`, 'SUM'],
    cache_creation: [`${e}.cache_creation`, 'SUM'],
    input_all: [inputAll, 'SUM'],
    ctx_max: [inputAll, 'MAX'],
    win_max: [J('context_window', 'int'), 'MAX'],
    plen_sum: [`${e}.prompt_length`, 'SUM'],
    plen_n: [`CASE WHEN ${e}.prompt_length IS NOT NULL THEN 1 ELSE 0 END`, 'SUM'],
    hook_err: [`CASE WHEN COALESCE(${J('num_non_blocking_error', 'int')}, 0) > 0 THEN 1 ELSE 0 END`, 'SUM'],
    min_ts: [`${e}.ts`, 'MIN'],
    max_ts: [`${e}.ts`, 'MAX'],
  };
  return { dims, measures };
}

export const ROLLUP_COLS = ['user_key', 'session_id', 'bucket', 'name', 'agent', 'tool_name', 'model', 'decision', 'source', 'org', 'effort', 'sub', 'label', 'by_user', 'compact',
  'n', 'fails', 'tok', 'cost', 'cache_read', 'input', 'output', 'cache_creation', 'input_all', 'ctx_max', 'win_max', 'plen_sum', 'plen_n', 'hook_err', 'min_ts', 'max_ts'];

export function rollupSchema(dialect) {
  const BIG = 'BIGINT', REAL = dialect === 'pg' ? 'DOUBLE PRECISION' : 'REAL';
  return `
CREATE TABLE IF NOT EXISTS event_rollup (
  user_key TEXT, session_id TEXT, bucket ${BIG} NOT NULL, name TEXT NOT NULL, agent TEXT, tool_name TEXT, model TEXT, decision TEXT, source TEXT,
  org TEXT, effort TEXT, sub INTEGER NOT NULL, label TEXT, by_user INTEGER NOT NULL, compact INTEGER NOT NULL,
  n ${BIG} NOT NULL, fails ${BIG} NOT NULL, tok ${BIG}, cost ${REAL}, cache_read ${BIG}, input ${BIG}, output ${BIG}, cache_creation ${BIG}, input_all ${BIG}, ctx_max ${BIG}, win_max ${BIG},
  plen_sum ${BIG}, plen_n ${BIG} NOT NULL, hook_err ${BIG} NOT NULL, min_ts ${BIG} NOT NULL, max_ts ${BIG} NOT NULL
);
${dialect === 'pg' ? 'CREATE INDEX IF NOT EXISTS event_rollup_user_bucket ON event_rollup(user_key, bucket);' : `CREATE INDEX IF NOT EXISTS event_rollup_user_quarter ON event_rollup(user_key, bucket, name, session_id, n, cost, ctx_max);
DROP INDEX IF EXISTS event_rollup_user_bucket;`}
CREATE INDEX IF NOT EXISTS event_rollup_session_bucket ON event_rollup(session_id, bucket);
CREATE INDEX IF NOT EXISTS event_rollup_bucket ON event_rollup(bucket);
CREATE TABLE IF NOT EXISTS rollup_state (k TEXT PRIMARY KEY, v TEXT);
${workSchema(dialect)}
CREATE TABLE IF NOT EXISTS active_run (
  user_key TEXT, session_id TEXT NOT NULL, org TEXT, start_ts ${BIG} NOT NULL, end_ts ${BIG} NOT NULL, n ${BIG} NOT NULL
);
CREATE INDEX IF NOT EXISTS active_run_user_end ON active_run(user_key, end_ts);
CREATE INDEX IF NOT EXISTS active_run_session ON active_run(session_id);
CREATE TABLE IF NOT EXISTS prompt_rollup (
  user_key TEXT, session_id TEXT, prompt_id TEXT NOT NULL, bucket ${BIG} NOT NULL, org TEXT,
  up ${BIG} NOT NULL, steps ${BIG} NOT NULL, fails ${BIG} NOT NULL, n ${BIG} NOT NULL, up_min ${BIG}, ans_max ${BIG}
);
CREATE INDEX IF NOT EXISTS prompt_rollup_user_bucket ON prompt_rollup(user_key, bucket);
CREATE INDEX IF NOT EXISTS prompt_rollup_session_bucket ON prompt_rollup(session_id, bucket);
CREATE INDEX IF NOT EXISTS prompt_rollup_prompt ON prompt_rollup(prompt_id);
CREATE TABLE IF NOT EXISTS task_rollup (
  user_key TEXT, session_id TEXT, prompt_id TEXT NOT NULL, bucket ${BIG} NOT NULL, org TEXT, part TEXT, model TEXT,
  calls ${BIG} NOT NULL, input ${BIG}, output ${BIG}, cache_read ${BIG}, cache_creation ${BIG}, cost ${REAL}, tools ${BIG} NOT NULL, agents ${BIG} NOT NULL,
  agent_tokens ${BIG}, min_ts ${BIG}, max_ts ${BIG}
);
CREATE INDEX IF NOT EXISTS task_rollup_user_bucket ON task_rollup(user_key, bucket);
CREATE INDEX IF NOT EXISTS task_rollup_session_bucket ON task_rollup(session_id, bucket);${fastSchema(dialect)}`;
}

function insertGrouped(S, cond) {
  const { dims, measures } = rollupColumns(S);
  const d = Object.values(dims), m = Object.entries(measures).map(([, [expr, agg]]) => `${agg}(${expr})`);
  return `INSERT INTO event_rollup (${ROLLUP_COLS.join(', ')}) SELECT ${[...d, ...m].join(', ')} FROM events e WHERE ${cond} GROUP BY ${d.join(', ')}`;
}

export async function rebuildRollup(S) {
  await S.run(`DELETE FROM event_rollup`);
  await S.run(`DELETE FROM event_day_done`);
  await S.run(`DELETE FROM rollup_state WHERE k IN ('pq', ?, 'work')`, [PQ_KEY]);
  await S.run(insertGrouped(S, '1 = 1'));
  await S.run(`DELETE FROM active_run`);
  await S.run(insertRuns(S, '1 = 1'));
  await S.run(`DELETE FROM prompt_rollup`);
  await S.run(insertPrompts(S, '1 = 1'));
  await S.run(`DELETE FROM prompt_facts`);
  await S.run(`DELETE FROM task_rollup`);
  await S.run(insertTasks(S, '1 = 1'));
  await S.run(`INSERT INTO rollup_state (k, v) VALUES ('version', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, [String(ROLLUP_VERSION)]);
}
export async function rollupVersion(S) {
  try { return Number((await S.one(`SELECT v FROM rollup_state WHERE k = 'version'`))?.v) || 0; } catch { return 0; }
}

export async function rebuildWindow(S, userKey, from, to) {
  await S.run(`DELETE FROM event_rollup WHERE user_key IS NOT DISTINCT FROM ? AND bucket >= ? AND bucket < ?`, [userKey, from, to]);
  await S.run(insertGrouped(S, `e.user_key IS NOT DISTINCT FROM ? AND e.ts >= ? AND e.ts < ?`), [userKey, from, to]);
  await unmarkUser(S, userKey, from, to);
  await pqUser(S, userKey, from, to);
  const was = await promptIdsOf(S, `user_key IS NOT DISTINCT FROM ? AND bucket >= ? AND bucket < ?`, [userKey, from, to]);
  await S.run(`DELETE FROM prompt_rollup WHERE user_key IS NOT DISTINCT FROM ? AND bucket >= ? AND bucket < ?`, [userKey, from, to]);
  await S.run(insertPrompts(S, `e.user_key IS NOT DISTINCT FROM ? AND e.ts >= ? AND e.ts < ?`), [userKey, from, to]);
  await pfRefresh(S, [...was, ...await promptIdsOf(S, `user_key IS NOT DISTINCT FROM ? AND bucket >= ? AND bucket < ?`, [userKey, from, to])]);
  await S.run(`DELETE FROM task_rollup WHERE user_key IS NOT DISTINCT FROM ? AND bucket >= ? AND bucket < ?`, [userKey, from, to]);
  await S.run(insertTasks(S, `e.user_key IS NOT DISTINCT FROM ? AND e.ts >= ? AND e.ts < ?`), [userKey, from, to]);
}
export async function setRollupVersion(S) {
  await S.run(`INSERT INTO rollup_state (k, v) VALUES ('version', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, [String(ROLLUP_VERSION)]);
}

export function touchedKeys(rows) {
  const keys = new Map();
  for (const r of rows) {
    if (r == null || r.ts == null) continue;
    const s = r.session_id ?? null, u = r.user_key ?? null, b = r.ts - (r.ts % QUARTER);
    keys.set(`${s}\u0000${s == null ? u : ''}\u0000${b}`, { session_id: s, user_key: s == null ? u : null, bucket: b });
  }
  return [...keys.values()];
}

const RUN_JOIN = 4 * QUARTER;
export function bucketRuns(keys) {
  const by = new Map();
  for (const k of keys) if (k.session_id != null) (by.get(k.session_id) || by.set(k.session_id, []).get(k.session_id)).push(k.bucket);
  const out = [];
  for (const [sid, list] of by) {
    let run = null;
    for (const b of [...new Set(list)].sort((x, y) => x - y)) {
      if (run && b - run.to <= RUN_JOIN) run.to = b + QUARTER; else out.push(run = { sid, from: b, to: b + QUARTER });
    }
  }
  return out;
}

export async function refreshRollup(S, keys) {
  for (const r of bucketRuns(keys)) {
    const at = [r.sid, r.from, r.to];
    await S.run(`DELETE FROM event_rollup WHERE session_id = ? AND bucket >= ? AND bucket < ?`, at);
    await S.run(insertGrouped(S, `e.session_id = ? AND e.ts >= ? AND e.ts < ?`), at);
    await unmarkSessionRun(S, ...at);
    await pqSessionRun(S, ...at);
    const was = await promptIdsOf(S, `session_id = ? AND bucket >= ? AND bucket < ?`, at);
    await S.run(`DELETE FROM prompt_rollup WHERE session_id = ? AND bucket >= ? AND bucket < ?`, at);
    await S.run(insertPrompts(S, `e.session_id = ? AND e.ts >= ? AND e.ts < ?`), at);
    await pfRefresh(S, [...was, ...await promptIdsOf(S, `session_id = ? AND bucket >= ? AND bucket < ?`, at)]);
    await S.run(`DELETE FROM task_rollup WHERE session_id = ? AND bucket >= ? AND bucket < ?`, at);
    await S.run(insertTasks(S, `e.session_id = ? AND e.ts >= ? AND e.ts < ?`), at);
  }
  for (const k of keys) {
    const at = [k.bucket, k.bucket + QUARTER];
    if (k.session_id != null) continue;
    {
      await S.run(`DELETE FROM event_rollup WHERE session_id IS NULL AND user_key IS NOT DISTINCT FROM ? AND bucket = ?`, [k.user_key, k.bucket]);
      await S.run(insertGrouped(S, `e.session_id IS NULL AND e.user_key IS NOT DISTINCT FROM ? AND e.ts >= ? AND e.ts < ?`), [k.user_key, ...at]);
      await unmarkUser(S, k.user_key, k.bucket, k.bucket + QUARTER);
      await pqUser(S, k.user_key, k.bucket, k.bucket + QUARTER);
      const was = await promptIdsOf(S, `session_id IS NULL AND user_key IS NOT DISTINCT FROM ? AND bucket = ?`, [k.user_key, k.bucket]);
      await S.run(`DELETE FROM prompt_rollup WHERE session_id IS NULL AND user_key IS NOT DISTINCT FROM ? AND bucket = ?`, [k.user_key, k.bucket]);
      await S.run(insertPrompts(S, `e.session_id IS NULL AND e.user_key IS NOT DISTINCT FROM ? AND e.ts >= ? AND e.ts < ?`), [k.user_key, ...at]);
      await pfRefresh(S, [...was, ...await promptIdsOf(S, `session_id IS NULL AND user_key IS NOT DISTINCT FROM ? AND bucket = ?`, [k.user_key, k.bucket])]);
      await S.run(`DELETE FROM task_rollup WHERE session_id IS NULL AND user_key IS NOT DISTINCT FROM ? AND bucket = ?`, [k.user_key, k.bucket]);
      await S.run(insertTasks(S, `e.session_id IS NULL AND e.user_key IS NOT DISTINCT FROM ? AND e.ts >= ? AND e.ts < ?`), [k.user_key, ...at]);
    }
  }
}

export function sqliteRollup(db, S) {
  db.exec(rollupSchema('sqlite'));
  const del = db.prepare(`DELETE FROM event_rollup WHERE session_id = ? AND bucket = ?`);
  const ins = db.prepare(insertGrouped(S, `e.session_id = ? AND e.ts >= ? AND e.ts < ?`));
  const delNull = db.prepare(`DELETE FROM event_rollup WHERE session_id IS NULL AND user_key IS ? AND bucket = ?`);
  const insNull = db.prepare(insertGrouped(S, `e.session_id IS NULL AND e.user_key IS ? AND e.ts >= ? AND e.ts < ?`));
  const old = db.prepare(`SELECT session_id, user_key, ts FROM events WHERE dedupe = ?`);
  const runTails = makeRunTails(db, S);
  const delP = db.prepare(`DELETE FROM prompt_rollup WHERE session_id = ? AND bucket = ?`), insP = db.prepare(insertPrompts(S, `e.session_id = ? AND e.ts >= ? AND e.ts < ?`));
  const delT = db.prepare(`DELETE FROM task_rollup WHERE session_id = ? AND bucket = ?`), insT = db.prepare(insertTasks(S, `e.session_id = ? AND e.ts >= ? AND e.ts < ?`));
  const delTNull = db.prepare(`DELETE FROM task_rollup WHERE session_id IS NULL AND user_key IS ? AND bucket = ?`), insTNull = db.prepare(insertTasks(S, `e.session_id IS NULL AND e.user_key IS ? AND e.ts >= ? AND e.ts < ?`));
  const delPNull = db.prepare(`DELETE FROM prompt_rollup WHERE session_id IS NULL AND user_key IS ? AND bucket = ?`), insPNull = db.prepare(insertPrompts(S, `e.session_id IS NULL AND e.user_key IS ? AND e.ts >= ? AND e.ts < ?`));
  const delW = ['event_rollup', 'prompt_rollup', 'task_rollup'].map((t) => db.prepare(`DELETE FROM ${t} WHERE bucket >= ? AND bucket < ?`));
  const insW = [insertGrouped, insertPrompts, insertTasks].map((f) => db.prepare(f(S, 'e.ts >= ? AND e.ts < ?')));
  const delRuns = db.prepare(`DELETE FROM active_run WHERE session_id = ?`), insRuns = db.prepare(insertRuns(S, 'e.session_id = ?'));
  return {
    window(from, to) { for (const d of delW) d.run(from, to); for (const i of insW) i.run(from, to); },
    runs(sids) { for (const sid of sids) { delRuns.run(sid); insRuns.run(sid); } },
    before: (dedupe) => (dedupe == null ? null : old.get(dedupe) ?? null),
    refresh(keys) {
      for (const r of bucketRuns(keys)) runTails(r.sid, r.from, r.to);
      for (const k of keys) {
        if (k.session_id != null) { del.run(k.session_id, k.bucket); ins.run(k.session_id, k.bucket, k.bucket + QUARTER); delP.run(k.session_id, k.bucket); insP.run(k.session_id, k.bucket, k.bucket + QUARTER); delT.run(k.session_id, k.bucket); insT.run(k.session_id, k.bucket, k.bucket + QUARTER); }
        else { delNull.run(k.user_key, k.bucket); insNull.run(k.user_key, k.bucket, k.bucket + QUARTER); delPNull.run(k.user_key, k.bucket); insPNull.run(k.user_key, k.bucket, k.bucket + QUARTER); delTNull.run(k.user_key, k.bucket); insTNull.run(k.user_key, k.bucket, k.bucket + QUARTER); }
      }
    },
    rebuild() {
      db.exec('DELETE FROM event_rollup');
      db.prepare(insertGrouped(S, '1 = 1')).run();
      db.exec('DELETE FROM active_run');
      db.prepare(insertRuns(S, '1 = 1')).run();
      db.exec('DELETE FROM prompt_rollup');
      db.prepare(insertPrompts(S, '1 = 1')).run();
      db.exec('DELETE FROM task_rollup');
      db.prepare(insertTasks(S, '1 = 1')).run();
      db.prepare(`INSERT INTO rollup_state (k, v) VALUES ('version', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(String(ROLLUP_VERSION));
    },
    version: () => Number(db.prepare(`SELECT v FROM rollup_state WHERE k = 'version'`).get()?.v) || 0,
  };
}

const MARK = (row) => `INSERT INTO rollup_dirty (session_id, user_key, bucket) SELECT s, u, b FROM (SELECT ${row}.session_id s, CASE WHEN ${row}.session_id IS NULL THEN ${row}.user_key END u, CAST(${row}.ts AS INTEGER) - CAST(${row}.ts AS INTEGER) % ${QUARTER} b) x
  WHERE NOT EXISTS (SELECT 1 FROM rollup_dirty d WHERE COALESCE(d.session_id, '') = COALESCE(x.s, '') AND COALESCE(d.user_key, '') = COALESCE(x.u, '') AND d.bucket = x.b)`;
export const TRIGGERS = [
  ['rollup_dirty_ins2', `AFTER INSERT ON events BEGIN ${MARK('NEW')}; END`],
  ['rollup_dirty_del2', `AFTER DELETE ON events BEGIN ${MARK('OLD')}; END`],
  ['rollup_dirty_upd2', `AFTER UPDATE ON events BEGIN ${MARK('OLD')}; ${MARK('NEW')}; END`],
];

export function trackedRollup(db, S, { step = 100, budgetMs = 2000, pauseMs = 25, slowMs = 500, log = () => {} } = {}) {
  const R = sqliteRollup(db, S);
  db.exec(`CREATE TABLE IF NOT EXISTS rollup_dirty (session_id TEXT, user_key TEXT, bucket BIGINT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS rollup_dirty_key ON rollup_dirty (COALESCE(session_id, ''), COALESCE(user_key, ''), bucket);`);
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const triggers = () => db.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE type = 'trigger' AND name IN (${TRIGGERS.map(() => '?').join(', ')})`).get(...TRIGGERS.map(([n]) => n)).n === TRIGGERS.length;
  const waiting = db.prepare(`SELECT COUNT(*) n FROM rollup_dirty`), next = db.prepare(`SELECT rowid id, session_id, user_key, bucket FROM rollup_dirty ORDER BY rowid LIMIT ?`), done = db.prepare(`DELETE FROM rollup_dirty WHERE rowid <= ?`);
  const start = () => tx(() => {
    for (const old of ['rollup_dirty_ins', 'rollup_dirty_del', 'rollup_dirty_upd']) db.exec(`DROP TRIGGER IF EXISTS ${old}`);
    for (const [name, body] of TRIGGERS) db.exec(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
    for (const t of ['rollup_dirty', 'event_rollup', 'active_run', 'prompt_rollup', 'task_rollup']) db.exec(`DELETE FROM ${t}`);
    db.exec(`DELETE FROM rollup_state WHERE k = 'work'`);
    db.exec(`INSERT OR IGNORE INTO rollup_dirty (session_id, user_key, bucket) SELECT DISTINCT session_id, CASE WHEN session_id IS NULL THEN user_key END, CAST(ts AS INTEGER) - CAST(ts AS INTEGER) % ${QUARTER} FROM events`);
    db.prepare(`INSERT INTO rollup_state (k, v) VALUES ('version', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(String(ROLLUP_VERSION));
  });
  return {
    async sync({ budgetMs: budget = budgetMs, most = Infinity } = {}) {
      const began = Date.now();
      if (R.version() !== ROLLUP_VERSION || !triggers()) { const t0 = Date.now(); start(); log(`summary tables started in ${Date.now() - t0} ms`); }
      if (Number(waiting.get().n) > most) return false;
      for (let i = 0; i === 0 || Date.now() - began < budget; i++) {
        if (i) await new Promise((r) => setTimeout(r, pauseMs));
        const t0 = Date.now();
        let keys = [];
        const more = tx(() => {
          const rows = next.all(step);
          if (!rows.length) return false;
          keys = rows.map((r) => ({ session_id: r.session_id, user_key: r.user_key, bucket: Number(r.bucket) }));
          R.refresh(keys);
          done.run(rows.at(-1).id);
          return rows.length === step;
        });
        for (const [sid, since] of tailsOf(keys)) await refreshWork(S, sid, since);
        if (Date.now() - t0 > slowMs) log(`summary step held the database ${Date.now() - t0} ms`);
        if (!more) break;
      }
      const left = Number(waiting.get().n);
      if (!left) for (let i = 0; Date.now() - began < budget; i++) { if (i) await new Promise((r) => setTimeout(r, pauseMs)); if (await fillWork(S, { most: 20 })) break; }
      return left === 0;
    },
  };
}

export const ACTIVE_NAMES = ['user_prompt', 'api_request', 'tool_result'];
export const RUN_GAP = 5 * 60_000;
function insertRuns(S, cond) {
  const org = S.json('e.attrs_json', 'context.org');
  const names = ACTIVE_NAMES.map((x) => `'${x}'`).join(', ');
  return `INSERT INTO active_run (user_key, session_id, org, start_ts, end_ts, n)
    SELECT user_key, session_id, org, MIN(ts), MAX(ts), COUNT(*) FROM (
      SELECT user_key, session_id, org, ts, SUM(brk) OVER (PARTITION BY session_id, user_key, org ORDER BY ts, id ROWS UNBOUNDED PRECEDING) run FROM (
        SELECT e.user_key, e.session_id, ${org} org, e.ts, e.id,
          CASE WHEN e.ts - LAG(e.ts) OVER (PARTITION BY e.session_id, e.user_key, ${org} ORDER BY e.ts, e.id) < ${RUN_GAP} THEN 0 ELSE 1 END brk
        FROM events e WHERE e.session_id IS NOT NULL AND e.name IN (${names}) AND ${cond}) t) r
    GROUP BY user_key, session_id, org, run`;
}
function makeRunTails(db, S) {
  const cuts = new Map(), names = ACTIVE_NAMES.map((x) => `'${x}'`).join(', '), key = (r) => JSON.stringify([r.user_key, r.org]);
  const tail = db.prepare(TAIL), del = db.prepare('DELETE FROM active_run WHERE rowid = ?'), ins = db.prepare('INSERT INTO active_run (user_key, session_id, org, start_ts, end_ts, n) VALUES (?, ?, ?, ?, ?, ?)');
  const events = db.prepare(`SELECT user_key, ${S.json('attrs_json', 'context.org')} org, ts FROM events WHERE session_id = ? AND ts >= ? AND ts <= ? AND name IN (${names}) ORDER BY ts, id`);
  const stored = db.prepare('SELECT rowid id, user_key, org, start_ts, end_ts, n FROM active_run WHERE session_id = ? AND end_ts >= ? AND start_ts < ?');
  return (sid, since, until) => {
    const free = until + RUN_GAP, all = cuts.get(sid) || [], kept = all.filter((c) => c.at <= since), later = all.filter((c) => c.at >= free && c.open.every((r) => r.start_ts >= free));
    let cut = kept.at(-1), from = since - RUN_GAP;
    if (!cut) {
      for (let i = 0; i < 50; i++) { const r = tail.get(sid, from); const nb = r?.b == null ? from : Math.min(Number(r.b), from); if (nb >= from) break; from = nb; }
      cut = { at: from, open: [] };
    } else from = cut.at - RUN_GAP + 1;
    const last = new Map(cut.open.map((r) => [key(r), { ...r }])), runs = [...last.values()], next = { at: since, open: null };
    const mark = () => { next.open = [...last.values()].filter((r) => since - r.end_ts < RUN_GAP).map((r) => ({ ...r })); };
    const was = stored.all(sid, from, free), to = was.reduce((t, r) => Math.max(t, r.end_ts), free);
    for (const e of events.all(sid, cut.at, to)) {
      if (!next.open && e.ts >= since) mark();
      const k = key(e), r = last.get(k);
      if (r && e.ts - r.end_ts < RUN_GAP) { r.end_ts = e.ts; r.n++; }
      else { const run = { user_key: e.user_key, org: e.org, start_ts: e.ts, end_ts: e.ts, n: 1 }; last.set(k, run); runs.push(run); }
    }
    if (!next.open) mark();
    cuts.set(sid, [...kept.filter((c) => c.at < since), next, ...later]);
    const at = (r) => `${key(r)}|${r.start_ts}|${r.end_ts}|${r.n}`, had = new Map();
    for (const r of was) { if (had.has(at(r))) del.run(had.get(at(r))); had.set(at(r), r.id); }
    for (const r of runs) if (r.start_ts < free && !had.delete(at(r))) ins.run(r.user_key, sid, r.org, r.start_ts, r.end_ts, r.n);
    for (const id of had.values()) del.run(id);
  };
}
const TAIL = `SELECT MIN(start_ts) b FROM active_run WHERE session_id = ? AND end_ts >= ?`;
export const tailsOf = (keys) => { const m = new Map(); for (const k of keys) if (k.session_id != null) m.set(k.session_id, Math.min(m.get(k.session_id) ?? Infinity, k.bucket)); return m; };
export async function refreshRunTails(S, keys) {
  for (const [sid, since] of tailsOf(keys)) {
    let b = since - RUN_GAP;
    for (let i = 0; i < 50; i++) { const r = await S.one(TAIL, [sid, b]); const nb = r?.b == null ? b : Math.min(Number(r.b), b); if (nb >= b) break; b = nb; }
    await S.run(`DELETE FROM active_run WHERE session_id = ? AND end_ts >= ?`, [sid, b]);
    await S.run(insertRuns(S, 'e.session_id = ? AND e.ts >= ?'), [sid, b]);
  }
}
export async function refreshRuns(S, sessionIds) {
  for (const sid of sessionIds) {
    await S.run(`DELETE FROM active_run WHERE session_id = ?`, [sid]);
    await S.run(insertRuns(S, 'e.session_id = ?'), [sid]);
  }
}
export const sessionsOf = (rows) => [...new Set(rows.filter((r) => r && r.session_id != null).map((r) => r.session_id))];
export async function rebuildRunsFor(S, userKey) {
  await S.run(`DELETE FROM active_run WHERE user_key IS NOT DISTINCT FROM ?`, [userKey]);
  await S.run(insertRuns(S, 'e.user_key IS NOT DISTINCT FROM ?'), [userKey]);
}

export const PROMPT_COLS = ['user_key', 'session_id', 'prompt_id', 'bucket', 'org', 'up', 'steps', 'fails', 'n', 'up_min', 'ans_max'];
export function promptColumns(S, e = 'e') {
  return {
    dims: { user_key: `${e}.user_key`, session_id: `${e}.session_id`, prompt_id: `${e}.prompt_id`, bucket: `(${e}.ts - (${e}.ts % ${QUARTER}))`, org: S.json(`${e}.attrs_json`, 'context.org') },
    measures: {
      up: [`CASE WHEN ${e}.name = 'user_prompt' THEN 1 ELSE 0 END`, 'SUM'],
      steps: [`CASE WHEN ${e}.name = 'tool_result' THEN 1 ELSE 0 END`, 'SUM'],
      fails: [`CASE WHEN ${e}.name = 'tool_result' AND ${e}.success = 0 THEN 1 ELSE 0 END`, 'SUM'],
      n: ['1', 'SUM'],
      up_min: [`CASE WHEN ${e}.name = 'user_prompt' THEN ${e}.ts END`, 'MIN'],
      ans_max: [`CASE WHEN ${e}.name IN ('api_request', 'assistant_response', 'tool_result') THEN ${e}.ts END`, 'MAX'],
    },
  };
}
export const TASK_COLS = ['user_key', 'session_id', 'prompt_id', 'bucket', 'org', 'part', 'model', 'calls', 'input', 'output', 'cache_read', 'cache_creation', 'cost', 'tools', 'agents', 'agent_tokens', 'min_ts', 'max_ts'];
export const TASK_NAMES = ['api_request', 'tool_result', 'subagent_completed'];
export function taskColumns(S, e = 'e') {
  const qs = `COALESCE(${S.json(`${e}.attrs_json`, 'query_source')}, '')`, an = S.json(`${e}.attrs_json`, 'agent.name'), api = `${e}.name = 'api_request'`;
  return {
    dims: {
      user_key: `${e}.user_key`, session_id: `${e}.session_id`, prompt_id: `${e}.prompt_id`, bucket: `(${e}.ts - (${e}.ts % ${QUARTER}))`, org: S.json(`${e}.attrs_json`, 'context.org'),
      part: `CASE WHEN NOT (${api}) THEN NULL
        WHEN ${qs} LIKE 'agent:%' THEN 'agent:' || REPLACE(REPLACE(REPLACE(${qs}, 'agent:builtin:', ''), 'agent:custom:', ''), 'agent:', '')
        WHEN ${an} IS NOT NULL THEN 'agent:' || ${an}
        WHEN ${qs} IN ('', 'main', 'sdk', 'repl_main_thread') THEN 'main'
        WHEN ${qs} LIKE 'web%' THEN 'web' ELSE 'upkeep' END`,
      model: `CASE WHEN ${api} THEN ${e}.model END`,
    },
    measures: {
      calls: [`CASE WHEN ${api} THEN 1 ELSE 0 END`, 'SUM'],
      input: [`CASE WHEN ${api} THEN ${e}.input_tokens END`, 'SUM'],
      output: [`CASE WHEN ${api} THEN ${e}.output_tokens END`, 'SUM'],
      cache_read: [`CASE WHEN ${api} THEN ${e}.cache_read END`, 'SUM'],
      cache_creation: [`CASE WHEN ${api} THEN ${e}.cache_creation END`, 'SUM'],
      cost: [`CASE WHEN ${api} THEN ${e}.cost_usd END`, 'SUM'],
      tools: [`CASE WHEN ${e}.name = 'tool_result' THEN 1 ELSE 0 END`, 'SUM'],
      agents: [`CASE WHEN ${e}.name = 'subagent_completed' THEN 1 ELSE 0 END`, 'SUM'],
      agent_tokens: [`CASE WHEN ${e}.name = 'subagent_completed' THEN ${S.json(`${e}.attrs_json`, 'total_tokens', 'int')} END`, 'SUM'],
      min_ts: [`${e}.ts`, 'MIN'],
      max_ts: [`${e}.ts`, 'MAX'],
    },
  };
}
function insertTasks(S, cond) {
  const { dims, measures } = taskColumns(S);
  const d = Object.values(dims), m = Object.values(measures).map(([x, agg]) => `${agg}(${x})`);
  return `INSERT INTO task_rollup (${TASK_COLS.join(', ')}) SELECT ${[...d, ...m].join(', ')} FROM events e WHERE e.prompt_id IS NOT NULL AND e.name IN (${TASK_NAMES.map((x) => `'${x}'`).join(', ')}) AND ${cond} GROUP BY ${d.join(', ')}`;
}
function insertPrompts(S, cond) {
  const { dims, measures } = promptColumns(S);
  const d = Object.values(dims), m = Object.values(measures).map(([x, agg]) => `${agg}(${x})`);
  return `INSERT INTO prompt_rollup (${PROMPT_COLS.join(', ')}) SELECT ${[...d, ...m].join(', ')} FROM events e WHERE e.prompt_id IS NOT NULL AND ${cond} GROUP BY ${d.join(', ')}`;
}
