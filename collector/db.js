import { sqliteRollup, touchedKeys, ROLLUP_VERSION } from './rollup.js';
import { DatabaseSync } from 'node:sqlite';
import { cumulativeDelta } from './otlp.js';
import { sqliteSql } from './sql.js';
const SQLITE_TYPES = { ID: 'INTEGER PRIMARY KEY', BIG: 'INTEGER', REAL: 'REAL' };

export const schema = ({ ID, BIG, REAL } = SQLITE_TYPES) => {
  return `
CREATE TABLE IF NOT EXISTS users (
  user_key TEXT PRIMARY KEY,
  email TEXT, account_uuid TEXT, organization_id TEXT, user_id TEXT,
  first_seen ${BIG}, last_seen ${BIG}, name TEXT, country TEXT, timezone TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  user_key TEXT, entrypoint TEXT, terminal_type TEXT, app_version TEXT,
  first_seen ${BIG}, last_seen ${BIG}
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_key);
CREATE TABLE IF NOT EXISTS events (
  id ${ID},
  dedupe TEXT UNIQUE,
  ts ${BIG} NOT NULL, name TEXT NOT NULL,
  user_key TEXT, session_id TEXT, prompt_id TEXT,
  tool_name TEXT, success INTEGER, duration_ms ${REAL},
  model TEXT, input_tokens ${REAL}, output_tokens ${REAL}, cache_read ${REAL}, cache_creation ${REAL},
  cost_usd ${REAL}, prompt_length ${BIG}, decision TEXT, error TEXT,
  attrs_json TEXT, source TEXT NOT NULL DEFAULT 'otel', agent TEXT NOT NULL DEFAULT 'claude-code'
);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS events_session ON events(session_id);
CREATE INDEX IF NOT EXISTS events_name_ts ON events(name, ts);
CREATE INDEX IF NOT EXISTS events_prompt ON events(prompt_id);
CREATE INDEX IF NOT EXISTS events_user_ts ON events(user_key, ts);
CREATE INDEX IF NOT EXISTS events_user_name_ts ON events(user_key, name, ts);
CREATE INDEX IF NOT EXISTS events_tool_time ON events(ts) WHERE name = 'tool_result' AND duration_ms IS NOT NULL;
CREATE TABLE IF NOT EXISTS metric_points (
  id ${ID},
  ts ${BIG} NOT NULL, name TEXT NOT NULL,
  user_key TEXT, session_id TEXT, model TEXT, type TEXT,
  value ${REAL} NOT NULL, attrs_json TEXT
);
CREATE INDEX IF NOT EXISTS metric_name_ts ON metric_points(name, ts);
CREATE INDEX IF NOT EXISTS metric_user_ts ON metric_points(user_key, ts);
CREATE TABLE IF NOT EXISTS statusline_samples (
  id ${ID}, ts ${BIG} NOT NULL, session_id TEXT, model TEXT, version TEXT,
  five_pct ${REAL}, five_reset ${BIG}, week_pct ${REAL}, week_reset ${BIG},
  ctx_pct ${REAL}, ctx_size ${BIG}, cost ${REAL}, duration_ms ${REAL}, api_duration_ms ${REAL}
);
CREATE INDEX IF NOT EXISTS statusline_ts ON statusline_samples(ts);
CREATE INDEX IF NOT EXISTS statusline_session ON statusline_samples(session_id, ts);
CREATE TABLE IF NOT EXISTS excluded_sessions (session_id TEXT PRIMARY KEY, reason TEXT, added ${BIG});
CREATE TABLE IF NOT EXISTS flag_feedback (id ${ID}, ts ${BIG} NOT NULL, user_key TEXT, kind TEXT, verdict TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS presence_min (user_key TEXT NOT NULL DEFAULT '', minute ${BIG} NOT NULL, present ${BIG} NOT NULL, PRIMARY KEY (user_key, minute));
DROP TABLE IF EXISTS plan_usage;
CREATE TABLE IF NOT EXISTS plan_limits (
  user_key TEXT NOT NULL, agent TEXT NOT NULL, org_hash TEXT NOT NULL DEFAULT '', five_pct ${REAL}, five_reset ${BIG}, week_pct ${REAL}, week_reset ${BIG},
  month_pct ${REAL}, month_reset ${BIG}, ts ${BIG} NOT NULL,
  PRIMARY KEY (user_key, agent, org_hash)
);
CREATE TABLE IF NOT EXISTS series_state (
  series_key TEXT PRIMARY KEY, start_ns TEXT, value ${REAL}
);`;
};

