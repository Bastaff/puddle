import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import v8 from 'node:v8'; import zlib from 'node:zlib';
import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
import { openDb } from '../collector/db.js';
import { sqliteSql } from '../collector/sql.js';
import { FITS, fits, faultOf, parseLogs } from '../collector/otlp.js';
import { makeTranscriptParser, noteUnseen, unseenNames } from '../collector/backfill.js';
import { makeRollout, parseRollout } from '../collector/codex-backfill.js';
import { parseAntigravityTranscript } from '../collector/antigravity-backfill.js';
import { CARDS, tableOf, setupCards, buildCards } from '../collector/cards/index.js';
import { toOtlp } from '../companion/mirror.js';
import { scan } from '../companion/scan.js';
import { scanThread } from '../companion/scan-thread.js';

const BAD = '/Users/x/secret plan.js', HOUR = 3600_000, now = Date.now() - HOUR;
const temp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `puddle-${name}-`)));
const jsonl = (list) => list.map((o) => JSON.stringify(o)).join('\n') + '\n', iso = (n) => new Date(now + n * 1000).toISOString();
const leaks = (x) => /secret|Users/.test(v8.serialize(x).toString('latin1')) || /secret|Users/.test(v8.serialize(x).toString('utf16le'));

const claudeLog = (sid, bad = BAD, more = {}) => {
  const base = { sessionId: sid, version: '2.1.0', entrypoint: bad || 'cli', ...more }, use = (n, name) => ({ type: 'tool_use', id: `${sid}t${n}`, name, input: { command: BAD } });
  const ask = (n, r, name) => ({ ...base, type: 'assistant', requestId: `${sid}r${n}`, timestamp: iso(n), effort: bad || 'high', requestedModel: bad, attributionSkill: bad, attributionPlugin: bad, message: { model: 'claude-opus-5-5', stop_reason: bad || 'tool_use', usage: { input_tokens: 3, output_tokens: 4, speed: bad, service_tier: bad, inference_geo: bad }, content: [use(n, name)], ...r } });
  const answer = (n) => ({ ...base, type: 'user', uuid: `${sid}u${n}`, promptId: `${sid}p`, timestamp: iso(n + 1), toolDenialKind: bad, permissionDecision: { decision: bad || 'accept', source: bad || 'user_temporary', reasonType: BAD, rule: { text: BAD } }, message: { content: [{ type: 'tool_result', tool_use_id: `${sid}t${n}`, content: BAD }] } });
  return [{ ...base, type: 'user', uuid: `${sid}u`, promptId: `${sid}p`, timestamp: iso(0), permissionMode: bad || 'plan', message: { role: 'user', content: BAD } },
    ask(1, {}, bad || 'Bash'), answer(1), ask(3, bad ? { model: bad } : {}, 'mcp__my-server__do.it'), answer(3), ask(5, {}, 'x'.repeat(bad ? 129 : 128)), answer(5), ...(bad ? [{ ...ask(7, {}), requestId: '/Users/x/secret' }, { ...base, sessionId: '/Users/x/secret', type: 'user', uuid: 'u9', promptId: 'p9', timestamp: iso(8), message: { content: 'x' } }] : [])];
};
const codexLog = (bad = BAD) => [
  { type: 'session_meta', payload: { id: 'cx', originator: bad || 'Codex Desktop', cli_version: bad || '1.0', source: bad || 'cli' } },
  { type: 'turn_context', payload: { model: bad || 'gpt-6-luna', effort: bad || 'high' } },
  { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'words' }] } },
  { type: 'token_usage_record', payload: { model: bad, usage: { input_tokens: 9, cached_input_tokens: 2, output_tokens: 3, note: BAD, detail: { path: BAD } } } },
  { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'McpToolCall', id: 'c1', server: bad || 'my server', tool: bad || 'read.it' } } },
  { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'McpToolCall', id: 'c2', server: 'docs', tool: 'y'.repeat(200) } } },
  { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'DynamicToolCall', id: 'c3', tool: bad || 'open_page' } } },
].map((r, i) => ({ timestamp: iso(i), ...r }));
const agLog = (bad = BAD) => [
  { step_index: 0, type: 'USER_INPUT', content: 'words' },
  { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', model: bad || 'gemini-4-neon-high', input_tokens: 5, output_tokens: 6, tool_calls: [{ name: bad || 'browser_click', args: {} }, { name: 'constructor', args: {} }, { name: 'call_mcp_tool', args: { ServerName: bad || 'git hub', ToolName: 'get_issue' } }, { name: 'mcp_docs_read_page', args: {} }] },
  ...[2, 3, 4, 5].map((n) => ({ step_index: n, type: 'GENERIC', status: 'DONE' })), { step_index: 6, type: 'USER_INPUT', content: 'more' },
].map((r) => ({ created_at: iso(r.step_index), ...r }));

let n = 0;
async function reader(dir, log = () => {}) {
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: dir, CODEX_HOME: path.join(dir, 'codex'), ANTIGRAVITY_HOME: path.join(dir, 'ag') });
  const { makeBackfill } = await import(`../collector/backfill.js?fields=${process.pid}.${n++}`), store = openDb(path.join(dir, 'u.db'));
  return { store, db: store.db, bf: makeBackfill(store.db, { home: dir, notify() {}, log }) };
}
function machine(name, bad) {
  const dir = temp(name), files = { claude: path.join(dir, 'projects', '-Users-x-secret', 's.jsonl'), codex: path.join(dir, 'codex', 'sessions', 'rollout-1.jsonl'), ag: path.join(dir, 'ag', 'brain', 'agsid', '.system_generated', 'logs', 'transcript.jsonl') };
  for (const f of Object.values(files)) fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(files.claude, jsonl(claudeLog('s', bad))); fs.writeFileSync(files.codex, jsonl(codexLog(bad))); fs.writeFileSync(files.ag, jsonl(agLog(bad)));
  return { dir, files, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const tables = (db) => Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'").all().map(({ name }) => [name, db.prepare(`SELECT * FROM ${name}`).all().map((r) => ({ ...r }))]));

test('a log field that is no name, id or label is stored and sent as nothing; its row stays', async () => {
  const m = machine('fields', BAD), ok = machine('fields-ok', null);
  try {
    const { db, bf, store } = await reader(m.dir);
    assert.equal(bf.run().error, null);
    const all = tables(db), rows = db.prepare('SELECT * FROM events ORDER BY dedupe').all();
    for (const [t, list] of Object.entries(all)) assert.ok(!leaks(list), t);
    assert.ok(!leaks(toOtlp(rows)), 'nor in what is sent');
    const good = await reader(ok.dir); good.bf.run();
    const want = good.db.prepare('SELECT * FROM events ORDER BY dedupe').all();
    assert.deepEqual(rows.map((r) => [r.dedupe, r.input_tokens, r.duration_ms]), want.filter((r) => r.name !== 'tool_decision').map((r) => [r.dedupe, r.input_tokens, r.duration_ms]), 'the same rows');
    const names = (list, agent) => list.filter((r) => r.name === 'tool_result' && r.agent === agent).map((r) => r.tool_name);
    assert.deepEqual(names(rows, 'claude-code'), [null, 'mcp__my-server__do.it', null]);
    assert.deepEqual(names(want, 'claude-code'), ['Bash', 'mcp__my-server__do.it', 'x'.repeat(128)]);
    assert.deepEqual(names(rows, 'codex'), [null, null, null]); assert.deepEqual(names(want, 'codex'), ['mcp__my_server__read_it', null, 'open_page']);
    assert.deepEqual(names(rows, 'antigravity'), [null, 'constructor', null, 'mcp__docs__read_page']); assert.deepEqual(names(want, 'antigravity'), ['browser_click', 'constructor', 'mcp__git_hub__get_issue', 'mcp__docs__read_page']);
    assert.deepEqual(want.filter((r) => r.name === 'tool_decision').map((r) => [r.decision, JSON.parse(r.attrs_json).source])[0], ['accept', 'user_temporary']);
    assert.deepEqual([...new Set(want.filter((r) => r.name === 'api_request').map((r) => r.model))].sort(), ['claude-opus-5-5', 'gemini-4-neon-high', 'gpt-6-luna']);
    assert.ok(!leaks(tables(good.db)));
    store.close(); good.store.close();
  } finally { m.done(); ok.done(); }
});

test('live reports: ids, names, models and tool names have a longest length; usual values fit', () => {
  const attr = (key, v) => ({ key, value: { stringValue: v } }), row = (k, v) => parseLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ timeUnixNano: `${now}000000`, attributes: [attr('event.name', 'api_request'), attr(k, v)] }] }] }] })[0].attrs[k];
  for (const [k, long] of [['session.id', 501], ['agent.title', 321], ['decision', 65], ['model', 129], ['tool_name', 129]]) { assert.equal(row(k, 'a'.repeat(long)), undefined, k); assert.equal(row(k, 'a'.repeat(long - 1)).length, long - 1, k); }
  for (const v of [BAD, 'cat file', '/bin/x']) assert.equal(row('tool_name', v), undefined, v);
  assert.equal(row('model', '/Users/x/m.gguf'), undefined); assert.equal(row('agent.title', 'two\nlines'), undefined);
  for (const v of ['mcp__server__tool', 'mcp__claude_ai_Slack__send.it', 'web.search', 'plugin:tool-name', 'Bash']) assert.equal(row('tool_name', v), v);
  for (const v of ['claude-opus-5-5[1m]', 'us.anthropic.claude-opus-5-5-v1:0', 'anthropic/claude-opus-5', '@cf/meta/llama-4', 'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abcdefghijkl']) assert.equal(row('model', v), v);
  for (const v of ['Fix the “Login” page — Zürich', 'someone@example.com', 'Europe/Zurich', 'Apple_Terminal/455.1']) assert.equal(row('agent.title', v), v);
  assert.equal(fits('ref', 'apps/web:deploy'), 'apps/web:deploy'); assert.equal(fits('ref', '../x'), null); assert.ok(!FITS.app('/bin/x') && FITS.app('Codex Desktop'));
});

