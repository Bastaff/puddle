import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { estimateCost } from '../collector/pricing.js';
import { parseTranscript } from '../collector/backfill.js';
import { parseLogs } from '../collector/otlp.js';
import { openDb } from '../collector/db.js';

test('cost estimate matches Claude Code telemetry for real requests', () => {
  assert.equal(+estimateCost('claude-opus-5-5', { input_tokens: 2, output_tokens: 463, cache_read_input_tokens: 41332,
    cache_creation_input_tokens: 19203, cache_creation: { ephemeral_1h_input_tokens: 19203, ephemeral_5m_input_tokens: 0 } }).toFixed(7), 0.1711584);
  assert.equal(+estimateCost('claude-haiku-5-5', { input_tokens: 4, output_tokens: 178, cache_read_input_tokens: 34343,
    cache_creation_input_tokens: 13684, cache_creation: { ephemeral_1h_input_tokens: 13684 } }).toFixed(5), 0.00317);
  assert.equal(estimateCost('some-unknown-model', { input_tokens: 1 }), null);
});

const T = (iso) => new Date(iso).toISOString();
const transcript = [
  { type: 'user', sessionId: 's1', promptId: 'p1', timestamp: T('2026-01-01T10:00:00Z'), version: '2.1.0', entrypoint: 'cli', message: { role: 'user', content: [{ type: 'text', text: '<system-reminder>x</system-reminder>' }, { type: 'text', text: 'hello world' }] } },
  { type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: 'req_1', timestamp: T('2026-01-01T10:00:02Z'), message: { model: 'claude-opus-5-5', content: [{ type: 'thinking' }], usage: { input_tokens: 2, output_tokens: 10 } } },
  { type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: 'req_1', timestamp: T('2026-01-01T10:00:03Z'), message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 'tu_1', name: 'Bash', input: { command: 'ls -la' } }], usage: { input_tokens: 2, output_tokens: 50, cache_read_input_tokens: 100 } } },
  { type: 'user', sessionId: 's1', promptId: 'p1', timestamp: T('2026-01-01T10:00:04Z'), permissionDecision: { decision: 'accept', source: 'config' }, message: { content: [{ type: 'tool_result', tool_use_id: 'tu_1', is_error: false, content: 'ok' }] } },
].map((r) => JSON.stringify(r)).join('\n');

test('parses a session log: final usage per request, tools, prompt length without reminders', () => {
  const p = parseTranscript(transcript);
  assert.equal(p.reqs.size, 1);
  assert.equal(p.reqs.get('req_1').usage.output_tokens, 50, 'last entry wins');
  assert.equal(p.uses.get('tu_1').name, 'Bash');
  assert.equal(p.results[0].decision.decision, 'accept');
  assert.equal(p.prompts.get('p1').length, 'hello world'.length);
});

test('recovery fills gaps, never double counts, and telemetry replaces recovered rows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-'));
  const projects = path.join(dir, 'projects', 'proj');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(projects, 's1.jsonl'), transcript);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?fresh=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  const bf = makeBackfill(store.db, { home: dir, notify() {}, log() {} });

  const s = (key, v) => ({ key, value: { stringValue: String(v) } });
  store.insertEvents(parseLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ timeUnixNano: String(Date.parse('2026-01-01T10:00:00Z') * 1e6), attributes: [
    s('event.name', 'user_prompt'), s('session.id', 's1'), s('prompt.id', 'p1'), s('prompt_length', 11), s('user.account_uuid', 'acc')] }] }] }] }));

  const st = bf.run();
  assert.deepEqual(st.lastRecovered, { api_request: 1, tool_result: 1, tool_decision: 1, user_prompt: 0, code_lines: 0 });
  assert.equal(st.check.prompts, 1);
  assert.equal(st.check.promptMismatch, 0);
  const count = () => store.db.prepare('SELECT name, source, output_tokens, cost_usd FROM events ORDER BY name').all();
  assert.equal(count().length, 4);
  assert.equal(store.db.prepare(`SELECT duration_ms d FROM events WHERE name = 'tool_result'`).get().d, 1000, 'a recovered tool runs from its call to its result');

  bf.run({ full: true });
  assert.equal(count().length, 4);

  store.insertEvents(parseLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ timeUnixNano: String(Date.parse('2026-01-01T10:00:02Z') * 1e6), attributes: [
    s('event.name', 'api_request'), s('session.id', 's1'), s('request_id', 'req_1'), s('model', 'claude-opus-5-5'),
    s('input_tokens', 2), s('output_tokens', 50), s('cache_read_tokens', 100), s('cache_creation_tokens', 0), s('cost_usd', 0.001028)] }] }] }] }));
  const api = count().filter((r) => r.name === 'api_request');
  assert.equal(api.length, 1);
  assert.equal(api[0].source, 'otel');

  store.db.exec('DELETE FROM events');
  bf.markReset();
  bf.run({ full: true });
  assert.equal(count().length, 0);
  store.close();
});