export const statements = (S) => ({
  upUser: `INSERT INTO users (user_key, email, account_uuid, organization_id, user_id, name, country, timezone, first_seen, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_key) DO UPDATE SET
      email = COALESCE(excluded.email, users.email),
      name = COALESCE(excluded.name, users.name),
      country = COALESCE(excluded.country, users.country),
      timezone = COALESCE(excluded.timezone, users.timezone),
      account_uuid = COALESCE(excluded.account_uuid, users.account_uuid),
      organization_id = COALESCE(excluded.organization_id, users.organization_id),
      user_id = COALESCE(excluded.user_id, users.user_id),
      first_seen = ${S.least('users.first_seen', 'excluded.first_seen')},
      last_seen = ${S.greatest('users.last_seen', 'excluded.last_seen')}`,
  upSession: `INSERT INTO sessions (session_id, user_key, entrypoint, terminal_type, app_version, first_seen, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      user_key = COALESCE(excluded.user_key, sessions.user_key),
      entrypoint = CASE WHEN sessions.entrypoint = 'codex_background' THEN sessions.entrypoint ELSE COALESCE(excluded.entrypoint, sessions.entrypoint) END,
      terminal_type = COALESCE(excluded.terminal_type, sessions.terminal_type),
      app_version = COALESCE(excluded.app_version, sessions.app_version),
      first_seen = ${S.least('sessions.first_seen', 'excluded.first_seen')},
      last_seen = ${S.greatest('sessions.last_seen', 'excluded.last_seen')}`,
  insEvent: `INSERT INTO events (dedupe, ts, name, user_key, session_id, prompt_id, tool_name, success,
      duration_ms, model, input_tokens, output_tokens, cache_read, cache_creation, cost_usd, prompt_length,
      decision, error, attrs_json, source, agent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(dedupe) DO UPDATE SET
      ts = CASE WHEN events.source <> 'otel' THEN excluded.ts ELSE events.ts END,
      user_key = CASE WHEN events.source <> 'otel' THEN excluded.user_key ELSE events.user_key END,
      session_id = CASE WHEN events.source <> 'otel' THEN excluded.session_id ELSE events.session_id END,
      prompt_id = CASE WHEN events.source <> 'otel' THEN excluded.prompt_id ELSE COALESCE(events.prompt_id, excluded.prompt_id) END,
      tool_name = CASE WHEN events.source <> 'otel' THEN excluded.tool_name ELSE events.tool_name END,
      success = CASE WHEN events.source <> 'otel' THEN excluded.success ELSE events.success END,
      duration_ms = CASE WHEN events.source <> 'otel' THEN excluded.duration_ms ELSE events.duration_ms END,
      model = CASE WHEN events.source <> 'otel' THEN excluded.model ELSE events.model END,
      input_tokens = CASE WHEN events.source <> 'otel' THEN excluded.input_tokens ELSE events.input_tokens END,
      output_tokens = CASE WHEN events.source <> 'otel' THEN excluded.output_tokens ELSE events.output_tokens END,
      cache_read = CASE WHEN events.source <> 'otel' THEN excluded.cache_read ELSE events.cache_read END,
      cache_creation = CASE WHEN events.source <> 'otel' THEN excluded.cache_creation ELSE events.cache_creation END,
      cost_usd = CASE WHEN events.source <> 'otel' THEN excluded.cost_usd ELSE events.cost_usd END,
      prompt_length = CASE WHEN events.source <> 'otel' THEN excluded.prompt_length ELSE events.prompt_length END,
      decision = CASE WHEN events.source <> 'otel' THEN excluded.decision ELSE events.decision END,
      error = CASE WHEN events.source <> 'otel' THEN excluded.error ELSE events.error END,
      attrs_json = CASE WHEN events.source <> 'otel' THEN excluded.attrs_json ELSE ${S.jsonFill('excluded.attrs_json', 'events.attrs_json')} END,
      source = 'otel'
    WHERE events.source <> 'otel' OR NOT (${S.jsonSame(S.jsonFill('excluded.attrs_json', 'events.attrs_json'), 'events.attrs_json')})
      OR (events.prompt_id IS NULL AND excluded.prompt_id IS NOT NULL)`,
  insPoint: `INSERT INTO metric_points (ts, name, user_key, session_id, model, type, value, attrs_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  getState: `SELECT start_ns, value FROM series_state WHERE series_key = ?`,
  setState: `INSERT INTO series_state (series_key, start_ns, value) VALUES (?, ?, ?)
    ON CONFLICT(series_key) DO UPDATE SET start_ns = excluded.start_ns, value = excluded.value`,
  upIdentity: `INSERT INTO users (user_key, email, account_uuid, organization_id, name, country, timezone) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_key) DO UPDATE SET email = COALESCE(users.email, excluded.email), name = COALESCE(excluded.name, users.name),
      country = COALESCE(excluded.country, users.country), timezone = COALESCE(excluded.timezone, users.timezone)`,
});

export const userArgs = (identity, ts) => [identity.key, identity.email, identity.account_uuid, identity.organization_id, identity.user_id,
  identity.name ?? null, identity.country ?? null, identity.timezone ?? null, ts, ts];
export const sessionArgs = (identity, session, ts) => [session.session_id, identity?.key ?? null, session.entrypoint, session.terminal_type, session.app_version, ts, ts];
export const eventArgs = (r) => [r.dedupe, Math.round(r.ts), r.name, r.identity.key, r.session.session_id, r.prompt_id, r.tool_name, r.success,
  r.duration_ms, r.model, r.input_tokens, r.output_tokens, r.cache_read, r.cache_creation, r.cost_usd,
  r.prompt_length == null ? null : Math.round(r.prompt_length), r.decision, r.error, JSON.stringify(r.attrs), 'otel', r.agent || 'claude-code'];
export const pointArgs = (p, value) => [Math.round(p.ts), p.name, p.identity.key, p.session.session_id, p.model, p.type, value, JSON.stringify(p.attrs)];
export const identityArgs = (id) => [id.account_uuid || id.email, id.email, id.account_uuid, id.organization_id, id.name, id.country, id.timezone];
export const feedbackOk = ({ user_key, kind, verdict }) => user_key && /^[a-z]{2,20}$/.test(kind || '') && ['yes', 'no', 'undo'].includes(verdict);

function migrate(db) {
  const cols = db.prepare(`PRAGMA table_info(events)`).all().map((c) => c.name);
  if (!cols.includes('source')) db.exec(`ALTER TABLE events ADD COLUMN source TEXT NOT NULL DEFAULT 'otel'`);
  if (!cols.includes('agent')) db.exec(`ALTER TABLE events ADD COLUMN agent TEXT NOT NULL DEFAULT 'claude-code'`);
  const pcols = db.prepare(`PRAGMA table_info(plan_limits)`).all().map((c) => c.name);
  if (pcols.length) for (const [c, t] of [['month_pct', 'REAL'], ['month_reset', 'INTEGER']]) if (!pcols.includes(c)) db.exec(`ALTER TABLE plan_limits ADD COLUMN ${c} ${t}`);
  const ucols = db.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
  for (const c of ['name', 'country', 'timezone']) if (!ucols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} TEXT`);
  db.exec(`UPDATE events SET attrs_json = json_remove(attrs_json, '$.tool_parameters', '$.tool_input', '$.tool_output', '$.full_command', '$.error'),
      error = json_extract(attrs_json, '$.error_type')
    WHERE name IN ('tool_result', 'tool_decision') AND (json_extract(attrs_json, '$.tool_parameters') IS NOT NULL OR json_extract(attrs_json, '$.tool_input') IS NOT NULL OR json_extract(attrs_json, '$.error') IS NOT NULL)`);
  db.exec(`
    UPDATE OR IGNORE events SET dedupe = 'api:' || json_extract(attrs_json, '$.request_id')
      WHERE name = 'api_request' AND dedupe NOT LIKE 'api:%' AND json_extract(attrs_json, '$.request_id') IS NOT NULL;
    UPDATE OR IGNORE events SET dedupe = 'tr:' || json_extract(attrs_json, '$.tool_use_id')
      WHERE name = 'tool_result' AND dedupe NOT LIKE 'tr:%' AND json_extract(attrs_json, '$.tool_use_id') IS NOT NULL;
    UPDATE OR IGNORE events SET dedupe = 'td:' || json_extract(attrs_json, '$.tool_use_id')
      WHERE name = 'tool_decision' AND dedupe NOT LIKE 'td:%' AND json_extract(attrs_json, '$.tool_use_id') IS NOT NULL;
    UPDATE OR IGNORE events SET dedupe = 'up:' || json_extract(attrs_json, '$."prompt.id"')
      WHERE name = 'user_prompt' AND dedupe NOT LIKE 'up:%' AND json_extract(attrs_json, '$."prompt.id"') IS NOT NULL;
  `);
}

