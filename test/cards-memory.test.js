import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { schema } from '../collector/db.js';
import { sqliteSql } from '../collector/sql.js';
import { setupCards, buildCards, CARDS } from '../collector/cards/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DAY = 86_400_000;

function busyDay(file, { events, day = Math.floor(Date.now() / DAY) * DAY - 3 * DAY, pad = 780 }) {
  const db = new DatabaseSync(file);
  db.exec(schema());
  const add = db.prepare(`INSERT INTO events (dedupe, ts, name, user_key, session_id, prompt_id, tool_name, success, duration_ms, model, input_tokens, output_tokens, cache_read, cost_usd, prompt_length, attrs_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const attrs = JSON.stringify({ pad: 'x'.repeat(pad) });
  db.exec('BEGIN');
  for (let i = 0; i < events; i++) {
    const p = Math.floor(i / 10), s = p % 40, ts = day + Math.floor((i / events) * DAY);
    const name = i % 10 === 0 ? 'user_prompt' : i % 2 ? 'api_request' : 'tool_result';
    add.run(`e${i}`, ts, name, `u${s % 8}`, `s${s}`, `p${p}`, name === 'tool_result' ? 'Edit' : null, name === 'tool_result' ? 1 : null, 120,
      name === 'api_request' ? 'claude-opus-4-5' : null, 1200, 300, 9000, 0.01, name === 'user_prompt' ? 400 : null, attrs);
  }
  db.exec('COMMIT');
  db.close();
}

const tx = (db, S) => async (fn) => { db.exec('BEGIN'); try { await fn(S); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
const snapshot = (db) => CARDS.map((c) => db.prepare(`SELECT * FROM ${db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?`).get(`card_${c.name}_v%`).name} ORDER BY 1, 2, 3, 4`).all().map((r) => JSON.stringify(r)).join('\n'));

test('card tables built in small steps are the same as built all at once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-cards-'));
  try {
    const got = [];
    for (const most of [400, 1e9]) {
      const file = path.join(dir, `${most}.db`);
      busyDay(file, { events: 6000, pad: 20 });
      const db = new DatabaseSync(file), S = sqliteSql(db);
      await setupCards(S);
      await buildCards(S, { tx: tx(db, S), most });
      got.push(snapshot(db));
      db.close();
    }
    assert.ok(got[0].some((t) => t.length), 'some card has rows');
    assert.deepEqual(got[0], got[1]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the website's busiest day builds its card tables within a small heap (production runs in 512 MiB)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-cards-'));
  try {
    const file = path.join(dir, 'busy.db');
    busyDay(file, { events: 35_000 });
    const run = `const { DatabaseSync } = await import('node:sqlite');
      const { sqliteSql } = await import(${JSON.stringify(path.join(HERE, '../collector/sql.js'))});
      const { setupCards, buildCards } = await import(${JSON.stringify(path.join(HERE, '../collector/cards/index.js'))});
      const db = new DatabaseSync(${JSON.stringify(file)}), S = sqliteSql(db);
      await setupCards(S);
      await buildCards(S, { tx: async (fn) => { db.exec('BEGIN'); try { await fn(S); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } });
      console.log('built');`;
    const r = spawnSync(process.execPath, ['--max-old-space-size=128', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', run], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr.split('\n').find((l) => /heap|Error/.test(l)) || r.stderr.slice(-300));
    assert.match(r.stdout, /built/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