test('what a reader holds on to between runs: a decision is its two labels, a Codex usage its three numbers', () => {
  const p = makeTranscriptParser(), got = p.feed(jsonl(claudeLog('s', null, {})));
  assert.deepEqual(got.results[0].decision, { decision: 'accept', source: 'user_temporary' });
  assert.ok(!leaks(got.results) && !leaks(p.keep()));
  const r = makeRollout(); r.feed(jsonl(codexLog(null)));
  assert.deepEqual(r.keep().waiting.map(([u]) => u), [{ input_tokens: 9, cached_input_tokens: 2, output_tokens: 3 }]);
  assert.ok(!leaks(r.keep()));
  assert.equal(parseRollout(jsonl(codexLog())).reqs[0].model, null);
  assert.equal(parseAntigravityTranscript(jsonl(agLog()), { sessionId: 'a' }).reqs[0].model, null);
});

test('Codex limits: only the newest is kept, as numbers; a file with the whole list opens and gives the same', async () => {
  const dir = temp('fields-limits'), home = path.join(dir, 'home'), file = path.join(home, '.codex', 'sessions', 'rollout-1.jsonl'), places = path.join(dir, 'places');
  const opened = () => v8.deserialize(zlib.zstdDecompressSync(fs.readFileSync(places)));
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const limit = (i, more) => ({ timestamp: iso(i), type: 'event_msg', payload: { type: 'token_count', pad: 'z'.repeat(20_000), rate_limits: { limit_id: 'secret', primary: { used_percent: i, window_minutes: 300, resets_at: 1_800_000_000, note: BAD, ...more }, secondary: { used_percent: i / 2, window_minutes: 10080 }, credits: { text: BAD } } } });
    fs.writeFileSync(file, jsonl([{ timestamp: iso(0), type: 'session_meta', payload: { id: 'cx', cwd: '/x/y', originator: 'codex_cli_rs' } }, ...Array.from({ length: 80 }, (_, i) => limit(i + 1))]));
    const run = () => scan({ home, env: { PATH: '' }, placesFile: places }), plans = run().plans;
    assert.deepEqual([plans[0].five_pct, plans[0].week_pct, plans[0].five_reset], [80, 40, 1_800_000_000_000]);
    const { state } = opened().rows[0][1];
    assert.deepEqual(state.limit, [Date.parse(iso(80)), { primary: { used_percent: 80, window_minutes: 300, resets_at: 1_800_000_000, resets_in_seconds: null }, secondary: { used_percent: 40, window_minutes: 10080, resets_at: null, resets_in_seconds: null } }]);
    assert.ok(!leaks(opened()));
    const was = opened(), at = Date.parse(iso(80)); was.rows[0][1].state = { ...was.rows[0][1].state, limit: undefined, limits: [[at - 1000, { primary: { used_percent: 7 } }], [at, { primary: { used_percent: 9, note: BAD } }]] };
    fs.writeFileSync(places, zlib.zstdCompressSync(v8.serialize(was)));
    const text = (await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `const { scan } = await import(${JSON.stringify(new URL('../companion/scan.js', import.meta.url).href)}); console.log(JSON.stringify(scan({ home: ${JSON.stringify(home)}, env: { PATH: '' }, placesFile: ${JSON.stringify(places)} }).plans))`])).stdout;
    assert.equal(JSON.parse(text)[0].five_pct, 9, 'the newest of an older list');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a log that goes away while it is read is logged by its error code, never its path', async () => {
  const m = machine('fields-gone', null), said = [];
  try {
    const { bf, store } = await reader(m.dir, (x) => said.push(x)), was = fs.openSync;
    mock.method(fs, 'openSync', (f, ...a) => was(String(f) === m.files.claude ? `${f}.gone` : f, ...a));
    const st = bf.run(); mock.restoreAll();
    assert.equal(st.error, 'file ENOENT'); assert.deepEqual(said, ['backfill error: file ENOENT']);
    store.close();
    const list = []; let worker;
    const t = scanThread({ home: '/x', env: {}, log: (x) => list.push(x), thread: () => (worker = { on(k, f) { this[k] = f; }, unref() {}, postMessage() {} }) });
    t.request(); let gone; try { fs.readFileSync(BAD); } catch (e) { gone = e; } worker.error(gone);
    assert.deepEqual(list, ['scan thread: file ENOENT']);
  } finally { mock.restoreAll(); m.done(); }
  let e; try { parseRollout({ split: 1 }); } catch (x) { e = x; }
  assert.match(faultOf(e), /^TypeError at (Object\.)?feed codex-backfill\.js:\d+$/);
  try { JSON.parse(`{"${BAD}": ${BAD}`); } catch (x) { e = x; }
  assert.equal(faultOf(e).includes('secret'), false); assert.match(faultOf(e), /^SyntaxError/);
  assert.equal(faultOf(Object.assign(new Error(`x ${BAD}\n    at ${BAD}:1:2`), { stack: `Error: ${BAD}\n    at ${BAD}:1:2` })), 'Error');
  assert.equal(faultOf(Object.assign(new Error('m'), { stack: '', code: 'ERR_SQLITE_ERROR', errstr: 'database is locked' })), 'Error ERR_SQLITE_ERROR (database is locked)');
});

