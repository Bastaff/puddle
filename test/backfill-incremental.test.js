import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openDb } from '../collector/db.js';

const T0 = Date.now() - 3 * 3600_000;
const iso = (t) => new Date(t).toISOString();
function transcript(seed = 1) {
  let x = seed; const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const out = []; let t = T0;
  for (let p = 0; p < 40; p++) {
    const sid = p < 30 ? 's1' : 's2', pid = `p${p}`;
    out.push({ type: 'user', sessionId: sid, promptId: pid, timestamp: iso((t += 1000)), version: '2.1.0', entrypoint: 'cli', message: { role: 'user', content: rnd() < 0.5 ? `привет мир ${p} — ünïcödé ✓` : [{ type: 'text', text: 'hello '.repeat(p + 1) }] } });
    for (let k = 0; k < 6; k++) {
      const rid = `req_${p}_${k}`, tu = `tu_${p}_${k}`;
      out.push({ type: 'assistant', sessionId: sid, requestId: rid, timestamp: iso((t += 300)), message: { model: 'claude-sonnet-5-5', content: [{ type: 'thinking' }], usage: { input_tokens: 3, output_tokens: 5 } } });
      out.push({ type: 'assistant', sessionId: sid, requestId: rid, timestamp: iso((t += 300)), message: { model: 'claude-sonnet-5-5', content: [{ type: 'tool_use', id: tu, name: k % 2 ? 'Bash' : 'Edit', input: k % 2 ? { command: 'secret' } : { old_string: 'a\nb', new_string: 'a\n' + 'c\n'.repeat(k + 1) } }], usage: { input_tokens: 3, output_tokens: 40 + k, cache_read_input_tokens: 1000 * k } } });
      if (rnd() < 0.3) out.push({ type: 'cost-state', sessionId: sid, totalLinesAdded: p * 10 + k, totalLinesRemoved: p + k });
      out.push({ type: 'user', sessionId: sid, promptId: pid, timestamp: iso((t += 400)), permissionDecision: { decision: rnd() < 0.9 ? 'accept' : 'reject', source: rnd() < 0.5 ? 'config' : 'user_temporary' },
        message: { content: [{ type: 'tool_result', tool_use_id: tu, is_error: rnd() < 0.1, content: 'out '.repeat(Math.floor(rnd() * 200)) }] } });
    }
  }
  return out.map((r) => JSON.stringify(r)).join('\n') + '\n';
}

async function reader(dir) {
  fs.mkdirSync(path.join(dir, 'projects', 'proj'), { recursive: true });
  process.env.CLAUDE_CONFIG_DIR = dir; process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
  const { makeBackfill } = await import('../collector/backfill.js?inc=' + Math.random());
  const store = openDb(path.join(dir, 'u.db'));
  return { store, bf: makeBackfill(store.db, { home: dir, notify() {}, log() {} }), file: path.join(dir, 'projects', 'proj', 's.jsonl') };
}
const rows = (store) => store.db.prepare(`SELECT dedupe, ts, name, user_key, session_id, prompt_id, tool_name, success, model, input_tokens, output_tokens,
  cache_read, cache_creation, cost_usd, prompt_length, decision, attrs_json FROM events ORDER BY dedupe`).all();

