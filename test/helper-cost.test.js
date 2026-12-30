import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openDb } from '../collector/db.js';
import { makeCardKeeper } from '../collector/cards/mac.js';
import { logsAt, makeLogWatch, makePacer } from '../collector/log-watch.js';
import { makeActive } from '../companion/active.js';
import { keepShort } from '../companion/log-file.js';
import { slow } from './port.js';

const MIN = 60_000, DAY = 864e5;
const temp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `puddle-${name}-`)));
const iso = (t) => new Date(t).toISOString();

async function reader(dir) {
  fs.mkdirSync(path.join(dir, 'projects', 'p'), { recursive: true });
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: dir, CODEX_HOME: path.join(dir, 'codex'), ANTIGRAVITY_HOME: path.join(dir, 'antigravity') });
  const { makeBackfill } = await import('../collector/backfill.js?cost=' + Math.random());
  const store = openDb(path.join(dir, 'u.db')), said = [];
  return { dir, store, said, cards: makeCardKeeper(store.db), bf: makeBackfill(store.db, { home: dir, notify() {}, log: (m) => said.push(m) }) };
}
const TABLES = ['events', 'sessions', 'event_rollup', 'prompt_rollup', 'task_rollup', 'active_run', 'work_seg', 'work_q', 'work_qu'];
const dump = (db) => Object.fromEntries([...TABLES, ...db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'card_%' ORDER BY name").all().map((r) => r.name)].map((t) => {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).filter((c) => c !== 'id');
  return [t, db.prepare(`SELECT ${cols.join(', ')} FROM ${t} ORDER BY ${cols.map((_, i) => i + 1).join(', ')}`).all()];
}));

function work(now) {
  let t = now, n = 0;
  const line = (o) => JSON.stringify(o) + '\n';
  return (sid, agent) => {
    const id = `${sid}-${agent || 'm'}-${n++}`, base = { sessionId: sid, version: '2.1.0', entrypoint: 'cli', ...(agent ? { isSidechain: true, agentId: agent } : {}) };
    const at = () => iso((t += 700));
    return line({ ...base, type: 'user', promptId: `p${id}`, uuid: `u${id}`, timestamp: at(), origin: { kind: 'human' }, message: { role: 'user', content: 'x'.repeat(n % 90) } })
      + line({ ...base, type: 'assistant', requestId: `r${id}`, timestamp: at(), message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: `t${id}`, name: 'Agent', input: { description: `Work ${sid}` } }], usage: { input_tokens: 3, output_tokens: 40 + n, cache_read_input_tokens: 1000 * n } } })
      + line({ ...base, type: 'user', promptId: `p${id}`, uuid: `v${id}`, timestamp: at(), toolUseResult: { agentId: `a-${sid}` }, message: { content: [{ type: 'tool_result', tool_use_id: `t${id}`, is_error: n % 7 === 0, content: 'ok' }] } })
      + line({ type: 'cost-state', sessionId: sid, startTime: now - 1000, totalDuration: n * 900, totalCostUSD: n / 9, modelUsage: { 'claude-opus-5-5': { inputTokens: 5 * n, outputTokens: 60 * n * n, cacheReadInputTokens: 900 * n * n, cacheCreationInputTokens: 0, costUSD: n / 9 } } });
  };
}

