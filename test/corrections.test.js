import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openDb, statements, RULES } from '../collector/db.js';
import { pgSql } from '../collector/sql.js';
import { parseLogs, KEPT } from '../collector/otlp.js';
import { startMirror } from '../companion/mirror.js';
import { makeCloud } from '../companion/cloud.js';
import { startPresenceSend, presenceTable } from '../companion/presence.js';
import { MIN, CORRECTS, corrects } from './corrections-cases.js';

test(`sqlite: ${CORRECTS}`, async () => {
  const s = openDb(':memory:', { rollup: true });
  try { await corrects(s); } finally { s.close(); }
});

const newMac = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix)), store = openDb(path.join(dir, 'personal.db'));
  store.db.exec('CREATE TABLE IF NOT EXISTS mirror_again (id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT NOT NULL); CREATE TABLE IF NOT EXISTS mirror_gone (id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT NOT NULL, session_id TEXT, ts INTEGER)');
  const ins = store.db.prepare(`INSERT INTO events (id, dedupe, ts, name, user_key, session_id, prompt_length, source) VALUES (?, ?, ?, 'user_prompt', 'u', 's1', ?, 'transcript')`);
  return { dir, store, add: (id, key, len = 1) => ins.run(id, key, Date.now() - MIN, len), state: () => JSON.parse(fs.readFileSync(path.join(dir, 'mirror.json'), 'utf8')),
    put: (st) => fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ who: 'a@b.test', ...st })), done() { store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
};
const sentKeys = (body) => parseLogs(body).map((r) => r.key ?? r.dedupe);
const cloudOf = (ingest, more = {}) => ({ connected: () => true, email: () => 'a@b.test', ingest, ...more });
const quick = () => mock.method(globalThis, 'setTimeout', ((real) => (fn, ms, ...a) => real(fn, ms > 1000 && ms < 5000 ? 1 : ms, ...a))(globalThis.setTimeout));

test('a Mac on the earlier upload format sends its rows once more and keeps its other places', async () => {
  const m0 = newMac('corr-v5-'), timer = quick();
  try {
    for (let i = 1; i <= 5; i++) m0.add(i, `up:k${i}`);
    m0.put({ v: 4, last: 5, redo: 3, gone: 2, pre: true, ends: [[5, 'up:k5']] });
    const sent = [], m = startMirror({ dir: m0.dir, cloud: cloudOf(async (b) => { sent.push(...sentKeys(b)); return { status: 200 }; }, { preview: async () => assert.fail('the totals are not sent again') }), every: 3_600_000 });
    await m.tick(); await m.tick(); m.stop();
    assert.deepEqual(sent, ['up:k1', 'up:k2', 'up:k3', 'up:k4', 'up:k5'], 'every row, once');
    const st = m0.state();
    assert.deepEqual([st.v, st.last, st.redo, st.gone, st.pre], [6, 5, 3, 2, true]);
  } finally { timer.mock.restore(); m0.done(); }
});

test('a place that cannot be checked against the rows is not trusted: rows whose ids were given out again still go', async () => {
  const m0 = newMac('corr-ends-');
  try {
    for (let i = 1; i <= 3; i++) m0.add(i, `up:new${i}`);
    m0.put({ v: 4, last: 3, redo: 0, gone: 0, pre: true });
    const sent = [], m = startMirror({ dir: m0.dir, cloud: cloudOf(async (b) => { sent.push(...sentKeys(b)); return { status: 200 }; }), every: 3_600_000 });
    await m.tick(); m.stop();
    assert.deepEqual(sent, ['up:new1', 'up:new2', 'up:new3']);
  } finally { m0.done(); }
});

