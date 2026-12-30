import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { parseLogs } from '../collector/otlp.js';
import { openDb } from '../collector/db.js';
import { parseRollout } from '../collector/codex-backfill.js';
import { parseAntigravityTranscript } from '../collector/antigravity-backfill.js';
import { toOtlp } from '../companion/mirror.js';
import { sqliteSql } from '../collector/sql.js';
import { setupCards, buildCards, readCard } from '../collector/cards/index.js';
import { fillWork, fillQuarters } from '../collector/worktable.js';
import { rollupSchema } from '../collector/rollup.js';

const T = (iso) => new Date(iso).toISOString();
const SECRET = 'run the deploy script on prod';
const lines = [
  { type: 'queue-operation', operation: 'enqueue', sessionId: 's1', timestamp: T('2026-01-01T09:59:50Z'), content: SECRET },
  { type: 'user', sessionId: 's1', promptId: 'p1', uuid: 'u1', permissionMode: 'plan', origin: { kind: 'human' }, timestamp: T('2026-01-01T10:00:00Z'), entrypoint: 'cli', message: { content: SECRET } },
  { type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: 'req_1', thinkingDurationMs: 1200, attributionSkill: 'review', timestamp: T('2026-01-01T10:00:02Z'), message: { model: 'claude-opus-5-5', content: [{ type: 'thinking' }], usage: { input_tokens: 2, output_tokens: 10 } } },
  { type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: 'req_1', toolInputStreamMs: 300, timestamp: T('2026-01-01T10:00:05Z'), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_1', name: 'Bash', input: { command: 'npm test', run_in_background: true } }], usage: { input_tokens: 2, output_tokens: 50 } } },
  { type: 'user', sessionId: 's1', promptId: 'p1', sandboxed: false, timestamp: T('2026-01-01T10:00:06Z'), toolUseResult: { backgroundTaskId: 'bg1', interrupted: false }, message: { content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'started' }] } },
  { type: 'system', subtype: 'api_error', uuid: 'e1', sessionId: 's1', retryAttempt: 1, retryInMs: 2000, maxRetries: 10, error: { status: 529 }, timestamp: T('2026-01-01T10:00:07Z') },
  { type: 'user', sessionId: 's1', promptId: 'p2', uuid: 'u2', origin: { kind: 'task-notification' }, timestamp: T('2026-01-01T10:03:06Z'), message: { content: '<task-notification><task-id>bg1</task-id><status>completed</status></task-notification>' } },
  { type: 'user', sessionId: 's1', promptId: 'p2', uuid: 'u3', timestamp: T('2026-01-01T10:03:30Z'), message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } },
  { type: 'cost-state', sessionId: 's1', startTime: Date.parse('2026-01-01T09:59:00Z'), totalDuration: 300000, totalAPIDuration: 4000, totalAPIDurationWithoutRetries: 3500, totalToolDuration: 1000, totalCostUSD: 0.01 },
].map((r) => JSON.stringify(r)).join('\n');

const attrs = (row) => JSON.parse(row.attrs_json || '{}');

