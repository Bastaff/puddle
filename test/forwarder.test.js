import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { makeForwarder, ingestKey, sameKey } from '../companion/forwarder.js';
import { makeCloud } from '../companion/cloud.js';
import { parseLogs } from '../collector/otlp.js';

const settle = () => new Promise((r) => setTimeout(r, 20));

test('the forwarder sends each batch once, waits out a busy website, drops what it refuses', async () => {
  const got = [], answers = [503, 0, 200, 400, 200];
  const f = makeForwarder({ send: async (p, body, o) => { const s = answers.shift(); if (s === 0) throw Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } }); got.push([p, String(o.plain), s]); return { status: s }; }, wait: async () => {} });
  f.take('/v1/logs', Buffer.from('{"a":1}'));
  f.take('/v1/metrics', Buffer.from('{"b":1}'));
  f.take('/v1/logs', zlib.gzipSync(Buffer.from('{"c":1}')), { encoding: 'gzip' });
  await settle();
  assert.deepEqual(got, [['/v1/logs', '{"a":1}', 503], ['/v1/logs', '{"a":1}', 200], ['/v1/metrics', '{"b":1}', 400], ['/v1/logs', '{"c":1}', 200]], 'retried after 503 and a dropped connection; gzip signed as its content');
  assert.deepEqual(f.stats(), { queued: 0, bytes: 0, sent: 2, dropped: 1 });
});

test('the queue is bounded: the oldest batches go first when the website is away too long', async () => {
  let open = false;
  const f = makeForwarder({ send: async () => ({ status: open ? 200 : 503 }), wait: () => new Promise((r) => setTimeout(r, 5)), maxBytes: 10 });
  for (let i = 0; i < 6; i++) f.take('/v1/logs', Buffer.from('[1]'));
  await settle();
  assert.ok(f.stats().bytes <= 10 && f.stats().dropped >= 3);
  open = true; await new Promise((r) => setTimeout(r, 60));
  assert.equal(f.stats().queued, 0); f.close();
});