test('one refused row in the resend queue does not hold back the others', async () => {
  const m0 = newMac('corr-poison-');
  try {
    for (let i = 1; i <= 6; i++) { m0.add(i, `up:k${i}`); m0.store.db.prepare('INSERT INTO mirror_again (dedupe) VALUES (?)').run(`up:k${i}`); }
    m0.put({ v: 6, last: 6, sure: 6, rules: RULES, redo: 0, gone: 0, pre: true, ends: [[6, 'up:k6']] });
    const kept = [], m = startMirror({ dir: m0.dir, cloud: cloudOf(async (b) => { const k = sentKeys(b); if (k.includes('up:k4')) return { status: 400 }; kept.push(...k); return { status: 200, data: { rules: RULES } }; }), every: 3_600_000 });
    await m.tick(); m.stop();
    assert.deepEqual(kept.sort(), ['up:k1', 'up:k2', 'up:k3', 'up:k5', 'up:k6']);
    assert.equal(m0.state().redo, 6);
  } finally { m0.done(); }
});

const site = () => {
  const rows = new Map(), s = { rows, asks: 0, fixes: false, async ingest(b) {
    s.asks++;
    for (const r of parseLogs(b)) { const k = r.key ?? r.dedupe; if (s.fixes || !rows.has(k)) rows.set(k, r.prompt_length); }
    return { status: 200, data: { pace: 0, batch: 200, ...(s.fixes ? { rules: RULES } : {}) } };
  } };
  return s;
};
const later = (ms) => { const real = Date.now; Date.now = () => real() + ms; return () => { Date.now = real; }; };
const HOUR = 61 * 60_000;

test('a correction sent to a website that does not keep corrections stays waiting, asked about once an hour, and lands once the website keeps them', async () => {
  const m0 = newMac('corr-old-site-'), w = site(), start = () => startMirror({ dir: m0.dir, cloud: cloudOf(w.ingest), every: 3_600_000 }), wrong = () => [...w.rows.values()].filter((n) => n === 1).length;
  let back = () => {};
  try {
    for (let i = 1; i <= 450; i++) { m0.add(i, `up:k${i}`, 2); w.rows.set(`up:k${i}`, 1); }
    m0.put({ v: 4, last: 450, redo: 0, gone: 0, pre: true, ends: [[450, 'up:k450']] });
    let m = start();
    for (let i = 0; i < 20; i++) await m.tick();
    assert.equal(w.asks, 1, 'one batch, not a loop');
    assert.equal(wrong(), 450, 'the website kept the earlier values');
    assert.deepEqual([m0.state().last, m0.state().sure], [450, 0], 'so nothing counts as delivered');
    m0.add(451, 'up:k451', 2);
    await m.tick();
    assert.deepEqual([w.rows.get('up:k451'), w.asks], [2, 2], 'new work still goes up at once');
    const size = fs.statSync(path.join(m0.dir, 'mirror.json')).size;
    back = later(HOUR);
    for (let i = 0; i < 20; i++) await m.tick();
    assert.equal(w.asks, 3, 'asked again after an hour, once');
    assert.equal(fs.statSync(path.join(m0.dir, 'mirror.json')).size, size, 'what waits is a place, not a list');
    back(); m.stop();

    w.fixes = true;
    m = start();
    await m.tick(); m.stop();
    assert.equal(wrong(), 0, 'after a restart of the app and an update of the website every row is right');
    assert.deepEqual([m0.state().last, m0.state().sure], [451, 451]);
    const asks = w.asks; m = start(); await m.tick(); await m.tick(); m.stop();
    assert.equal(w.asks, asks, 'and nothing is sent twice');
  } finally { back(); m0.done(); }
});

