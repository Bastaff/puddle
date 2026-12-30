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
  { type: 'user', sessionId: 's1', promptId: 'p1', timestamp: T('2026-01-01T10:00:00Z'), version: '2.1.0', entrypoint: 'cli', origin: { kind: 'human' }, message: { role: 'user', content: [{ type: 'text', text: '<system-reminder>x</system-reminder>' }, { type: 'text', text: 'hello world' }] } },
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

test('a subagent\'s requests in the session logs are marked with its kind, id and title, never its prompt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-sub-'));
  const sub = path.join(dir, 'projects', 'proj', 's1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const secret = 'SECRET-PROMPT-TEXT read the whole repo';
  const start = (tu, id, description, at) => [
    { type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: `req_${tu}`, timestamp: T(at), message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: tu, name: 'Agent', input: { description, prompt: secret, subagent_type: 'Explore' } }], usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'user', sessionId: 's1', promptId: 'p1', timestamp: T(at), toolUseResult: { agentId: id, status: 'completed', content: [{ type: 'text', text: secret }] }, message: { content: [{ type: 'tool_result', tool_use_id: tu, content: secret }] } }].map((r) => JSON.stringify(r)).join('\n');
  const long = 'Build the settings page '.repeat(5), titles = { a1: long, a2: '  Explore\n  the   code  ', a3: 'Title from the parent log' };
  fs.writeFileSync(path.join(dir, 'projects', 'proj', 's1.jsonl'), [transcript, start('tu_a1', 'a1', titles.a1, '2026-01-01T10:00:04Z'), start('tu_a2', 'a2', titles.a2, '2026-01-01T10:00:04Z'), start('tu_a3', 'a3', titles.a3, '2026-01-01T10:00:04Z')].join('\n'));
  fs.utimesSync(path.join(dir, 'projects', 'proj', 's1.jsonl'), new Date('2026-01-01'), new Date('2026-01-01'));
  const line = (rid, id, at) => JSON.stringify({ type: 'assistant', sessionId: 's1', promptId: 'p1', isSidechain: true, agentId: id, requestId: rid, timestamp: T(at), message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: secret }], usage: { input_tokens: 1, output_tokens: 1 } } });
  for (const [id, type] of [['a1', 'Explore'], ['a2', 'Explore'], ['a3', null]]) {
    fs.writeFileSync(path.join(sub, `agent-${id}.jsonl`), [JSON.stringify({ type: 'user', sessionId: 's1', isSidechain: true, agentId: id, timestamp: T('2026-01-01T10:00:04Z'), message: { role: 'user', content: secret } }),
      line(`r_${id}_1`, id, '2026-01-01T10:00:05Z'), line(`r_${id}_2`, id, '2026-01-01T10:03:05Z')].join('\n'));
    if (type) fs.writeFileSync(path.join(sub, `agent-${id}.meta.json`), JSON.stringify({ agentType: type, description: titles[id], toolUseId: `tu_${id}` }));
  }
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?sub=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  const bf = makeBackfill(store.db, { home: dir, notify() {}, log() {} });
  bf.run();
  const subs = () => store.db.prepare(`SELECT json_extract(attrs_json, '$."agent.id"') id, json_extract(attrs_json, '$."agent.name"') name, json_extract(attrs_json, '$."agent.title"') title FROM events WHERE name = 'api_request' AND json_extract(attrs_json, '$."agent.id"') IS NOT NULL ORDER BY 1`).all().map((r) => [r.id, r.name, r.title]);
  const cut = long.slice(0, 80).trim();
  const want = [['a1', 'Explore', cut], ['a1', 'Explore', cut], ['a2', 'Explore', 'Explore the code'], ['a2', 'Explore', 'Explore the code'], ['a3', 'subagent', titles.a3], ['a3', 'subagent', titles.a3]];
  assert.deepEqual(subs(), want, 'each subagent row carries its title, trimmed and at most 80 characters, from its own files or else the parent log');
  assert.ok(cut.length <= 80);
  assert.equal(store.db.prepare(`SELECT COUNT(*) n FROM events WHERE json_extract(attrs_json, '$."agent.title"') IS NOT NULL AND json_extract(attrs_json, '$."agent.id"') IS NULL`).get().n, 0, 'the main agent has no title');
  assert.equal(store.db.prepare(`SELECT COUNT(*) n FROM events WHERE name = 'api_request' AND json_extract(attrs_json, '$."agent.id"') IS NULL`).get().n, 4, 'the main agent stays unmarked');
  const everything = () => store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().flatMap(({ name }) => store.db.prepare(`SELECT * FROM "${name}"`).all()).map((r) => JSON.stringify(r)).join('\n');
  assert.ok(!everything().includes('SECRET-PROMPT-TEXT'), 'the subagent prompt is nowhere in the database');

  store.db.exec(`UPDATE events SET attrs_json = json_remove(attrs_json, '$."agent.title"'); DELETE FROM mirror_again; UPDATE meta SET value = '11' WHERE key = 'backfill_version'`);
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  bf.run();
  assert.deepEqual(subs(), want, 'rows stored before titles gain them once');
  assert.deepEqual(store.db.prepare('SELECT dedupe FROM mirror_again ORDER BY dedupe').all().map((r) => r.dedupe), ['api:r_a1_1', 'api:r_a1_2', 'api:r_a2_1', 'api:r_a2_2', 'api:r_a3_1', 'api:r_a3_2'], 'and are sent again');
  store.db.exec('DELETE FROM mirror_again');
  bf.run({ full: true });
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM mirror_again').get().n, 0, 'reading again queues nothing');
  const fresh = await import('../collector/backfill.js?sub2=' + Date.now());
  store.db.exec("UPDATE meta SET value = '11' WHERE key = 'backfill_version'");
  fresh.makeBackfill(store.db, { home: dir, notify() {}, log() {} }).run();
  assert.deepEqual(subs(), want, 'after a restart a title from the parent log stays');
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM mirror_again').get().n, 0, 'and nothing is sent again');
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a subagent\'s log never replaces the person\'s prompt, and a prompt it replaced before is restored once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-side-'));
  const sub = path.join(dir, 'projects', 'proj', 's1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const prompt = (at, content, extra) => JSON.stringify({ type: 'user', sessionId: 's1', promptId: 'p1', timestamp: T(at), entrypoint: 'cli', message: { role: 'user', content }, ...extra }) + '\n';
  const main = path.join(dir, 'projects', 'proj', 's1.jsonl'), side = path.join(sub, 'agent-a1.jsonl');
  fs.writeFileSync(main, prompt('2026-01-01T10:00:00Z', 'hello world', { origin: { kind: 'human' } }));
  fs.writeFileSync(side, prompt('2026-01-01T10:05:00Z', 'y'.repeat(900), { isSidechain: true, agentId: 'a1' }));
  fs.utimesSync(side, new Date('2026-01-01T10:06:00Z'), new Date('2026-01-01T10:06:00Z'));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?side=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  const bf = makeBackfill(store.db, { home: dir, notify() {}, log() {} });
  const rows = () => store.db.prepare(`SELECT dedupe, ts, prompt_length n, json_extract(attrs_json, '$."prompt.source"') src FROM events WHERE name = 'user_prompt'`).all().map((r) => ({ ...r }));
  const want = [{ dedupe: 'up:p1', ts: Date.parse('2026-01-01T10:00:00Z'), n: 11, src: 'typed' }];
  const queued = () => store.db.prepare('SELECT dedupe FROM mirror_again').all().map((r) => r.dedupe);
  bf.run();
  assert.deepEqual(rows(), want);

  store.db.prepare(`UPDATE events SET ts = ?, prompt_length = 900, attrs_json = json_remove(attrs_json, '$."prompt.source"') WHERE dedupe = 'up:p1'`).run(Date.parse('2026-01-01T10:05:00Z'));
  store.db.exec('DELETE FROM mirror_again');
  bf.run();
  assert.equal(rows()[0].n, 900, 'unchanged logs are not read again by themselves');
  store.db.exec("UPDATE meta SET value = '12' WHERE key = 'backfill_version'");
  bf.run();
  assert.deepEqual(rows(), want, 'time, length and source are the person\'s again');
  assert.deepEqual(queued(), ['up:p1'], 'and it is sent again');
  store.db.exec('DELETE FROM mirror_again');
  bf.run();
  bf.run({ full: true });
  assert.deepEqual([rows(), queued()], [want, []], 'once');
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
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

const M = (s) => T(Date.parse('2026-01-01T10:00:00Z') + s * 1000);
const call = (id, name, input, at, extra) => ({ type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: `rq_${id}`, timestamp: M(at), message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name, input }], usage: { input_tokens: 1, output_tokens: 1 } }, ...extra });
const result = (id, at, toolUseResult, extra, is_error = false) => ({ type: 'user', sessionId: 's1', promptId: 'p1', timestamp: M(at), ...(toolUseResult ? { toolUseResult } : {}), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content: 'ok' }] }, ...extra });
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const hunk = (...lines) => ({ oldStart: 1, newStart: 1, lines });
async function linesReader(files, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-lines-')), proj = path.join(dir, 'projects', 'proj');
  const write = (name, rows) => { const f = path.join(proj, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, jsonl(rows)); };
  for (const [name, rows] of Object.entries(files)) write(name, rows);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?lines=' + Math.random());
  const store = openDb(path.join(dir, 'u.db')), db = store.db, errors = [];
  const bf = makeBackfill(db, { home: dir, notify() {}, log: (m) => { if (/error/.test(m)) errors.push(m); }, ...opts });
  return { db, bf, proj, errors, lines: () => db.prepare(`SELECT dedupe, ts, json_extract(attrs_json, '$.added') a, json_extract(attrs_json, '$.removed') r FROM events WHERE name = 'code_lines' ORDER BY dedupe`).all().map((r) => [r.dedupe, (r.ts - Date.parse(M(0))) / 1000, r.a, r.r]),
    close() { store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('lines are counted per edit, at its result: from the patch, or from the call where there is none', () => {
  const side = { isSidechain: true, agentId: 'a1' }, big = Array.from({ length: 2100 }, (_, i) => `l${i}`);
  const p = parseTranscript(jsonl([
    call('patch', 'Edit', { old_string: 'x', new_string: 'y' }, 1), result('patch', 9, { structuredPatch: [hunk(' same', '-old', '+new', '+more'), hunk('+end', '\\ No newline at end of file')] }),
    call('fresh', 'Write', { content: 'a\nb\nc' }, 10), result('fresh', 11, { type: 'create', structuredPatch: [] }),
    call('over', 'Write', { content: 'a\nb\nc' }, 12), result('over', 13, { type: 'update', structuredPatch: [hunk(' a', '-x', '+b', ' c')] }),
    call('same', 'Write', { content: 'a\nb\nc' }, 14), result('same', 15, { type: 'update', structuredPatch: [] }),
    call('bad', 'Edit', { old_string: 'x', new_string: 'y' }, 16), result('bad', 17, null, { toolUseResult: 'Error: no match' }, true),
    call('sideEdit', 'Edit', { old_string: 'top\na\nb\nc\nend', new_string: 'top\nb\nc2\nc\nd\nend' }, 18, side), result('sideEdit', 19, null, side),
    call('sideWrite', 'Write', { content: 'a\nb' }, 20, side), result('sideWrite', 21, null, side),
    call('sideEmpty', 'Write', { content: '' }, 22, side), result('sideEmpty', 23, null, side),
    call('multi', 'MultiEdit', { edits: [{ old_string: 'a', new_string: 'a\nb' }, { old_string: 'c\nd', new_string: '' }] }, 24, side), result('multi', 25, null, side),
    call('huge', 'Edit', { old_string: ['A', ...big, 'B'].join('\n'), new_string: ['C', ...big, 'D'].join('\n') }, 26, side), result('huge', 27, null, side),
    call('shell', 'Bash', { command: 'ls' }, 28), result('shell', 29, { structuredPatch: [hunk('+x')] }),
    { type: 'cost-state', sessionId: 's1', totalLinesAdded: 900, totalLinesRemoved: 90, startTime: Date.parse(M(0)) },
  ]));
  assert.deepEqual(p.lines.map((l) => [l.key, (l.ts - Date.parse(M(0))) / 1000, l.added, l.removed]), [
    ['cl:patch', 9, 3, 1], ['cl:fresh', 11, 3, 0], ['cl:over', 13, 1, 1], ['cl:sideEdit', 19, 2, 1], ['cl:sideWrite', 21, 2, 0], ['cl:multi', 25, 1, 2], ['cl:huge', 27, 2102, 2102]]);
  assert.equal(p.totals.size, 1, 'the session totals are still read');
});

test('a continued conversation repeats its parent\'s edits: each counts once', async () => {
  const edit = [call('e1', 'Edit', { old_string: 'a', new_string: 'b\nc' }, 1), result('e1', 2, { structuredPatch: [hunk('-a', '+b', '+c')] })];
  const total = { type: 'cost-state', sessionId: 's1', totalLinesAdded: 500, totalLinesRemoved: 50 };
  const as = (rows, extra) => rows.map((r) => ({ ...r, sessionId: 's2', ...(r.type === 'assistant' ? extra : {}) }));
  const more = as([call('e2', 'Write', { content: 'x' }, 5), result('e2', 6, { type: 'create', structuredPatch: [] })]);
  for (const extra of [{ requestSessionId: 's1' }, {}]) {
    const r = await linesReader({ 's1.jsonl': [...edit, total], 's2.jsonl': [...as([total]), ...as(edit, extra), ...more] });
    r.bf.run(); r.bf.run({ full: true });
    assert.deepEqual([r.lines(), r.errors], [[['cl:e1', 2, 2, 1], ['cl:e2', 6, 1, 0]], []]);
    r.close();
  }
});

test('rows from the old running totals go, and are noted for the website, once their log is read again in full', async () => {
  const side = { isSidechain: true, agentId: 'a1', sessionId: 's3' };
  const r = await linesReader({ 's1.jsonl': [call('e1', 'Write', { content: 'x' }, 1), result('e1', 2, { type: 'create', structuredPatch: [] })],
    's3/subagents/agent-a1.jsonl': [call('e3', 'Write', { content: 'x' }, 1, side), result('e3', 2, null, side)] });
  r.bf.run();
  const old = r.db.prepare("INSERT INTO events (dedupe, ts, name, user_key, session_id, source, attrs_json) VALUES (?, ?, 'code_lines', 'u', ?, ?, '{\"added\":9,\"removed\":1}')");
  const t = Date.parse(M(3));
  for (const [key, sid, source] of [['cl:s1:0', 's1', 'transcript'], ['cl:s1:12', 's1', 'transcript'], ['cl:s1:x', 's1', 'transcript'], ['cl:s1:7', 's1', 'otel'], ['cl:s10:0', 's10', 'transcript'], ['cl:s3:0', 's3', 'transcript'], ['ag:s1:cl:3', 's1', 'transcript']]) old.run(key, t, sid, source);
  r.bf.run();
  assert.equal(r.lines().length, 9, 'an unchanged log is not read again by itself');
  r.db.exec("UPDATE meta SET value = '13' WHERE key = 'backfill_version'");
  r.bf.run();
  assert.deepEqual(r.lines().map((l) => l[0]), ['ag:s1:cl:3', 'cl:e1', 'cl:e3', 'cl:s10:0', 'cl:s1:7', 'cl:s1:x', 'cl:s3:0'].sort(), 'only this conversation\'s old rows go');
  const gone = () => r.db.prepare('SELECT dedupe, session_id, ts FROM mirror_gone ORDER BY dedupe').all().map((x) => ({ ...x }));
  const want = [{ dedupe: 'cl:s1:0', session_id: 's1', ts: t }, { dedupe: 'cl:s1:12', session_id: 's1', ts: t }];
  assert.deepEqual(gone(), want);
  r.bf.run({ full: true });
  assert.deepEqual([gone(), r.errors], [want, []], 'once');
  r.close();
});

test('an edit and its result read in different pieces, and a result still settling, are counted once', async () => {
  const rows = [call('e1', 'Edit', { old_string: 'a', new_string: 'b\nc' }, 1), result('e1', 2, null, { isSidechain: true, agentId: 'a1' })];
  const r = await linesReader({ 's1.jsonl': [rows[0]] }), file = path.join(r.proj, 's1.jsonl');
  r.bf.run();
  assert.deepEqual(r.lines(), []);
  fs.appendFileSync(file, jsonl([rows[1]])); r.bf.run();
  assert.deepEqual(r.lines(), [['cl:e1', 2, 2, 1]]);
  const now = Date.now(), at = (t) => (t - Date.parse(M(0))) / 1000;
  fs.appendFileSync(file, jsonl([call('e2', 'Write', { content: 'x\ny' }, at(now - 1000)), result('e2', at(now), { type: 'create', structuredPatch: [] })])); r.bf.run();
  assert.equal(r.lines().length, 1, 'not yet');
  const real = Date.now; Date.now = () => real() + 61_000;
  try { r.bf.run(); } finally { Date.now = real; }
  assert.deepEqual(r.lines()[1], ['cl:e2', at(now), 2, 0], 'counted a minute later');
  r.close();

  const small = await linesReader({ 's1.jsonl': rows }, { chunk: JSON.stringify(rows[0]).length + 10 });
  const clock = Date.now; let tick = 0;
  Date.now = () => clock() + (tick += 10);
  try {
    assert.equal(small.bf.run({ budgetMs: 1 }).more, true);
    assert.deepEqual(small.lines(), [], 'the first piece holds only the call');
    for (let i = 0; i < 20 && small.bf.run({ budgetMs: 1 }).more; i++);
  } finally { Date.now = clock; }
  assert.deepEqual(small.lines(), [['cl:e1', 2, 2, 1]]);
  small.close();
});

test('a prompt typed after a local command with the same id is stored as the typed one', async () => {
  const say = (at, content, extra) => ({ type: 'user', sessionId: 's1', promptId: 'p1', timestamp: M(at), entrypoint: 'cli', message: { role: 'user', content }, ...extra });
  const command = say(1, '<command-name>/model</command-name>'), typed = say(5, 'hello world', { origin: { kind: 'human' }, sentAtMs: Date.parse(M(4)) });
  const prompts = (r) => r.db.prepare("SELECT dedupe, ts, prompt_length n, attrs_json FROM events WHERE name = 'user_prompt'").all().map((x) => { const a = JSON.parse(x.attrs_json); return [x.dedupe, x.ts, x.n, a['prompt.source'], a['prompt.command'], a.queued_ms]; });
  const want = [['up:p1', Date.parse(M(5)), 11, 'typed', undefined, 1000]];
  const whole = await linesReader({ 's1.jsonl': [command, typed, say(8, 'later words', { origin: { kind: 'human' } })] });
  whole.bf.run();
  assert.deepEqual(prompts(whole), want, 'the first typed line stays');
  whole.close();

  const split = await linesReader({ 's1.jsonl': [command] });
  split.bf.run();
  assert.deepEqual(prompts(split).map((p) => p.slice(3, 5)), [['command', 1]]);
  fs.appendFileSync(path.join(split.proj, 's1.jsonl'), jsonl([typed])); split.bf.run();
  assert.deepEqual(prompts(split), want, 'also when it arrives later');
  split.close();
});

const day = (hms) => `2026-01-02T${hms}Z`, ms = (hms) => Date.parse(day(hms));
const send = (id, at, extra) => ({ type: 'api-request', id, sessionId: 's1', timestamp: day(at), version: '2.1.0', ...extra });
const answer = (rid, ref, at, content = [], extra = {}) => ({ type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: rid, ...(ref ? { requestRef: ref } : {}), timestamp: day(at), message: { model: 'claude-opus-5-5', content, usage: { input_tokens: 1, output_tokens: 1 } }, ...extra });
const asks = (at) => ({ type: 'user', sessionId: 's1', promptId: 'p1', timestamp: day(at), entrypoint: 'cli', origin: { kind: 'human' }, message: { role: 'user', content: 'hello' } });
const other = (type, at, extra) => ({ type, sessionId: 's1', timestamp: day(at), ...extra });
const timesOf = (r) => r.db.prepare("SELECT dedupe, ts, duration_ms d FROM events WHERE name = 'api_request' ORDER BY dedupe").all().map((x) => [x.dedupe, x.ts, x.d]);
const spanned = (rid, from, to) => [`api:${rid}`, ms(to), ms(to) - ms(from)];

test('a request runs from its sending to the last line of its answer', async () => {
  const r = await linesReader({ 's1.jsonl': [
    asks('08:24:37.300'), send('u1', '08:24:37.355'), other('call-started', '08:24:44.585'), answer('r1', 'u1', '08:24:43.051'), answer('r1', 'u1', '08:24:44.544'),
    asks('14:28:48.642'), send('u2', '14:28:48.708'), answer('r2', 'u2', '14:28:50.298'), answer('r2', 'u2', '14:28:52.760'),
    send('u3', '15:00:00.000'), other('attachment', '15:00:03.000', { attachment: { type: 'deferred_tools_record' } }), other('call-started', '15:00:04.000'), answer('r3', 'u3', '15:00:05.000'),
    asks('16:00:00.000'), answer('r4', null, '16:00:02.000'), answer('r4', null, '16:00:06.000'),
    send('u5', '17:00:00.000'), asks('17:00:09.000'), answer('r5', 'gone', '17:00:10.000')] });
  r.bf.run();
  const want = [spanned('r1', '08:24:37.355', '08:24:44.544'), spanned('r2', '14:28:48.708', '14:28:52.760'), spanned('r3', '15:00:00.000', '15:00:05.000'), spanned('r4', '16:00:00.000', '16:00:06.000'), spanned('r5', '17:00:09.000', '17:00:10.000')];
  assert.deepEqual([want[0][2], want[1][2]], [7189, 4052]);
  assert.deepEqual([timesOf(r), r.errors], [want, []], 'the line before counts only where the log has no send line');
  r.close();
});

test('requests of the main agent and a subagent that overlap in one log keep their own sending', () => {
  const side = { isSidechain: true, agentId: 'a1' };
  const p = parseTranscript(jsonl([send('m', '10:00:00.000'), send('s', '10:00:02.000', side), answer('rs', 's', '10:00:05.000', [], side), answer('rm', 'm', '10:00:06.000'), answer('rs', 's', '10:00:08.000', [], side), answer('rm', 'm', '10:00:09.000')]));
  assert.deepEqual([...p.reqs].map(([id, q]) => [id, q.start, q.ts, q.agent]).sort(), [['rm', ms('10:00:00.000'), ms('10:00:09.000'), null], ['rs', ms('10:00:02.000'), ms('10:00:08.000'), 'a1']]);
});

test('thousands of requests that never got an answer do not lose the sending of the one that did', () => {
  const lost = Array.from({ length: 5000 }, (_, i) => send(`x${i}`, '09:00:00.000'));
  const p = parseTranscript(jsonl([...lost, send('u1', '10:00:00.000'), ...lost.slice(0, 900), answer('r1', 'u1', '10:00:05.000')]));
  assert.equal(p.reqs.get('r1').start, ms('10:00:00.000'));
});

test('an answer whose last line is read later moves its one row to the new end; a sent row is queued once', async () => {
  const r = await linesReader({ 's1.jsonl': [asks('10:00:00.000'), send('u1', '10:00:01.000')] }), file = path.join(r.proj, 's1.jsonl'), home = path.dirname(path.dirname(r.proj));
  const more = (row) => { fs.appendFileSync(file, jsonl([row])); r.bf.run(); }, queued = () => r.db.prepare('SELECT dedupe FROM mirror_again').all().map((x) => x.dedupe);
  r.bf.run();
  more(answer('r1', 'u1', '10:00:04.000'));
  assert.deepEqual(timesOf(r), [spanned('r1', '10:00:01.000', '10:00:04.000')]);
  fs.writeFileSync(path.join(home, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  more(answer('r1', 'u1', '10:00:09.000'));
  assert.deepEqual([timesOf(r), queued(), r.errors], [[spanned('r1', '10:00:01.000', '10:00:09.000')], ['api:r1'], []]);
  r.close();
});

test('an answer still being written waits until its last line settles', async () => {
  const now = Date.now(), at = (s) => new Date(now + s * 1000).toISOString(), line = (s) => answer('r1', 'u1', '10:00:00.000', [], { timestamp: at(s) });
  const r = await linesReader({ 's1.jsonl': [send('u1', '10:00:00.000', { timestamp: at(-90) }), line(-80), line(-5)] });
  const st = r.bf.run();
  assert.deepEqual(timesOf(r), []);
  assert.ok(Math.abs(st.settlesAt - (now + 55_000)) < 2000);
  r.close();
});

test('a row an older reader stored moves to its real time once, is sent again, and its quarter hours and work time follow', async () => {
  const { makeCardKeeper } = await import('../collector/cards/mac.js');
  const r = await linesReader({ 's1.jsonl': [asks('09:59:50.000'), send('u1', '09:59:52.000'), other('call-started', '10:00:03.000'), answer('r1', 'u1', '09:59:58.000'), answer('r1', 'u1', '10:00:04.000')] });
  const keeper = makeCardKeeper(r.db), home = path.dirname(path.dirname(r.proj));
  await keeper.catchUp(); r.bf.run(); await keeper.drain();
  const queued = () => r.db.prepare('SELECT dedupe FROM mirror_again').all().map((x) => x.dedupe);
  const quarters = () => r.db.prepare("SELECT bucket, n FROM event_rollup WHERE name = 'api_request' ORDER BY bucket").all().map((x) => [x.bucket, x.n]);
  const work = () => r.db.prepare("SELECT start_ts a, end_ts b FROM work_seg WHERE kind = 'agent' ORDER BY a").all().map((x) => [x.a, x.b]);
  const want = [[spanned('r1', '09:59:52.000', '10:00:04.000')], [[ms('10:00:00.000'), 1]], [[ms('09:59:52.000'), ms('10:00:04.000')]]];
  assert.deepEqual([timesOf(r), quarters(), work()], want);
  const { id } = r.db.prepare("SELECT id FROM events WHERE dedupe = 'api:r1'").get();
  r.db.prepare("UPDATE events SET ts = ?, duration_ms = NULL WHERE dedupe = 'api:r1'").run(ms('09:59:58.000'));
  await keeper.drain();
  assert.deepEqual(quarters(), [[ms('09:45:00.000'), 1]]);
  fs.writeFileSync(path.join(home, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  r.db.exec("DELETE FROM mirror_again; UPDATE meta SET value = '14' WHERE key = 'backfill_version'");
  r.bf.run(); await keeper.drain();
  assert.deepEqual([timesOf(r), quarters(), work()], want);
  assert.equal(r.db.prepare("SELECT id FROM events WHERE dedupe = 'api:r1'").get().id, id, 'the same row');
  assert.deepEqual(queued(), ['api:r1']);
  r.db.exec('DELETE FROM mirror_again');
  r.bf.run(); r.bf.run({ full: true });
  assert.deepEqual([timesOf(r), queued(), r.errors], [want[0], [], []], 'once');
  r.close();
});

test('a call read before the 1-hour count was kept gains it on the next read, in place, and is sent again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-bf-hour-'));
  fs.mkdirSync(path.join(dir, 'projects', 'proj'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'projects', 'proj', 's1.jsonl'), JSON.stringify({ type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: 'r1', timestamp: T('2026-01-01T10:00:02Z'), message: { model: 'claude-opus-5-5', content: [],
    usage: { input_tokens: 2, output_tokens: 50, cache_read_input_tokens: 100, cache_creation_input_tokens: 900, cache_creation: { ephemeral_1h_input_tokens: 600, ephemeral_5m_input_tokens: 300 }, service_tier: 'standard', inference_geo: 'us' } } }) + '\n');
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  process.env.CLAUDE_CONFIG_DIR = dir; process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?hour=' + Date.now());
  const store = openDb(path.join(dir, 'u.db')), bf = () => makeBackfill(store.db, { home: dir, notify() {}, log() {} }).run();
  const row = () => store.db.prepare(`SELECT id, dedupe, cost_usd, json_extract(attrs_json, '$.cache_1h') h, json_extract(attrs_json, '$.inference_geo') geo, json_extract(attrs_json, '$.service_tier') tier FROM events WHERE name = 'api_request'`).all().map((r) => ({ ...r }));
  bf();
  const [first] = row();
  assert.deepEqual([first.dedupe, first.h, first.geo, first.tier], ['api:r1', 600, 'us', null]);
  assert.ok(Math.abs(first.cost_usd - (2 * 4 + 50 * 20 + 100 * 0.2 + 600 * 8 + 300 * 5) * 1.1 / 1e6) < 1e-12);
  store.db.exec(`UPDATE events SET attrs_json = json_remove(attrs_json, '$.cache_1h', '$.inference_geo'); DELETE FROM mirror_again; UPDATE meta SET value = '11' WHERE key = 'backfill_version'`);
  bf();
  assert.deepEqual(row(), [first]);
  assert.deepEqual(store.db.prepare('SELECT dedupe FROM mirror_again').all().map((r) => r.dedupe), ['api:r1']);
  store.close(); fs.rmSync(dir, { recursive: true, force: true });
});
