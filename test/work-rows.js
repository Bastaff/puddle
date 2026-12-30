import { DatabaseSync } from 'node:sqlite';
import { sqliteSql } from '../collector/sql.js';
import { workSchema } from '../collector/worktable.js';

export function workRows({ sessions, quarters, clock = [] }) {
  const db = new DatabaseSync(':memory:'), owner = new Map(sessions.map((s) => [s.session_id, s.user_key]));
  db.exec(`${workSchema('sqlite')}
CREATE TABLE t (user_key TEXT, session_id TEXT);
CREATE TABLE sessions (session_id TEXT, entrypoint TEXT);
CREATE TABLE session_contexts (session_id TEXT, account_id TEXT, repo TEXT, folder TEXT, title TEXT);`);
  const put = (table, r) => db.prepare(`INSERT INTO ${table} (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).run(...Object.values(r));
  for (const { user_key, session_id, entrypoint = 'cli', repo = null, folder = null, title = null } of sessions) {
    put('t', { user_key, session_id }); put('sessions', { session_id, entrypoint }); put('session_contexts', { session_id, account_id: user_key, repo, folder, title });
  }
  for (const r of quarters) put('work_q', { user_key: owner.get(r.session_id), ...r });
  for (const r of clock) put('work_qu', r);
  return sqliteSql(db);
}