test('a website put back to its earlier code: later corrections wait, and go once it is new again', async () => {
  const m0 = newMac('corr-rollback-'), w = site(), m = startMirror({ dir: m0.dir, cloud: cloudOf(w.ingest), every: 3_600_000 });
  const fix = (i, len) => { m0.store.db.prepare('UPDATE events SET prompt_length = ? WHERE id = ?').run(len, i); m0.store.db.prepare('INSERT INTO mirror_again (dedupe) VALUES (?)').run(`up:k${i}`); };
  const back = [];
  try {
    w.fixes = true;
    for (let i = 1; i <= 300; i++) m0.add(i, `up:k${i}`, 2);
    m0.put({ v: 6, pre: true });
    await m.tick();
    assert.equal(m0.state().sure, 300);
    fix(5, 3); await m.tick();
    assert.equal(w.rows.get('up:k5'), 3);

    w.fixes = false;
    fix(200, 4); await m.tick();
    assert.equal(w.rows.get('up:k200'), 2, 'the earlier code keeps what it has');
    assert.deepEqual([m0.state().sure, m0.state().redo], [199, 2]);
    fix(100, 5); m0.add(301, 'up:k301', 2);
    const asks = w.asks;
    await m.tick(); await m.tick();
    assert.equal(w.asks, asks + 1, 'only the new row went');
    assert.equal(m0.state().sure, 99);

    w.fixes = true;
    back.push(later(HOUR));
    await m.tick();
    assert.deepEqual([w.rows.get('up:k200'), w.rows.get('up:k100'), m0.state().sure, m0.state().last], [4, 5, 301, 301]);
  } finally { for (const f of back) f(); m.stop(); m0.done(); }
});

test('the same rows go to a second account, and a resend queue that lost its oldest entries sends every row', async () => {
  const m0 = newMac('corr-queue-'), w = site(); w.fixes = true;
  let who = 'a@b.test';
  const m = startMirror({ dir: m0.dir, cloud: { ...cloudOf(w.ingest), email: () => who }, every: 3_600_000 });
  try {
    for (let i = 1; i <= 50; i++) m0.add(i, `up:k${i}`, 2);
    m0.put({ v: 6, pre: true });
    await m.tick(); who = 'c@d.test'; w.rows.clear(); await m.tick();
    assert.deepEqual([w.rows.size, m0.state().sure], [50, 50], 'signed in as someone else: from the start');
    m0.store.db.exec('UPDATE events SET prompt_length = 9');
    m0.store.db.prepare('INSERT INTO mirror_again (id, dedupe) VALUES (?, ?)').run(200_050, 'up:k50');
    await m.tick();
    assert.equal([...w.rows.values()].filter((n) => n === 9).length, 50);
  } finally { m.stop(); m0.done(); }
});

test('a website that asks for a longer wait than one round is left alone until then', async () => {
  const m0 = newMac('corr-wait-');
  let asks = 0, back = () => {};
  const m = startMirror({ dir: m0.dir, cloud: cloudOf(async () => { asks++; return asks === 1 ? { status: 429, data: { pace: 120_000 } } : { status: 200, data: { pace: 0, batch: 200, rules: RULES } }; }), every: 3_600_000 });
  try {
    m0.add(1, 'up:k1');
    await m.tick(); await m.tick(); await m.tick();
    assert.equal(asks, 1);
    back = later(121_000);
    await m.tick();
    assert.deepEqual([asks, m0.state().last], [2, 1]);
  } finally { back(); m.stop(); m0.done(); }
});