test('a subagent\'s requests in the session logs are marked with its kind and id, like live telemetry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-sub-'));
  const sub = path.join(dir, 'projects', 'proj', 's1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(dir, 'projects', 'proj', 's1.jsonl'), transcript);
  const line = (rid, id, at) => JSON.stringify({ type: 'assistant', sessionId: 's1', promptId: 'p1', isSidechain: true, agentId: id, requestId: rid, timestamp: T(at), message: { model: 'claude-opus-5-5', content: [], usage: { input_tokens: 1, output_tokens: 1 } } });
  for (const [id, type] of [['a1', 'Explore'], ['a2', 'Explore']]) {
    fs.writeFileSync(path.join(sub, `agent-${id}.jsonl`), [line(`r_${id}_1`, id, '2026-01-01T10:00:05Z'), line(`r_${id}_2`, id, '2026-01-01T10:03:05Z')].join('\n'));
    fs.writeFileSync(path.join(sub, `agent-${id}.meta.json`), JSON.stringify({ agentType: type, description: 'never kept' }));
  }
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?sub=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  makeBackfill(store.db, { home: dir, notify() {}, log() {} }).run();
  const subs = store.db.prepare(`SELECT json_extract(attrs_json, '$."agent.id"') id, json_extract(attrs_json, '$."agent.name"') name, attrs_json a FROM events WHERE name = 'api_request' AND json_extract(attrs_json, '$."agent.id"') IS NOT NULL ORDER BY 1`).all();
  assert.deepEqual(subs.map((r) => [r.id, r.name]), [['a1', 'Explore'], ['a1', 'Explore'], ['a2', 'Explore'], ['a2', 'Explore']]);
  assert.ok(subs.every((r) => !r.a.includes('never kept')));
  assert.equal(store.db.prepare(`SELECT COUNT(*) n FROM events WHERE name = 'api_request' AND json_extract(attrs_json, '$."agent.id"') IS NULL`).get().n, 1, 'the main agent stays unmarked');
  store.close();
});

