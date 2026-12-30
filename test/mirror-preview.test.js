import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { toOtlp, startMirror, goneItem, PREVIEW, PREVIEW_CARDS, PREVIEW_COLS } from '../companion/mirror.js';
import { parseLogs } from '../collector/otlp.js';
import { openDb } from '../collector/db.js';
import { CARDS, tableOf } from '../collector/cards/index.js';
import { makeCardKeeper } from '../collector/cards/mac.js';
import { RULES } from '../collector/db.js';
import { H, turns } from './work-turns.js';

const sha1 = (s) => createHash('sha1').update(s).digest('hex');
const nrows = (body) => body.resourceLogs[0].scopeLogs[0].logRecords.length;
const dedupes = (body) => parseLogs(body).map((r) => r.key ?? r.dedupe);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mac(prefix, { rollup = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const store = openDb(path.join(dir, 'personal.db'), { rollup });
  const done = () => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { dir, store, done };
}
const plain = (store, list) => {
  const ins = store.db.prepare(`INSERT INTO events (id, dedupe, ts, name, user_key, session_id, source, agent) VALUES (?, ?, ?, 'api_error', 'u', 's', 'transcript', 'antigravity')`);
  for (const [id, d] of list) ins.run(id, d, Date.now() - 60_000);
};

test('history rows carry the Mac\'s own key unless the row has an id; odd keys go as a hash', () => {
  const now = Date.now();
  const row = (dedupe, name = 'api_error', extra = {}) => ({ id: 1, dedupe, ts: now, name, session_id: 's1', attrs_json: '{}', ...extra });
  const long = 'k'.repeat(201);
  const body = toOtlp([
    row('api:r1', 'api_request'), row('tr:t1', 'tool_result'), row('td:t1', 'tool_decision'), row('up:p1', 'user_prompt'),
    row('cx:s1:12'), row('has space/and slash'), row(long), row(null),
  ]);
  assert.equal(body.resourceLogs[0].scopeLogs[0].scope.name, 'puddle.history', 'history says it is history');
  const keyOf = (rec) => rec.attributes.find((a) => a.key === 'puddle.key')?.value.stringValue ?? null;
  assert.deepEqual(body.resourceLogs[0].scopeLogs[0].logRecords.map(keyOf), [null, null, null, null, 'cx:s1:12', 'h:' + sha1('has space/and slash'), 'h:' + sha1(long), null]);

  const parsed = parseLogs(body);
  assert.deepEqual(parsed.map((r) => r.key ?? null), [null, null, null, null, 'cx:s1:12', 'h:' + sha1('has space/and slash'), 'h:' + sha1(long), null], 'the website reads the key from history');
  assert.deepEqual(parsed.slice(0, 4).map((r) => r.dedupe), ['api:r1', 'tr:t1', 'td:t1', 'up:p1'], 'rows with ids keep their id keys');
  assert.ok(parsed.every((r) => !('puddle.key' in r.attrs)), 'the key is never kept as an attribute');

  const live = structuredClone(body); delete live.resourceLogs[0].scopeLogs[0].scope;
  assert.ok(parseLogs(live).every((r) => r.key === undefined && !('puddle.key' in r.attrs)), 'a key outside history is ignored');
  const idLike = structuredClone(body);
  for (const rec of idLike.resourceLogs[0].scopeLogs[0].logRecords) rec.attributes.push({ key: 'puddle.key', value: { stringValue: 'api:someone-elses' } });
  assert.ok(parseLogs(idLike).every((r) => r.key !== 'api:someone-elses'), 'a key that looks like an id key is not taken');
});

test('the preview includes the card tables once the Mac\'s cards and summaries are current', async () => {
  const m0 = mac('mirror-cards-', { rollup: false });
  const db = new DatabaseSync(path.join(m0.dir, 'personal.db'));
  try {
    m0.store.insertEvents([...turns('s1', Date.now() - 5 * H, 4), ...turns('s2', Date.now() - 2 * H, 2)]);
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    assert.deepEqual(PREVIEW_CARDS, CARDS.map((c) => tableOf(c)), 'one table for each card');
    const calls = [];
    const cloud = { connected: () => true, email: () => 'a@b.test',
      preview: async (body) => { calls.push({ kind: 'preview', body }); return { status: 200, data: { kept: 1 } }; },
      ingest: async (body) => { calls.push({ kind: 'ingest', n: nrows(body) }); return { status: 200 }; } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    m.stop();
    const pv = calls.filter((c) => c.kind === 'preview');
    assert.ok(pv.length > 0 && calls.findIndex((c) => c.kind === 'ingest') === pv.length, calls.map((c) => c.kind).join(','));
    assert.equal(pv[0].body.start, true);
    assert.deepEqual(pv.map((c) => c.body.done), pv.map((_, i) => i === pv.length - 1));
    const sent = new Set(pv.flatMap((c) => Object.keys(c.body.tables)));
    const order = pv.flatMap((c) => Object.keys(c.body.tables));
    for (const t of PREVIEW_CARDS) {
      const have = Number(db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE session_id IS NOT NULL`).get().n);
      const parts = pv.map((c) => c.body.tables[t]).filter(Boolean);
      assert.equal(parts.reduce((a, x) => a + x.rows.length, 0), have, `${t}: every row once`);
      for (const x of parts) assert.ok(!x.cols.includes('user_key'), `${t}: no user key`);
    }
    assert.ok(PREVIEW_CARDS.some((t) => sent.has(t)), 'some card tables have rows');
    assert.ok(order.indexOf(PREVIEW.at(-1)) < order.findIndex((t) => PREVIEW_CARDS.includes(t)), 'the summaries go first, then the cards');
  } finally { db.close(); m0.done(); }
});

test('the preview waits for the Mac\'s summaries to catch up, and raw rows wait at most ten minutes for it', async () => {
  const m0 = mac('mirror-hold-', { rollup: false });
  const db = new DatabaseSync(path.join(m0.dir, 'personal.db'));
  const realNow = Date.now;
  try {
    m0.store.insertEvents(turns('s1', Date.now() - 5 * H, 2));
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    m0.store.insertEvents(turns('s2', Date.now() - 3 * H, 1));
    assert.ok(Number(db.prepare('SELECT COUNT(*) n FROM rollup_dirty').get().n) > 0, 'the Mac has summaries to catch up');
    const calls = [];
    const cloud = { connected: () => true, email: () => 'a@b.test',
      preview: async () => { calls.push('preview'); return { status: 200, data: { kept: 1 } }; },
      ingest: async (body) => { calls.push(`ingest:${nrows(body)}`); return { status: 200 }; } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    assert.deepEqual(calls, [], 'nothing goes while the summaries are behind');
    Date.now = () => realNow() + 9 * 60_000;
    await m.tick();
    assert.deepEqual(calls, [], 'still nothing after nine minutes');
    Date.now = () => realNow() + 11 * 60_000;
    await m.tick();
    assert.deepEqual(calls, ['ingest:9'], 'after ten minutes the raw rows go without the preview');
    Date.now = realNow;
    await keeper.drain();
    await m.tick();
    assert.ok(calls.length > 1 && calls.slice(1).every((c) => c === 'preview'), `once the summaries are current the preview follows: ${calls.join(',')}`);
    m.stop();
  } finally { Date.now = realNow; db.close(); m0.done(); }
});

test('a busy answer with a pace is waited out and the same piece sent again; busy never counts as a failure', async () => {
  const m0 = mac('mirror-pvpace-');
  try {
    m0.store.insertEvents(turns('s1', Date.now() - 5 * H, 2));
    const calls = [];
    let busy = 1;
    const cloud = { connected: () => true, email: () => 'a@b.test',
      preview: async (body) => { calls.push({ at: Date.now(), start: body.start, tables: Object.keys(body.tables).join(','), status: busy > 0 ? 429 : 200 }); return busy-- > 0 ? { status: 429, data: { pace: 300 } } : { status: 200, data: { kept: 1 } }; },
      ingest: async () => ({ status: 200 }) };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    m.stop();
    assert.deepEqual(calls.slice(0, 2).map((c) => [c.status, c.start, c.tables]), [[429, true, calls[0].tables], [200, true, calls[0].tables]], 'the same first piece again');
    assert.ok(calls[1].at - calls[0].at >= 450, 'after waiting at least half a second');
    assert.equal(JSON.parse(fs.readFileSync(path.join(m0.dir, 'mirror.json'), 'utf8')).pre, true);
  } finally { m0.done(); }

  const m1 = mac('mirror-pvbusy-');
  try {
    m1.store.insertEvents(turns('s1', Date.now() - 5 * H, 2));
    let tries = 0;
    const cloud = { connected: () => true, email: () => 'a@b.test', preview: async () => { tries++; return { status: 429, data: {} }; }, ingest: async () => ({ status: 200 }) };
    const m = startMirror({ dir: m1.dir, cloud, every: 3_600_000 });
    for (let i = 0; i < 5; i++) await m.tick();
    m.stop();
    assert.equal(tries, 5, 'busy without a pace is tried again every round, never given up');
  } finally { m1.done(); }
});

test('a preview that fails is tried on three rounds, then again an hour later; the raw rows go every round', async () => {
  const m0 = mac('mirror-pvfail-');
  try {
    m0.store.insertEvents(turns('s1', Date.now() - 5 * H, 2));
    const calls = [];
    const cloud = { connected: () => true, email: () => 'a@b.test',
      preview: async () => { calls.push('preview'); return { status: 500, data: {} }; },
      ingest: async (body) => { calls.push(`ingest:${nrows(body)}`); return { status: 200, data: { rules: RULES } }; } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    for (let i = 0; i < 5; i++) { if (i === 2) m0.store.insertEvents(turns('s2', Date.now() - H, 1)); await m.tick(); }
    assert.deepEqual(calls, ['preview', 'ingest:6', 'preview', 'preview', 'ingest:3'], calls.join(','));
    assert.notEqual(JSON.parse(fs.readFileSync(path.join(m0.dir, 'mirror.json'), 'utf8')).pre, true);
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 59 * 60_000;
      await m.tick();
      assert.equal(calls.length, 5, 'not again within the hour');
      Date.now = () => realNow() + 61 * 60_000;
      await m.tick();
      assert.deepEqual(calls.slice(5), ['preview'], 'tried again an hour later');
    } finally { Date.now = realNow; m.stop(); }
  } finally { m0.done(); }
});

test('uploads keep following "busy, wait" past five answers while the round lasts', async () => {
  const m0 = mac('mirror-held-', { rollup: false });
  try {
    plain(m0.store, Array.from({ length: 30 }, (_, i) => [i + 1, `h${i}`]));
    const sent = [];
    let busy = 7;
    const cloud = { connected: () => true, email: () => 'a@b.test', ingest: async (body) => {
      if (busy-- > 0) { sent.push(`429:${nrows(body)}`); return { status: 429, data: { pace: 100 } }; }
      sent.push(`200:${nrows(body)}`); return { status: 200 };
    } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    m.stop();
    assert.deepEqual(sent, [...Array(7).fill('429:30'), '200:30'], 'every row once, after seven busy answers');
    assert.equal(JSON.parse(fs.readFileSync(path.join(m0.dir, 'mirror.json'), 'utf8')).last, 30);
  } finally { m0.done(); }
});

test('a batch the website refuses is halved until the one bad row is found; that row is skipped and logged', async () => {
  const m0 = mac('mirror-halve-', { rollup: false });
  try {
    plain(m0.store, Array.from({ length: 10 }, (_, i) => [i + 1, `r${i}`]));
    const sent = [], kept = [], logs = [];
    const cloud = { connected: () => true, email: () => 'a@b.test', ingest: async (body) => {
      const ds = dedupes(body), names = parseLogs(body).map((r) => r.key);
      if (names.includes('r3')) { sent.push(`400:${ds.length}`); return { status: 400, data: { error: 'bad row' } }; }
      sent.push(`200:${ds.length}`); kept.push(...names); return { status: 200, data: { pace: 0, batch: 200 } };
    } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000, log: (s) => logs.push(s) });
    await m.tick();
    m.stop();
    assert.deepEqual(sent, ['400:10', '400:5', '200:3', '400:7', '400:4', '400:2', '400:1', '200:6']);
    assert.deepEqual(kept, ['r0', 'r1', 'r2', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9'], 'every other row once');
    assert.ok(logs.some((s) => /refused one row/.test(s)), logs.join(' | '));
    assert.equal(JSON.parse(fs.readFileSync(path.join(m0.dir, 'mirror.json'), 'utf8')).last, 10);
  } finally { m0.done(); }
});

test('when the newest sent rows are removed or re-keyed on the Mac, uploads go back to the last batch end that is unchanged', async () => {
  const m0 = mac('mirror-ends-', { rollup: false });
  try {
    const got = [];
    const cloud = { connected: () => true, email: () => 'a@b.test', ingest: async (body) => { got.push(parseLogs(body).map((r) => r.key)); return { status: 200 }; } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    const state = () => JSON.parse(fs.readFileSync(path.join(m0.dir, 'mirror.json'), 'utf8'));
    plain(m0.store, [[1, 'd1'], [2, 'd2'], [3, 'd3']]);
    await m.tick();
    plain(m0.store, [[4, 'd4'], [5, 'd5'], [6, 'd6']]);
    await m.tick();
    assert.deepEqual(state().ends, [[3, 'd3'], [6, 'd6']], 'each batch end is kept with its key');
    m0.store.db.exec(`DELETE FROM events WHERE id IN (5, 6)`);
    plain(m0.store, [[5, 'n5'], [6, 'n6']]);
    await m.tick();
    assert.deepEqual(got.at(-1), ['d4', 'n5', 'n6'], 'ids used again after a delete: back to the end at 3');
    assert.deepEqual(state().ends, [[3, 'd3'], [6, 'n6']]);
    m0.store.db.exec(`DELETE FROM events WHERE id = 6`);
    await m.tick();
    assert.deepEqual(got.at(-1), ['d4', 'n5'], 'a removed row: back to the newest end still there');
    m0.store.db.exec(`DELETE FROM events`);
    plain(m0.store, [[1, 'z1'], [2, 'z2']]);
    await m.tick();
    assert.deepEqual(got.at(-1), ['z1', 'z2'], 'nothing left that was sent: from the start');
    assert.equal(got.length, 5);
    await m.tick();
    assert.equal(got.length, 5, 'and nothing again when nothing changed');
    const many = Array.from({ length: 25 }, (_, i) => [100 + i, `m${i}`]);
    for (const x of many) { plain(m0.store, [x]); await m.tick(); }
    assert.equal(state().ends.length, 20, 'only the last 20 batch ends are kept');
    m.stop();
  } finally { m0.done(); }
});

test('a preview piece refused as too large is split until it fits; every row still goes once', async () => {
  const m0 = mac('mirror-pv413-');
  try {
    m0.store.insertEvents(turns('s1', Date.now() - 5 * H, 2));
    const q0 = Date.now() - (Date.now() % 900_000) - 40 * 900_000;
    const addQ = m0.store.db.prepare(`INSERT INTO work_q (session_id, user_key, q, you, agent, last) VALUES (?, 'u', ?, 1, 2, ?)`);
    for (let i = 0; i < 2100; i++) addQ.run(`q${i}`, q0, q0 + 60_000);
    const kept = [], sizes = [];
    const cloud = { connected: () => true, email: () => 'a@b.test', ingest: async () => ({ status: 200 }),
      preview: async (body) => {
        const wq = body.tables.work_q;
        if (wq && wq.rows.length > 300) { sizes.push(`413:${wq.rows.length}`); return { status: 413, data: { error: 'too large', batch: 200 } }; }
        if (wq) { sizes.push(`200:${wq.rows.length}`); kept.push(...wq.rows.map((r) => r[0])); }
        return { status: 200, data: { kept: 1 } };
      } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    m.stop();
    assert.ok(sizes.includes('413:2100') && sizes.filter((x) => x.startsWith('200:')).every((x) => Number(x.slice(4)) <= 300), sizes.join(','));
    assert.equal(kept.length, 2100);
    assert.equal(new Set(kept).size, 2100, 'each row once');
    assert.equal(JSON.parse(fs.readFileSync(path.join(m0.dir, 'mirror.json'), 'utf8')).pre, true);
  } finally { m0.done(); }
});

test('an upload refused as too large is halved like a refused one', async () => {
  const m0 = mac('mirror-413-', { rollup: false });
  try {
    plain(m0.store, Array.from({ length: 10 }, (_, i) => [i + 1, `t${i}`]));
    const sent = [], kept = [];
    const cloud = { connected: () => true, email: () => 'a@b.test', ingest: async (body) => {
      const n = nrows(body);
      if (n > 4) { sent.push(`413:${n}`); return { status: 413, data: { error: 'too large, send fewer rows', batch: 200 } }; }
      sent.push(`200:${n}`); kept.push(...parseLogs(body).map((r) => r.key)); return { status: 200, data: { pace: 0, batch: 4 } };
    } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    m.stop();
    assert.equal(sent[0], '413:10');
    assert.deepEqual(kept, Array.from({ length: 10 }, (_, i) => `t${i}`), `every row once: ${sent.join(',')}`);
  } finally { m0.done(); }
});

test('removal marks: each kind of key becomes the right item', () => {
  assert.deepEqual(goneItem({ dedupe: 'cx:s1:api:12', session_id: 's1', ts: 5 }), { key: 'cx:s1:api:12', session: 's1', ts: 5, name: 'api_request' });
  assert.deepEqual(goneItem({ dedupe: 'cx:s1:12', session_id: 's1', ts: 5 }), { key: 'cx:s1:12', session: 's1', ts: 5 });
  assert.deepEqual(goneItem({ dedupe: 'odd key/1', session_id: null, ts: null }), { key: 'h:' + sha1('odd key/1'), session: null, ts: null });
  assert.equal(goneItem({ dedupe: 'api:r1', session_id: 's1', ts: 5 }), null, 'id keys are not sent');
});

test('rows removed on the Mac are sent as removals in batches after the other uploads; the cursor moves on, busy is waited out, a website without removals is asked again an hour later', async () => {
  const m0 = mac('mirror-gone-', { rollup: false });
  const realNow = Date.now;
  try {
    m0.store.db.exec('CREATE TABLE IF NOT EXISTS mirror_gone (id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT NOT NULL, session_id TEXT, ts INTEGER)');
    const mark = m0.store.db.prepare('INSERT INTO mirror_gone (dedupe, session_id, ts) VALUES (?, ?, ?)');
    for (let i = 0; i < 250; i++) mark.run(i === 7 ? 'api:r7' : `cx:s1:${i}`, 's1', 1000 + i);
    plain(m0.store, [[1, 'still-here']]);
    const calls = [];
    let busy = 1, missing = false;
    const cloud = { connected: () => true, email: () => 'a@b.test',
      ingest: async (body) => { calls.push(`ingest:${nrows(body)}`); return { status: 200, data: { rules: RULES } }; },
      forget: async (body) => {
        if (missing) { calls.push('forget:404'); return { status: 404, data: {} }; }
        if (busy-- > 0) { calls.push(`forget:429:${body.gone.length}`); return { status: 429, data: { pace: 100 } }; }
        calls.push(`forget:${body.gone.length}:${body.gone[0].key}`); return { status: 200, data: { removed: body.gone.length, pace: 0, batch: 1000 } };
      } };
    const state = () => JSON.parse(fs.readFileSync(path.join(m0.dir, 'mirror.json'), 'utf8'));
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    assert.deepEqual(calls, ['ingest:1', 'forget:429:199', 'forget:199:cx:s1:0', 'forget:50:cx:s1:200'], 'the same batch again after busy; id keys left out');
    assert.equal(state().gone, 250, 'the cursor is past every mark');
    await m.tick();
    assert.equal(calls.length, 4, 'nothing sent twice');
    mark.run('cx:s1:900', 's1', 9000);
    missing = true;
    await m.tick();
    assert.deepEqual(calls.slice(4), ['forget:404']);
    assert.equal(state().gone, 250, 'the cursor waits');
    await m.tick();
    assert.equal(calls.length, 5, 'not asked again right away');
    missing = false;
    Date.now = () => realNow() + 61 * 60_000;
    await m.tick();
    assert.deepEqual(calls.slice(5), ['forget:1:cx:s1:900'], 'asked again an hour later');
    assert.equal(state().gone, 251);
    m.stop();
  } finally { Date.now = realNow; m0.done(); }
});

const CARD_COLS = {
  tokens: 'org calls t_fresh t_read t_write t_output t_thinking c_fresh c_read c_write c_output',
  totals: 'org prompts requests main_requests tokens cost cache_read input_all tools tool_fail api_errors plen_sum plen_n asks rejects blocked decisions skills subagents web edits mentions mcp compactions last_active',
  models: 'org model effort agent calls tokens', features: 'org kind label agent n', clients: 'org prompts',
  presence: 'org agent last_ts last_name tool_ts tool_name prompt_ts ever_ts',
  tools: 'org tool_name calls fails asks ask_rejects accepted rejected last_fail last_ask last_rej', errors: 'org kind label n errs last_ts last_err', context: 'org model used win',
  prompts: 'prompt_id org ts up steps fails cost wall agent_cost agents main_read main_calls len mode images command src interrupted queued wall_b len_b gap_b streak streak_tool', lines: 'org added removed',
};
const STAY = { user_key: PREVIEW.concat(PREVIEW_CARDS), last_id: [tableOf(CARDS.find((c) => c.name === 'presence'))], tool_id: [tableOf(CARDS.find((c) => c.name === 'presence'))] };

test('every column of a table the preview reads is on its list or known to stay: a new one goes in DATA.md first', async () => {
  const m0 = mac('mirror-cols-');
  try {
    await makeCardKeeper(m0.store.db).catchUp();
    for (const c of CARDS) assert.deepEqual(PREVIEW_COLS[tableOf(c)], ['session_id', 'bucket', ...(CARD_COLS[c.name] || '').split(' ')], c.name);
    assert.deepEqual(Object.keys(PREVIEW_COLS), [...PREVIEW, ...PREVIEW_CARDS]);
    for (const [t, sent] of Object.entries(PREVIEW_COLS)) {
      const cols = m0.store.db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      assert.ok(cols.length, t);
      assert.deepEqual(cols.filter((c) => !STAY[c]?.includes(t)).sort(), [...sent].sort(), t);
    }
  } finally { m0.done(); }
});

test('a column that is not on the list and a text longer than any real value stay on the Mac', async () => {
  const m0 = mac('mirror-extra-');
  try {
    m0.store.insertEvents(turns('s1', Date.now() - 5 * H, 2));
    m0.store.db.exec(`ALTER TABLE event_rollup ADD COLUMN note TEXT; UPDATE event_rollup SET note = 'secret', label = '${'x'.repeat(161)}'`);
    const tables = [], cloud = { connected: () => true, email: () => 'a@b.test', ingest: async () => ({ status: 200 }), preview: async (body) => { tables.push(body.tables); return { status: 200, data: { kept: 1 } }; } };
    const m = startMirror({ dir: m0.dir, cloud, every: 3_600_000 });
    await m.tick();
    m.stop();
    const got = tables.map((t) => t.event_rollup).filter(Boolean);
    assert.ok(got.length && got.every((t) => t.rows.length));
    for (const t of got) { assert.deepEqual(t.cols, PREVIEW_COLS.event_rollup); assert.ok(t.rows.every((r) => r[t.cols.indexOf('label')] === null)); }
    assert.doesNotMatch(JSON.stringify(tables), /secret|xxx/);
  } finally { m0.done(); }
});
