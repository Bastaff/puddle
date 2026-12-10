import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startPersonal } from '../companion/personal.js';
import { parseIdle, presenceState, noteTeams, startPresence, startPresenceSend, presenceTable } from '../companion/presence.js';
import { freePort } from './port.js';

test('the idle counter is read from macOS\'s own report', () => {
  assert.equal(parseIdle('  |   "HIDIdleTime" = 68412345678\n'), 68.412345678);
  assert.equal(parseIdle('nothing here'), null);
});

test('off by itself, on by default in a team, and the person\'s own choice wins', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  assert.deepEqual(presenceState(dir), { on: false, set: null, team: false });
  noteTeams(dir, 1);
  assert.deepEqual(presenceState(dir), { on: true, set: null, team: true });
  fs.writeFileSync(path.join(dir, 'presence'), 'off');
  assert.equal(presenceState(dir).on, false, 'switched off in a team stays off');
  noteTeams(dir, 0); fs.writeFileSync(path.join(dir, 'presence'), 'on');
  assert.equal(presenceState(dir).on, true);
});

test('a minute is stored as present or not, only while on, and nothing else is kept', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  const db = new DatabaseSync(path.join(dir, 'personal.db'));
  let idle = 5, t = Date.parse('2026-12-08T10:00:30Z');
  const p = startPresence({ dir, db, every: 3600_000, idle: async () => idle, now: () => t });
  try {
    assert.equal(await p.sample(), null, 'off: nothing sampled');
    fs.writeFileSync(path.join(dir, 'presence'), 'on');
    assert.deepEqual(await p.sample(), { minute: Date.parse('2026-12-08T10:00:00Z'), present: 1 });
    idle = 300; t += 60_000;
    assert.deepEqual(await p.sample(), { minute: Date.parse('2026-12-08T10:01:00Z'), present: 0 });
    idle = 2; t += 10_000;
    await p.sample();
    const rows = db.prepare('SELECT * FROM presence_min ORDER BY minute').all().map((r) => ({ ...r }));
    assert.deepEqual(rows.map((r) => [r.minute - Date.parse('2026-12-08T10:00:00Z'), r.present]), [[0, 1], [60_000, 1]], 'a minute with any input counts');
    assert.deepEqual(Object.keys(rows[0]).sort(), ['minute', 'present', 'user_key']);
  } finally { p.stop(); db.close(); }
});

test('minutes go to the website once, with only the minute and present', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  const db = new DatabaseSync(path.join(dir, 'personal.db'));
  presenceTable(db);
  const m0 = Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000;
  for (let i = 0; i < 3; i++) db.prepare(`INSERT INTO presence_min (user_key, minute, present) VALUES ('', ?, ?)`).run(m0 + i * 60_000, i % 2);
  const sent = [];
  const cloud = { connected: () => true, signInKey: () => 'k1', presence: async (b) => { sent.push(b); return { status: 200 }; } };
  const s = startPresenceSend({ dir, cloud, every: 3600_000 });
  try {
    await s.tick(); await s.tick();
    assert.equal(sent.length, 1, 'sent once');
    assert.deepEqual(sent[0], { minutes: [[m0, 0], [m0 + 60_000, 1], [m0 + 120_000, 0]] });
    db.prepare(`INSERT OR REPLACE INTO presence_min (user_key, minute, present) VALUES ('', ?, 1)`).run(m0);
    await s.tick();
    assert.deepEqual(sent[1], { minutes: [[m0, 1]] }, 'a minute that changes goes again');
  } finally { s.stop(); db.close(); }
});

test('the This Mac switch: round trip, local pages only', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  const port = await freePort();
  const p = startPersonal({ home, port, site: { nav: async () => ({ data: { teams: [] } }) } });
  await new Promise((r) => setTimeout(r, 200));
  const base = `http://127.0.0.1:${port}`, H = { 'content-type': 'application/json', 'x-puddle': '1' };
  try {
    assert.deepEqual(await (await fetch(`${base}/api/presence`)).json(), { on: false, set: null, team: false });
    assert.equal((await fetch(`${base}/api/presence`, { method: 'POST', headers: H, body: '{"on":true}' })).status, 200);
    assert.equal(fs.readFileSync(path.join(home, 'presence'), 'utf8'), 'on');
    assert.equal((await fetch(`${base}/api/presence`, { method: 'POST', headers: { ...H, origin: 'https://evil.example' }, body: '{"on":false}' })).status, 403);
    assert.equal((await fetch(`${base}/api/presence`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"on":false}' })).status, 403, 'only Puddle\'s own pages');
    assert.equal((await fetch(`${base}/api/presence`, { method: 'POST', headers: H, body: '{"on":"yes"}' })).status, 400);
  } finally { p.close(); }
});

test('while another writer holds the database, a presence minute does not wait: it is kept and written once the database is free', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  const file = path.join(dir, 'personal.db');
  const db = new DatabaseSync(file), other = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 0');
  const logged = [], t = Date.parse('2026-12-08T10:00:30Z');
  const p = startPresence({ dir, db, every: 3600_000, idle: async () => 5, now: () => t, log: (m) => logged.push(m) });
  try {
    fs.writeFileSync(path.join(dir, 'presence'), 'on');
    other.exec('BEGIN IMMEDIATE');
    const t0 = Date.now();
    assert.deepEqual(await p.sample(), { minute: Date.parse('2026-12-08T10:00:00Z'), present: 1 });
    assert.ok(Date.now() - t0 < 300, `sampling returned at once (${Date.now() - t0} ms)`);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM presence_min').get().n, 0, 'not written while locked');
    other.exec('COMMIT');
    for (let i = 0; i < 30 && !db.prepare('SELECT COUNT(*) n FROM presence_min').get().n; i++) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(db.prepare('SELECT minute, present FROM presence_min').all().map((r) => [Number(r.minute), r.present]), [[Date.parse('2026-12-08T10:00:00Z'), 1]], 'the minute arrives by itself');
    assert.deepEqual(logged, [], 'and nothing is reported as an error');
  } finally { p.stop(); other.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the helper\'s server never waits for the database: it still answers while a long write holds it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  const port = await freePort();
  const me = startPersonal({ home: dir, port });
  const other = new DatabaseSync(path.join(dir, 'personal.db'));
  try {
    assert.equal(me.store.db.prepare('PRAGMA busy_timeout').get().timeout, 0, 'its own writes give up at once instead of freezing the server');
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/popover`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
    other.exec('PRAGMA busy_timeout = 10000; BEGIN IMMEDIATE');
    const t0 = Date.now();
    const post = fetch(`http://127.0.0.1:${port}/api/flag-feedback`, { method: 'POST', headers: { 'x-claude-usage': '1' }, body: JSON.stringify({ user_key: 'u1', kind: 'ratelimit', verdict: 'no' }) });
    const pages = await Promise.all(Array.from({ length: 5 }, () => fetch(`http://127.0.0.1:${port}/api/popover`).then((r) => r.status)));
    assert.deepEqual(pages, [200, 200, 200, 200, 200]);
    assert.ok(Date.now() - t0 < 1000, `answered while the database was held (${Date.now() - t0} ms)`);
    await new Promise((r) => setTimeout(r, 400));
    other.exec('COMMIT');
    assert.equal((await post).status, 200, 'the held-up write goes through once the database is free');
    assert.equal(other.prepare('SELECT COUNT(*) n FROM flag_feedback').get().n, 1);
  } finally { other.close(); me.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
