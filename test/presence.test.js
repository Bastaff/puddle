import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startPersonal } from '../companion/personal.js';
import { parseIdle, parseDisplay, parseLocked, presenceState, noteTeams, startPresence, startPresenceSend, presenceTable } from '../companion/presence.js';
import { presenceIntervals, resolveHuman, sessionSegments } from '../collector/worktime.js';
import { freePort } from './port.js';
import { RULES } from '../collector/db.js';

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

test('a minute is stored as present or not, only while on', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  const db = new DatabaseSync(path.join(dir, 'personal.db'));
  let idle = 5, t = Date.parse('2026-12-08T10:00:10Z');
  const p = startPresence({ dir, db, screen: async () => null, every: 3600_000, idle: async () => idle, now: () => t });
  try {
    assert.equal(await p.sample(), null, 'off: nothing sampled');
    fs.writeFileSync(path.join(dir, 'presence'), 'on');
    assert.deepEqual(await p.sample(), { minute: Date.parse('2026-12-08T10:00:00Z'), present: 0 }, 'the first reading after the helper starts says nothing');
    t += 20_000;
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
  const logged = [];
  let t = Date.parse('2026-12-08T10:00:30Z');
  const p = startPresence({ dir, db, screen: async () => null, every: 3600_000, idle: async () => 5, now: () => t, log: (m) => logged.push(m) });
  try {
    fs.writeFileSync(path.join(dir, 'presence'), 'on');
    await p.sample(); t += 20_000;
    db.exec('DELETE FROM presence_min');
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
    assert.equal(me.store.db.prepare('PRAGMA busy_timeout').get().timeout, 0, 'its own writes give up at once');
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

const at = (hms) => Date.parse(`2026-12-21T${hms}Z`);
async function mac(readings, before = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-'));
  fs.writeFileSync(path.join(dir, 'presence'), 'on');
  const db = new DatabaseSync(path.join(dir, 'personal.db')), log = [];
  let t = 0, idle = 0, seen = null;
  presenceTable(db); before(db);
  const p = startPresence({ dir, db, screen: async () => seen, every: 3600_000, follow: 3600_000, idle: async () => idle, now: () => t, log: (m) => log.push(m) });
  try {
    for (const [when, s, screen = null] of readings) { t = at(when); idle = s; seen = screen; await p.sample(); }
    const rows = db.prepare('SELECT minute, present FROM presence_min ORDER BY minute').all().map((r) => ({ minute: Number(r.minute), present: Number(r.present) }));
    const reads = db.prepare('SELECT * FROM presence_read ORDER BY at').all().map((r) => ({ ...r }));
    return { rows, reads, log, by: Object.fromEntries(rows.map((r) => [new Date(r.minute).toISOString().slice(11, 16), r.present])) };
  } finally { p.stop(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('readings a minute apart: under 60 s since the last touch is present', async () => {
  const { by, log } = await mac([['09:00:10', 500], ['09:01:10', 59.9], ['09:02:10', 60], ['09:03:10', 0], ['09:04:10', 60.1]]);
  assert.deepEqual(by, { '09:00': 0, '09:01': 1, '09:02': 0, '09:03': 1, '09:04': 0 });
  assert.deepEqual(log, []);
});

test('the Mac wakes by itself: a low idle time is not a person, and the time asleep is away', async () => {
  const { by, log } = await mac([['09:00:10', 5], ['09:01:10', 5], ['09:05:02', 1], ['09:05:22', 21], ['09:06:02', 61]]);
  assert.deepEqual(by, { '09:00': 0, '09:01': 1, '09:02': -1, '09:03': -1, '09:04': -1, '09:05': 0, '09:06': 0 });
  assert.deepEqual(log, ['presence: asleep 232 s, 3 min away, not touched']);
});

test('the person opens the lid: the second reading sees the touch', async () => {
  const { by, log } = await mac([['09:01:10', 5], ['09:05:02', 1], ['09:05:22', 4]]);
  assert.equal(by['09:05'], 1);
  assert.deepEqual(log, ['presence: asleep 232 s, 3 min away, touched']);
});

test('asleep again before the second reading: the next one is a first reading too', async () => {
  const { by, log } = await mac([['09:01:10', 5], ['09:05:02', 1], ['09:20:02', 0], ['09:20:22', 20]]);
  assert.equal(by['09:05'], 0); assert.equal(by['09:12'], -1); assert.equal(by['09:20'], 0);
  assert.deepEqual(log, ['presence: asleep 232 s, 3 min away, asleep again', 'presence: asleep 900 s, 14 min away, not touched']);
});

test('time asleep never replaces a minute that was present, and goes back 60 minutes at most', async () => {
  const { by, rows } = await mac([['09:01:10', 5], ['12:00:10', 1]], (db) => db.prepare(`INSERT INTO presence_min (user_key, minute, present) VALUES ('', ?, 1)`).run(at('11:30:00')));
  assert.equal(by['11:30'], 1); assert.equal(by['11:31'], -1); assert.equal(by['11:01'], -1); assert.equal(by['11:00'], undefined);
  assert.equal(rows.length, 61);
});

test('a restart, a switch off and a clock set back leave the time between unknown', async () => {
  const kept = (db) => db.prepare(`INSERT INTO presence_min (user_key, minute, present) VALUES ('', ?, 1)`).run(at('09:00:00'));
  const { by, log } = await mac([['09:30:10', 1], ['09:20:10', 1]], kept);
  assert.deepEqual(by, { '09:00': 1, '09:20': 0, '09:30': 0 });
  assert.deepEqual(log, []);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-')), db = new DatabaseSync(path.join(dir, 'personal.db'));
  let t = at('09:00:10');
  const p = startPresence({ dir, db, screen: async () => null, every: 3600_000, follow: 3600_000, idle: async () => 1, now: () => t });
  try {
    for (const [v, when] of [['on', '09:00:10'], ['off', '09:01:10'], ['on', '09:10:10']]) { fs.writeFileSync(path.join(dir, 'presence'), v); t = at(when); await p.sample(); }
    assert.deepEqual(db.prepare('SELECT minute FROM presence_min ORDER BY minute').all().map((r) => Number(r.minute)), [at('09:00:00'), at('09:10:00')]);
  } finally { p.stop(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a reading that fails while the Mac is awake is not a pause', async () => {
  const { by, log } = await mac([['09:00:10', 5], ['09:01:10', 5], ['09:02:10', null], ['09:03:10', 5]]);
  assert.deepEqual(by, { '09:00': 0, '09:01': 1, '09:03': 1 });
  assert.deepEqual(log, []);
});

test('every reading is kept as it was taken', async () => {
  const { reads } = await mac([['09:01:10', 5.25], ['09:02:10', 12.3456], ['09:05:02', 1]]);
  assert.deepEqual(reads, [{ at: at('09:01:10'), idle_ms: 5250, after_pause: 1, usable: null }, { at: at('09:02:10'), idle_ms: 12346, after_pause: 0, usable: null }, { at: at('09:05:02'), idle_ms: 1000, after_pause: 1, usable: null }]);
});

test('the second reading comes by itself', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-')), db = new DatabaseSync(path.join(dir, 'personal.db'));
  fs.writeFileSync(path.join(dir, 'presence'), 'on');
  let t = at('09:00:10');
  const p = startPresence({ dir, db, screen: async () => null, every: 3600_000, follow: 20, idle: async () => 1, now: () => t });
  try {
    await p.sample(); t += 20_000;
    for (let i = 0; i < 50 && db.prepare('SELECT COUNT(*) n FROM presence_read').get().n < 2; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(db.prepare('SELECT present FROM presence_min').all().map((r) => Number(r.present)), [1]);
  } finally { p.stop(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the sleep before the first prompt after opening the lid is not the person\'s time', async () => {
  const segs = sessionSegments([{ name: 'api_request', ts: at('10:21:53'), dur: 1000 }, { name: 'user_prompt', ts: at('10:26:53'), acted: true }]);
  const you = (rows) => resolveHuman(segs, presenceIntervals(rows)).filter((s) => s.kind === 'you').reduce((n, s) => n + s.b - s.a, 0) / 1000;
  const { rows } = await mac([['09:58:30', 5], ['09:59:30', 5], ['10:24:59', 1], ['10:25:19', 2], ['10:25:59', 3]]);
  assert.equal(you(rows.filter((r) => r.minute <= at('09:59:00') || r.minute >= at('10:25:00'))), 300, 'unknown minutes count, at most 5');
  assert.equal(you(rows), 113, 'the display came on 115 s before the prompt');
});

test('the readings stay on the Mac: the website gets the minutes only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-')), db = new DatabaseSync(path.join(dir, 'personal.db'));
  fs.writeFileSync(path.join(dir, 'presence'), 'on');
  const m0 = Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000, sent = [];
  let t = m0 + 10_000;
  const p = startPresence({ dir, db, screen: async () => null, every: 3600_000, follow: 3600_000, idle: async () => 7, now: () => t });
  const s = startPresenceSend({ dir, cloud: { connected: () => true, signInKey: () => 'k1', presence: async (b) => { sent.push(b); return { status: 200 }; } }, every: 3600_000 });
  try {
    await p.sample(); t += 60_000; await p.sample(); t += 180_000; await p.sample();
    await s.tick();
    assert.deepEqual(sent, [{ minutes: [[m0, 0], [m0 + 60_000, 1], [m0 + 240_000, 0]] }], 'a website that has not shown today\'s rules is not told about away minutes');
  } finally { p.stop(); s.stop(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('away minutes reach the website once it shows today\'s rules, whichever came first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pres-')), db = new DatabaseSync(path.join(dir, 'personal.db'));
  fs.writeFileSync(path.join(dir, 'presence'), 'on');
  const m0 = Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000, sent = [];
  let t = m0 + 10_000, rules = null;
  const p = startPresence({ dir, db, screen: async () => null, every: 3600_000, follow: 3600_000, idle: async () => 7, now: () => t });
  const s = startPresenceSend({ dir, cloud: { connected: () => true, signInKey: () => 'k1', presence: async (b) => { sent.push(b.minutes); return { status: 200, data: rules ? { rules } : {} }; } }, every: 3600_000, askEvery: 40 });
  const all = [[m0, 0], [m0 + 60_000, 1], [m0 + 120_000, 0, 1], [m0 + 180_000, 0, 1], [m0 + 240_000, 0]], shown = all.filter((m) => m.length === 2);
  try {
    await p.sample(); t += 60_000; await p.sample(); t += 180_000; await p.sample();
    await s.tick();
    assert.deepEqual(sent, [shown]);
    rules = RULES;
    await new Promise((ok) => setTimeout(ok, 60));
    await s.tick();
    assert.deepEqual(sent.at(-1), all, 'sent again in full once the website shows the rules');
    const n = sent.length;
    await s.tick();
    assert.equal(sent.length, n, 'and then not again');
  } finally { p.stop(); s.stop(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

const ON = { display: true, locked: false }, DARK = { display: false, locked: true };
test('display and lock are read from macOS\'s own reports', () => {
  const power = (line) => `Assertion status system-wide:\n   UserIsActive 1\nListed by owning process:\n${line}`;
  assert.equal(parseDisplay(power('   pid 357(powerd): [0x1] 05:23:43 PreventUserIdleSystemSleep named: "Powerd - Prevent sleep while display is on"')), true);
  assert.equal(parseDisplay(power('   pid 1(app): [0x2] 00:00:01 NoIdleSleepAssertion named: "Electron"')), false);
  assert.equal(parseDisplay(null), null);
  assert.equal(parseLocked('      "IOConsoleLocked" = No'), false);
  assert.equal(parseLocked('      "IOConsoleLocked" = Yes'), true);
  assert.equal(parseLocked('nothing here'), null);
});

test('a short sleep that resets the idle time while the display is off: nobody was there', async () => {
  const { by, reads, log } = await mac([['18:21:02', 296.4, ON], ['18:22:02', 356.4, ON], ['18:23:17', 7.1, DARK], ['18:32:29', 19.1, DARK], ['18:32:49', 39.1, DARK], ['18:35:18', 0, ON], ['18:35:38', 0.2, ON]]);
  assert.equal(by['18:23'], -1); assert.equal(by['18:32'], -1); assert.equal(by['18:35'], 1, 'the minute the person is back');
  assert.deepEqual(reads.map((r) => r.usable), [1, 1, 0, 0, 0, 1, 1]);
  assert.deepEqual(log, ['presence: asleep 552 s, 8 min away, not touched', 'presence: asleep 149 s, 2 min away, touched']);
});

test('touching a locked screen is not being there; a Mac that never reports its display counts by touch alone', async () => {
  const locked = await mac([['09:00:10', 5, ON], ['09:01:10', 5, { display: true, locked: true }], ['09:02:10', 5, ON]]);
  assert.deepEqual(locked.by, { '09:00': 0, '09:01': -1, '09:02': 1 });
  const silent = await mac([['09:00:10', 5, { display: false, locked: null }], ['09:01:10', 5, { display: false, locked: null }]]);
  assert.equal(silent.by['09:01'], 1); assert.deepEqual(silent.reads.map((r) => r.usable), [null, null]);
});

test('a database that kept readings before gains the new column and keeps its rows', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE presence_read (at INTEGER PRIMARY KEY, idle_ms INTEGER NOT NULL, after_pause INTEGER NOT NULL); INSERT INTO presence_read VALUES (1, 2, 0)');
  presenceTable(db); presenceTable(db);
  assert.deepEqual({ ...db.prepare('SELECT * FROM presence_read').get() }, { at: 1, idle_ms: 2, after_pause: 0, usable: null });
  db.close();
});