test('the session log gives every timing, flag and label, and keeps no text', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-sig-'));
  const projects = path.join(dir, 'projects', 'proj');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(projects, 's1.jsonl'), lines);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?sig=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  makeBackfill(store.db, { home: dir, notify() {}, log() {} }).run();
  const rows = store.db.prepare('SELECT * FROM events ORDER BY ts, name').all();
  const by = (name) => rows.filter((r) => r.name === name);

  const prompts = by('user_prompt');
  assert.equal(prompts.length, 2, 'the interrupt is not a prompt');
  const typed = attrs(prompts[0]), note = attrs(prompts[1]);
  assert.equal(typed['prompt.source'], 'typed');
  assert.equal(typed.permission_mode, 'plan');
  assert.equal(typed.queued_ms, 10000, 'sent 10 s before it reached the log');
  assert.equal(note['prompt.source'], 'notification');

  const req = by('api_request')[0];
  assert.equal(req.duration_ms, 5000, 'a request runs from the record before it to its last record');
  assert.equal(attrs(req).thinking_ms, 1200);
  assert.equal(attrs(req).stop_reason, 'tool_use');
  assert.equal(attrs(req)['skill.name'], 'review');

  const tool = attrs(by('tool_result')[0]);
  assert.equal(tool.background, true);
  assert.equal(tool.input_stream_ms, 300);
  assert.equal(tool.sandboxed, false);
  assert.equal(tool.bg_ms, 181000, 'a background command runs until its notification');

  assert.equal(by('interrupt').length, 1);
  assert.equal(attrs(by('api_retry')[0]).retry_in_ms, 2000);
  assert.equal(attrs(by('api_retry')[0]).status_code, 529);
  const totals = by('session_totals')[0];
  assert.equal(attrs(totals).api_ms, 4000);
  assert.equal(attrs(totals).tool_ms, 1000);
  assert.equal(totals.cost_usd, 0.01);

  const S = sqliteSql(store.db);
  await setupCards(S);
  await buildCards(S);
  const card = await readCard(S, 'prompts', { from: Date.parse('2026-01-01T00:00:00Z'), to: Date.parse('2026-01-02T00:00:00Z'), tz: 0, now: Date.parse('2026-01-02T00:00:00Z'), members: null, user: null });
  const tr = card.promptTraits;
  assert.deepEqual([tr.n, tr.known, tr.plan, tr.queued, tr.interrupt], [1, 1, 1, 0, 0], 'the Prompting card reads the traits the log reader wrote, for the typed prompt only; a send-to-log delay is not typed ahead');

  store.db.exec(rollupSchema('sqlite'));
  await fillWork(S); await fillQuarters(S);
  const day = { from: Date.parse('2026-01-01T00:00:00Z'), to: Date.parse('2026-01-02T00:00:00Z'), tz: 0, now: Date.parse('2026-01-02T00:00:00Z'), members: null, user: null };
  const hours = await readCard(S, 'time', day);
  const work = await readCard(S, 'work', { ...day, contexts: new Map([['s1', { repo: 'github.com/me/web', folder: 'web', title: 'Fix login' }]]) });
  const agent = hours.people.reduce((a, p) => a + p.work.agent, 0);
  assert.ok(agent > 0, 'the fixture has agent time');
  assert.deepEqual(work.projectTime.map((p) => [p.name, p.minutes]), [['github.com/me/web', Math.round(agent)]], "the app's Work adds up to the same agent time as Today");
  assert.deepEqual(work.recent.map((c) => [c.session_id, c.title, c.project]), [['s1', 'Fix login', 'github.com/me/web']]);

  const all = JSON.stringify(rows);
  assert.ok(!all.includes('deploy script') && !all.includes('npm test') && !all.includes('task-notification>'), 'no text from the log is kept');
  const sent = JSON.stringify(toOtlp(rows));
  for (const k of ['prompt.source', 'queued_ms', 'thinking_ms', 'bg_ms', 'background', 'retry_in_ms', 'api_ms']) assert.ok(sent.includes(`"${k}"`), `${k} is sent`);
});

test('fields added after telemetry delivered a row are merged into it and marked to send again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-sig2-'));
  const projects = path.join(dir, 'projects', 'proj');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(projects, 's1.jsonl'), lines);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?sig2=' + Date.now());
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  const store = openDb(path.join(dir, 'u.db'));
  const s = (key, v) => ({ key, value: { stringValue: String(v) } });
  store.insertEvents(parseLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ timeUnixNano: String(Date.parse('2026-01-01T10:00:00Z') * 1e6), attributes: [
    s('event.name', 'user_prompt'), s('session.id', 's1'), s('prompt.id', 'p1'), s('prompt_length', SECRET.length), s('user.account_uuid', 'acc')] }] }] }] }));
  makeBackfill(store.db, { home: dir, notify() {}, log() {} }).run();
  const row = store.db.prepare(`SELECT source, attrs_json FROM events WHERE dedupe = 'up:p1'`).get();
  assert.equal(row.source, 'otel');
  assert.equal(attrs(row)['prompt.source'], 'typed');
  assert.equal(store.db.prepare(`SELECT COUNT(*) n FROM mirror_again WHERE dedupe = 'up:p1'`).get().n, 1);
});