test('a log read in pieces gives exactly what reading it whole gives', async () => {
  const text = Buffer.from(transcript());
  const dirs = [];
  try {
    const whole = await reader(dirs[dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-inc-a-'))) - 1]);
    fs.writeFileSync(whole.file, text); whole.bf.run();
    const want = rows(whole.store);
    assert.ok(want.length > 500, 'the log gives plenty of rows');
    assert.ok(want.filter((r) => r.name === 'code_lines').length > 80, 'and lines for its edits');

    for (const seed of [1, 2, 3]) {
      const inc = await reader(dirs[dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-inc-b-'))) - 1]);
      let x = seed * 7919, at = 0, reads = 0, bytes = 0;
      while (at < text.length) {
        const n = 1 + ((x = (x * 48271) % 2147483647) % 9000);
        fs.appendFileSync(inc.file, text.subarray(at, at + n)); at += n;
        const st = inc.bf.run(); reads++; bytes += st.bytesRead;
      }
      inc.bf.run();
      assert.deepEqual(rows(inc.store), want, `seed ${seed}: same rows after ${reads} reads`);
      assert.ok(bytes <= text.length * 1.2, `each byte read about once (${bytes} of ${text.length})`);
      assert.equal(inc.bf.run().bytesRead, 0);
      inc.store.close();
    }
    whole.store.close();
  } finally { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
});

test('a log that was replaced or got shorter is read again from the start; fresh work is counted once it settles', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-inc-c-'));
  try {
    const r = await reader(dir);
    const text = transcript(5);
    fs.writeFileSync(r.file, text); r.bf.run();
    const before = rows(r.store).length;
    const other = transcript(9).replaceAll('"s1"', '"s9"').replaceAll('"s2"', '"s8"').replaceAll('req_', 'rq9_').replaceAll('tu_', 'tu9_').replaceAll('"p', '"q');
    fs.writeFileSync(r.file, other.slice(0, other.length / 2).replace(/[^\n]*$/, ''));
    r.bf.run();
    assert.ok(rows(r.store).length > before);
    assert.ok(rows(r.store).some((x) => x.session_id === 's9'));

    const now = Date.now();
    fs.appendFileSync(r.file, JSON.stringify({ type: 'user', sessionId: 's9', promptId: 'fresh', timestamp: iso(now), message: { role: 'user', content: 'just now' } }) + '\n');
    const st = r.bf.run();
    assert.ok(!rows(r.store).some((x) => x.prompt_id === 'fresh'), 'not yet');
    assert.ok(st.settlesAt >= now + 59_000 && st.settlesAt <= now + 61_000, 'counted a minute later');
    r.store.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a history file rewritten after it was read is counted, once; growing normally is not', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-ledger-'));
  try {
    const r = await reader(dir), text = transcript(7), half = text.slice(0, text.lastIndexOf('\n', text.length / 2) + 1);
    fs.writeFileSync(r.file, half); r.bf.run();
    fs.appendFileSync(r.file, text.slice(half.length)); fs.utimesSync(r.file, new Date(), new Date(Date.now() + 5000)); r.bf.run();
    assert.equal(r.bf.status().historyEdited, 0, 'appending is normal');
    fs.writeFileSync(r.file, text.replace('"input_tokens":3', '"input_tokens":9000')); fs.utimesSync(r.file, new Date(), new Date(Date.now() + 10_000)); r.bf.run(); r.bf.run();
    assert.equal(r.bf.status().historyEdited, 1, 'an earlier line changed: counted once');
    fs.writeFileSync(r.file, half); fs.utimesSync(r.file, new Date(), new Date(Date.now() + 20_000)); r.bf.run();
    assert.equal(r.bf.status().historyEdited, 2, 'cut short: counted');
    r.store.close?.();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a Claude Code session that hits its usage limit records which window and when it resets', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-limits-'));
  try {
    const r = await reader(dir), t = Date.now() - 60_000, reset = Math.floor(Date.now() / 1000) + 3600;
    const hit = (kind, at) => JSON.stringify({ type: 'assistant', sessionId: 's9', timestamp: new Date(at).toISOString(), isApiErrorMessage: true, apiError: 'usage_limit_reached', error: 'rate_limit',
      quotaLimits: { status: 'rejected', resetsAt: reset, rateLimitType: kind }, message: { model: '<synthetic>', content: [{ type: 'text', text: 'limit' }] } });
    fs.writeFileSync(r.file, [hit('five_hour', t - 1000), hit('five_hour', t), hit('seven_day', t)].join('\n') + '\n'); r.bf.run();
    assert.deepEqual(r.bf.status().limitHits.map((h) => [h.kind, h.ts, h.resets]), [['five_hour', t, reset * 1000], ['seven_day', t, reset * 1000]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a full re-read in short slices finishes logs bigger than one piece, and gives what one pass gives', async () => {
  const dirs = [];
  try {
    const make = async (opts) => {
      const dir = dirs[dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-inc-f-'))) - 1];
      fs.mkdirSync(path.join(dir, 'projects', 'proj'), { recursive: true });
      for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(dir, 'projects', 'proj', `s${i}.jsonl`), transcript(i + 1).replaceAll('"s1"', `"a${i}"`).replaceAll('"s2"', `"b${i}"`).replaceAll('"promptId":"p', `"promptId":"f${i}p`).replaceAll('req_', `req${i}_`).replaceAll('tu_', `tu${i}_`));
      process.env.CLAUDE_CONFIG_DIR = dir; process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
      const { makeBackfill } = await import('../collector/backfill.js?inc=' + Math.random());
      const store = openDb(path.join(dir, 'u.db'));
      return { store, bf: makeBackfill(store.db, { home: dir, notify() {}, log() {}, ...opts }) };
    };
    const whole = await make({});
    whole.bf.run({ full: true });
    const want = rows(whole.store);
    assert.equal(want.filter((r) => r.name === 'user_prompt').length, 240);

    const sliced = await make({ chunk: 4096 });
    let st, slices = 0;
    const real = Date.now, began = real(); let tick = 0;
    Date.now = () => began + (tick += 1);
    try { do { st = sliced.bf.run({ full: slices === 0, budgetMs: 12 }); slices++; } while (st.more && slices < 4000); } finally { Date.now = real; }
    assert.ok(!st.more, `the re-read ends (stopped after ${slices} slices)`);
    for (let i = 0; i < 400; i++) sliced.bf.run();
    assert.deepEqual(rows(sliced.store), want);
  } finally { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
});

test('a re-read for a newer reader that is cut off by a restart carries on after it, until every log is read again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-inc-r-'));
  try {
    fs.mkdirSync(path.join(dir, 'projects', 'proj'), { recursive: true });
    let size = 0;
    for (let i = 0; i < 6; i++) { const t = transcript(i + 1).replaceAll('"s1"', `"a${i}"`).replaceAll('"s2"', `"b${i}"`).replaceAll('"promptId":"p', `"promptId":"f${i}p`).replaceAll('req_', `req${i}_`).replaceAll('tu_', `tu${i}_`); size += Buffer.byteLength(t); fs.writeFileSync(path.join(dir, 'projects', 'proj', `s${i}.jsonl`), t); }
    process.env.CLAUDE_CONFIG_DIR = dir; process.env.CODEX_HOME = path.join(dir, 'codex'); process.env.ANTIGRAVITY_HOME = path.join(dir, 'antigravity');
    const open = async () => { const { makeBackfill } = await import('../collector/backfill.js?inc=' + Math.random()); const store = openDb(path.join(dir, 'u.db')); return { store, bf: makeBackfill(store.db, { home: dir, notify() {}, log() {}, chunk: 4096 }) }; };
    const first = await open();
    for (let i = 0; i < 400; i++) first.bf.run();
    const want = rows(first.store);
    assert.equal(first.bf.run().bytesRead, 0, 'everything is read');
    first.store.db.prepare("UPDATE meta SET value = '1' WHERE key = 'backfill_version'").run();
    const real = Date.now, began = real(); let tick = 0, read = 0;
    Date.now = () => began + (tick += 1);
    try {
      read += first.bf.run({ budgetMs: 12 }).bytesRead;
      first.store.close();
      const second = await open();
      let st, slices = 0;
      do { st = second.bf.run({ budgetMs: 12 }); read += st.bytesRead; slices++; } while (st.more && slices < 4000);
      Date.now = real;
      for (let i = 0; i < 400; i++) read += second.bf.run().bytesRead;
      assert.ok(read >= size, `every log is read again (${read} of ${size} bytes)`);
      assert.deepEqual(rows(second.store), want);
      assert.equal(second.bf.run().bytesRead, 0, 'and then it rests');
      second.store.close();
    } finally { Date.now = real; }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
