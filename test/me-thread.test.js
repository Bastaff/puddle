import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../collector/db.js';
import { eventRow } from '../collector/otlp.js';
import { meThread, sameReads } from '../companion/me-thread.js';
import { makeCardKeeper } from '../collector/cards/mac.js';
import { DatabaseSync } from 'node:sqlite';

test('Me\'s cards are read on their own thread, with project names', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-me-thread-'));
  const store = openDb(path.join(dir, 'personal.db'));
  const me = meThread({ file: path.join(dir, 'personal.db') }), db = new DatabaseSync(path.join(dir, 'personal.db'));
  try {
    const t = Date.now() - 3600_000, who = { 'user.account_uuid': 'u1', 'session.id': 's1' };
    store.insertEvents([
      eventRow('user_prompt', t, { ...who, 'prompt.id': 'p1', prompt_length: 20, 'prompt.source': 'typed' }),
      eventRow('api_request', t + 5000, { ...who, 'prompt.id': 'p1', model: 'claude-sonnet-5-5', input_tokens: 100, output_tokens: 50 }),
      eventRow('tool_result', t + 9000, { ...who, 'prompt.id': 'p1', tool_name: 'Edit', success: 'true' }),
      eventRow('code_lines', t + 9500, { ...who, added: 12, removed: 3 }),
    ]);
    const sp = new URLSearchParams({ from: String(t - 864e5), to: String(Date.now() + 864e5), tz: '0' });
    assert.deepEqual(await me.ask({ kind: 'card', name: 'lines', search: sp.toString(), tz: 0 }), { building: true }, 'until the tables are built, a card says so');
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    const lines = await me.ask({ kind: 'card', name: 'lines', search: sp.toString(), tz: 0, projects: { s1: 'puddle' } });
    assert.equal(lines.codeLines?.[0]?.name, 'puddle', 'lines are filed under the project name');
    const totals = await me.ask({ kind: 'card', name: 'totals', search: sp.toString(), tz: 0 });
    assert.equal(totals.people[0].prompts, 1, 'the one prompt is counted');
    assert.ok((await me.ask({ kind: 'today', tz: 0 })).byHour.length === 24, 'today comes back from the same thread');
  } finally { me.close(); db.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the Work answers and the cards are read side by side; each says how long it waited and counted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-me-lanes-'));
  const store = openDb(path.join(dir, 'personal.db')), db = new DatabaseSync(path.join(dir, 'personal.db'));
  const me = meThread({ file: path.join(dir, 'personal.db') });
  try {
    const t = Date.now() - 3600_000, who = { 'user.account_uuid': 'u1', 'session.id': 's1' };
    store.insertEvents([eventRow('user_prompt', t, { ...who, 'prompt.id': 'p1', prompt_length: 20 }), eventRow('api_request', t + 5000, { ...who, 'prompt.id': 'p1', model: 'claude-sonnet-5-5', input_tokens: 100, output_tokens: 50 })]);
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    const search = new URLSearchParams({ from: String(t - 864e5), to: String(Date.now() + 864e5), tz: '0' }).toString(), told = [];
    const [tree, card] = await Promise.all([me.ask({ kind: 'work', what: 'tree', search, tz: 0, contexts: {} }, (x) => told.push(x)), me.ask({ kind: 'card', name: 'totals', search, tz: 0 }, (x) => told.push(x))]);
    assert.equal(tree.rows.length, 1);
    assert.equal(card.people[0].tokens, 150);
    assert.equal(told.length, 2);
    for (const x of told) assert.ok(x.ms >= 0 && x.wait >= 0 && x.all >= x.ms, JSON.stringify(x));
  } finally { me.close(); db.close(); store.close(); await new Promise((r) => setTimeout(r, 200)); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the same read is made once while nothing changes, again after any write, and every reader gets its own list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-me-same-')), file = path.join(dir, 'x.db');
  const writer = new DatabaseSync(file); writer.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (1), (2)');
  const raw = new DatabaseSync(file, { readOnly: true }), prepare = raw.prepare.bind(raw);
  let reads = 0; raw.prepare = (sql) => { if (/FROM t/.test(sql)) reads++; return prepare(sql); };
  const db = sameReads(raw), all = (n) => db.prepare('SELECT n FROM t WHERE n > ? ORDER BY n').all(n).map((r) => r.n);
  try {
    assert.deepEqual([all(0), all(0), reads], [[1, 2], [1, 2], 1]);
    assert.deepEqual([all(1), reads], [[2], 2], 'another question is another read');
    db.prepare('SELECT n FROM t WHERE n > ? ORDER BY n').all(0).splice(0);
    assert.deepEqual(all(0), [1, 2], 'one reader emptying its list leaves the others');
    writer.exec('INSERT INTO t VALUES (3)');
    assert.deepEqual(all(0), [1, 2, 3], 'a write is seen at the next read');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM t').get().n, 3);
  } finally { raw.close(); writer.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