test('an unknown field is noted only when it looks like a field name', () => {
  for (const w of [`claude key ${BAD}`, 'claude key a/b', 'claude key a.b', 'claude key me@x', 'claude key a b', `claude key ${'k'.repeat(41)}`, 'claude type [object Object]', 'claude key ']) noteUnseen(w);
  for (const w of ['claude key newField', 'codex event_msg token-count2', 'antigravity type NEW_STEP']) noteUnseen(w);
  assert.deepEqual(Object.keys(unseenNames()).sort(), ['antigravity type NEW_STEP', 'claude key newField', 'codex event_msg token-count2']);
});

test('saved positions of an older Puddle are kept under a hash without reading a log again; those of deleted logs go', async () => {
  const m = machine('fields-move', null), { files, dir } = m;
  const listed = (db) => db.prepare('SELECT path FROM backfill_files ORDER BY path').all().map((r) => r.path);
  try {
    let r = await reader(dir); assert.equal(r.bf.run().error, null);
    assert.equal(listed(r.db).length, 4); assert.ok(listed(r.db).every((k) => /^[0-9a-f]{24}$/.test(k)));
    const plain = { claude: files.claude, codex: files.codex, ag: files.ag, own: path.join(dir, 'ag', 'conversations', 'agsid.db') }, stats = {};
    r.db.exec('DELETE FROM backfill_files');
    for (const [k, f] of Object.entries(plain)) { const st = k === 'own' ? { size: 0, mtimeMs: 0 } : fs.statSync(f); stats[k] = st; r.db.prepare('INSERT INTO backfill_files (path, size, mtime_ms, head, tail) VALUES (?, ?, ?, ?, ?)').run(f, st.size, st.mtimeMs, k === 'own' ? '' : null, null); }
    r.db.prepare('INSERT INTO backfill_files (path, size, mtime_ms) VALUES (?, 5, 5)').run(path.join(dir, 'projects', '-Users-x-secret', 'deleted.jsonl'));
    r.db.prepare("INSERT INTO backfill_places (path, v, ino, offset, state) VALUES (?, '16.1', 1, 2, x'00')").run(files.claude);
    for (let i = 0; i < 400; i++) r.db.prepare('INSERT INTO backfill_files (path, size, mtime_ms) VALUES (?, 1, 1)').run(`${dir}/projects/-Users-x-longgone/${'p'.repeat(300)}${i}.jsonl`);
    r.db.exec("DELETE FROM backfill_files WHERE path LIKE '%longgone%'; DELETE FROM meta WHERE key = 'freed_cleared'; PRAGMA wal_checkpoint(TRUNCATE)");
    assert.ok(fs.readFileSync(path.join(dir, 'u.db')).toString('latin1').includes('-Users-x-longgone'), 'what an older Puddle deleted is still in the file');
    r.store.close();
    r = await reader(dir);
    assert.ok(listed(r.db).every((k) => /^[0-9a-f]{24}$/.test(k))); assert.equal(listed(r.db).length, 5, 'moved in place');
    assert.equal(r.db.prepare('SELECT COUNT(*) n FROM backfill_places').get().n, 0, 'places of another version');
    r.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    assert.ok(!/-Users-x-(secret|longgone)/.test(fs.readFileSync(path.join(dir, 'u.db')).toString('latin1')), 'nor in the freed parts of the file, also what was freed long ago');
    assert.equal(r.db.prepare("SELECT value FROM meta WHERE key = 'freed_cleared'").get().value, '1');
    const all = { dirs: fs.readdirSync };
    let st = r.bf.run();
    assert.deepEqual([st.error, st.bytesRead, st.filesScanned], [null, 0, 0], 'nothing read again'); assert.equal(listed(r.db).length, 4, 'the deleted log is forgotten');
    const had = listed(r.db);

    fs.appendFileSync(files.claude, jsonl([{ type: 'user', sessionId: 's', timestamp: iso(20) }]));
    st = r.bf.run({ only: [files.claude] }); assert.equal(st.error, null); assert.deepEqual(listed(r.db), had, 'a reading of one file forgets no other');
    mock.method(fs, 'readdirSync', (d, ...a) => { if (String(d).includes('sessions')) throw Object.assign(new Error('EMFILE'), { code: 'EMFILE' }); return all.dirs(d, ...a); });
    r.bf.run(); mock.restoreAll(); assert.deepEqual(listed(r.db), had, 'nor does a listing with a folder that could not be opened');
    fs.rmSync(files.codex); r.bf.run(); assert.equal(listed(r.db).length, 3);
    r.store.close();
  } finally { mock.restoreAll(); m.done(); }
});