test('the prompts of a conversation, an agent\'s rows and its cost states are found by an index', async () => {
  const dir = temp('cost-index');
  try {
    const r = await reader(dir);
    await r.cards.catchUp();
    const plan = (sql) => r.store.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((x) => x.detail).join(' ');
    assert.match(plan("SELECT session_id, user_key, ts FROM events WHERE session_id IN (?) AND name = 'user_prompt' ORDER BY ts"), /COVERING INDEX events_session_asks/);
    assert.match(plan(`SELECT dedupe FROM events WHERE session_id = ? AND json_extract(attrs_json, '$."agent.id"') = ?`), /INDEX events_session_agent \(session_id=\? AND <expr>=\?\)/);
    assert.match(plan("SELECT dedupe, ts, attrs_json FROM events WHERE dedupe >= ? AND dedupe < ? AND +session_id = ? AND +name = 'cost_state' AND model IS NULL ORDER BY ts"), /sqlite_autoindex_events_1 \(dedupe>\? AND dedupe<\?\)/);
    const source = fs.readFileSync(new URL('../collector/backfill.js', import.meta.url), 'utf8');
    assert.ok(source.includes('dedupe < ? AND +session_id = ? AND +name =') && source.includes(`json_extract(attrs_json, '$.\\"agent.id\\"') = ?`), 'the reader asks this way');
    r.store.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('reading only the files that changed, and what has settled, stores what reading everything stores', async () => {
  const dirs = [temp('cost-all'), temp('cost-named')];
  const start = Date.now() - 6 * 3600_000;
  mock.timers.enable({ apis: ['Date'], now: start });
  try {
    const all = await reader(dirs[0]), named = await reader(dirs[1]), next = work(start);
    let x = 11; const pick = (k) => (x = (x * 48271) % 2147483647) % k;
    let statted = 0;
    for (let i = 0; i < 60; i++) {
      const only = [];
      for (let k = pick(3); k > 0; k--) {
        const s = pick(4), sub = pick(3) === 0, rel = sub ? path.join('projects', 'p', `s${s}`, 'subagents', `agent-a-s${s}.jsonl`) : path.join('projects', 'p', `s${s}.jsonl`), text = next(`s${s}`, sub ? `a-s${s}` : null);
        for (const d of dirs) { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.appendFileSync(path.join(d, rel), text); }
        only.push(path.join(dirs[1], rel));
      }
      mock.timers.tick(2000 + pick(30_000));
      const a = all.bf.run(), b = named.bf.run({ only });
      assert.equal(a.error, null); assert.equal(b.error, null);
      assert.equal(b.settlesAt, a.settlesAt, `step ${i}: both wait for the same moment`);
      assert.equal(b.historyBytes, a.historyBytes);
      statted += b.filesScanned;
      if (i % 9 === 0) { await all.cards.drain(); await named.cards.drain(); }
    }
    mock.timers.tick(2 * MIN);
    all.bf.run(); const last = named.bf.run({ only: [] });
    assert.equal(last.settlesAt, null);
    await all.cards.drain(); await named.cards.drain();
    const want = dump(all.store.db);
    assert.ok(want.events.length > 150 && want.work_seg.length && want.card_prompts_v6.length && statted > 30);
    assert.ok(want.events.some((e) => e.dedupe.startsWith('sr:')) && want.events.some((e) => /"agent.title":"Work/.test(e.attrs_json)), 'cost states and agent titles are in it');
    assert.deepEqual(dump(named.store.db), want);
    all.store.close(); named.store.close();
  } finally { mock.timers.reset(); for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
});

test('a change the watcher missed is found by the next full listing; the first pass always lists', async () => {
  const dir = temp('cost-missed');
  try {
    const r = await reader(dir), next = work(Date.now() - 3600_000), file = path.join(dir, 'projects', 'p', 's1.jsonl'), n = () => r.store.db.prepare("SELECT COUNT(*) n FROM events WHERE name = 'user_prompt'").get().n;
    fs.writeFileSync(file, next('s1'));
    r.bf.run({ only: [] });
    assert.equal(n(), 1);
    fs.appendFileSync(file, next('s1'));
    r.bf.run({ only: [] });
    assert.equal(n(), 1, 'not told, not read');
    r.bf.run();
    assert.equal(n(), 2);
    r.store.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the watcher names the changed logs; anything it can\'t name asks for a full listing', () => {
  const dir = temp('cost-watch');
  try {
    fs.mkdirSync(path.join(dir, 'new', 'subagents'), { recursive: true });
    for (const f of ['a.jsonl', 'new/b.jsonl', 'new/subagents/c.jsonl.zst', 'new/note.txt']) fs.writeFileSync(path.join(dir, f), '');
    assert.deepEqual(logsAt(dir, 'a.jsonl'), [path.join(dir, 'a.jsonl')]);
    assert.deepEqual(logsAt(dir, 'new').sort(), [path.join(dir, 'new/b.jsonl'), path.join(dir, 'new/subagents/c.jsonl.zst')], 'a folder stands for its logs');
    assert.deepEqual(logsAt(dir, 'new/note.txt'), []);
    assert.deepEqual(logsAt(dir, 'gone'), []);
    for (const name of [null, undefined, '', path.basename(dir), 'caf\u00e9.jsonl']) assert.equal(logsAt(dir, name), null);

    let tell = null, fail = null, asked = 0, opened = 0;
    const w = makeLogWatch({ folders: [dir, path.join(dir, 'missing')], onChange: () => asked++, watch: (d, _, fn) => { if (d !== dir) throw new Error('ENOENT'); opened++; tell = fn; return { on: (ev, f) => { fail = f; }, close() {} }; } });
    w.start();
    assert.equal(w.take(), null, 'a new watcher may have missed what came before it');
    tell('change', 'a.jsonl'); tell('rename', 'a.jsonl'); tell('rename', 'new');
    assert.equal(w.take().length, 3);
    assert.deepEqual(w.take(), []);
    tell('change', 'a.jsonl'); tell('change', null);
    assert.equal(w.take(), null);
    fail(new Error('lost'));
    assert.equal(w.take(), null);
    w.start();
    assert.equal(opened, 2, 'watched again');
    w.take(); w.doubt();
    assert.equal(w.take(), null);
    assert.equal(asked, 6);
    w.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('macOS tells the names of appended, new and moved logs', { skip: process.platform !== 'darwin' }, async () => {
  const root = temp('cost-real'), dir = path.join(root, 'logs'), out = path.join(root, 'elsewhere'), got = new Set();
  let all = 0;
  fs.mkdirSync(path.join(dir, 'p'), { recursive: true }); fs.mkdirSync(out);
  fs.writeFileSync(path.join(dir, 'p', 'a.jsonl'), 'x\n'); fs.writeFileSync(path.join(out, 'm.jsonl'), 'x\n');
  await new Promise((ok) => setTimeout(ok, 500));
  const w = makeLogWatch({ folders: [dir], onChange() {} });
  const until = async (file) => { for (const t = Date.now(); Date.now() - t < slow(10_000);) { const list = w.take(); if (!list) all++; for (const f of list || []) got.add(f); if (got.has(file)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
  try {
    w.start(); w.take();
    await new Promise((ok) => setTimeout(ok, 300));
    fs.appendFileSync(path.join(dir, 'p', 'a.jsonl'), 'y\n');
    assert.ok(await until(path.join(dir, 'p', 'a.jsonl')));
    fs.mkdirSync(path.join(dir, 'q', 'deep'), { recursive: true }); fs.writeFileSync(path.join(dir, 'q', 'deep', 'n.jsonl'), 'x\n');
    assert.ok(await until(path.join(dir, 'q', 'deep', 'n.jsonl')));
    fs.renameSync(out, path.join(dir, 'moved'));
    assert.ok(await until(path.join(dir, 'moved', 'm.jsonl')), 'a folder moved in brings its logs');
    assert.equal(all, 0, 'none of this needed a full listing');
  } finally { w.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('reading rests in proportion to what the last pass cost', () => {
  let t = 0, armed = null, runs = 0, yes = true;
  const p = makePacer({ soonMs: 2000, share: 0.03, mostMs: MIN, now: () => t, timer: (fn, ms) => (armed = { fn, at: t + ms }), clear: () => { armed = null; }, run: () => { runs++; return yes; } });
  const go = () => { const a = armed; armed = null; t = a.at; a.fn(); };
  p.soon(); t = 1000; p.soon();
  assert.equal(armed.at, 2000, 'the first change sets the time');
  go();
  assert.equal(runs, 1);
  p.soon(); assert.equal(armed, null, 'nothing starts while a pass runs');
  t = 2200; p.done(97);
  assert.equal(Math.round(armed.at), 2200 + 3136);
  go(); p.done(60_000); p.soon();
  assert.equal(armed.at, t + MIN, 'never more than a minute');
  go(); p.done(0); p.want(t + 500);
  assert.equal(armed.at, t + 500);
  yes = false; go();
  assert.equal(armed, null, 'an empty pass leaves nothing running');
  p.soon(); assert.ok(armed, 'and the next change is heard');
  p.close(); assert.equal(armed, null);
});

function wholeActive(times, since) {
  const list = times.filter((t) => t >= since).sort((a, b) => a - b), byDay = {};
  const add = (t, ms) => { const d = new Date(t), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; byDay[k] = (byDay[k] || 0) + ms; };
  list.forEach((t, i) => { add(t, 15_000); const d = i ? t - list[i - 1] : 0; if (d > 0 && d < 5 * MIN) add(t, d); });
  return list.length ? { first: list[0], last: list.at(-1), ms: Object.values(byDay).reduce((a, b) => a + b, 0), byDay: Object.fromEntries(Object.entries(byDay).map(([k, v]) => [k, Math.round(v / 6000) / 10])) } : null;
}
test('a conversation\'s time counted as it grows is the time counted whole, over midnight and over the 90-day edge', () => {
  const a = makeActive(), times = [], midnight = new Date(2026, 10, 3).getTime();
  let t = midnight - 40 * MIN, since = midnight - 90 * DAY, x = 5;
  const pick = (k) => (x = (x * 48271) % 2147483647) % k;
  assert.equal(a.since(since), null);
  for (let i = 0; i < 400; i++) {
    for (let k = pick(5); k >= 0; k--) { t += pick(4) ? pick(3 * MIN) : pick(3) ? 0 : pick(9 * MIN); const at = pick(12) ? t : t - pick(30 * MIN); times.push(at); a.add(at); }
    if (i > 200) since = Math.max(since, midnight - 40 * MIN + (i - 200) * 6 * MIN);
    const got = a.since(since);
    assert.deepEqual(got, wholeActive(times, since), `step ${i}`);
    assert.equal(a.since(since), got, 'nothing new, nothing counted');
  }
  assert.ok(Object.keys(wholeActive(times, 0).byDay).length >= 2);
  assert.equal(a.since(t + DAY), null);
});

test('the helper\'s own log stays short, keeps its end, and the writer goes on at its end', () => {
  const dir = temp('cost-log'), file = path.join(dir, 'companion.log'), fd = fs.openSync(file, 'a');
  try {
    for (let i = 0; i < 1000; i++) fs.writeSync(fd, `line ${i}\n`);
    assert.equal(keepShort(file, { most: 1e6 }), false);
    assert.equal(keepShort(file, { most: 5000, tail: 100 }), true);
    fs.writeSync(fd, 'after\n');
    const kept = fs.readFileSync(file, 'utf8').trim().split('\n');
    assert.deepEqual(kept.slice(-2), ['line 999', 'after']);
    assert.ok(kept.length < 15 && kept.every((l) => /^(line \d+|after)$/.test(l)));
    assert.equal(fs.readFileSync(`${file}.1`, 'utf8').trim().split('\n').length, 1000);
    assert.equal(keepShort(path.join(dir, 'none')), false);
  } finally { fs.closeSync(fd); fs.rmSync(dir, { recursive: true, force: true }); }
});
