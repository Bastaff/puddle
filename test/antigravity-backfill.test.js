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
    JSON.stringify({ step_index: 2, type: 'GENERIC', status: 'DONE', created_at: '2026-12-02T10:00:05Z' }),
    JSON.stringify({ step_index: 3, type: 'GENERIC', status: 'DONE', created_at: '2026-12-02T10:00:06Z' }),
    JSON.stringify({ step_index: 4, type: 'GENERIC', status: 'DONE', created_at: '2026-12-02T10:00:07Z' }),
    JSON.stringify({ step_index: 5, type: 'USER_INPUT', created_at: '2026-12-02T10:01:00Z', content: 'ok' }),
    JSON.stringify({
      step_index: 6, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-02T10:01:01Z',
      model: 'gemini-4-neon-high', input_tokens: 500, cache_read_tokens: 14000, output_tokens: 120,
      tool_calls: [{ name: 'write_file', args: { Path: '/tmp/new.js', Content: 'x\ny\nz' } }],
    }),
    JSON.stringify({ step_index: 7, type: 'ERROR_MESSAGE', status: 'DONE', created_at: '2026-12-02T10:01:02Z', error: 'x' }),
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
  assert.equal(res.reqs[1].prompt_id, 'ag-test:p5');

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
    [[2, 0]],
    'only the lines an edit changed, and none from a write that never came back',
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
  assert.deepEqual(mine.map((s) => [s.id, s.place]).sort(), [['loose', 'chats:antigravity'], ['main', `dir:${cwd}`]]);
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