test('Codex turns, interrupts and thread kind; Antigravity step durations', () => {
  const x = parseRollout([
    { type: 'session_meta', timestamp: T('2026-01-01T10:00:00Z'), payload: { id: 'c1', originator: 'codex_cli_rs', source: 'cli', thread_source: 'user' } },
    { type: 'event_msg', timestamp: T('2026-01-01T10:00:01Z'), payload: { type: 'task_started', collaboration_mode_kind: 'default' } },
    { type: 'event_msg', timestamp: T('2026-01-01T10:00:21Z'), payload: { type: 'task_complete', duration_ms: 19683, time_to_first_token_ms: 5191 } },
    { type: 'event_msg', timestamp: T('2026-01-01T10:01:00Z'), payload: { type: 'turn_aborted', reason: 'interrupted' } },
  ].map((r) => JSON.stringify(r)).join('\n'));
  assert.deepEqual(x.turns.map((t) => [t.ms, t.ttft, t.mode]), [[19683, 5191, 'default']]);
  assert.deepEqual(x.aborts.map((a) => a.reason), ['interrupted']);
  assert.equal(x.session.thread_source, 'user');

  const g = parseAntigravityTranscript([
    { type: 'USER_INPUT', source: 'USER_EXPLICIT', status: 'DONE', step_index: 0, created_at: T('2026-01-01T10:00:00Z'), content: 'hi' },
    { type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', step_index: 1, created_at: T('2026-01-01T10:00:04Z'), input_tokens: 5, output_tokens: 5, tool_calls: [{ name: 'run_command', args: {} }] },
    { type: 'GENERIC', source: 'MODEL', status: 'DONE', step_index: 2, created_at: T('2026-01-01T10:00:10Z') },
    { type: 'ERROR_MESSAGE', source: 'SYSTEM', status: 'DONE', step_index: 3, created_at: T('2026-01-01T10:00:11Z') },
  ].map((r) => JSON.stringify(r)).join('\n'), { sessionId: 'g1' });
  assert.equal(g.prompts[0].source, 'typed');
  assert.equal(g.reqs[0].ms, 6000);
  assert.equal(g.steps[0].ms, 1000);
  assert.equal(g.errors.length, 1);
});

test('a row from the log that changes after it was stored is marked to send again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-sig3-'));
  const projects = path.join(dir, 'projects', 'proj');
  fs.mkdirSync(projects, { recursive: true });
  const all = lines.split('\n');
  fs.writeFileSync(path.join(projects, 's1.jsonl'), all.slice(0, 3).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?sig3=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  const bf = makeBackfill(store.db, { home: dir, notify() {}, log() {} });
  bf.run();
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: store.db.prepare('SELECT MAX(id) m FROM events').get().m, redo: 0 }));
  const marked = () => store.db.prepare(`SELECT dedupe FROM mirror_again`).all().map((r) => r.dedupe);
  assert.deepEqual(marked(), [], 'new rows go with the normal upload');
  assert.equal(store.db.prepare(`SELECT duration_ms d FROM events WHERE dedupe = 'api:req_1'`).get().d, 2000);
  fs.appendFileSync(path.join(projects, 's1.jsonl'), all.slice(3).join('\n') + '\n');
  bf.run();
  assert.equal(store.db.prepare(`SELECT duration_ms d FROM events WHERE dedupe = 'api:req_1'`).get().d, 5000);
  assert.ok(marked().includes('api:req_1'), 'the longer request goes again');
});

