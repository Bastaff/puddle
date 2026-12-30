import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { eventRow, parseLogs, scrubPayload } from '../collector/otlp.js';
import { openDb } from '../collector/db.js';
import { makeQueries } from '../collector/queries.js';

const s = (key, v) => ({ key, value: { stringValue: String(v) } });
const common = [s('conversation.id', 'conv-1'), s('app.version', '0.159.2'), s('auth_mode', 'Chatgpt'), s('originator', 'codex_exec'),
  s('user.account_id', 'ws-acme'), s('user.email', 'dev@example.com'), s('terminal.type', 'xterm'), s('model', 'gpt-6-luna')];
const rec = (name, attrs, t = Date.now()) => ({ timeUnixNano: String(BigInt(t) * 1000000n), body: { stringValue: name },
  attributes: [s('event.name', name), s('event.timestamp', new Date(t).toISOString()), ...common, ...attrs] });
const payload = () => ({ resourceLogs: [{ resource: { attributes: [s('service.name', 'codex_exec')] }, scopeLogs: [{ logRecords: [
  rec('codex.startup_phase', [s('phase', 'auth')]),
  rec('codex.conversation_starts', [s('reasoning_effort', 'medium'), s('context_window', 258400)]),
  rec('codex.user_prompt', [s('prompt_length', 42), s('prompt', 'secret prompt text')]),
  rec('codex.sse_event', [s('event.kind', 'response.created')]),
  rec('codex.sse_event', [s('event.kind', 'response.completed'), s('input_token_count', 1200), s('cached_token_count', 1000),
    s('cache_write_token_count', 0), s('output_token_count', 80), s('reasoning_token_count', 30), s('ttft_ms', 900), s('model_reasoning_effort', 'medium')]),
  rec('codex.tool_result', [s('tool_name', 'shell'), s('call_id', 'call_1'), s('duration_ms', 1500), s('success', 'false'),
    s('arguments', '{"command":["rm","-rf","/secret/path"]}'), s('output', 'secret output'), s('tool_origin', 'builtin')]),
  rec('codex.tool_result', [s('tool_name', 'search_issues'), s('call_id', 'call_2'), s('duration_ms', 300), s('success', 'true'),
    s('tool_origin', 'mcp'), s('mcp_server', 'linear')]),
  rec('codex.tool_decision', [s('tool_name', 'shell'), s('call_id', 'call_1'), s('decision', 'approved'), s('source', 'user')]),
  rec('codex.api_request', [s('http.response.status_code', 429), s('attempt', 1)]),
  rec('codex.api_request', [s('http.response.status_code', 200)]),
  rec('codex.turn_cost', [s('turn.id', 't1'), s('usage.estimated_usd', 0.0123)]),
] }] }] });

test('Codex events become the same rows as Claude Code, without text or tool arguments', async () => {
  const rows = parseLogs(payload());
  const by = (n) => rows.filter((r) => r.name === n);
  assert.deepEqual([...new Set(rows.map((r) => r.name))].sort(), ['api_error', 'api_request', 'session_start', 'tool_decision', 'tool_result', 'turn_cost', 'user_prompt']);
  assert.ok(rows.every((r) => r.agent === 'codex'));
  const p = by('user_prompt')[0];
  assert.equal(p.prompt_length, 42);
  assert.ok(!JSON.stringify(rows).includes('secret prompt text'), 'prompt text dropped');
  assert.ok(!JSON.stringify(rows).includes('/secret/path') && !JSON.stringify(rows).includes('secret output'), 'tool arguments/output dropped');
  const api = by('api_request');
  assert.equal(api.length, 1, 'only completed responses count as requests');
  assert.equal(api[0].input_tokens, 200); assert.equal(api[0].cache_read, 1000); assert.equal(api[0].output_tokens, 80);
  const [shell, mcp] = by('tool_result');
  assert.equal(shell.tool_name, 'Bash'); assert.equal(shell.success, 0); assert.equal(shell.attrs['codex.tool'], 'shell');
  assert.equal(mcp.tool_name, 'mcp__linear__search_issues');
  assert.equal(by('tool_decision')[0].decision, 'accept');
  assert.equal(by('api_error')[0].attrs.status_code, 429);
  assert.equal(by('turn_cost')[0].cost_usd, 0.0123);
  assert.equal(p.session.session_id, 'conv-1'); assert.equal(p.session.entrypoint, 'codex_exec');
  assert.equal(p.identity.key, 'ws-acme');
});

test('raw archive scrub removes Codex prompt text and tool arguments', async () => {
  const body = JSON.stringify(scrubPayload(payload()));
  assert.ok(!body.includes('secret prompt text') && !body.includes('/secret/path') && !body.includes('secret output'));
  const raw = payload();
  assert.deepEqual(parseLogs(scrubPayload(structuredClone(raw))), parseLogs(raw), 'the website reads the same rows');
});

