import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import v8 from 'node:v8'; import zlib from 'node:zlib'; import { createHash } from 'node:crypto';
import { openDb } from '../collector/db.js';
import { makeCardKeeper } from '../collector/cards/mac.js';
import { sqliteRollup } from '../collector/rollup.js';
import { sqliteSql } from '../collector/sql.js';
import { makeRollout, parseRollout } from '../collector/codex-backfill.js';
import { makeTranscriptParser } from '../collector/backfill.js';
import { makeFollower } from '../collector/lines.js';

const MIN = 60_000, SECRET = 'words nobody may keep';
const temp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `puddle-${name}-`)));
const iso = (t) => new Date(t).toISOString(), line = (o) => JSON.stringify(o) + '\n';
const seeded = (x) => (k) => (x = (x * 48271) % 2147483647) % k;
const waitKey = (r) => r.sessionId + '\0' + createHash('sha256').update(r.content).digest('hex').slice(0, 16);
const again = (x) => v8.deserialize(v8.serialize(x));

async function reader(dir) {
  fs.mkdirSync(path.join(dir, 'projects', 'p'), { recursive: true }); fs.mkdirSync(path.join(dir, 'codex', 'sessions'), { recursive: true });
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: dir, CODEX_HOME: path.join(dir, 'codex'), ANTIGRAVITY_HOME: path.join(dir, 'antigravity') });
  const { makeBackfill } = await import('../collector/backfill.js?places=' + Math.random());
  const store = openDb(path.join(dir, 'u.db'));
  return { store, bf: makeBackfill(store.db, { home: dir, notify() {}, log() {} }) };
}
const rows = (db) => db.prepare("SELECT dedupe, ts, name, session_id, prompt_id, tool_name, success, duration_ms, model, input_tokens, output_tokens, cache_read, cache_creation, prompt_length, attrs_json FROM events ORDER BY dedupe").all();