test('the local key: made once, kept private, compared in constant time', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-ingest-'));
  try {
    const k = ingestKey(dir);
    assert.match(k, /^pl_[A-Za-z0-9_-]{30,}$/); assert.equal(ingestKey(dir), k);
    assert.equal(fs.statSync(path.join(dir, 'ingest-key')).mode & 0o777, 0o600);
    assert.ok(sameKey(`Bearer ${k}`, k)); assert.ok(!sameKey('Bearer pl_nope', k)); assert.ok(!sameKey(undefined, k));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const SECRETS = ['secret prompt text', 'rm -rf /secret/path', 'secret output', 'ENOENT: /Users/x/secret.txt', 'cat /secret/file', 'deep secret'];
const sv = (key, v) => ({ key, value: typeof v === 'number' ? { intValue: v } : { stringValue: String(v) } });
const leaky = () => ({ resourceLogs: [{ resource: { attributes: [sv('service.name', 'claude-code')] }, scopeLogs: [{ logRecords: [
  { timeUnixNano: '1797000000000000000', body: { stringValue: 'claude_code.user_prompt' }, attributes: [sv('event.name', 'user_prompt'), sv('session.id', 's1'), sv('prompt_length', 18), sv('prompt', 'secret prompt text')] },
  { timeUnixNano: '1797000000000000000', body: { stringValue: 'claude_code.tool_result' }, attributes: [sv('event.name', 'tool_result'), sv('session.id', 's1'), sv('tool_name', 'Bash'), sv('success', 'false'), sv('error_type', 'tool_error'),
    sv('tool_parameters', '{"full_command":"cat /secret/file"}'), sv('full_command', 'cat /secret/file'), sv('error', 'ENOENT: /Users/x/secret.txt'),
    { key: 'tool_info', value: { kvlistValue: { values: [sv('tool_input', 'deep secret'), sv('kind', 'shell')] } } }] },
  { timeUnixNano: '1797000000000000000', body: { stringValue: 'claude_code.api_error' }, attributes: [sv('event.name', 'api_error'), sv('session.id', 's1'), sv('status_code', 529), sv('error', 'ENOENT: /Users/x/secret.txt')] },
  { timeUnixNano: '1797000000000000000', body: { stringValue: 'claude_code.api_error' }, attributes: [sv('event.name', 'api_error'), sv('session.id', 's1'), sv('status_code', 429), sv('error', 'rate_limit_error')] },
  { timeUnixNano: '1797000000000000000', body: { stringValue: 'codex.tool_result' }, attributes: [sv('event.name', 'codex.tool_result'), sv('conversation.id', 'c1'), sv('tool_name', 'shell'), sv('call_id', 'k1'), sv('success', 'true'),
    sv('arguments', '{"command":["rm -rf /secret/path"]}'), sv('output', 'secret output'), sv('error.message', 'secret output')] },
  { timeUnixNano: '1797000000000000000', body: { stringValue: 'codex.user_prompt' }, attributes: [sv('event.name', 'codex.user_prompt'), sv('conversation.id', 'c1'), sv('prompt_length', 18), sv('prompt', 'secret prompt text')] },
] }] }] });

for (const gz of [false, true]) test(`what leaves the Mac has no prompt, command, tool arguments, output or error text (${gz ? 'gzip' : 'plain'})`, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-fwd-'));
  try {
    fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(dir, 'token'), 'jl_' + 'a'.repeat(30));
    const sent = [], signed = [];
    const signer = { enabled: false, sign: async (m, p, text) => { signed.push(Buffer.from(text).toString()); return null; }, nonce() {} };
    const fetchImpl = async (url, o) => { sent.push({ url, headers: o.headers, body: Buffer.from(o.body) }); return { status: 200, headers: { get: () => null }, arrayBuffer: async () => null }; };
    const cloud = makeCloud({ dir, env: {}, fetchImpl, signer });
    const f = makeForwarder({ send: (p, body, o) => cloud.forward(p, body, o) });
    const raw = Buffer.from(JSON.stringify(leaky()));
    f.take('/v1/logs', gz ? zlib.gzipSync(raw) : raw, { encoding: gz ? 'gzip' : null });
    f.take('/v1/logs', Buffer.from('\x0a\x02protobuf'));
    await settle();
    assert.equal(sent.length, 1, 'one batch out; the body that is not JSON stays on the Mac');
    assert.deepEqual(f.stats().dropped, 1);
    const out = sent[0].headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(sent[0].body).toString() : sent[0].body.toString();
    assert.equal(sent[0].headers['content-encoding'] || null, gz ? 'gzip' : null);
    assert.equal(sent[0].headers['content-type'], 'application/json');
    assert.equal(signed[0], out, 'signed what was sent');
    for (const s of SECRETS) assert.ok(!out.includes(s), `left the Mac: ${s}`);
    const rows = parseLogs(JSON.parse(out)), raws = parseLogs(leaky());
    assert.deepEqual(rows.map((r) => [r.dedupe, r.name, r.tool_name, r.success, r.prompt_length, r.attrs.status_code ?? null]), raws.map((r) => [r.dedupe, r.name, r.tool_name, r.success, r.prompt_length, r.attrs.status_code ?? null]), 'the website reads the same rows');
    assert.deepEqual(rows.filter((r) => r.name === 'api_error').map((r) => r.error), [null, 'rate_limit_error'], 'error kinds kept, error text dropped');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('metrics leave the Mac without text attributes', async () => {
  const got = [];
  const f = makeForwarder({ send: async (p, body, o) => { got.push(String(o.plain)); return { status: 200 }; } });
  f.take('/v1/metrics', Buffer.from(JSON.stringify({ resourceMetrics: [{ resource: { attributes: [sv('service.name', 'claude-code')] }, scopeMetrics: [{ metrics: [
    { name: 'claude_code.token.usage', sum: { dataPoints: [{ asInt: 5, attributes: [sv('type', 'output'), sv('prompt', 'secret prompt text'), sv('error', 'ENOENT: /Users/x/secret.txt')], exemplars: [{ filteredAttributes: [sv('tool_input', 'deep secret')] }] }] } }] }] }] })));
  await settle();
  assert.equal(got.length, 1);
  for (const s of SECRETS) assert.ok(!got[0].includes(s), `left the Mac: ${s}`);
  assert.ok(got[0].includes('"output"'), 'the token type stays');
});

test('an attribute Puddle does not know never leaves the Mac, whatever the event', async () => {
  const MARK = 'FAKE SECRET /Users/x/marker', got = [];
  const names = ['command_name', 'workspace.host_paths', 'server_name', 'hook_matcher', 'hook_definitions', 'body_ref', 'vcs.ref.head.name', 'user.invented', 'future_text', 'error'];
  const events = ['user_prompt', 'api_request', 'api_error', 'tool_result', 'tool_decision', 'compaction', 'hook_execution_complete', 'future_event', 'codex.user_prompt', 'codex.tool_result', 'codex.sse_event', 'codex.future_event'];
  const secret = () => names.map((k) => sv(k, MARK));
  const f = makeForwarder({ send: async (p, body, o) => { got.push(String(o.plain)); return { status: 200 }; } });
  f.take('/v1/logs', Buffer.from(JSON.stringify({ future_top: MARK, resourceLogs: [{ resource: { attributes: secret() }, scopeLogs: [{ scope: { name: 'x', attributes: secret() },
    logRecords: events.map((e) => ({ timeUnixNano: '1797000000000000000', eventName: MARK, body: { stringValue: MARK }, attributes: [sv('event.name', e), sv('session.id', 's1'), ...secret()] })) }] }] })));
  f.take('/v1/metrics', Buffer.from(JSON.stringify({ resourceMetrics: [{ resource: { attributes: secret() }, scopeMetrics: [{ metrics: [
    { name: 'claude_code.active_time.total', description: MARK, sum: { dataPoints: [{ asInt: 5, attributes: [sv('type', 'user'), ...secret()] }] } }] }] }] })));
  await settle();
  assert.equal(got.length, 2);
  for (const out of got) { assert.ok(!out.includes('FAKE')); for (const k of names) assert.ok(!out.includes(`"${k}"`), k); }
  for (const e of events) assert.ok(got[0].includes(`"${e}"`), `${e} is still sent`);
  assert.ok(got[1].includes('"user"'));
});
