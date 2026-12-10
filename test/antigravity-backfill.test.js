import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAntigravityTranscript } from '../collector/antigravity-backfill.js';
import { estimateCost } from '../collector/pricing.js';

test('parseAntigravityTranscript extracts uncached tokens, full prompt length, canonical tools, and code lines', () => {
  const compact = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-02T10:00:00Z', content: 'short', truncated_fields: ['content'] }),
    JSON.stringify({
      step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-02T10:00:02Z',
      model: 'gemini-4-hydrogen-medium', input_tokens: 3620, cache_read_tokens: 10759, output_tokens: 353,
      tool_calls: [
        { name: 'run_command', args: { CommandLine: 'npm test' } },
        { name: 'edit_file', args: { Path: '/tmp/app.ts', Target: 'a\nb', Replacement: 'a\nb\nc\nd' } },
        { name: 'call_mcp_tool', args: { ServerName: 'github', ToolName: 'get_issue' } },
      ],
    }),
    JSON.stringify({ step_index: 2, type: 'USER_INPUT', created_at: '2026-12-02T10:01:00Z', content: 'ok' }),
    JSON.stringify({
      step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-02T10:01:01Z',
      model: 'gemini-4-neon-high', input_tokens: 500, cache_read_tokens: 14000, output_tokens: 120,
      tool_calls: [{ name: 'write_file', args: { Path: '/tmp/new.js', Content: 'x\ny\nz' } }],
    }),
    JSON.stringify({ step_index: 4, type: 'ERROR_MESSAGE', status: 'ERROR', created_at: '2026-12-02T10:01:02Z', error: 'disk full' }),
  ].join('\n');

  const full = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-02T10:00:00Z', content: 'this is the full untruncated prompt' }),
    '', '', '', '',
  ].join('\n');

  const res = parseAntigravityTranscript(compact, { sessionId: 'ag-test', entrypoint: 'antigravity-app', fullText: full });

  assert.equal(res.prompts.length, 2);
  assert.equal(res.prompts[0].length, 'this is the full untruncated prompt'.length);
  assert.equal(res.prompts[1].length, 2);

  assert.equal(res.reqs.length, 2);
  assert.deepEqual(
    { input: res.reqs[0].input, cached: res.reqs[0].cached, output: res.reqs[0].output, effort: res.reqs[0].effort, prompt_id: res.reqs[0].prompt_id },
    { input: 3620, cached: 10759, output: 353, effort: 'medium', prompt_id: 'ag-test:p0' },
  );
  assert.equal(res.reqs[1].effort, 'high');
  assert.equal(res.reqs[1].prompt_id, 'ag-test:p2');

  assert.deepEqual(
    res.steps.map((s) => [s.tool, s.ok, s.cmd_kind, s.ext]),
    [
      ['Bash', true, 'test', undefined],
      ['Edit', true, undefined, 'ts'],
      ['mcp__github__get_issue', true, undefined, undefined],
      ['Write', false, undefined, 'js'],
    ],
  );

  assert.deepEqual(
    res.lines.map((l) => [l.added, l.removed]),
    [[4, 2], [3, 0]],
  );
});

test('Gemini model pricing calculates expected USD cost', () => {
  const cost = estimateCost('gemini-4-hydrogen-medium', {
    input_tokens: 1_000_000,
    cache_read_input_tokens: 1_000_000,
    cache_creation_input_tokens: 0,
    output_tokens: 1_000_000,
  });
  assert.ok(Math.abs(cost - (1.5 + 0.075 + 7.5)) < 1e-9);
});