test('minutes at the keyboard and projects wait the same way for a website that keeps corrections', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corr-more-')), db = new DatabaseSync(path.join(dir, 'personal.db'));
  let back = () => {}, rules = {};
  const minutes = [], posted = [], m0 = Math.floor(Date.now() / MIN) * MIN - 10 * MIN;
  presenceTable(db);
  const put = db.prepare("INSERT OR REPLACE INTO presence_min (user_key, minute, present) VALUES ('', ?, 1)");
  const p = startPresenceSend({ dir, cloud: { connected: () => true, signInKey: () => 'k1', presence: async (b) => { minutes.push(b.minutes.length); return { status: 200, data: { saved: 1, ...rules } }; } }, every: 3_600_000 });
  fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(dir, 'token'), 'key-1');
  const cloud = makeCloud({ dir, env: {}, fetchImpl: async (url, o) => { const list = JSON.parse(o.body).sessions; posted.push(list.map((x) => x.session_id).join()); return { status: 200, json: async () => ({ saved: list.length, branch: true, ...rules }) }; } });
  const scan = (...ids) => ({ accounts: [], sessions: ids.map((id) => ({ id, tool: 'codex', noRepo: true, folder: 'notes', end: Date.now() + 3 * HOUR })) });
  try {
    put.run(m0); put.run(m0 + MIN);
    await p.tick(); await p.tick(); put.run(m0 + 2 * MIN); await p.tick();
    assert.deepEqual(minutes, [2, 1]);
    await cloud.syncContexts(scan('s1')); await cloud.syncContexts(scan('s1')); await cloud.syncContexts(scan('s1', 's2'));
    assert.deepEqual(posted, ['s1', 's2']);
    rules = { rules: RULES };
    back = later(HOUR);
    await p.tick(); await p.tick();
    assert.deepEqual(minutes, [2, 1, 3], 'all three again, once');
    await cloud.syncContexts(scan('s1', 's2')); await cloud.syncContexts(scan('s1', 's2'));
    assert.deepEqual(posted, ['s1', 's2', 's1,s2']);
  } finally { back(); p.stop(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rows kept in a different way need a higher RULES, so every Mac sends its corrections again', () => {
  const kept = createHash('sha1').update(statements(pgSql({ query: async () => ({ rows: [] }) })).insEvent.replace(/\s+/g, ' ')).digest('hex').slice(0, 12);
  assert.deepEqual([RULES, kept], [1, 'd035b4469bdb'], 'raise RULES if a sent row now ends up different; then note the new value here');
  const fields = createHash('sha1').update(JSON.stringify([...[KEPT.ATTRS, KEPT.CODEX_ATTRS].map((o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))), KEPT.events])).digest('hex').slice(0, 12);
  assert.deepEqual([RULES, fields], [1, 'd2786609e04d'], 'raise RULES when the website keeps other fields or event names, so rows sent before it did go again; then note the new value here');
});

test('a row sent to a website that does not know a field yet arrives complete once the website does', async () => {
  const m0 = newMac('corr-new-field-'), there = newMac('corr-new-field-site-');
  let knows = false, back = () => {};
  const ingest = async (b) => {
    const rows = parseLogs(b);
    if (!knows) for (const r of rows) { delete r.attrs.wait_ms; if (r.key === 'cb:x') r.name = null; }
    there.store.insertEvents(rows.filter((r) => r.name));
    return { status: 200, data: { pace: 0, batch: 200, ...(knows ? { rules: RULES } : {}) } };
  };
  const got = () => there.store.db.prepare(`SELECT name, json_extract(attrs_json, '$.wait_ms') w, json_extract(attrs_json, '$.pre_tokens') p FROM events ORDER BY name`).all().map((r) => [r.name, r.w == null ? null : Number(r.w), r.p == null ? null : Number(r.p)]);
  try {
    m0.add(1, 'up:k1', 2); m0.add(2, 'cb:x', 2);
    m0.store.db.exec(`UPDATE events SET attrs_json = json_set(COALESCE(attrs_json, '{}'), '$.wait_ms', 70) WHERE id = 1; UPDATE events SET name = 'context_compact', attrs_json = json_set(COALESCE(attrs_json, '{}'), '$.pre_tokens', 9) WHERE id = 2`);
    m0.put({ v: 6, pre: true });
    const m = startMirror({ dir: m0.dir, cloud: cloudOf(ingest), every: 3_600_000 });
    await m.tick();
    assert.deepEqual(got(), [['user_prompt', null, null]]);
    assert.equal(m0.state().sure, 0, 'nothing counts as delivered');
    knows = true; back = later(HOUR);
    await m.tick(); m.stop();
    assert.deepEqual(got(), [['context_compact', null, 9], ['user_prompt', 70, null]]);
    assert.deepEqual([m0.state().last, m0.state().sure], [2, 2]);
  } finally { back(); m0.done(); there.done(); }
});