test('Codex logs: a repeated token report is no call, a tool step keeps its call id, and rows stored by an older reader heal on their own', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-cx-'));
  const day = path.join(dir, 'codex', 'sessions', '2026', '01', '01');
  fs.mkdirSync(day, { recursive: true });
  const at = (s) => T(`2026-01-01T10:00:0${s}Z`);
  const usage = (input, output, total) => ({ type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: input, cached_input_tokens: 0, output_tokens: output }, total_token_usage: { total_tokens: total } } } });
  const lines = [
    { type: 'session_meta', payload: { id: 'cx1', originator: 'codex_cli_rs', cli_version: '0.1' } },
    { type: 'turn_context', payload: { model: 'gpt-5' } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', id: 'u1', content: [{ type: 'text', text: 'hi' }] } } },
    usage(50, 10, 60),
    usage(50, 10, 60),
    { type: 'response_item', payload: { type: 'function_call', call_id: 'call_A', name: 'x' } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'McpToolCall', id: 'call_A', server: 's', tool: 't', status: 'completed' } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution', id: 'exec-1', exit_code: 0, parsed_cmd: [] } } },
    usage(60, 10, 130),
  ].map((r, i) => JSON.stringify({ timestamp: at(i), ...r }));
  fs.writeFileSync(path.join(day, 'rollout-2026-01-01T10-00-00-cx1.jsonl'), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude');
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { parseRollout } = await import('../collector/codex-backfill.js');
  const x = parseRollout(lines.join('\n'));
  assert.deepEqual(x.reqs.map((q) => q.key), ['cx:cx1:api:3', 'cx:cx1:api:8'], 'the same running total twice is one call');
  assert.deepEqual(x.steps.map((q) => q.key), ['tr:call_A', 'cx:cx1:tr:7'], 'a step with a call id is keyed like live telemetry');
  assert.deepEqual(x.gone.sort(), ['cx:cx1:api:4', 'cx:cx1:tr:6']);

  const { makeBackfill } = await import('../collector/backfill.js?cx=' + Date.now());
  const store = openDb(path.join(dir, 'u.db')), db = store.db;
  db.prepare("INSERT INTO events (dedupe, ts, name, user_key, session_id, tool_name, success, source, agent) VALUES ('tr:call_A', ?, 'tool_result', 'u', 'cx1', 'mcp__s__t', 1, 'otel', 'codex')").run(Date.parse(at(6)));
  const bf = makeBackfill(db, { home: dir, notify() {}, log() {} });
  bf.run();
  const keys = () => db.prepare(`SELECT dedupe, source, prompt_id FROM events WHERE name IN ('api_request', 'tool_result') ORDER BY dedupe`).all().map((r) => [r.dedupe, r.source, r.prompt_id]);
  assert.deepEqual(keys(), [['cx:cx1:api:3', 'transcript', 'u1'], ['cx:cx1:api:8', 'transcript', 'u1'], ['cx:cx1:tr:7', 'transcript', null], ['tr:call_A', 'otel', null]], 'the live copy stays the only copy');

  const old = db.prepare("INSERT INTO events (dedupe, ts, name, user_key, session_id, source, agent) VALUES (?, ?, ?, 'u', 'cx1', 'transcript', 'codex')");
  old.run('cx:cx1:api:4', Date.parse(at(4)), 'api_request');
  old.run('cx:cx1:tr:6', Date.parse(at(6)), 'tool_result');
  db.exec("UPDATE events SET prompt_id = NULL WHERE dedupe = 'cx:cx1:api:3'; DELETE FROM mirror_again; UPDATE meta SET value = '10' WHERE key = 'backfill_version'");
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  bf.run();
  assert.deepEqual(keys(), [['cx:cx1:api:3', 'transcript', 'u1'], ['cx:cx1:api:8', 'transcript', 'u1'], ['cx:cx1:tr:7', 'transcript', null], ['tr:call_A', 'otel', null]], 'the repeat and the old step key are gone, the call is on its prompt again');
  assert.deepEqual(db.prepare('SELECT dedupe FROM mirror_again').all().map((r) => r.dedupe), ['cx:cx1:api:3'], 'the healed call is sent again');
  assert.deepEqual(db.prepare('SELECT dedupe, session_id FROM mirror_gone ORDER BY dedupe').all().map((r) => [r.dedupe, r.session_id]), [['cx:cx1:api:4', 'cx1'], ['cx:cx1:tr:6', 'cx1']], 'what was removed is noted for the website');
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('reading a session log again changes, marks and queues nothing; a sent row whose sent fields change is queued once; old queues clean up', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-again-'));
  const projects = path.join(dir, 'projects', 'proj');
  fs.mkdirSync(projects, { recursive: true });
  const file = path.join(projects, 's2.jsonl');
  const line = (r) => JSON.stringify(r) + '\n';
  const req = (rid, at, out) => ({ type: 'assistant', sessionId: 's2', promptId: 'p2', requestId: rid, timestamp: T(`2026-01-01T${at}Z`), message: { model: 'claude-opus-5-5', content: [], usage: { input_tokens: 1, output_tokens: out } } });
  fs.writeFileSync(file, line({ type: 'user', sessionId: 's2', promptId: 'p2', timestamp: T('2026-01-01T10:00:00Z'), version: '2.1.0', entrypoint: 'cli', message: { role: 'user', content: 'hello' } }) + line(req('r1', '10:00:02', 5)));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?again=' + Date.now());
  const { makeCardKeeper } = await import('../collector/cards/mac.js');
  const store = openDb(path.join(dir, 'u.db')), db = store.db;
  const keeper = makeCardKeeper(db);
  await keeper.catchUp();
  const reader = () => makeBackfill(db, { home: dir, notify() {}, log() {} });
  const bf = reader();
  const sentAll = () => fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: db.prepare('SELECT MAX(id) m FROM events').get().m, redo: 0 }));
  const queued = () => db.prepare('SELECT dedupe FROM mirror_again ORDER BY id').all().map((r) => r.dedupe);
  const dirty = () => db.prepare('SELECT COUNT(*) n FROM rollup_dirty').get().n;
  const snapshot = () => JSON.stringify(db.prepare('SELECT * FROM events ORDER BY id').all());

  bf.run(); await keeper.drain();
  sentAll();
  fs.appendFileSync(file, line({ type: 'system', subtype: 'informational', sessionId: 's2', timestamp: T('2026-01-01T10:01:00Z'), version: '2.1.0' }) + line(req('r2', '10:02:00', 7)));
  bf.run(); await keeper.drain();
  assert.deepEqual(queued(), [], 'a new row is not queued: the upload sends it in turn');
  sentAll();
  const was = snapshot();
  for (const again of [bf, reader(), reader()]) {
    again.run({ full: true });
    assert.equal(snapshot(), was, 'a second read leaves every row as it was');
    assert.equal(dirty(), 0, 'and marks no quarter hour for the summaries');
    assert.deepEqual(queued(), [], 'and queues nothing');
  }

  fs.appendFileSync(file, line(req('r1', '10:00:03', 9)));
  bf.run();
  reader().run({ full: true });
  bf.run({ full: true });
  assert.deepEqual(queued(), ['api:r1'], 'the changed row is queued once');
  assert.equal(db.prepare("SELECT output_tokens o FROM events WHERE dedupe = 'api:r1'").get().o, 9);

  db.exec('DROP INDEX mirror_again_dedupe; DELETE FROM mirror_again');
  const old = db.prepare('INSERT INTO mirror_again (dedupe) VALUES (?)');
  for (const k of ['api:r1', 'api:r2', 'api:r1', 'up:p2', 'api:r1', 'gone']) old.run(k);
  const r2 = db.prepare("SELECT id FROM events WHERE dedupe = 'api:r2'").get().id;
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: r2 - 1, redo: 1 }));
  reader();
  assert.deepEqual(queued(), ['up:p2', 'api:r1'], 'an older Mac\'s queue keeps each sent row once and drops the rest');
  fs.rmSync(path.join(dir, 'mirror.json'));
  reader();
  assert.deepEqual(queued(), [], 'nothing sent, nothing to send again');
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