test('a subagent counts inside the conversation that started it, and a chat without a folder still counts as quick chats', async () => {
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { openDb } = await import('../collector/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sub-'));
  const home = path.join(dir, 'home'), ag = path.join(home, '.gemini', 'antigravity'), cwd = path.join(home, 'code', 'app');
  fs.mkdirSync(cwd, { recursive: true });
  fs.mkdirSync(ag, { recursive: true });
  const db = new DatabaseSync(path.join(ag, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT, workspace_uris TEXT, parent_conversation_id TEXT, nesting_depth INTEGER DEFAULT 0, agent_name TEXT)');
  const ins = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?)');
  ins.run('main', 'Fix login', JSON.stringify([`file://${cwd}`]), '', 0, '');
  ins.run('kid', '', JSON.stringify([`file://${cwd}`]), 'main', 1, 'research');
  ins.run('loose', 'Quick question', '', '', 0, '');
  db.close();
  const now = Date.now(), at = (m) => new Date(now - m * 60_000).toISOString();
  const put = (id, rows) => { const f = path.join(ag, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); };
  put('main', [{ step_index: 0, type: 'USER_INPUT', created_at: at(30), content: 'x' }, { step_index: 1, type: 'PLANNER_RESPONSE', created_at: at(29), model: 'gemini-4-hydrogen-medium', input_tokens: 10, cache_read_tokens: 0, output_tokens: 5 }]);
  put('kid', [{ step_index: 0, type: 'PLANNER_RESPONSE', created_at: at(28), model: 'gemini-4-hydrogen-medium', input_tokens: 7, cache_read_tokens: 0, output_tokens: 3 }]);
  put('loose', [{ step_index: 0, type: 'USER_INPUT', created_at: at(20), content: 'y' }, { step_index: 1, type: 'PLANNER_RESPONSE', created_at: at(19), input_tokens: 1, cache_read_tokens: 0, output_tokens: 1 }]);
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude');
  process.env.CODEX_HOME = path.join(dir, 'codex');
  process.env.ANTIGRAVITY_HOME = ag;
  const { makeBackfill } = await import('../collector/backfill.js?ag=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  makeBackfill(store.db, { home: dir, notify() {}, log() {} }).run();
  const rows = store.db.prepare(`SELECT session_id s, json_extract(attrs_json, '$."agent.id"') id, json_extract(attrs_json, '$."agent.name"') name FROM events WHERE name = 'api_request' ORDER BY ts`).all();
  assert.deepEqual(rows.map((r) => [r.s, r.id, r.name]), [['main', null, null], ['main', 'kid', 'research'], ['loose', null, null]]);
  assert.deepEqual(store.db.prepare(`SELECT prompt_id FROM events WHERE name = 'api_request' ORDER BY ts`).all().map((r) => r.prompt_id), ['main:p0', 'main:p0', 'loose:p0'], 'a subagent\'s calls belong to the prompt that started it');
  assert.deepEqual(store.db.prepare('SELECT session_id FROM sessions ORDER BY 1').all().map((r) => r.session_id), ['loose', 'main']);
  store.close();
  const { scan } = await import('../companion/scan.js');
  const r = scan({ home, env: { PATH: '' }, now: now + 60_000 });
  const mine = r.sessions.filter((s) => s.tool === 'antigravity');
  assert.deepEqual(mine.map((s) => [s.id, s.place, s.prompts]).sort(), [['loose', 'chats:antigravity', 1], ['main', `dir:${cwd}`, 1]]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a step counts as soon as Antigravity writes the next one; only the newest step waits', () => {
  const t = (s) => `2026-12-02T10:00:${String(s).padStart(2, '0')}Z`;
  const text = [
    { step_index: 0, type: 'USER_INPUT', created_at: t(0), content: 'x' },
    { step_index: 1, type: 'PLANNER_RESPONSE', created_at: t(1), input_tokens: 1, output_tokens: 1, tool_calls: [{ name: 'run_command', args: { CommandLine: 'ls' } }] },
    { step_index: 2, type: 'GENERIC', created_at: t(2) },
    { step_index: 3, type: 'PLANNER_RESPONSE', created_at: t(3), input_tokens: 1, output_tokens: 1, tool_calls: [{ name: 'write_file', args: { Path: 'a.js', Content: 'a' } }] },
    { step_index: 4, type: 'GENERIC', created_at: t(4) },
  ].map((r) => JSON.stringify(r)).join('\n');
  const r = parseAntigravityTranscript(text, { sessionId: 's' });
  assert.deepEqual(r.reqs.map((q) => q.open), [false, false]);
  assert.deepEqual(r.steps.map((q) => [q.tool, q.open]), [['Bash', false], ['Write', false]]);
  const last = (x) => parseAntigravityTranscript(text.split('\n').slice(0, 4).concat(JSON.stringify(x)).join('\n'), { sessionId: 's' });
  assert.equal(last({ step_index: 5, type: 'PLANNER_RESPONSE', status: 'RUNNING', created_at: t(5), input_tokens: 1, tool_calls: [{ name: 'run_command', args: {} }] }).reqs.at(-1).open, true, 'a step still running waits');
  assert.equal(last({ step_index: 5, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: t(5), input_tokens: 1 }).reqs.at(-1).open, false, 'a finished answer with no tools counts at once');
});

test('the first catch-up reports how far it has read, then says it is done', async () => {
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const { openDb } = await import('../collector/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prog-'));
  const ag = path.join(dir, 'ag');
  const now = Date.now();
  for (let c = 0; c < 30; c++) {
    const f = path.join(ag, 'brain', `c${c}`, '.system_generated', 'logs', 'transcript.jsonl');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Array.from({ length: 400 }, (_, i) => JSON.stringify({ step_index: i, type: i % 2 ? 'PLANNER_RESPONSE' : 'USER_INPUT', status: 'DONE', created_at: new Date(now - 3600_000 + i * 1000).toISOString(), content: 'x'.repeat(200), input_tokens: 1, output_tokens: 1 })).join('\n') + '\n');
  }
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude'); process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = ag;
  const { makeBackfill } = await import('../collector/backfill.js?prog=' + Date.now());
  const store = openDb(path.join(dir, 'u.db'));
  const seen = [];
  const b = makeBackfill(store.db, { home: dir, notify() {}, log() {}, progress: (x) => seen.push(x) });
  b.run();
  assert.equal(seen.at(-1), null, 'it ends by saying it is done');
  for (const x of seen.slice(0, -1)) assert.ok(x.total > 0 && x.done <= x.total);
  seen.length = 0;
  b.run();
  assert.deepEqual(seen, [], 'later runs read only new lines and report nothing');
  store.close(); fs.rmSync(dir, { recursive: true, force: true });
});
