import { sqliteSql } from '../sql.js';
import { TRIGGERS, tailsOf } from '../rollup.js';
import { workSchema, refreshWork, fillWork, fillQuarters } from '../worktable.js';
import { setupCards, buildCards, refreshCards } from './index.js';

export function makeCardKeeper(db, { log = () => {} } = {}) {
  const S = sqliteSql(db);
  const tx = async (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = await fn(S); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  let ready = false;
  const gap = () => new Promise((r) => setTimeout(r, 50));
  async function setup() {
    db.exec(`CREATE TABLE IF NOT EXISTS rollup_state (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS rollup_dirty (session_id TEXT, user_key TEXT, bucket BIGINT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS rollup_dirty_key ON rollup_dirty (COALESCE(session_id, ''), COALESCE(user_key, ''), bucket);
${workSchema('sqlite')}`);
    for (const old of ['rollup_dirty_ins', 'rollup_dirty_del', 'rollup_dirty_upd']) db.exec(`DROP TRIGGER IF EXISTS ${old}`);
    for (const [name, body] of TRIGGERS) db.exec(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
    await setupCards(S);
  }
  async function catchUp() {
    const t0 = Date.now();
    if (!ready) { await setup(); ready = true; }
    const built = await buildCards(S, { tx, log, busy: gap });
    let n = 0; while (!(await tx(() => fillWork(S, { most: 10 })))) { n++; await gap(); }
    while (!(await tx(() => fillQuarters(S, { most: 2 })))) { n++; await gap(); }
    if (built || n) log(`cards ready in ${Date.now() - t0} ms`);
  }
  async function drain({ most = Infinity } = {}) {
    if (!ready) await catchUp();
    let done = 0;
    for (;;) {
      if (done) await gap();
      const rows = db.prepare(`SELECT rowid id, session_id, user_key, bucket FROM rollup_dirty ORDER BY rowid LIMIT 50`).all();
      if (!rows.length) return done;
      const keys = rows.map((r) => ({ session_id: r.session_id, user_key: r.user_key, bucket: Number(r.bucket) }));
      await tx(async () => {
        await refreshCards(S, keys);
        for (const [sid, since] of tailsOf(keys)) await refreshWork(S, sid, since);
        db.prepare(`DELETE FROM rollup_dirty WHERE rowid <= ?`).run(rows.at(-1).id);
      });
      done += rows.length;
      if (done >= most) return done;
    }
  }
  return { catchUp, drain };
}