test('a row removed and then stored again on the Mac is not removed from the website', async () => {
  const m0 = newMac('corr-back-');
  try {
    m0.add(1, 'cx:s1:1');
    for (const k of ['cx:s1:1', 'cx:s1:2']) m0.store.db.prepare('INSERT INTO mirror_gone (dedupe, session_id, ts) VALUES (?, ?, ?)').run(k, 's1', Date.now());
    const gone = [], m = startMirror({ dir: m0.dir, cloud: cloudOf(async () => ({ status: 200 }), { forget: async (b) => { gone.push(...b.gone.map((x) => x.key)); return { status: 200 }; } }), every: 3_600_000 });
    await m.tick(); m.stop();
    assert.deepEqual(gone, ['cx:s1:2']);
  } finally { m0.done(); }
});

const reader = async (prefix, files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix)), logs = path.join(dir, 'projects', 'proj');
  fs.mkdirSync(path.join(logs, 's1', 'subagents'), { recursive: true });
  const write = (name, rows, age) => { const f = path.join(logs, name); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); if (age) { const t = new Date(Date.now() - age); fs.utimesSync(f, t, t); } };
  for (const [name, rows, age] of files) write(name, rows, age);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir; process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import(`../collector/backfill.js?${prefix}=${Date.now()}`);
  const store = openDb(path.join(dir, 'personal.db'));
  return { dir, store, write, make: () => makeBackfill(store.db, { home: dir, notify() {}, log() {} }), queued: () => store.db.prepare('SELECT dedupe FROM mirror_again ORDER BY dedupe').all().map((r) => r.dedupe), done() { store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
};
const iso = (m) => new Date(Date.parse('2026-01-01T10:00:00Z') + m * MIN).toISOString();
const said = (pid, m, text, extra = {}) => ({ type: 'user', sessionId: 's1', promptId: pid, timestamp: iso(m), message: { role: 'user', content: text }, ...extra });
const answered = (rid, m, usage, extra = {}) => ({ type: 'assistant', sessionId: 's1', requestId: rid, timestamp: iso(m), message: { model: 'claude-opus-5-5', content: [], usage }, ...extra });
const side = { isSidechain: true, agentId: 'a1' };

test('a prompt that was another agent\'s is marked so once on the re-read; the person\'s own stay as they are', async () => {
  const peer = { isMeta: true, origin: { kind: 'peer' } };
  const r = await reader('corr-peer-', [
    ['s1.jsonl', [said('mine', 0, 'hello', { origin: { kind: 'human' } }), said('peer', 1, 'message', peer), said('old', 2, 'no origin'), said('picture', 3, [{ type: 'image' }]), said('picture', 3.5, 'note', { isMeta: true }), said('moved', 4, 'message', peer)], MIN * 120],
    ['s1/subagents/agent-a1.jsonl', [said('peer', 1.5, 'x'.repeat(90), side), said('old', 2, 'no origin', side), said('picture', 3.2, 'y'.repeat(50), side), said('moved', 4.5, 'z'.repeat(70), side), said('nomain', 5, 'w'.repeat(60), side)]],
  ]);
  try {
    r.make().run();
    const ins = r.store.db.prepare(`INSERT INTO events (dedupe, ts, name, user_key, session_id, prompt_id, prompt_length, attrs_json, source) VALUES (?, ?, 'user_prompt', 'u', 's1', ?, ?, '{}', 'transcript')`);
    for (const [pid, m, len] of [['peer', 1.5, 90], ['picture', 3.2, 50], ['moved', 4.5, 71], ['nomain', 5, 60]]) ins.run(`up:${pid}`, Date.parse(iso(m)), pid, len);
    r.store.db.exec("UPDATE meta SET value = '12' WHERE key = 'backfill_version'; DELETE FROM mirror_again");
    fs.writeFileSync(path.join(r.dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
    const src = () => Object.fromEntries(r.store.db.prepare(`SELECT prompt_id, json_extract(attrs_json, '$."prompt.source"') s FROM events WHERE name = 'user_prompt'`).all().map((x) => [x.prompt_id, x.s]));
    const want = { mine: 'typed', old: 'other', peer: 'subagent', picture: null, moved: null, nomain: null };
    const bf = r.make();
    let at = Date.now(), slices = 0;
    const open = fs.openSync, clock = mock.method(Date, 'now', () => at), logs = mock.method(fs, 'openSync', (f, ...a) => { if (String(f).endsWith('.jsonl')) at += 10; return open(f, ...a); });
    try { do slices++; while (bf.run({ budgetMs: 1 }).more && slices < 10); } finally { clock.mock.restore(); logs.mock.restore(); }
    assert.equal(slices, 2, 'one log per slice');
    assert.deepEqual(src(), want, 'only the row another agent\'s record wrote, whose id the main log has as a message');
    assert.deepEqual(r.queued(), ['up:peer'], 'and it is sent again');
    r.store.db.exec('DELETE FROM mirror_again');
    bf.run({ full: true }); r.make().run({ full: true });
    assert.deepEqual([src(), r.queued()], [want, []], 'once');
  } finally { r.done(); }
});

test('a request copied into a branched conversation keeps the numbers of the original', async () => {
  const usage = { input_tokens: 2, output_tokens: 474, cache_read_input_tokens: 314824, cache_creation_input_tokens: 6221 }, none = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const tool = [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'ls' } }], result = (extra = {}) => ({ type: 'user', sessionId: 's1', timestamp: iso(2), message: { content: [{ type: 'tool_result', tool_use_id: 'tu1' }] }, ...extra });
  const own = answered('r1', 1, usage), copy = answered('r1', 1, none, { sessionId: 's2', requestSessionId: 's1' });
  own.message.content = tool; copy.message.content = tool;
  for (const order of [[120, 0], [0, 120]]) {
    const r = await reader(`corr-copy${order[0]}-`, [['s1.jsonl', [said('p1', 0, 'go'), own, result()], MIN * order[0]], ['s2.jsonl', [copy, result({ sessionId: 's2' }), answered('r2', 3, usage, { sessionId: 's2' })], MIN * order[1]]]);
    try {
      r.make().run();
      const got = r.store.db.prepare(`SELECT dedupe, session_id s, cache_read c FROM events WHERE name IN ('api_request', 'tool_result') ORDER BY dedupe`).all().map((x) => ({ ...x }));
      assert.deepEqual(got, [{ dedupe: 'api:r1', s: 's1', c: 314824 }, { dedupe: 'api:r2', s: 's2', c: 314824 }, { dedupe: 'tr:tu1', s: 's1', c: null }]);
    } finally { r.done(); }
  }
});

test('a row that changes while its first upload is on the way is sent again', async () => {
  const r = await reader('corr-race-', [['s1.jsonl', [said('p1', 0, 'go'), answered('r1', 1, { input_tokens: 1, output_tokens: 5 })]]]);
  const timer = quick();
  try {
    fs.writeFileSync(path.join(r.dir, 'token'), 'key');
    const bf = r.make(); bf.run();
    r.store.db.exec("UPDATE events SET ts = CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 60000 WHERE name = 'user_prompt'");
    const out = [];
    const change = () => { r.write('s1.jsonl', [said('p1', 0, 'go'), answered('r1', 1, { input_tokens: 1, output_tokens: 5 }), answered('r1', 1.1, { input_tokens: 1, output_tokens: 9 })]); bf.run(); };
    mock.timers.enable({ apis: ['Date'], now: Date.parse(iso(30)) });
    const m = startMirror({ dir: r.dir, cloud: cloudOf(async (b) => { const x = parseLogs(b).find((e) => e.dedupe === 'api:r1'); if (x) out.push(x.output_tokens); if (out.length === 1 && x) { mock.timers.reset(); change(); mock.timers.enable({ apis: ['Date'], now: Date.parse(iso(30)) }); } return { status: 200, data: { rules: RULES } }; }), every: 3_600_000 });
    await m.tick(); await m.tick(); m.stop();
    assert.deepEqual(out, [5, 9]);
  } finally { mock.timers.reset(); timer.mock.restore(); r.done(); }
});
