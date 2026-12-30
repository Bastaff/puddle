import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openDb } from '../collector/db.js';
import { estimateCost, costOfRow } from '../collector/pricing.js';
import { toOtlp } from '../companion/mirror.js';
import { sqliteSql } from '../collector/sql.js';
import { rollupColumns } from '../collector/rollup.js';
import totalsCard from '../collector/cards/totals.js';
import modelsCard from '../collector/cards/models.js';
import { parseLogs } from '../collector/otlp.js';
import { sessionSegments, toWorkEvent, workEventCols } from '../collector/worktime.js';

const T0 = Date.parse('2026-01-01T10:00:00Z'), at = (s) => new Date(T0 + s * 1000).toISOString(), ms = (s) => T0 + s * 1000;
const OPUS = 'claude-opus-5-5', HAIKU = 'claude-haiku-5-5';
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why || ''} ${a} is not ${b}`);
const answer = (id, s, usage, extra = {}) => ({ type: 'assistant', sessionId: 's1', requestId: id, timestamp: at(s), message: { id: `m_${id}`, model: OPUS, stop_reason: 'end_turn', content: [{ type: 'text', text: 'x' }], usage }, ...extra });
const human = (id, s, content, extra = {}) => ({ type: 'user', sessionId: 's1', promptId: id, uuid: `u_${id}`, origin: { kind: 'human' }, timestamp: at(s), message: { content }, ...extra });
const use = (id, name, input, s) => ({ type: 'assistant', sessionId: 's1', isSidechain: true, agentId: 'a1', requestId: `rq_${id}`, timestamp: at(s), message: { model: OPUS, content: [{ type: 'tool_use', id, name, input }], usage: { input_tokens: 1, output_tokens: 1 } } });
const res = (id, s, content, extra = {}) => ({ type: 'user', sessionId: 's1', isSidechain: true, agentId: 'a1', timestamp: at(s), message: { content: [{ type: 'tool_result', tool_use_id: id, content }] }, ...extra });
const spent = (input, output, cost) => ({ inputTokens: input, outputTokens: output, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: cost });
const totals = (modelUsage, extra = {}) => ({ type: 'cost-state', sessionId: 's1', startTime: T0, totalCostUSD: Object.values(modelUsage).reduce((n, u) => n + u.costUSD, 0), totalDuration: 9000, totalAPIDuration: 4000, totalToolDuration: 1000, totalLinesAdded: 7, totalLinesRemoved: 2, modelUsage, ...extra });
const price = (model, input, output) => estimateCost(model, { input_tokens: input, output_tokens: output }, T0);

async function mac(files, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-totals-')), proj = path.join(dir, 'projects', 'proj');
  const write = (name, rows) => { const f = path.join(proj, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, jsonl(rows)); };
  for (const [name, rows] of Object.entries(files)) write(name, rows);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ on: true, since: '2025-12-31T00:00:00Z' }));
  process.env.CLAUDE_CONFIG_DIR = dir; process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?totals=' + Math.random());
  const store = openDb(path.join(dir, 'u.db')), db = store.db, errors = [];
  const open = () => makeBackfill(db, { home: dir, notify() {}, log: (m) => { if (/error/.test(m)) errors.push(m); }, ...opts });
  const all = (sql) => db.prepare(sql).all().map((r) => ({ ...r, a: JSON.parse(r.attrs_json || '{}') }));
  return { dir, proj, db, write, open, bf: open(), errors, add: (name, rows) => fs.appendFileSync(path.join(proj, name), jsonl(rows)), named: (n) => all(`SELECT * FROM events WHERE name = '${n}' ORDER BY ts, dedupe`),
    side: () => all("SELECT * FROM events WHERE dedupe LIKE 'sr:%' ORDER BY dedupe"), all: () => all('SELECT * FROM events ORDER BY dedupe').map(({ id, ...r }) => r),
    close() { assert.deepEqual(errors, []); store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('a slow Mac still gets through its logs: every slice reads something new, even when listing them takes longer than the slice', async () => {
  const n = 30, m = await mac(Object.fromEntries(Array.from({ length: n }, (_, i) => [`l${i}.jsonl`, [answer(`r${i}`, i, { input_tokens: 1, output_tokens: 1 })]])));
  const real = Date.now, list = fs.readdirSync; let now = real();
  Date.now = () => (now += 1);
  fs.readdirSync = (...a) => { now += 4000; return list(...a); };
  try {
    for (const full of [false, true]) {
      let slices = 0, st;
      do {
        m.add('l0.jsonl', [answer(`live${full}${slices}`, 100 + slices, { input_tokens: 1, output_tokens: 1 })]);
        st = m.bf.run({ full: full && !slices, budgetMs: 3000 }); slices++;
        assert.ok(st.bytesRead > 0 || !st.more, `slice ${slices} read nothing`);
      } while (st.more && slices < 200);
      assert.ok(!st.more && slices <= n + 5, `${slices} slices for ${n} logs`);
    }
    assert.equal(m.named('api_request').filter((r) => /^api:r\d/.test(r.dedupe)).length, n);
  } finally { Date.now = real; fs.readdirSync = list; }
  m.close();
});

test('a prompt counts with text or pictures, and its length leaves reminders out', async () => {
  const image = { type: 'image', source: { type: 'base64', data: 'AAAA' } }, text = (t) => ({ type: 'text', text: t });
  const queued = (uuid, s, prompt) => ({ type: 'attachment', sessionId: 's1', uuid, timestamp: at(s), attachment: { type: 'queued_command', prompt, humanTurn: true, origin: { kind: 'human' }, commandMode: 'prompt' } });
  const m = await mac({ 's1.jsonl': [
    human('p1', 0, 'hello'), human('p2', 1, [image, image]), human('p3', 2, [image, text('look')]),
    queued('q1', 3, [text('and this'), image]), queued('q2', 4, [text('<system-reminder>long reminder</system-reminder>'), text('short')]),
    human('p4', 5, [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }]),
  ] });
  m.bf.run();
  assert.deepEqual(m.named('user_prompt').map((r) => [r.dedupe, r.prompt_length, r.a.images ?? null]), [['up:p1', 5, null], ['up:p2', 0, 2], ['up:p3', 4, 1], ['up:q1', 8, 1], ['up:q2', 5, null]]);
  m.close();
});

test('every prompt row names its source; an older row without one gains it on a re-read and is sent again; only typed ones are compared', async () => {
  const bare = (id, s, content) => { const { origin, ...r } = human(id, s, content); return r; };
  const m = await mac({ 's1.jsonl': [bare('c1', 0, '<command-name>/x</command-name>'), bare('c2', 1, '<local-command-stdout>ok</local-command-stdout>'), bare('c4', 3, 'plain'),
    human('p1', 4, [{ type: 'image' }]), bare('c5', 5, '<command-name>/y</command-name>'), { ...human('c5', 6, 'typed after it'), uuid: 'u6' }] });
  m.bf.run();
  const said = () => Object.fromEntries(m.named('user_prompt').map((r) => [r.dedupe.slice(3), r.a['prompt.source']]));
  const want = { c1: 'command', c2: 'output', c4: 'other', c5: 'typed', p1: 'typed' };
  assert.deepEqual(said(), want);
  const before = m.all();
  fs.writeFileSync(path.join(m.dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 1 }));
  m.db.exec(`UPDATE events SET attrs_json = json_remove(attrs_json, '$."prompt.source"') WHERE dedupe IN ('up:c1', 'up:c2')`);
  m.db.exec('DELETE FROM mirror_again');
  m.open().run({ full: true });
  assert.deepEqual(m.all(), before);
  assert.deepEqual(m.db.prepare('SELECT dedupe FROM mirror_again ORDER BY dedupe').all().map((r) => r.dedupe), ['up:c1', 'up:c2']);
  m.db.exec("UPDATE events SET source = 'otel' WHERE name = 'user_prompt'");
  assert.equal(m.open().run({ full: true }).check.prompts, 2);
  m.close();
});

test('a subagent that writes over a file it saw is counted against what was there; one it never saw is marked', async () => {
  const file = '/tmp/a.js', SECRET = 'secret line';
  const m = await mac({ 's1.jsonl': [human('p1', 0, 'go')], 's1/subagents/agent-a1.jsonl': [
    use('c1', 'Write', { file_path: file, content: `one\n${SECRET}\nthree\n` }, 1), res('c1', 2, 'File created successfully at: x'),
    use('e1', 'Edit', { file_path: file, old_string: 'three', new_string: 'three\nfour' }, 3), res('e1', 4, 'The file x has been updated.'),
    use('w1', 'Write', { file_path: file, content: `one\n${SECRET}\nfour\nfive\n` }, 5), res('w1', 6, 'The file x has been updated successfully.'),
    use('r2', 'Read', { file_path: '/tmp/b.js' }, 7), res('r2', 8, '     1→a\n     2→b\n'),
    use('w2', 'Write', { file_path: '/tmp/b.js', content: 'a\nc\n' }, 9), res('w2', 10, 'The file x has been updated successfully.'),
    use('w3', 'Write', { file_path: '/tmp/never.js', content: 'a\nb\n' }, 11), res('w3', 12, 'The file x has been updated successfully.'),
  ] });
  m.bf.run();
  assert.deepEqual(m.named('code_lines').map((r) => [r.dedupe, r.a.added, r.a.removed ?? null, r.a.rebuilt ?? null, r.a.removed_unknown ?? null]),
    [['cl:c1', 3, 0, null, null], ['cl:e1', 1, 0, null, null], ['cl:w1', 1, 1, 1, null], ['cl:w2', 1, 1, 1, null], ['cl:w3', 2, null, null, 1]]);
  assert.ok(!JSON.stringify(m.all()).includes(SECRET));
  const before = m.all(); m.open().run({ full: true });
  assert.deepEqual(m.all(), before, 'a full re-read gives the same rows');
  m.close();
});

test('lines a command changed are kept beside the edit lines, never in them', async () => {
  const diff = { changedFiles: ['/x/a', '/x/b'], changedLines: [{ added: 5, removed: 2 }, null] };
  const m = await mac({ 's1.jsonl': [
    { type: 'assistant', sessionId: 's1', requestId: 'r1', timestamp: at(1), message: { model: OPUS, content: [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'x' } }], usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'user', sessionId: 's1', timestamp: at(2), toolUseResult: { bashEditDiff: diff }, message: { content: [{ type: 'tool_result', tool_use_id: 'b1', content: 'ok' }] } },
    { type: 'system', subtype: 'subagent_file_changes', uuid: 'f1', sessionId: 's1', timestamp: at(3), bashEditDiff: { changedFiles: ['/x/c'], changedLines: [{ added: 9, removed: 1 }] } },
    { type: 'system', subtype: 'subagent_file_changes', uuid: 'f2', sessionId: 's1', timestamp: at(4), bashEditDiff: { unavailable: true } },
  ] });
  m.bf.run();
  assert.equal(m.named('code_lines').length, 0);
  const [b] = m.named('tool_result').map((r) => r.a), [c, ...none] = m.named('subagent_changes').map((r) => r.a);
  assert.deepEqual([b.shell_added, b.shell_removed, b.shell_files, b.files_uncounted], [5, 2, 2, 1]);
  assert.deepEqual([c.added, c.removed, c.files, none.length], [9, 1, 1, 0]);
  assert.ok(!JSON.stringify(m.all()).includes('/x/'));
  m.close();
});

const A = [100, 50], B = [200, 80], SUB = [40, 10], SIDE_IN = 506, SIDE_OUT = 20;
const sum = (...l) => [l.reduce((n, x) => n + x[0], 0), l.reduce((n, x) => n + x[1], 0)];
const usage = ([i, o]) => ({ input_tokens: i, output_tokens: o });
const first = sum(A, SUB), whole = sum(A, SUB, B, [SIDE_IN, SIDE_OUT]);
const conversation = () => ({
  's1.jsonl': [human('p1', 0, 'go'), answer('r1', 1, usage(A)), { type: 'system', subtype: 'x', sessionId: 's1', timestamp: at(9) }, totals({ [OPUS]: spent(...first, price(OPUS, ...first)) }),
    answer('r2', 20, usage(B)), { type: 'system', subtype: 'x', sessionId: 's1', timestamp: at(30) },
    totals({ [`${OPUS}[1m]`]: spent(...whole, price(OPUS, ...whole)), [HAIKU]: spent(300, 5, price(HAIKU, 300, 5)) }), answer('r3', 40, usage(A))],
  's1/subagents/agent-a1.jsonl': [answer('r9', 5, usage(SUB), { isSidechain: true, agentId: 'a1' })],
});

test('what Claude Code billed beyond the answers in the log is one row per model and span; costs add up to its bill, requests do not grow', async () => {
  const m = await mac(conversation());
  m.bf.run();
  assert.deepEqual(m.side().map((r) => [r.dedupe, r.ts, r.name, r.model, r.input_tokens, r.output_tokens, r.a.query_source, r.a.span_from, r.a.span_to]), [
    [`sr:s1:${T0}:${ms(30)}:${HAIKU}`, ms(20), 'api_request', HAIKU, 300, 5, 'side', ms(9), ms(30)],
    [`sr:s1:${T0}:${ms(30)}:${OPUS}`, ms(20), 'api_request', OPUS, SIDE_IN, SIDE_OUT, 'side', ms(9), ms(30)]]);
  const billed = price(OPUS, ...whole) + price(HAIKU, 300, 5), upTo = m.named('api_request').filter((r) => r.dedupe !== 'api:r3');
  near(upTo.reduce((n, r) => n + r.cost_usd, 0), billed, 'answers and side requests');
  for (const r of m.side()) { near(r.a.grown_usd - r.a.logged_usd, r.cost_usd); }
  const S = sqliteSql(m.db), C = rollupColumns(S, 'e');
  assert.equal(m.db.prepare(`SELECT SUM(${C.measures.n[0]}) n FROM events e WHERE name = 'api_request'`).get().n, 4);
  const shaped = m.named('api_request');
  assert.equal(totalsCard.fold(shaped).reduce((n, r) => n + (r.requests || 0), 0), 4);
  assert.equal(modelsCard.fold(shaped).reduce((n, r) => n + r.calls, 0), 4);
  assert.deepEqual(m.named('session_totals').map((r) => [r.a.lines_added, r.a.lines_removed]), [[7, 2]]);
  m.close();
});

test('a running conversation has no side requests until its next total; a full re-read keeps every row; a changed total updates its row and is sent again', async () => {
  const files = conversation(), main = files['s1.jsonl'], m = await mac({ ...files, 's1.jsonl': main.slice(0, 6) });
  m.bf.run();
  assert.equal(m.side().length, 0);
  m.add('s1.jsonl', main.slice(6)); m.bf.run();
  assert.equal(m.side().length, 2);
  const before = m.all(); m.open().run({ full: true });
  assert.deepEqual(m.all(), before);
  fs.writeFileSync(path.join(m.dir, 'mirror.json'), JSON.stringify({ last: 1e9, redo: 1 }));
  m.add('s1/subagents/agent-a1.jsonl', [answer('r8', 25, usage([6, 0]), { isSidechain: true, agentId: 'a1' })]);
  m.open().run();
  assert.deepEqual(m.side().map((r) => r.input_tokens), [300, SIDE_IN - 6]);
  assert.ok(m.db.prepare("SELECT 1 FROM mirror_again WHERE dedupe LIKE 'sr:%'").get());
  m.close();
});

test('rows whose log is gone stay; a copied conversation adds none; a total below the answers adds none', async () => {
  const files = conversation(), m = await mac(files);
  m.bf.run();
  const before = m.all();
  for (const f of Object.keys(files)) fs.rmSync(path.join(m.proj, f));
  m.open().run({ full: true });
  assert.deepEqual(m.all(), before);
  m.write('s2.jsonl', files['s1.jsonl'].map((r) => ({ ...r })));
  m.open().run({ full: true });
  assert.deepEqual(m.side().map((r) => r.dedupe), before.filter((r) => r.dedupe.startsWith('sr:')).map((r) => r.dedupe));
  m.close();
  const low = await mac({ 's1.jsonl': [answer('r1', 1, usage(A)), totals({ [OPUS]: spent(10, 5, 0.00001) })] });
  low.bf.run();
  assert.equal(low.side().length, 0);
  low.close();
});

test('every field of the new rows leaves the Mac by name, and nothing else does', async () => {
  const m = await mac(conversation());
  m.bf.run();
  const sent = toOtlp(m.side(), 'UTC').resourceLogs[0].scopeLogs[0].logRecords[1].attributes, get = (k) => sent.find((x) => x.key === k)?.value.stringValue;
  assert.deepEqual(['query_source', 'span_from', 'span_to', 'session.id', 'model'].map(get), ['side', String(ms(9)), String(ms(30)), 's1', OPUS]);
  for (const k of ['grown_usd', 'logged_usd', 'puddle.key', 'cost_usd']) assert.ok(get(k), k);
  m.close();
});

test('a log from before Claude Code named who wrote a message: its plain messages are typed; one origin anywhere in a log makes an unnamed one other', async () => {
  const bare = (id, s, content) => { const { origin, ...r } = human(id, s, content); return r; };
  const old = [bare('a1', 0, 'plain'), bare('a2', 1, [{ type: 'image' }]), bare('a3', 2, '<command-name>/x</command-name>'), bare('a4', 3, '<local-command-stdout>ok</local-command-stdout>'), bare('a5', 4, '<task-notification>x</task-notification>'), { ...bare('a6', 5, 'note'), isMeta: true },
    bare('a7', 6, '<command-name>/y</command-name>'), { ...bare('a7', 7, 'typed after it'), uuid: 'u8' }];
  const src = (m) => Object.fromEntries(m.named('user_prompt').map((r) => [r.dedupe.slice(3), r.a['prompt.source']]));
  const m = await mac({ 's1.jsonl': old });
  m.bf.run();
  assert.deepEqual(src(m), { a1: 'typed', a2: 'typed', a3: 'command', a4: 'output', a5: 'notification', a7: 'typed' });
  m.add('s1.jsonl', [human('b1', 9, 'named')]); m.bf.run();
  const want = { a1: 'other', a2: 'other', a3: 'command', a4: 'output', a5: 'notification', a7: 'other', b1: 'typed' };
  assert.deepEqual(src(m), want);
  const before = m.all(); m.open().run({ full: true });
  assert.deepEqual(m.all(), before, 'read whole or in pieces');
  m.close();
});

const asked = (id, name, s, input = {}) => ({ type: 'assistant', sessionId: 's1', requestId: `rq_${id}`, timestamp: at(s), message: { model: OPUS, content: [{ type: 'tool_use', id, name, input }], usage: { input_tokens: 1, output_tokens: 1 } } });
const ran = (id, s) => ({ type: 'call-started', sessionId: 's1', toolUseId: id, name: 'x', input: { command: 'SECRET' }, timestamp: at(s) });
const got = (id, s, source = 'config', toolUseResult) => ({ type: 'user', sessionId: 's1', timestamp: at(s), permissionDecision: { decision: 'accept', source }, ...(toolUseResult ? { toolUseResult } : {}), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });

test('a tool runs from its start; the wait before it is its own number, and an approval is placed where it was given', async () => {
  const m = await mac({ 's1.jsonl': [ran('t1', 2), asked('t1', 'Bash', 1), got('t1', 5), asked('t2', 'Bash', 10), ran('t2', 110), got('t2', 130, 'user_temporary'), asked('t3', 'Bash', 140), got('t3', 145), asked('t4', 'AskUserQuestion', 150), ran('t4', 190), got('t4', 191, 'user_temporary')] });
  m.bf.run();
  assert.deepEqual(m.named('tool_result').map((r) => [r.dedupe, r.duration_ms, r.a.wait_ms ?? null]), [['tr:t1', 3000, 1000], ['tr:t2', 20000, 100000], ['tr:t3', 5000, null], ['tr:t4', 41000, 40000]]);
  assert.deepEqual(m.named('tool_decision').map((r) => [r.dedupe, r.ts]), [['td:t1', ms(2)], ['td:t2', ms(110)], ['td:t3', ms(145)], ['td:t4', ms(190)]]);
  const S = sqliteSql(m.db), events = m.db.prepare(`SELECT ${workEventCols(S.json)} FROM events e WHERE session_id = 's1' AND (dedupe LIKE '%:t2')`).all().map(toWorkEvent);
  assert.deepEqual(sessionSegments(events).filter((x) => x.kind === 'agent').map((x) => [x.a, x.b]), [[ms(110), ms(130)]]);
  assert.ok(!JSON.stringify(m.all()).includes('SECRET'));
  const before = m.all(); m.open().run({ full: true });
  assert.deepEqual(m.all(), before);
  m.close();
});

const sys = (subtype, uuid, s, extra) => ({ type: 'system', subtype, uuid, sessionId: 's1', timestamp: at(s), ...extra });
const att = (uuid, s, attachment) => ({ type: 'attachment', uuid, sessionId: 's1', timestamp: at(s), attachment });
const signals = {
  'compactions': [[sys('compact_boundary', 'x', 1, { compactMetadata: { preTokens: 900, postTokens: 90, durationMs: 70, trigger: 'auto', precomputed: true } })], 'context_compact', { pre_tokens: 900, post_tokens: 90, took_ms: 70, trigger: 'auto', precomputed: 1 }],
  'a background task\'s use': [[att('x', 1, { type: 'queued_command', prompt: 'SECRET', commandMode: 'task-notification', origin: { kind: 'task-notification' }, usage: { totalTokens: 50, toolUses: 3, durationMs: 800 } })], 'task_usage', { total_tokens: 50, tool_uses: 3, took_ms: 800 }],
  'hooks': [[att('x', 1, { type: 'hook_non_blocking_error', hookEvent: 'PostToolUse', hookName: 'SECRET', durationMs: 40, exitCode: 2, stderr: 'SECRET' })], 'hook_run', { hook_event: 'PostToolUse', outcome: 'error', took_ms: 40, exit_code: 2 }],
  'hooks at a stop': [[sys('stop_hook_summary', 'x', 1, { hookCount: 2, hookInfos: ['SECRET'] })], 'stop_hooks', { hooks: 2 }],
  'thinking left out': [[att('x', 1, { type: 'thinking_drop', thinkingBlocksSent: 9, thinkingTurnsSent: 4, newlyDropped: { blockCount: 3, turnCount: 2 }, blockHashes: ['SECRET'] })], 'thinking_drop', { blocks_sent: 9, turns_sent: 4, dropped_blocks: 3, dropped_turns: 2 }],
  'refusals in a row': [[human('p1', 1, 'x'), { type: 'denial-counts', sessionId: 's1', consecutive: 2, total: 5 }], 'denials', { consecutive: 2, total: 5 }],
  'tokens that missed the cache': [[answer('r1', 1, { input_tokens: 1, output_tokens: 1 }, { message: { model: OPUS, content: [], usage: { input_tokens: 1, output_tokens: 1 }, diagnostics: { cache_miss_reason: { type: 'tools_changed', cache_missed_input_tokens: 77 } } } })], 'api_request', { cache_missed_tokens: 77, cache_miss: 'tools_changed' }],
  'a time limit hit': [[asked('t1', 'Bash', 1), got('t1', 2, 'config', { timedOutAfterMs: 120000 })], 'tool_result', { timed_out_ms: 120000 }],
  'read sizes': [[asked('t1', 'Read', 1), got('t1', 2, 'config', { file: { numLines: 20, totalLines: 400, originalSize: 5000, content: 'SECRET' } })], 'tool_result', { read_lines: 20, read_total: 400, read_bytes: 5000 }],
  'a prompt\'s place': [[human('p1', 1, 'x', { turnPosition: { promptIndex: 4, turnIndex: 6 } })], 'user_prompt', { prompt_index: 4, turn_index: 6 }],
};
for (const [what, [rows, name, want]] of Object.entries(signals)) test(`kept from the log, sent and accepted: ${what}`, async () => {
  const m = await mac({ 's1.jsonl': rows });
  m.bf.run();
  const [row, ...more] = m.named(name);
  assert.equal(more.length, 0);
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, row.a[k]])), want);
  assert.ok(!JSON.stringify(m.all()).includes('SECRET'));
  const [there] = parseLogs(toOtlp([row], 'UTC'));
  assert.equal(there.name, name);
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, String(there.attrs[k])])), Object.fromEntries(Object.entries(want).map(([k, v]) => [k, String(v)])));
  m.close();
});

test('side requests and lines arrive with every field', async () => {
  const m = await mac(conversation());
  m.bf.run();
  const [there] = parseLogs(toOtlp(m.side().slice(1), 'UTC'));
  for (const k of ['query_source', 'run_start', 'span_from', 'span_to', 'grown_usd', 'logged_usd']) assert.ok(there.attrs[k] != null, k);
  m.close();
});

test('a copied answer whose log is gone is read from its parts, once, under the conversation it was made in; the original wins', async () => {
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, iterations: [{ input_tokens: 3, output_tokens: 5, cache_read_input_tokens: 7 }, { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 4, cache_creation: { ephemeral_1h_input_tokens: 4 } }] };
  const copy = answer('r1', 1, usage, { sessionId: 's2', requestSessionId: 's1' }), tokens = (m) => m.named('api_request').map((r) => [r.dedupe, r.session_id, r.input_tokens, r.output_tokens, r.cache_read, r.cache_creation, r.a.cache_1h]);
  const m = await mac({ 's2.jsonl': [copy] });
  m.bf.run();
  assert.deepEqual(tokens(m), [['api:r1', 's1', 4, 7, 7, 4, 4]]);
  m.write('s1.jsonl', [answer('r1', 1, { input_tokens: 4, output_tokens: 8 })]);
  m.open().run({ full: true });
  assert.deepEqual(tokens(m).map((r) => r.slice(0, 4)), [['api:r1', 's1', 4, 8]]);
  m.close();
});

test('record kinds the reader knows are not reported as unseen', async () => {
  const m = await mac({ 's1.jsonl': [ran('t1', 1), ...['api-request-route', 'session-owner', 'started', 'result', 'launched'].map((type) => ({ type, sessionId: 's1' })), sys('subagent_file_changes', 'x', 2, {})] });
  m.bf.run();
  assert.deepEqual(Object.keys(m.bf.status().unseen).filter((k) => /^claude (type|system)/.test(k)), []);
  m.close();
});

test('side requests cost what their tokens cost: a wrong bill never moves them, a sum of short prompts is no long prompt, a search has its fee', async () => {
  const read = { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 900_000, cacheCreationInputTokens: 0, webSearchRequests: 3, costUSD: 77 };
  const m = await mac({ 's1.jsonl': [answer('r1', 1, usage(A)), totals({ [OPUS]: spent(100 + SIDE_IN, 50 + SIDE_OUT, 99), [HAIKU]: read })] });
  m.bf.run();
  const [haiku, opus] = m.side();
  near(haiku.cost_usd, 900_000 * 0.01 / 1e6 + 0.03); near(opus.cost_usd, price(OPUS, SIDE_IN, SIDE_OUT));
  assert.deepEqual([haiku.a.grown_usd, haiku.a.web_searches, opus.a.grown_usd], [77, 3, 99]);
  near(estimateCost(HAIKU, { cache_read_input_tokens: 900_000 }, T0), 900_000 * 0.05 / 1e6, 'one long prompt still is one');
  m.db.exec("UPDATE events SET cost_usd = 5 WHERE dedupe LIKE 'sr:%'; DELETE FROM meta WHERE key = 'prices'");
  m.open().run();
  assert.deepEqual(m.side().map((r) => r.cost_usd), [haiku.cost_usd, opus.cost_usd], 'priced again like any row');
  for (const r of m.side()) near(costOfRow({ ...r, ...parseLogs(toOtlp([r], 'UTC'))[0].attrs }), r.cost_usd, 'the website prices it the same');
  m.close();
});

test('a total that does not say how much of its cache was written for an hour is priced as written for an hour, and the row says so', async () => {
  const wrote = (n, more) => ({ inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: n, costUSD: 1, ...more });
  const beside = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 100, cache_creation: { ephemeral_1h_input_tokens: 25, ephemeral_5m_input_tokens: 75 } };
  const one = async (rows, model) => { const m = await mac({ 's1.jsonl': rows }); m.bf.run(); const r = m.side().find((x) => x.model === model); m.close(); return [r.cache_creation, r.a.cache_1h, r.a.cache_1h_assumed ?? null]; };
  assert.deepEqual(await one([answer('r1', 1, beside), totals({ [OPUS]: wrote(500) })], OPUS), [400, 400, 1]);
  assert.deepEqual(await one([answer('r1', 1, beside), totals({ [OPUS]: wrote(500), [HAIKU]: wrote(40) })], HAIKU), [40, 40, 1]);
  assert.deepEqual(await one([answer('r1', 1, beside), totals({ [OPUS]: wrote(500, { cacheCreationEphemeral1hInputTokens: 30 }) })], OPUS), [400, 5, null]);
});
