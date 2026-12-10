import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../collector/db.js';
import { eventRow } from '../collector/otlp.js';
import { makeCardKeeper, SUMS_VERSION } from '../collector/cards/mac.js';
import { H, M, turns } from './work-turns.js';

const SUMS = ['event_rollup', 'prompt_rollup', 'task_rollup', 'active_run'];
const skill = (sid, t, name) => eventRow('skill_activated', t, { 'user.account_uuid': 'u1', 'session.id': sid, 'prompt.id': `${sid}-0`, 'skill.name': name });
const rows = (db, t) => db.prepare(`SELECT * FROM ${t}`).all().map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'id')))).sort();

async function withMac(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-sums-'));
  const store = openDb(path.join(dir, 'personal.db'));
  const db = new DatabaseSync(path.join(dir, 'personal.db'));
  const logs = [];
  try { await fn({ dir, store, db, logs, keeper: () => makeCardKeeper(db, { log: (m) => logs.push(m) }) }); } finally { db.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const reference = (dir, events) => {
  const ref = openDb(path.join(dir, `ref-${Math.random().toString(36).slice(2)}.db`), { rollup: true });
  ref.insertEvents(events);
  const out = Object.fromEntries(SUMS.map((t) => [t, rows(ref.db, t)]));
  ref.close();
  return out;
};

test('the Mac\'s summary tables follow new events on every drain, like a summary built from scratch', async () => {
  await withMac(async ({ dir, store, db, keeper }) => {
    const t0 = Date.now() - 6 * H, first = [...turns('s1', t0, 3), skill('s1', t0 + M, 'review')];
    store.insertEvents(first);
    const k = keeper();
    await k.catchUp(); await k.drain();
    let want = reference(dir, first);
    for (const t of SUMS) { assert.ok(want[t].length > 0, `${t} has rows`); assert.deepEqual(rows(db, t), want[t], `${t}: built at catch-up`); }
    const more = [...turns('s1', t0 + 2 * H, 2).map((r) => ({ ...r, dedupe: r.dedupe + '-b' })), ...turns('s2', t0 + 3 * H, 2), skill('s2', t0 + 3 * H + M, 'plan')];
    store.insertEvents(more);
    assert.ok(Number(db.prepare('SELECT COUNT(*) n FROM rollup_dirty').get().n) > 0, 'new events mark their quarter hours');
    await k.drain();
    want = reference(dir, [...first, ...more]);
    for (const t of SUMS) assert.deepEqual(rows(db, t), want[t], `${t}: the new events are in`);
    assert.ok(rows(db, 'event_rollup').some((r) => r.includes('"label":"plan"')), 'labels come along');
  });
});

test('summaries from an older Mac (missing kinds, empty labels) are rebuilt once, then marked current', async () => {
  await withMac(async ({ dir, store, db, logs, keeper }) => {
    const t0 = Date.now() - 30 * H, events = [...turns('s1', t0, 3), ...turns('s2', t0 + 26 * H, 2), skill('s1', t0 + M, 'review')];
    store.insertEvents(events);
    const k1 = keeper();
    await k1.catchUp(); await k1.drain();
    assert.equal(db.prepare(`SELECT v FROM rollup_state WHERE k = 'sums'`).get()?.v, SUMS_VERSION, 'a new Mac marks its summaries current');
    const want = reference(dir, events);

    db.exec(`UPDATE event_rollup SET label = NULL; DELETE FROM task_rollup; DELETE FROM active_run; DELETE FROM prompt_rollup WHERE session_id = 's2'; DELETE FROM event_rollup WHERE name = 'tool_result'`);
    db.exec(`DELETE FROM rollup_state WHERE k = 'sums'`);
    assert.notDeepEqual(rows(db, 'event_rollup'), want.event_rollup);
    logs.length = 0;
    const k2 = keeper();
    await k2.catchUp(); await k2.drain();
    for (const t of SUMS) assert.deepEqual(rows(db, t), want[t], `${t}: rebuilt whole`);
    assert.equal(db.prepare(`SELECT v FROM rollup_state WHERE k = 'sums'`).get()?.v, SUMS_VERSION);
    assert.ok(logs.some((m) => /summaries rebuilt/.test(m)), logs.join(' | '));

    db.exec(`DELETE FROM task_rollup`);
    logs.length = 0;
    const k3 = keeper();
    await k3.catchUp(); await k3.drain();
    assert.equal(rows(db, 'task_rollup').length, 0, 'with the marker current nothing is rebuilt again');
    assert.ok(!logs.some((m) => /summaries rebuilt/.test(m)));
  });
});

test('the rebuild runs once per keeper, even when drain is called many times', async () => {
  await withMac(async ({ store, db, logs, keeper }) => {
    store.insertEvents(turns('s1', Date.now() - 3 * H, 2));
    const k = keeper();
    await k.catchUp();
    for (let i = 0; i < 3; i++) await k.drain();
    assert.equal(logs.filter((m) => /summaries rebuilt/.test(m)).length, 1);
    db.exec(`DELETE FROM rollup_state WHERE k = 'sums'`);
    await k.drain();
    assert.equal(logs.filter((m) => /summaries rebuilt/.test(m)).length, 1, 'the same keeper does not look again');
  });
});

test('a drain after a few new rows rewrites only their quarter hour and reads only near it; a drain with nothing new does nothing', async () => {
  await withMac(async ({ store, db, keeper }) => {
    const t0 = Date.now() - 30 * H;
    store.insertEvents([...turns('s1', t0, 60, { gap: 25 * M }), ...turns('s2', t0, 60, { gap: 25 * M })]);
    const k = keeper();
    await k.catchUp(); await k.drain();
    const changes = () => Number(db.prepare('SELECT total_changes() n').get().n);
    let read = 0;
    const prepare = db.prepare.bind(db);
    db.prepare = (sql) => {
      const st = prepare(sql);
      if (!/^SELECT \* FROM events WHERE/.test(sql)) return st;
      return { all: (...a) => { const r = st.all(...a); read += r.length; return r; }, get: (...a) => st.get(...a), run: (...a) => st.run(...a) };
    };
    const ids = (t) => new Map(db.prepare(`SELECT rowid id, session_id, bucket FROM ${t}`).all().map((r) => [r.id, `${r.session_id}:${r.bucket}`]));
    const tables = ['event_rollup', 'prompt_rollup', 'task_rollup', ...db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'card\\_%' ESCAPE '\\' AND name <> 'card_state'`).all().map((r) => r.name)
      .filter((t) => db.prepare(`SELECT 1 FROM pragma_table_info(?) WHERE name = 'bucket'`).get(t))];
    const before = Object.fromEntries(tables.map((t) => [t, ids(t)]));

    let c = changes();
    assert.equal(await k.drain(), 0);
    assert.equal(changes() - c, 0, 'nothing new, nothing written');

    const add = [['s1', 2], ['s1', 55], ['s2', 30]].map(([sid, i]) => [sid, i, t0 + i * 25 * M + 2 * M + 1000]);
    store.insertEvents(add.map(([sid, i, at]) => eventRow('api_request', at, { 'user.account_uuid': 'u1', 'session.id': sid, 'prompt.id': `${sid}-${i}`, model: 'claude-sonnet-5-5', input_tokens: 5, output_tokens: 1 })));
    c = changes(); read = 0;
    assert.equal(await k.drain(), 3);
    const own = new Set(add.flatMap(([sid, i, at]) => [at, t0 + i * 25 * M].map((t) => `${sid}:${t - (t % 900_000)}`)));
    for (const t of tables) {
      const now = ids(t);
      for (const [id, key] of before[t]) if (!own.has(key)) assert.equal(now.get(id), key, `${t}: ${key} is kept as it was`);
    }
    assert.ok(read < 30, `read ${read} rows near the changes`);
    c = changes();
    assert.equal(await k.drain(), 0);
    assert.equal(changes() - c, 0, 'drained once, then nothing');
  });
});