test('card tables of older versions go once the current ones are ready; what an older Puddle would make again is all it needs', async () => {
  const dir = temp('fields-cards'), { db, close } = openDb(path.join(dir, 'u.db')), S = sqliteSql(db), names = () => db.prepare("SELECT name FROM sqlite_master WHERE name GLOB 'card_*_v*' ORDER BY name").all().map((r) => r.name);
  try {
    const prompts = CARDS.find((c) => c.name === 'prompts'), old = [1, 2].map((d) => tableOf(prompts, prompts.version - d));
    await setupCards(S); const want = names();
    for (const t of [...old, 'card_tools_v1']) db.exec(`CREATE TABLE ${t} (a TEXT, bucket INTEGER); CREATE INDEX ${t}_key ON ${t} (bucket); INSERT INTO ${t} VALUES ('x', 1)`);
    db.exec(`CREATE TABLE ${tableOf(prompts, prompts.version + 1)} (a TEXT)`); db.exec("UPDATE card_state SET ready = 0, version = 99 WHERE name = 'tools'");
    await buildCards(S);
    assert.deepEqual(names().filter((x) => !want.includes(x)), [tableOf(prompts, prompts.version + 1), 'card_tools_v1', 'card_tools_v1_key'].sort(), 'not a newer one, nor one whose own is not ready');
    await setupCards(S); await buildCards(S);
    assert.deepEqual(names().filter((x) => !want.includes(x)), [tableOf(prompts, prompts.version + 1)]);
  } finally { close?.(); fs.rmSync(dir, { recursive: true, force: true }); }
});