test('Codex usage shows up in the dashboard queries next to Claude Code', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-codex-'));
  const store = openDb(path.join(dir, 'u.db'));
  try {
    store.insertEvents(parseLogs(payload()));
    const q = makeQueries(store.db), now = Date.now();
    const team = async () => (await q.team({ from: now - 3600_000, to: now + 60_000 }, 0)).people[0];
    const me = await team();
    assert.equal(me.prompts, 1, 'a prompt only telemetry saw'); assert.equal(me.tools, 2); assert.equal(me.toolFail, 1);
    assert.equal(me.mix.run, 1); assert.equal(me.mix.mcp, 1);
    assert.equal(store.db.prepare(`SELECT COUNT(*) n FROM events WHERE agent = 'codex'`).get().n, 8);
    const logged = (source, i) => ({ ...eventRow('user_prompt', now - i * 1000, { 'user.account_id': 'ws-acme', 'session.id': 'conv-1', prompt_length: 42, 'prompt.source': source, recovered_from: 'codex log', agent: 'codex' }), dedupe: `cx:conv-1:up:${i}` });
    store.insertEvents([logged('typed', 1), logged('subagent', 2)]);
    assert.equal((await team()).prompts, 2, 'the log adds the typed one, not the subagent\'s');
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

const L = (type, payload, t) => JSON.stringify({ timestamp: new Date(Date.parse('2026-12-01T10:00:00Z') + t * 1000).toISOString(), type, payload });
const use = (i, c, o, r = 0) => ({ input_tokens: i, cached_input_tokens: c, cache_write_input_tokens: 0, output_tokens: o, reasoning_output_tokens: r, total_tokens: i + o });
const record = (id, u, t, more = {}) => L('token_usage_record', { thread_id: 'main', response_id: id, usage: u, ...more }, t);
const report = (u, total, t) => L('event_msg', { type: 'token_count', info: { last_token_usage: u, total_token_usage: { total_tokens: total }, model_context_window: 1000 } }, t);
const item = (it, t, more = {}) => L('event_msg', { type: 'item_completed', item: it, started_at_ms: 1000, completed_at_ms: 1500, ...more }, t);
const tier = (v, t) => L('event_msg', { type: 'thread_settings_applied', thread_settings: { model: 'gpt-6-luna', ...(v ? { service_tier: v } : {}) } }, t);

test('Codex logs: a request is its usage record, at the time it ended, with the service tier set before it', async () => {
  const { parseRollout } = await import('../collector/codex-backfill.js');
  const x = parseRollout([
    L('session_meta', { id: 'main', originator: 'codex_exec' }, 0), L('turn_context', { model: 'gpt-6-luna', effort: 'low' }, 0),
    tier('default', 0), record('r1', use(100, 40, 10, 4), 5), report(use(100, 40, 10, 4), 110, 35),
    tier('priority', 36), record('r2', use(200, 90, 20), 40, { model: 'gpt-5.6-terra' }), report(use(0, 0, 0), 330, 41), report(use(0, 0, 0), 330, 42),
    tier(null, 43), record('r3', use(300, 0, 30), 44),
  ].join('\n'));
  assert.deepEqual(x.reqs.map((q) => [q.key, (q.ts / 1000) % 60, q.model, q.input, q.cached, q.output, q.thinking, q.window, q.service_tier]), [
    ['cx:main:api:4', 5, 'gpt-6-luna', 60, 40, 10, 4, 1000, 'default'],
    ['cx:main:api:6', 40, 'gpt-5.6-terra', 110, 90, 20, 0, null, 'priority'],
    ['cx:main:api:10', 44, 'gpt-6-luna', 300, 0, 30, 0, null, null],
  ], 'the report written after the tools ran keeps the row key; a compaction without a report still counts');
  assert.deepEqual(x.gone, ['cx:main:api:3', 'cx:main:api:7', 'cx:main:api:8']);
});

test('Codex logs: web searches and subagent calls are tool calls, a declined edit changed nothing, a last line break is no line', async () => {
  const { parseRollout } = await import('../collector/codex-backfill.js');
  const x = parseRollout([L('session_meta', { id: 'main' }, 0),
    item({ type: 'Extension', kind: 'web.search', id: 'e1' }, 1), item({ type: 'CollabAgentToolCall', id: 'e2', status: 'completed' }, 2), item({ type: 'DynamicToolCall', id: 'e3', tool: 'look up', status: 'failed' }, 3),
    item({ type: 'FileChange', id: 'e4', status: 'declined', changes: { 'a.js': { type: 'add', content: 'a\n' } } }, 4),
    item({ type: 'FileChange', id: 'e5', status: 'completed', changes: { 'a.js': { type: 'add', content: 'a\nb\n' }, 'b.js': { type: 'update', unified_diff: '@@ -1,2 +1,2 @@\n a\n--- x\n+++ y\n' } } }, 5),
  ].join('\n'));
  assert.deepEqual(x.steps.map((q) => [q.tool, q.ok, q.ms]), [['WebSearch', true, 500], ['Agent', true, 500], ['look_up', false, 500], ['Edit', false, 500], ['Edit', true, 500]]);
  assert.deepEqual(x.lines.map((l) => [l.added, l.removed]), [[3, 1]]);
});

test('a Codex subagent counts inside its conversation under its own keys; rows an older reader mixed up heal, and a conversation without a log stays', async () => {
  const { makeCardKeeper } = await import('../collector/cards/mac.js');
  const { sessionSegments, workEventCols, toWorkEvent } = await import('../collector/worktime.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-cx-sub-')), day = path.join(dir, 'codex', 'sessions', '2026', '12', '01');
  fs.mkdirSync(day, { recursive: true });
  const main = [L('session_meta', { id: 'main', session_id: 'main', thread_source: 'user' }, 0), L('turn_context', { model: 'gpt-6-luna' }, 0), record('m1', use(100, 0, 10), 5), report(use(100, 0, 10), 110, 6),
    item({ type: 'CommandExecution', id: 'c1', exit_code: 0, duration: { secs: 4, nanos: 0 } }, 20)];
  const kid = [L('session_meta', { id: 'kid', session_id: 'main', parent_thread_id: 'main', thread_source: 'subagent', agent_role: 'explorer' }, 0), L('session_meta', { id: 'main', thread_source: 'user' }, 0),
    record('k1', use(7, 0, 1), 8, { thread_id: 'kid' }), report(use(7, 0, 1), 8, 9), item({ type: 'CommandExecution', id: 'c2', exit_code: 0, duration: { secs: 9, nanos: 0 } }, 19), record('k2', use(8, 0, 2), 21, { thread_id: 'kid' }), report(use(8, 0, 2), 18, 22)];
  const quick = [L('session_meta', { id: 'quick', thread_source: 'avatar_quick_chat' }, 0), item({ type: 'UserMessage', id: 'q1', content: [{ type: 'text', text: 'hey' }] }, 1)];
  for (const [n, rows] of Object.entries({ main, kid, quick })) fs.writeFileSync(path.join(day, `rollout-${n}.jsonl`), rows.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ since: '2026-01-01T00:00:00Z' }));
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude'); process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'ag');
  const { makeBackfill } = await import('../collector/backfill.js?cxsub=' + Date.now());
  const want = [['cx:main:api:3', 'main', null, 100], ['cx:kid:api:3', 'main', 'kid', 7], ['cx:kid:api:6', 'main', 'kid', 8]];
  for (const mtimes of [[1, 2], [2, 1]]) {
    ['main', 'kid'].forEach((n, i) => fs.utimesSync(path.join(day, `rollout-${n}.jsonl`), 1.79e9 + mtimes[i], 1.79e9 + mtimes[i]));
    const store = openDb(path.join(dir, `u${mtimes[0]}.db`)), db = store.db, bf = makeBackfill(db, { home: dir, notify() {}, log() {} }), keeper = makeCardKeeper(db);
    await keeper.catchUp();
    const old = db.prepare("INSERT INTO events (dedupe, ts, name, user_key, session_id, model, input_tokens, output_tokens, cache_read, cost_usd, source, agent, attrs_json) VALUES (?, ?, ?, 'u', ?, 'gpt-6-luna', ?, 1, 0, 0.000006, 'transcript', 'codex', ?)");
    const t = Date.parse('2026-12-01T10:00:09Z');
    old.run('cx:main:api:3', t, 'api_request', 'main', 7, '{"thread_source":"user"}');
    old.run('cx:main:api:6', t + 13_000, 'api_request', 'main', 8, '{"thread_source":"user"}');
    old.run('cx:main:up:3', t - 5000, 'user_prompt', 'main', 1, '{"thread_source":"user"}');
    old.run('cx:lost:api:3', t, 'api_request', 'lost', 55, '{"thread_source":"user"}');
    const lost = () => JSON.stringify(db.prepare("SELECT * FROM events WHERE session_id = 'lost'").all()), was = lost();
    await keeper.drain();
    assert.equal(db.prepare('SELECT COUNT(*) n FROM rollup_dirty').get().n, 0);
    bf.run();
    const reqs = () => db.prepare(`SELECT dedupe, session_id s, json_extract(attrs_json, '$."agent.id"') a, input_tokens i FROM events WHERE name = 'api_request' AND session_id <> 'lost' ORDER BY ts`).all().map((r) => [r.dedupe, r.s, r.a, r.i]);
    assert.deepEqual(reqs(), want, 'parent and subagent each have their own row');
    assert.ok(db.prepare('SELECT COUNT(*) n FROM rollup_dirty').get().n > 0, 'the summaries are told');
    assert.ok(db.prepare('SELECT dedupe FROM mirror_gone').all().some((r) => r.dedupe === 'cx:main:api:6'), 'the website drops the wrong key too');
    assert.ok(db.prepare("SELECT 1 FROM events WHERE dedupe = 'cx:main:up:3'").get(), 'a row at the same line with another time is the parent\'s and stays');
    assert.equal(lost(), was);
    const J = (c, k) => `json_extract(${c}, '$."${k}"')`, ev = db.prepare(`SELECT ${workEventCols(J)} FROM events e WHERE e.session_id = 'main' ORDER BY e.ts`).all().map(toWorkEvent);
    assert.deepEqual([...new Set(ev.map((e) => e.sub))].sort(), ['kid', null].sort());
    assert.ok(sessionSegments(ev).some((s) => s.kind === 'sub'), 'its work time is a subagent lane');
    assert.equal(db.prepare(`SELECT json_extract(attrs_json, '$."prompt.source"') s FROM events WHERE session_id = 'quick'`).get().s, 'typed', 'a quick chat is typed by the person');
    const all = () => JSON.stringify([db.prepare('SELECT * FROM events ORDER BY id').all(), db.prepare('SELECT * FROM mirror_gone').all()]), before = all();
    bf.run({ full: true });
    assert.equal(all(), before, 'reading again changes nothing');
    store.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Codex tokens: fresh input, cache reads and cache writes never overlap, in the log and in telemetry', async () => {
  const { parseRollout } = await import('../collector/codex-backfill.js');
  const { fromCodex } = await import('../collector/codex.js');
  const { estimateCost } = await import('../collector/pricing.js');
  const [q] = parseRollout([L('session_meta', { id: 'main' }, 0), L('turn_context', { model: 'gpt-6-luna' }, 0), record('r1', { ...use(1000, 600, 50), cache_write_input_tokens: 300 }, 5)].join('\n')).reqs;
  assert.deepEqual([q.input, q.cached, q.cacheWrite, q.output, q.input_fresh], [100, 600, 300, 50, true]);
  const [, live] = fromCodex('codex.sse_event', { 'event.kind': 'response.completed', model: 'gpt-6-luna', input_token_count: 1000, cached_token_count: 600, cache_write_token_count: 300, output_token_count: 50 });
  assert.deepEqual([live.input_tokens, live.cache_read_tokens, live.cache_creation_tokens, live.output_tokens, live.input_fresh], [100, 600, 300, 50, true]);
  assert.equal(live.cost_usd, estimateCost('gpt-6-luna', { agent: 'codex', input_fresh: true, input_tokens: 100, cache_read_input_tokens: 600, cache_creation_input_tokens: 300, output_tokens: 50 }));
});