const int = (n) => { const o = []; do { o.push((n % 128) + (n >= 128 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; };
const num = (f, n) => [...int(f * 8), ...int(n)];
const sub = (f, b) => [...int(f * 8 + 2), ...int(b.length), ...b];
const time = (f, ms) => sub(f, [...num(1, Math.floor(ms / 1000)), ...num(2, (ms % 1000) * 1e6)]);
const AT = Date.parse('2026-12-02T10:00:00Z');
const stamp = (ms) => new Date(Math.floor((AT + ms) / 1000) * 1000).toISOString();
const LOG = [
  { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: stamp(100), content: 'x' },
  { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: stamp(900), input_tokens: 10, cache_read_tokens: 20, output_tokens: 30, tool_calls: [{ name: 'write_file', args: { Path: '"/tmp/a.js"', Content: '"a\\nb\\n"' } }, { name: 'edit_file', args: { Path: '"/tmp/a.js"', Edits: '[{"Target":"a\\nb","Replacement":"a\\nc\\nd"},{"Target":"q","Replacement":"q"}]' } }] },
  { step_index: 2, type: 'GENERIC', status: 'DONE', created_at: stamp(3200) },
  { step_index: 3, type: 'GENERIC', status: 'ERROR', error: 'x', created_at: stamp(3300) },
  { step_index: 4, type: 'ERROR_MESSAGE', status: 'DONE', error: 'x', created_at: stamp(9000) },
  { step_index: 5, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: stamp(9100), input_tokens: 5, cache_read_tokens: 6, output_tokens: 7 },
];
const usage = (i, o, c, t) => sub(9, [...num(2, i), ...num(3, o), ...num(5, c), ...num(9, t), ...num(10, o - t)]);
async function details(file, output = 30) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB); CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
  const step = db.prepare('INSERT INTO steps VALUES (?, ?)'), gen = db.prepare('INSERT INTO gen_metadata VALUES (?, ?)');
  step.run(1, Uint8Array.from([...time(1, AT + 900), ...time(8, AT + 4150), ...usage(10, output, 20, 12)]));
  step.run(2, Uint8Array.from([...time(1, AT + 3200), ...time(32, AT + 4200), ...time(8, AT + 6700)]));
  step.run(3, Uint8Array.from([...time(1, AT + 3300), ...time(32, AT + 6700), ...time(8, AT + 6900)]));
  step.run(5, Uint8Array.from([...time(1, AT + 9100), ...time(8, AT + 9800), ...usage(5, 7, 6, 1)]));
  step.run(6, Uint8Array.from([255, 255]));
  const name = [...Buffer.from('Gemini 3.8 Flash (High)')];
  gen.run(0, Uint8Array.from([...sub(1, sub(21, name)), ...sub(2, [1, 2, 3])]));
  gen.run(1, Uint8Array.from([...sub(1, sub(21, name)), ...sub(2, [5])]));
  db.close();
}

test("Antigravity's own database gives the model, thinking and exact times; without a match only those are missing", async () => {
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const { antigravitySteps } = await import('../collector/antigravity-backfill.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-own-')), text = LOG.map((r) => JSON.stringify(r)).join('\n');
  const read = (d) => parseAntigravityTranscript(text, { sessionId: 's', details: d });
  try {
    await details(path.join(dir, 'a.db'));
    const files = fs.readdirSync(dir), x = read(antigravitySteps(path.join(dir, 'a.db')));
    assert.deepEqual(fs.readdirSync(dir), files, 'reading leaves no file behind');
    assert.deepEqual(x.reqs.map((q) => [q.model, q.effort, q.thinking, q.ts - AT, q.ms]), [['gemini-3.8-flash-high', 'high', 12, 4150, 3250], ['gemini-3.8-flash-high', 'high', 1, 9800, 700]]);
    assert.deepEqual(x.steps.map((q) => [q.tool, q.ext, q.ok, q.ts - AT, q.ms]), [['Write', 'js', true, 6700, 2500], ['Edit', 'js', false, 6900, 200]], 'only the call that failed is failed');
    assert.deepEqual(x.lines.map((l) => [l.added, l.removed]), [[2, 0]], 'a failed edit changed no lines');
    assert.deepEqual(x.gone, ['ag:s:cl:1:1']);
    const bare = read(antigravitySteps(path.join(dir, 'none.db')));
    assert.deepEqual(bare.reqs.map((q) => [q.model, q.thinking, q.input, q.cached, q.output, q.ts - AT, q.ms]), [[null, null, 10, 20, 30, 3000, 3000], [null, null, 5, 6, 7, 9000, null]], 'the request ends when its last call is written; an answer without calls has no known end');
    assert.deepEqual(bare.steps.map((q) => [q.ts - AT, q.ms]), [[3000, null], [9000, null]]);
    await details(path.join(dir, 'b.db'), 31);
    const other = read(antigravitySteps(path.join(dir, 'b.db'))).reqs[0];
    assert.deepEqual([other.model, other.thinking, other.output, other.ms], [null, null, 30, 3000], 'a record that disagrees on the tokens is not used');
    fs.writeFileSync(path.join(dir, 'c.db'), 'not a database');
    const { state, steps } = antigravitySteps(path.join(dir, 'c.db'));
    assert.deepEqual([state, steps.size], ['busy', 0]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Antigravity rows heal in place on a re-read; a locked database loses only the extras, a deleted log loses nothing', async () => {
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { openDb } = await import('../collector/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-heal-')), ag = path.join(dir, 'ag'), logs = path.join(ag, 'brain', 's', '.system_generated', 'logs');
  fs.mkdirSync(logs, { recursive: true }); fs.mkdirSync(path.join(ag, 'conversations'));
  fs.writeFileSync(path.join(logs, 'transcript.jsonl'), LOG.map((r) => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ since: '2026-01-01T00:00:00Z' }));
  fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 0 }));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude'); process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = ag;
  const { makeBackfill } = await import('../collector/backfill.js?heal=' + Date.now());
  const store = openDb(path.join(dir, 'u.db')), db = store.db, bf = makeBackfill(db, { home: dir, notify() {}, log() {} });
  const reqs = () => db.prepare("SELECT dedupe, model, output_tokens o, duration_ms ms, cost_usd c, json_extract(attrs_json, '$.thinking_tokens') k FROM events WHERE name = 'api_request' ORDER BY ts").all().map((r) => [r.dedupe, r.model, r.o, r.ms, r.c > 0, r.k]);
  const file = path.join(ag, 'conversations', 's.db');
  try {
    await details(file);
    const lock = new DatabaseSync(file);
    lock.exec('PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE; INSERT INTO steps VALUES (99, NULL)');
    fs.writeFileSync(`${file}-wal`, 'x');
    bf.run();
    assert.deepEqual(reqs(), [['ag:s:api:1', null, 30, 3000, false, null], ['ag:s:api:5', null, 7, null, false, null]], 'locked: both requests, without the extras');
    lock.exec('ROLLBACK'); lock.close(); fs.rmSync(`${file}-wal`, { force: true });
    db.exec("INSERT INTO events (dedupe, ts, name, user_key, session_id, source, agent, attrs_json) VALUES ('ag:s:cl:1:1', 1, 'code_lines', 'u', 's', 'transcript', 'antigravity', '{\"added\":9}'); DELETE FROM mirror_again");
    bf.run({ full: true });
    const healed = [['ag:s:api:1', 'gemini-3.8-flash-high', 30, 3250, true, 12], ['ag:s:api:5', 'gemini-3.8-flash-high', 7, 700, true, 1]];
    assert.deepEqual(reqs(), healed, 'same keys, now complete');
    assert.ok(['ag:s:api:1', 'ag:s:api:5'].every((k) => db.prepare('SELECT 1 FROM mirror_again WHERE dedupe = ?').get(k)), 'sent again');
    assert.deepEqual(db.prepare('SELECT dedupe FROM mirror_gone').all().map((r) => r.dedupe), ['ag:s:cl:1:1'], 'lines of the failed edit are gone, on the website too');
    const all = () => JSON.stringify(db.prepare('SELECT * FROM events ORDER BY id').all()), before = all();
    fs.writeFileSync(file, 'not a database');
    bf.run({ full: true });
    assert.equal(all(), before, 'an unreadable database takes nothing away');
    fs.rmSync(file);
    bf.run(); bf.run({ full: true });
    assert.equal(all(), before, 'nor does one that is gone while its transcript remains');
    fs.rmSync(ag, { recursive: true });
    bf.run({ full: true });
    assert.equal(all(), before, 'no log, no change');
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Antigravity's folder is never written to, also while it has its databases open and is writing; its newest rows are read", async () => {
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const { spawn } = await import('node:child_process');
  const { readOtherDb } = await import('../collector/other-db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-look-')), file = path.join(dir, 'a b.db');
  const folder = () => fs.readdirSync(dir).map((n) => { const s = fs.statSync(path.join(dir, n), { bigint: true }); return `${n} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`; });
  const look = () => { const was = folder(), r = readOtherDb(file, (db) => db.prepare('SELECT COUNT(*) n FROM t').get().n); assert.deepEqual(folder(), was); return [r.state, r.value]; };
  const code = `const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1]); db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS t (a); INSERT INTO t VALUES (1)'); process.stdout.write('.');
    process.stdin.on('data', (b) => { const s = String(b); if (s === 'close') { db.close(); process.exit(); } db.exec(s); process.stdout.write('.'); });`;
  const app = spawn(process.execPath, ['-e', code, file], { stdio: ['pipe', 'pipe', 'ignore'] });
  const answer = () => new Promise((r) => app.stdout.once('data', r)), tell = (s) => { const a = answer(); app.stdin.write(s); return a; };
  try {
    assert.deepEqual(look(), ['none', undefined]);
    await answer();
    assert.ok(fs.statSync(`${file}-wal`).size > 0);
    assert.deepEqual(look(), ['read', 1], 'a row only in the log is read');
    await tell('BEGIN IMMEDIATE; INSERT INTO t VALUES (2)');
    assert.deepEqual(look(), ['read', 1], 'half a transaction is not');
    await tell('COMMIT');
    assert.deepEqual(look(), ['read', 2]);
    await tell('PRAGMA wal_checkpoint(TRUNCATE)');
    assert.deepEqual(look(), ['read', 2]);
    await tell('INSERT INTO t VALUES (3)');
    assert.deepEqual(look(), ['read', 3]);
    fs.renameSync(`${file}-shm`, path.join(dir, 'aside'));
    assert.deepEqual(look(), ['busy', undefined], 'without its index the log is left alone');
    fs.renameSync(path.join(dir, 'aside'), `${file}-shm`);
    const closed = new Promise((r) => app.once('exit', r)); app.stdin.write('close'); await closed;
    assert.deepEqual([look(), fs.readdirSync(dir)], [['read', 3], ['a b.db']]);
    let n = 0;
    const { DatabaseSync } = await import('node:sqlite');
    const r = readOtherDb(file, (db) => { const v = db.prepare('SELECT COUNT(*) n FROM t').get().n; if (!n++) { const w = new DatabaseSync(file); w.exec('INSERT INTO t VALUES (4)'); w.close(); } return v; });
    assert.deepEqual([r.value, n], [4, 2], 'a file that changed during the read is read again');
  } finally { app.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a fresh Antigravity request waits for its own record; a change in the database alone is read; cut arguments replace nothing', async () => {
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { openDb } = await import('../collector/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wait-')), ag = path.join(dir, 'ag'), logs = path.join(ag, 'brain', 's', '.system_generated', 'logs');
  fs.mkdirSync(logs, { recursive: true }); fs.mkdirSync(path.join(ag, 'conversations'));
  const now = Math.floor(Date.now() / 1000) * 1000 - 20_000, at = (ms) => new Date(now + ms).toISOString().replace(/\.\d+Z/, 'Z'), long = (n) => 'x\n'.repeat(n);
  const rows = (n, cut) => [{ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: at(-200_000), content: long(n), ...cut && { truncated_fields: ['content'] } },
    { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: at(-190_000), input_tokens: 1, cache_read_tokens: 0, output_tokens: 1, tool_calls: [{ name: 'write_file', args: { Path: 'a.js', Content: long(n) } }], ...cut && { truncated_fields: ['tool_calls'] } },
    { step_index: 2, type: 'GENERIC', status: 'DONE', created_at: at(-180_000) }, { step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: at(0), input_tokens: 10, cache_read_tokens: 20, output_tokens: 30 }];
  const put = (name, r) => fs.writeFileSync(path.join(logs, name), r.map((x) => JSON.stringify(x)).join('\n') + '\n');
  put('transcript.jsonl', rows(2, true)); put('transcript_full.jsonl', rows(5));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ since: '2026-01-01T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude'); process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = ag;
  const { makeBackfill } = await import('../collector/backfill.js?wait=' + Date.now());
  const store = openDb(path.join(dir, 'u.db')), db = store.db, reader = () => makeBackfill(db, { home: dir, notify() {}, log() {} });
  const last = () => db.prepare("SELECT ts, duration_ms ms, json_extract(attrs_json, '$.thinking_tokens') k FROM events WHERE dedupe = 'ag:s:api:3'").get();
  const sizes = () => [db.prepare("SELECT prompt_length n FROM events WHERE name = 'user_prompt'").get().n, db.prepare("SELECT json_extract(attrs_json, '$.added') n FROM events WHERE name = 'code_lines'").get().n];
  const file = path.join(ag, 'conversations', 's.db');
  try {
    const own = new DatabaseSync(file);
    own.exec('CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB); CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
    own.prepare('INSERT INTO steps VALUES (3, ?)').run(Uint8Array.from([...time(1, now), ...usage(10, 30, 20, 12)]));
    own.prepare('INSERT INTO steps VALUES (2, ?)').run(Uint8Array.from([...time(1, now - 180_000), ...time(32, now - 179_000), ...time(8, now - 178_000)]));
    assert.ok(reader().run().settlesAt > Date.now(), 'comes back for it');
    assert.equal(last(), undefined, 'no end yet: not stored');
    assert.deepEqual(sizes(), [10, 5]);
    own.prepare('UPDATE steps SET metadata = ? WHERE idx = 3').run(Uint8Array.from([...time(1, now), ...time(8, now + 900), ...usage(10, 30, 20, 12)]));
    own.close();
    const r = reader(); r.run();
    assert.deepEqual({ ...last() }, { ts: now + 900, ms: 900, k: 12 });
    const again = new DatabaseSync(file);
    again.prepare('UPDATE steps SET metadata = ? WHERE idx = 3').run(Uint8Array.from([...time(1, now), ...time(8, now + 950), ...usage(10, 30, 20, 12)]));
    again.close();
    reader().run();
    assert.equal(last().ms, 950, 'the transcript did not change, the database did');
    fs.rmSync(path.join(logs, 'transcript_full.jsonl'));
    r.run({ full: true });
    assert.deepEqual(sizes(), [10, 5], 'the cut copy does not shrink what the whole one gave');
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