function claude(now, pad = 0) {
  let t = now, n = 0;
  return (sid) => {
    const id = `${sid}${n++}`, base = { sessionId: sid, version: '2.1.0', entrypoint: 'cli', cwd: '/x/y', gitBranch: n % 5 ? 'main' : 'other' }, at = () => iso((t += 700)), text = `${SECRET} ${id}`;
    return line({ type: 'queue-operation', operation: 'enqueue', sessionId: sid, timestamp: at(), content: text })
      + line({ ...base, type: 'user', promptId: `p${id}`, uuid: `u${id}`, timestamp: at(), origin: { kind: 'human' }, message: { role: 'user', content: n % 4 ? text : 'not queued' } })
      + line({ ...base, type: 'assistant', requestId: `r${id}`, timestamp: at(), message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: `t${id}`, name: 'Bash', input: { command: SECRET, run_in_background: true } }], usage: { input_tokens: 3, output_tokens: 40 + n, cache_read_input_tokens: 1000 * n, cache_creation_input_tokens: 9, cache_creation: { ephemeral_1h_input_tokens: 9 }, output_tokens_details: { thinking_tokens: n } } } })
      + line({ ...base, type: 'user', promptId: `p${id}`, uuid: `v${id}`, timestamp: at(), toolUseResult: { backgroundTaskId: `b${id}`, stdout: 'z'.repeat(pad) }, message: { content: [{ type: 'tool_result', tool_use_id: `t${id}`, content: SECRET }] } })
      + line({ ...base, type: 'user', uuid: `w${id}`, timestamp: at(), origin: { kind: 'task-notification' }, message: { content: `<task-id>b${sid}${Math.max(0, n - 3)}</task-id>` } })
      + line({ type: 'cost-state', sessionId: sid, startTime: now - 1000, totalDuration: n * 900, totalCostUSD: n / 9, modelUsage: { 'claude-opus-5-5': { inputTokens: 5 * n, outputTokens: 60 * n * n, costUSD: n / 9 } } })
      + line({ type: 'ai-title', sessionId: sid, aiTitle: `Title ${Math.floor(n / 6)}` });
  };
}
const codexLog = (() => {
  let t = Date.parse('2026-12-01T10:00:00Z'), out = '';
  const say = (type, payload) => { out += line({ type, timestamp: iso((t += 400)), payload }); }, item = (item, more) => say('event_msg', { type: 'item_completed', item, ...more });
  const used = (n) => ({ input_tokens: 900 + n, cached_input_tokens: 500, output_tokens: 10 + n, total_tokens: 910 + 2 * n });
  say('session_meta', { id: 'cx', originator: 'codex_cli_rs', cli_version: '1.0', cwd: '/x/y', source: 'cli' });
  for (let n = 0; n < 40; n++) {
    say('event_msg', { type: 'task_started', collaboration_mode_kind: 'code' }); say('turn_context', { model: 'gpt-6-luna', effort: n % 2 ? 'high' : 'low' });
    say('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: `${SECRET} ${'é'.repeat(n)}` }] });
    if (n > 3) item({ type: 'UserMessage', id: `u${n}`, content: [{ type: 'text', text: SECRET }] });
    if (n % 3) say('token_usage_record', { usage: used(n) });
    if (n !== 7) say('event_msg', { type: 'token_count', info: { last_token_usage: used(n), total_token_usage: { total_tokens: 1000 * n }, model_context_window: 9000 } });
    if (n % 2) say('response_item', { type: 'function_call', call_id: `c${n}` });
    item({ type: 'CommandExecution', id: `c${n}`, command: ['ls', SECRET], parsed_cmd: [{ type: n % 4 ? 'read' : 'unknown' }], exit_code: n % 5 ? 0 : 1 }, { started_at_ms: t - 90, completed_at_ms: t });
    if (!(n % 2)) say('response_item', { type: 'function_call', call_id: `c${n}` });
    item({ type: 'FileChange', id: `f${n}`, status: 'completed', changes: { '/x/y/a.js': { unified_diff: `--- a\n+++ b\n@@ -1 +1 @@\n-${SECRET}\n+b\n+c` } } });
    if (n === 12) say('session_meta', { id: 'other' });
    if (n === 20) { say('token_usage_record', { thread_id: 'else', usage: used(n) }); item({ type: 'UserMessage', content: [{ type: 'text', text: 'theirs' }] }, { thread_id: 'else' }); }
    if (n % 9 === 0) item({ type: 'ContextCompaction' });
    say('event_msg', n % 11 ? { type: 'task_complete', duration_ms: 900, time_to_first_token_ms: 80 } : { type: 'turn_aborted', reason: 'interrupted' });
  }
  return out;
})();

test('a Codex log read in pieces, and saved and opened between them, says what the whole says', () => {
  const whole = parseRollout(codexLog), pick = seeded(7);
  for (let round = 0; round < 30; round++) {
    const got = new Map(), gone = new Set();
    let r = makeRollout();
    for (let at = 0; at < codexLog.length;) {
      let to = codexLog.indexOf('\n', at + pick(4000)) + 1 || codexLog.length;
      if (to < codexLog.length && pick(3) === 0) to--;
      const x = r.feed(codexLog.slice(at, to)); at = to;
      for (const k of x.gone) { gone.add(k); got.delete(k); }
      for (const kind of ['prompts', 'reqs', 'steps', 'lines', 'compactions', 'turns', 'aborts']) for (const q of x[kind]) got.set(q.key, [kind, JSON.stringify(q)]);
      if (pick(2)) r = makeRollout(again(r.keep()));
    }
    const want = new Map(['prompts', 'reqs', 'steps', 'lines', 'compactions', 'turns', 'aborts'].flatMap((kind) => whole[kind].map((q) => [q.key, [kind, JSON.stringify(q)]])));
    for (const [k, v] of want) assert.deepEqual(got.get(k), v, k);
    for (const k of got.keys()) assert.ok(want.has(k) || (k.includes(':up:') && r.replaced({})), k);
    const kept = v8.serialize(r.keep()).toString('latin1'); assert.ok(!kept.includes(SECRET) && !kept.includes('/x/y'), 'no words in it');
    assert.deepEqual([...gone].sort(), [...new Set(whole.gone)].sort());
    assert.deepEqual(r.session(), whole.session);
  }
});

test('a growing Codex log is read from where it was left; a rewritten one again from its start', async () => {
  const dir = temp('places-codex');
  const lines = codexLog.trimEnd().split('\n'), at = (i) => Date.parse(JSON.parse(lines[Math.min(i, lines.length) - 1]).timestamp), last = at(lines.length);
  mock.timers.enable({ apis: ['Date'], now: at(1) });
  try {
    const a = await reader(path.join(dir, 'a')), file = path.join(dir, 'a', 'codex', 'sessions', 'rollout-1.jsonl');
    const step = Math.ceil(lines.length / 12), read = [];
    for (let i = 0; i < lines.length; i += step) { fs.appendFileSync(file, lines.slice(i, i + step).join('\n') + '\n'); mock.timers.setTime(at(i + step) + 1000); const st = a.bf.run(); assert.equal(st.error, null); read.push(st.bytesRead); }
    assert.equal(read.reduce((x, y) => x + y, 0), fs.statSync(file).size, 'every byte once');
    mock.timers.tick(2 * MIN); a.bf.run();
    const b = await reader(path.join(dir, 'b')); fs.copyFileSync(file, path.join(dir, 'b', 'codex', 'sessions', 'rollout-1.jsonl')); b.bf.run();
    assert.ok(rows(a.store.db).length > 200); assert.deepEqual(rows(a.store.db), rows(b.store.db));
    const size = fs.statSync(file).size;
    fs.writeFileSync(file, lines.slice(0, 1).join('\n') + '\n' + codexLog.slice(lines[0].length + 1).replace(/\n$/, ' \n') + line({ type: 'event_msg', timestamp: iso(last), payload: { type: 'task_started' } }));
    assert.equal(a.bf.run().bytesRead, fs.statSync(file).size, 'the same file with other contents'); assert.ok(size > 1);
    a.store.close(); b.store.close();
  } finally { mock.timers.reset(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a conversation\'s reader opened from where it was saved goes on as if it never stopped', () => {
  const dir = temp('places-parser'), file = path.join(dir, 's.jsonl');
  try {
    const next = claude(Date.parse('2026-12-01T10:00:00Z')), text = Array.from({ length: 24 }, () => next('s')).join(''); fs.writeFileSync(file, text);
    const lines = text.trimEnd().split('\n').map((l) => l + '\n'), said = (p, x) => again({ reqs: [...x.reqs].map((k) => p.reqs.get(k)), results: x.results.map((r) => [r, p.uses.get(r.id), p.began.get(r.id), p.bgDone.get(r.bg)]), prompts: [...x.prompts].map((k) => p.prompts.get(k)),
      states: [...x.states].map((k) => p.states.get(k)), totals: [...x.totals].map((k) => p.totals.get(k)), tasks: x.bgDone.filter((k) => p.background.has(k)).map((k) => [p.bgDone.get(k), p.background.get(k), p.uses.get(p.background.get(k)?.id)]), lines: x.lines, signals: x.signals });
    for (let cut = 1; cut < lines.length; cut += 5) {
      const p = makeTranscriptParser(); p.feed(lines.slice(0, cut).join(''));
      const kept = again(p.keep()), rest = lines.slice(cut).join(''), from = Buffer.byteLength(lines.slice(0, cut).join(''));
      assert.ok(kept.kept.uses.size <= 5 && kept.kept.reqs.size <= 1 && kept.kept.states.size <= 1 && kept.kept.background.size <= 5 && kept.kept.bgDone.size <= 2, `only what is still open, cut at ${cut}: ${['uses', 'reqs', 'states', 'background', 'bgDone'].map((k) => kept.kept[k].size)}`);
      assert.ok(!JSON.stringify(kept, (k, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v)).includes(SECRET), 'no words in it');
      for (const q of kept.queued) assert.ok(text.slice(q.at).startsWith('{"type":"queue-operation"'), 'a waiting message is kept as its place in the log');
      const q = makeTranscriptParser({ ...kept, queued: kept.queued.map((w) => [waitKey(JSON.parse(text.slice(w.at, text.indexOf('\n', w.at)))), w]) });
      assert.deepEqual(said(q, q.feed(rest, from)), said(p, p.feed(rest, from)), `cut at ${cut}`);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a log read across many restarts, with answers, tasks and results still open at each, gives the rows of one reading', async () => {
  const dir = temp('places-many'), start = Date.now() - 6 * 3600_000;
  mock.timers.enable({ apis: ['Date'], now: start });
  try {
    const next = claude(start, 30_000), file = path.join(dir, 'a', 'projects', 'p', 's.jsonl'), a = path.join(dir, 'a');
    let r = await reader(a), sizes = [], n = 0, read = 0;
    for (let i = 0; i < 9; i++) {
      const lines = Array.from({ length: 45 }, () => next('s')).join('').trimEnd().split('\n'), cut = lines.length - 1 - (i % 6), last = (list) => Date.parse(list.map((l) => JSON.parse(l).timestamp).filter(Boolean).at(-1));
      const side = lines.flatMap((l, k) => { const x = JSON.parse(l); return x.type === 'assistant' && k % 4 ? [l, JSON.stringify({ ...x, isSidechain: true, agentId: `a${k % 3}`, requestId: `${x.requestId}-${k % 3}`, message: { ...x.message, content: [{ type: 'tool_use', id: `side${n++}`, name: 'Grep', input: {} }] } })] : [l]; });
      for (const part of [side.slice(0, cut), side.slice(cut)]) { fs.appendFileSync(file, part.join('\n') + '\n'); mock.timers.setTime(last(part) + 1000); const st = r.bf.run(); assert.equal(st.error, null); read += st.bytesRead; r.store.close(); r = await reader(a); }
      sizes.push(r.store.db.prepare('SELECT length(state) n FROM backfill_places').get().n);
    }
    mock.timers.tick(5 * MIN); assert.equal(r.bf.run().error, null);
    const b = await reader(path.join(dir, 'b')); fs.copyFileSync(file, path.join(dir, 'b', 'projects', 'p', 's.jsonl')); b.bf.run();
    assert.ok(rows(b.store.db).length > 1000); assert.deepEqual(rows(r.store.db), rows(b.store.db));
    assert.ok(read < 2 * fs.statSync(file).size, `${read} read of ${fs.statSync(file).size}`);
    assert.ok(sizes.at(-1) < 3 * sizes[0], `nine times the log, ${sizes.join(' ')} bytes kept`);
    r.store.close(); b.store.close();
  } finally { mock.timers.reset(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('after a restart only what was added is read, with the same rows; a changed file is read again from its start', async () => {
  const dir = temp('places-restart'), start = Date.now() - 3600_000;
  mock.timers.enable({ apis: ['Date'], now: start });
  try {
    const next = claude(start, 30_000), file = path.join(dir, 'a', 'projects', 'p', 's.jsonl');
    let r = await reader(path.join(dir, 'a'));
    fs.writeFileSync(file, Array.from({ length: 120 }, () => next('s')).join(''));
    const size = fs.statSync(file).size;
    assert.ok(size > 3e6); r.bf.run();
    const state = r.store.db.prepare('SELECT state FROM backfill_places').all();
    assert.equal(state.length, 1);
    const kept = zlib.zstdDecompressSync(state[0].state);
    for (const enc of ['latin1', 'utf16le']) assert.ok(!kept.toString(enc).includes(SECRET) && !kept.toString(enc).includes('/x/y'), 'counts, names and times only');
    fs.appendFileSync(file, next('s') + next('s')); mock.timers.tick(5 * MIN);
    r.store.close(); r = await reader(path.join(dir, 'a'));
    let st = r.bf.run();
    assert.equal(st.error, null); assert.ok(st.bytesRead < size / 20, `${st.bytesRead} of ${size}`);
    const b = await reader(path.join(dir, 'b')); fs.copyFileSync(file, path.join(dir, 'b', 'projects', 'p', 's.jsonl')); b.bf.run();
    assert.deepEqual(rows(r.store.db), rows(b.store.db)); b.store.close();

    const text = fs.readFileSync(file, 'utf8');
    const open = async (change) => { r.store.close(); change(); r = await reader(path.join(dir, 'a')); st = r.bf.run(); assert.equal(st.error, null); return st.bytesRead; };
    assert.equal(await open(() => fs.writeFileSync(file, text.replace('"2.1.0"', '"2.1.1"') + next('s'))), fs.statSync(file).size, 'another beginning');
    assert.equal(await open(() => { fs.writeFileSync(`${file}.x`, fs.readFileSync(file, 'utf8') + next('s')); fs.renameSync(`${file}.x`, file); }), fs.statSync(file).size, 'another file under the name');
    assert.equal(await open(() => fs.truncateSync(file, text.indexOf('\n', 2e6) + 1)), fs.statSync(file).size, 'a shorter file');
    assert.equal(await open(() => { const db = openDb(path.join(dir, 'a', 'u.db')).db; db.exec("UPDATE backfill_places SET v = '15.1'"); db.close(); fs.appendFileSync(file, next('s')); }), fs.statSync(file).size, 'another version of the reader');
    await open(() => { const db = openDb(path.join(dir, 'a', 'u.db')).db; db.exec("UPDATE backfill_places SET state = x'00'"); db.close(); fs.appendFileSync(file, next('s')); });
    assert.equal(st.bytesRead, fs.statSync(file).size, 'a broken place');
    r.store.close();
  } finally { mock.timers.reset(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the conversation list opened from its saved places is the same list; the file holds no titles or folders', async () => {
  const dir = temp('places-scan'), home = path.join(dir, 'home'), logs = path.join(home, '.claude', 'projects', '-x-y'), placesFile = path.join(dir, 'scan-places');
  try {
    const next = claude(Date.now() - 3600_000, 30_000); fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(logs, 's.jsonl'), Array.from({ length: 100 }, () => next('s')).join(''));
    const run = (id, p) => new Promise((ok, bad) => { import('node:child_process').then(({ execFile }) => execFile(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs'; let n = 0; const rs = fs.readSync; fs.readSync = (...a) => { const k = rs(...a); n += k; return k; };
      const { scan } = await import(${JSON.stringify(new URL('../companion/scan.js', import.meta.url).href)});
      const r = scan({ home: ${JSON.stringify(home)}, env: { PATH: '' }, now: ${NOW}, placesFile: ${JSON.stringify(p)} }); console.log(JSON.stringify([n, r.sessions, r.daily, r.places]));`], (e, out) => (e ? bad(e) : ok(JSON.parse(out))))); });
    const NOW = Date.now();
    const [first] = await run(1, placesFile);
    fs.appendFileSync(path.join(logs, 's.jsonl'), next('s'));
    const [read, ...got] = await run(2, placesFile), [all, ...want] = await run(3, null);
    assert.deepEqual(got, want); assert.equal(want[0].length, 1); assert.equal(want[0][0].title, 'Title 16');
    assert.ok(first > 2.9e6 && all > 2.9e6 && read < all / 5, `${read} of ${all}`);
    const kept = zlib.zstdDecompressSync(fs.readFileSync(placesFile));
    for (const enc of ['latin1', 'utf16le']) for (const w of ['Title 1', '/x/y', SECRET, 's.jsonl']) assert.ok(!kept.toString(enc).includes(w), w);
    assert.equal(fs.statSync(placesFile).mode & 0o777, 0o600);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a long line is read whole, a step at a time, and no byte of the rest twice', () => {
  const dir = temp('places-lines'), file = path.join(dir, 'l.jsonl');
  try {
    const list = [3e5, 8e5, 3.4e6, 10, 2.2e6, 5].map((n, i) => line({ i, p: 'é'.repeat(n) })); fs.writeFileSync(file, list.join(''));
    const was = fs.readSync; let read = 0; mock.method(fs, 'readSync', (...a) => { const k = was(...a); read += k; return k; });
    const f = makeFollower(() => ({})), got = [], from = []; let r;
    do r = f.read(file, fs.statSync(file), (text, s, at) => { got.push(text); from.push(at); }); while (r.more);
    mock.restoreAll();
    assert.equal(got.join(''), list.join('')); assert.equal(read, fs.statSync(file).size);
    let at = 0; got.forEach((t, i) => { assert.equal(from[i], at); at += Buffer.byteLength(t); });
  } finally { mock.restoreAll(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runs and work kept up as events come, change and go are what counting them again gives', async () => {
  const dir = temp('places-runs');
  try {
    const { db, close } = openDb(path.join(dir, 'u.db')), S = sqliteSql(db), cards = makeCardKeeper(db), cold = openDb(path.join(dir, 'cold.db')), pick = seeded(3), T0 = Date.parse('2026-12-01T09:00:00Z');
    await cards.catchUp(); await makeCardKeeper(cold.db).catchUp();
    const both = (sql) => { const list = [db, cold.db].map((d) => d.prepare(sql)); return { run: (...a) => { for (const q of list) q.run(...a); } }; }, put = both("INSERT OR REPLACE INTO events (dedupe, ts, name, user_key, session_id, tool_name, success, duration_ms, attrs_json, source) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 'transcript')");
    const names = ['user_prompt', 'api_request', 'tool_result', 'tool_result', 'api_request'], get = (t, c, d) => d.prepare(`SELECT ${c} FROM ${t} ORDER BY ${c.split(', ').map((_, i) => i + 1).join(', ')}`).all();
    const runs = (d) => get('active_run', 'user_key, session_id, org, start_ts, end_ts, n', d);
    const all = (d) => [runs(d), get('work_seg', 'user_key, session_id, kind, start_ts, end_ts, scripted', d), get('work_q', 'session_id, user_key, q, you, agent, last', d), get('work_qu', 'user_key, q, you, agent, overlap, agent_hours, peak', d)];
    let now = T0, n = 0;
    const add = (ts) => { const s = `s${pick(2)}`; put.run(`e${n++}`, ts, names[pick(5)], pick(9) ? 'u' : 'v', s, 'Bash', pick(3) ? pick(90_000) : null, JSON.stringify({ ...(pick(4) ? {} : { 'context.org': 'o' }), ...(pick(5) ? {} : { 'agent.id': 'a' }), 'prompt.source': 'typed' })); };
    for (let step = 0; step < 40; step++) {
      now += pick(12) ? pick(4 * MIN) : pick(40 * MIN);
      for (let k = 1 + pick(6); k > 0; k--) add(now + pick(5000));
      if (!pick(6)) add(now - pick(3 * 60 * MIN));
      if (!pick(8)) both('DELETE FROM events WHERE dedupe = ?').run(`e${pick(n)}`);
      if (!pick(8)) both('UPDATE events SET ts = ts + ? WHERE dedupe = ?').run(pick(9 * MIN), `e${pick(n)}`);
      await cards.drain(); await makeCardKeeper(cold.db).drain();
      assert.deepEqual(all(db), all(cold.db), `step ${step}`);
      const got = runs(db);
      db.exec('BEGIN'); sqliteRollup(db, S).runs(['s0', 's1']); assert.deepEqual(got, runs(db), `runs after step ${step}`); db.exec('ROLLBACK');
    }
    assert.ok(runs(db).length > 5 && all(db)[1].length > 50);
    for (let k = 0; k < 400; k++) add(now += 2000);
    await cards.drain();
    const kept = () => db.prepare('SELECT rowid id, kind, start_ts, end_ts FROM work_seg').all().map((x) => JSON.stringify(x)), had = new Set(kept());
    add(now += 1000); await cards.drain();
    const fresh = kept().filter((x) => !had.has(x)).length;
    assert.ok(fresh < had.size / 10, `one more event writes ${fresh} of ${had.size}`);
    cold.close();
    close?.();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('an unpacked log is handed over in pieces that end at a line', async () => {
  const { eachPiece } = await import('../collector/lines.js'), text = [5e5, 9e5, 3e6, 4, 1e6].map((n) => line({ p: 'é'.repeat(n) })).join('') + '{"last":1}', got = [];
  eachPiece(Buffer.from(text), (t) => got.push(t));
  assert.equal(got.join(''), text); assert.ok(got.length > 3 && got.slice(0, -1).every((t) => t.endsWith('\n')));
});
