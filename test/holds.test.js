import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openDb, tidyOld } from '../collector/db.js';
import { makeTurns } from '../collector/turns.js';
import { startPersonal } from '../companion/personal.js';
import { openDoor } from '../companion/server.js';
import { startPresence } from '../companion/presence.js';
import { freePort } from './port.js';

const HOLD = `
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[1]);
db.exec('PRAGMA busy_timeout = 10000; BEGIN IMMEDIATE');
console.log('holding');
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.argv[2]));
db.exec('COMMIT');
`;
const holder = async (file, ms) => { const p = spawn(process.execPath, ['--input-type=module', '-e', HOLD, file, String(ms)], { stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => p.stdout.once('data', r)); return p; };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-holds-'));

test('a turn ends once it has held the database nine times what ending it costs, and rests a ninth of the time it held', () => {
  let t = 0; const did = [], rests = [];
  const db = { isTransaction: true, exec: (sql) => { did.push(sql); t += 1; } };
  const { begin, breathe, end } = makeTurns(db, { now: () => t, pause: (ms) => rests.push(ms) });
  begin(); end();
  did.length = 0;
  begin();
  const held = [];
  for (let i = 0, from = t; i < 100; i++) { t += 2; if (breathe()) { held.push(t - from); from = t; } }
  end();
  assert.ok(held.length >= 8, `${held.length} turns`);
  assert.ok(Math.max(...held) <= 9 * 2 + 2 + 3, `longest ${Math.max(...held)}`);
  assert.ok(rests.every((r) => r > 0) && rests.length === held.length);
  assert.equal(did.filter((x) => x === 'COMMIT').length, did.filter((x) => x === 'BEGIN IMMEDIATE').length);
});

test('starting while another writer holds the database waits for it, also longer than five seconds', async () => {
  const dir = temp(), file = path.join(dir, 'personal.db');
  openDb(file).close();
  const other = await holder(file, 6500), gone = new Promise((r) => other.once('exit', r));
  let p = null;
  try {
    const t = Date.now();
    assert.doesNotThrow(() => { p = startPersonal({ home: dir, port: 0 }); });
    assert.ok(Date.now() - t > 5000, `it waited (${Date.now() - t} ms)`);
  } finally { await gone; p?.close(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a second helper stops at the port, and a caller who comes early waits for the first', async () => {
  const port = await freePort(), door = await openDoor(port);
  try {
    await assert.rejects(openDoor(port), { code: 'EADDRINUSE' });
    const asked = fetch(`http://127.0.0.1:${port}/`).then((r) => r.text());
    await new Promise((r) => net.connect(port, '127.0.0.1', function () { this.destroy(); r(); }));
    door.on('request', (req, res) => res.end('ready'));
    assert.equal(await asked, 'ready');
  } finally { door.close(); }
});

test('rows in an older shape are put right once, and later starts do not look again', () => {
  const dir = temp(), store = openDb(path.join(dir, 'personal.db')), db = store.db;
  try {
    const put = (dedupe, name, attrs) => db.prepare('INSERT INTO events (dedupe, ts, name, attrs_json) VALUES (?, 1, ?, ?)').run(dedupe, name, JSON.stringify(attrs));
    put('a', 'api_request', { request_id: 'r1' }); put('b', 'tool_result', { tool_use_id: 't1', tool_input: 'x', error: 'y', error_type: 'Error' });
    put('c', 'tool_decision', { tool_use_id: 't1' }); put('d', 'user_prompt', { 'prompt.id': 'p1' }); put('e', 'user_prompt', {});
    assert.equal(tidyOld(db), 4);
    const rows = db.prepare('SELECT dedupe, error, attrs_json FROM events ORDER BY id').all();
    assert.deepEqual(rows.map((r) => r.dedupe), ['api:r1', 'tr:t1', 'td:t1', 'up:p1', 'e']);
    assert.deepEqual([rows[1].error, JSON.parse(rows[1].attrs_json)], ['Error', { tool_use_id: 't1', error_type: 'Error' }]);
    put('f', 'api_request', { request_id: 'r2' });
    assert.equal(tidyOld(db), 0);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM events WHERE dedupe = 'f'").get().n, 1);
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a presence reading taken while the database is held is written whole, however many readings pass first', async () => {
  const dir = temp(), file = path.join(dir, 'personal.db'), db = new DatabaseSync(file), other = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 0');
  fs.writeFileSync(path.join(dir, 'presence'), 'on');
  let t = Date.parse('2026-12-08T10:00:30Z');
  const p = startPresence({ dir, db, screen: async () => null, every: 3600_000, idle: async () => 5, now: () => t });
  try {
    await p.sample();
    other.exec('BEGIN IMMEDIATE');
    for (let i = 0; i < 5; i++) { t += 60_000; await p.sample(); }
    const n = () => [db.prepare('SELECT COUNT(*) n FROM presence_read').get().n, db.prepare('SELECT COUNT(*) n FROM presence_min').get().n];
    assert.deepEqual(n(), [1, 1]);
    other.exec('COMMIT');
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(n(), [6, 6]);
  } finally { p.stop(); other.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