test('a message typed while the agent works and a slash command are each marked; a prompt that only passed the queue is not', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-sig4-'));
  const projects = path.join(dir, 'projects', 'proj');
  fs.mkdirSync(projects, { recursive: true });
  const AHEAD = 'also rename the helper while you are there', PEER = 'note from another session';
  fs.writeFileSync(path.join(projects, 's4.jsonl'), [
    { type: 'queue-operation', operation: 'enqueue', sessionId: 's4', timestamp: T('2026-01-01T09:59:59.800Z'), content: SECRET },
    { type: 'user', sessionId: 's4', promptId: 'q1', uuid: 'a1', permissionMode: 'default', origin: { kind: 'human' }, timestamp: T('2026-01-01T10:00:00Z'), entrypoint: 'cli', message: { content: SECRET } },
    { type: 'assistant', sessionId: 's4', promptId: 'q1', requestId: 'req_4', timestamp: T('2026-01-01T10:00:05Z'), message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 2, output_tokens: 10 } } },
    { type: 'attachment', sessionId: 's4', uuid: 'a2', isSidechain: false, timestamp: T('2026-01-01T10:00:20Z'), attachment: { type: 'queued_command', commandMode: 'prompt', humanTurn: true, origin: { kind: 'human' }, prompt: AHEAD, timestamp: T('2026-01-01T10:00:08Z'), source_uuid: 'x1', delivery_id: 'd1' } },
    { type: 'attachment', sessionId: 's4', uuid: 'a3', isSidechain: false, timestamp: T('2026-01-01T10:00:21Z'), attachment: { type: 'queued_command', commandMode: 'prompt', isMeta: true, origin: { kind: 'peer' }, prompt: PEER, timestamp: T('2026-01-01T10:00:09Z'), source_uuid: 'x2', delivery_id: 'd2' } },
    { type: 'attachment', sessionId: 's4', uuid: 'a4', isSidechain: false, timestamp: T('2026-01-01T10:00:22Z'), attachment: { type: 'queued_command', commandMode: 'task-notification', origin: { kind: 'task-notification' }, prompt: '<task-notification></task-notification>', timestamp: T('2026-01-01T10:00:10Z'), source_uuid: 'x3', delivery_id: 'd3' } },
    { type: 'user', sessionId: 's4', promptId: 'q2', uuid: 'a5', isMeta: true, timestamp: T('2026-01-01T10:05:00Z'), message: { content: '<local-command-caveat>caveat</local-command-caveat>' } },
    { type: 'user', sessionId: 's4', promptId: 'q2', uuid: 'a6', timestamp: T('2026-01-01T10:05:00Z'), message: { content: '<command-name>/review</command-name>\n<command-message>review</command-message>\n<command-args>the login change</command-args>' } },
    { type: 'user', sessionId: 's4', promptId: 'q2', uuid: 'a7', timestamp: T('2026-01-01T10:05:01Z'), message: { content: '<local-command-stdout>done</local-command-stdout>' } },
    { type: 'user', sessionId: 's4', promptId: 'q3', uuid: 'a8', origin: { kind: 'human' }, timestamp: T('2026-01-01T10:06:00Z'), message: { content: '<command-message>deploy is running…</command-message>\n<command-name>/deploy</command-name>' } },
  ].map((r) => JSON.stringify(r)).join('\n'));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?sig4=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  makeBackfill(store.db, { home: dir, notify() {}, log() {} }).run();
  const rows = store.db.prepare("SELECT * FROM events WHERE name = 'user_prompt' ORDER BY ts").all();
  assert.equal(rows.length, 4, 'the typed prompt, the message typed ahead and two slash commands; not the peer note, the notification or the command output');
  const [typed, ahead, review, deploy] = rows.map(attrs);
  assert.deepEqual([typed['prompt.queued'], typed['prompt.command']], [undefined, undefined], 'passing the queue in 200 ms is not typed ahead');
  assert.deepEqual([ahead['prompt.queued'], ahead['prompt.source'], ahead.queued_ms, rows[1].prompt_length], [1, 'typed', 12000, AHEAD.length]);
  assert.equal(rows[1].session_id, 's4');
  assert.deepEqual([review['prompt.command'], deploy['prompt.command'], review['prompt.queued']], [1, 1, undefined]);

  const S = sqliteSql(store.db);
  await setupCards(S);
  await buildCards(S);
  const day = { from: Date.parse('2026-01-01T00:00:00Z'), to: Date.parse('2026-01-02T00:00:00Z'), tz: 0, now: Date.parse('2026-01-02T00:00:00Z'), members: null, user: null };
  const tr = (await readCard(S, 'prompts', day)).promptTraits;
  assert.deepEqual([tr.n, tr.known, tr.queued, tr.command, tr.sent], [3, 3, 1, 2, 4], 'the Prompting card counts the two typed messages and the command sent as a prompt; the local command only as a command');

  const all = JSON.stringify(store.db.prepare('SELECT * FROM events').all());
  assert.ok(!all.includes('rename the helper') && !all.includes('/review') && !all.includes('login change') && !all.includes('another session') && !all.includes('deploy'), 'no text or command name from the log is kept');
  const sent = JSON.stringify(toOtlp(store.db.prepare('SELECT * FROM events').all()));
  for (const k of ['prompt.queued', 'prompt.command']) assert.ok(sent.includes(`"${k}"`), `${k} is sent`);
});

test('requests stored before thinking tokens were sent are marked to send again, once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-sig5-'));
  fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
  process.env.CLAUDE_CONFIG_DIR = dir;
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?sig5=' + Date.now());
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  const store = openDb(path.join(dir, 'u.db'));
  const ins = store.db.prepare("INSERT INTO events (dedupe, ts, name, user_key, session_id, source, agent, attrs_json) VALUES (?, ?, 'api_request', 'u', 's', 'transcript', ?, ?)");
  ins.run('api:think', 1, 'claude-code', JSON.stringify({ thinking_tokens: 40 }));
  ins.run('api:reason', 2, 'codex', JSON.stringify({ reasoning_tokens: 7 }));
  ins.run('api:plain', 3, 'claude-code', JSON.stringify({ thinking_tokens: 0 }));
  ins.run('api:none', 4, 'claude-code', '{}');
  const marked = () => store.db.prepare('SELECT dedupe FROM mirror_again ORDER BY dedupe').all().map((r) => r.dedupe);
  makeBackfill(store.db, { home: dir, notify() {}, log() {} });
  assert.deepEqual(marked(), ['api:reason', 'api:think']);
  makeBackfill(store.db, { home: dir, notify() {}, log() {} });
  assert.deepEqual(marked(), ['api:reason', 'api:think'], 'a second start marks nothing more');
  store.close(); fs.rmSync(dir, { recursive: true, force: true });
});