test('Codex rows: a value the log no longer gives stays as it was stored', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-cx-keep-')), day = path.join(dir, 'codex', 'sessions', '2026', '12', '01'), file = path.join(day, 'rollout-a.jsonl');
  fs.mkdirSync(day, { recursive: true });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ since: '2026-01-01T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude'); process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'ag');
  const { makeBackfill } = await import('../collector/backfill.js?cxkeep=' + Date.now());
  const store = openDb(path.join(dir, 'u.db')), bf = makeBackfill(store.db, { home: dir, notify() {}, log() {} });
  const write = (turn, tail) => fs.writeFileSync(file, [L('session_meta', { id: 'main' }, 0), L('turn_context', turn, 0), tier(turn.model ? 'default' : null, 1), record('r1', use(100, 40, 10), 5), item({ type: 'CommandExecution', id: 'c1', exit_code: 0, ...tail }, 6, tail ? {} : { started_at_ms: null })].join('\n') + '\n');
  const row = () => JSON.stringify(store.db.prepare("SELECT * FROM events WHERE name IN ('api_request', 'tool_result') ORDER BY id").all());
  try {
    write({ model: 'gpt-6-luna', effort: 'low' }, { duration: { secs: 2, nanos: 0 } }); bf.run({ full: true });
    const was = row();
    assert.match(was, /gpt-6-luna.*service_tier.*2000/);
    write({}); bf.run({ full: true });
    assert.equal(row(), was);
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
