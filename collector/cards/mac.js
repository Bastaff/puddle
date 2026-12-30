import { sqliteSql } from '../sql.js';
import { TRIGGERS, tailsOf, sqliteRollup } from '../rollup.js';
import { workSchema, refreshWork, planWork, writeWork, keptEvents, fillWork, fillQuarters } from '../worktable.js';
import { setupCards, buildCards, refreshCards } from './index.js';

export const SUMS_VERSION = '1';
const DAY = 86_400_000;

export function makeCardKeeper(db, { log = () => {} } = {}) {
  const S = sqliteSql(db);
  const tx = async (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = await fn(S); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  let ready = false, healed = false, R = null;
  const events = keptEvents();
  const gap = () => new Promise((r) => setTimeout(r, 50));
  const turn = async (fn) => { const t = Date.now(); await tx(fn); await new Promise((r) => setTimeout(r, (Date.now() - t) / 9)); };
  async function setup() {
    db.exec(`CREATE TABLE IF NOT EXISTS rollup_state (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS rollup_dirty (session_id TEXT, user_key TEXT, bucket BIGINT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS rollup_dirty_key ON rollup_dirty (COALESCE(session_id, ''), COALESCE(user_key, ''), bucket);
${workSchema('sqlite')}`);
    for (const old of ['rollup_dirty_ins', 'rollup_dirty_del', 'rollup_dirty_upd']) db.exec(`DROP TRIGGER IF EXISTS ${old}`);
    for (const [name, body] of TRIGGERS) db.exec(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
    db.exec("CREATE INDEX IF NOT EXISTS events_session_asks ON events(session_id, ts, user_key) WHERE name = 'user_prompt'");
    db.exec(`CREATE INDEX IF NOT EXISTS events_session_agent ON events(session_id, json_extract(attrs_json, '$."agent.id"')) WHERE json_extract(attrs_json, '$."agent.id"') IS NOT NULL`);
    R = sqliteRollup(db, S);
    await setupCards(S);
  }
  async function heal() {
    if (healed) return;
    if (db.prepare(`SELECT v FROM rollup_state WHERE k = 'sums'`).get()?.v === SUMS_VERSION) { healed = true; return; }
    const t0 = Date.now();
    const days = db.prepare(`SELECT ts - ts % ${DAY} d FROM events UNION SELECT bucket - bucket % ${DAY} FROM event_rollup UNION SELECT bucket - bucket % ${DAY} FROM prompt_rollup
      UNION SELECT bucket - bucket % ${DAY} FROM task_rollup ORDER BY 1`).all().map((r) => Number(r.d));
    for (const d of days) { await gap(); await tx(() => R.window(d, d + DAY)); }
    const sids = db.prepare(`SELECT session_id FROM events WHERE session_id IS NOT NULL UNION SELECT session_id FROM active_run`).all().map((r) => r.session_id);
    for (let i = 0; i < sids.length; i += 50) { await gap(); await tx(() => R.runs(sids.slice(i, i + 50))); }
    db.prepare(`INSERT INTO rollup_state (k, v) VALUES ('sums', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(SUMS_VERSION);
    healed = true;
    log(`summaries rebuilt in ${Date.now() - t0} ms (${days.length} days, ${sids.length} conversations)`);
  }
  async function catchUp() {
    const t0 = Date.now();
    if (!ready) { await setup(); ready = true; }
    const built = await buildCards(S, { tx, log, busy: gap });
    let n = 0; while (!(await tx(() => fillWork(S, { most: 10 })))) { n++; await gap(); }
    while (!(await tx(() => fillQuarters(S, { most: 2 })))) { n++; await gap(); }
    if (built || n) log(`cards ready in ${Date.now() - t0} ms`);
    await heal();
  }
  async function drain({ most = Infinity } = {}) {
    if (!ready) await catchUp();
    await heal();
    const clear = db.prepare('DELETE FROM rollup_dirty WHERE rowid = ?'), version = () => Number(db.prepare('PRAGMA data_version').get().data_version);
    let done = 0;
    for (;;) {
      const rows = db.prepare(`SELECT rowid id, session_id, user_key, bucket FROM rollup_dirty ORDER BY rowid LIMIT 50`).all();
      if (!rows.length) return done;
      const by = new Map();
      for (const r of rows) { const k = r.session_id ?? ''; (by.get(k) || by.set(k, []).get(k)).push(r); }
      for (const part of by.values()) {
        const keys = part.map((r) => ({ session_id: r.session_id, user_key: r.user_key, bucket: Number(r.bucket) }));
        await turn(() => R.refresh(keys));
        await turn(() => refreshCards(S, keys));
        const at = version(), plans = [];
        for (const [sid, since] of tailsOf(keys)) plans.push([sid, since, await planWork(S, sid, since, events)]);
        await turn(async () => {
          const same = version() === at;
          for (const [sid, since, plan] of plans) if (same) await writeWork(S, plan.writes); else { events.forget(sid); await refreshWork(S, sid, since); }
          for (const r of part) clear.run(r.id);
        });
      }
      done += rows.length;
      if (done >= most) return done;
    }
  }
  return { catchUp, drain };
}