export function openDb(file, { rollup = false } = {}) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(schema().replace(/,\s*name TEXT, country TEXT, timezone TEXT/, '').replace(/,\s*source TEXT NOT NULL DEFAULT 'otel', agent TEXT NOT NULL DEFAULT 'claude-code'/, ''));
  migrate(db);
  db.exec('CREATE INDEX IF NOT EXISTS events_session_ts ON events(session_id, ts)');
  db.exec('PRAGMA optimize=0x10002');
  const S = sqliteSql(db);
  const st = statements(S);
  const p = Object.fromEntries(Object.entries(st).map(([k, sql]) => [k, db.prepare(sql)]));

  const R = rollup ? sqliteRollup(db, S) : null;
  if (R && R.version() !== ROLLUP_VERSION) R.rebuild();
  function touch(identity, session, ts) {
    if (identity) p.upUser.run(...userArgs(identity, ts));
    if (session?.session_id) p.upSession.run(...sessionArgs(identity, session, ts));
  }
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  return {
    db, sql: S, dialect: 'sqlite', rollup: { ready: () => Boolean(R) },
    upsertIdentity(id) {
      if (!id?.account_uuid && !id?.email) return;
      p.upIdentity.run(...identityArgs(id));
    },
    insertEvents(rows) {
      return tx(() => {
        let n = 0;
        const changed = [];
        for (const r of rows) {
          const was = R?.before(r.dedupe);
          touch(r.identity, r.session, r.ts);
          const c = Number(p.insEvent.run(...eventArgs(r)).changes);
          n += c;
          if (R && c) changed.push(was, { session_id: r.session?.session_id ?? null, user_key: r.identity?.key ?? null, ts: Math.round(r.ts) });
        }
        if (R) R.refresh(touchedKeys(changed));
        return n;
      });
    },
    insertPoints(points) {
      return tx(() => {
        let n = 0;
        for (const pt of points) {
          touch(pt.identity, pt.session, pt.ts);
          let value = pt.value;
          if (pt.cumulative) { value = cumulativeDelta(p.getState.get(pt.series_key), pt); p.setState.run(pt.series_key, pt.start_ns, pt.value); }
          if (value === 0) continue;
          p.insPoint.run(...pointArgs(pt, value));
          n++;
        }
        return n;
      });
    },
    addFeedback(fb) {
      if (!feedbackOk(fb)) return false;
      if (fb.verdict === 'undo') { db.prepare(`DELETE FROM flag_feedback WHERE user_key = ? AND kind = ?`).run(fb.user_key, fb.kind); return true; }
      db.prepare(`INSERT INTO flag_feedback (ts, user_key, kind, verdict, text) VALUES (?, ?, ?, ?, ?)`).run(Date.now(), fb.user_key, fb.kind, fb.verdict, String(fb.text || '').slice(0, 300));
      return true;
    },
    close() { db.close(); },
  };
}

