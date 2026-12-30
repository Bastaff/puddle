import assert from 'node:assert/strict';
import { eventRow } from '../collector/otlp.js';
import { estimateCost } from '../collector/pricing.js';
import { union, clip } from '../collector/explain.js';

const M = 60_000, H = 60 * M, Q = 15 * M;
export const SID = 'x1', OTHER = 'x2';
export const TO = Math.floor(Date.now() / H) * H, FROM = TO - 24 * H, T0 = TO - 6 * H + 3 * M + 217;

export function explainRows(user = 'u1') {
  const out = [], at = (sid) => ({ 'user.account_uuid': user, 'session.id': sid });
  let n = 0;
  const add = (name, t, sid, a = {}) => out.push(eventRow(name, t, { ...at(sid), 'prompt.id': `${sid}-p`, ...a }));
  const call = (t, sid, a = {}) => { const u = { input_tokens: 1200 + n, output_tokens: 300 + n, cache_read_tokens: 40_000, cache_creation_tokens: 900, ...a }; add('api_request', t, sid, { request_id: `r${n++}`, model: 'claude-opus-5-5', duration_ms: 21_300, ...u, cost_usd: estimateCost(u.model || 'claude-opus-5-5', { ...u, cache_read_input_tokens: u.cache_read_tokens, cache_creation_input_tokens: u.cache_creation_tokens }, t) }); };
  const tool = (t, sid, name, ms, a = {}) => add('tool_result', t, sid, { tool_name: name, tool_use_id: `t${n++}`, success: 'true', duration_ms: ms, ...a });
  for (let i = 0; i < 9; i++) {
    const t = T0 + i * 11 * M;
    add('user_prompt', t, SID, { 'prompt.id': `a${i}`, prompt_length: 9, 'prompt.source': 'typed', ...(i === 4 ? { queued_ms: 40_000 } : {}) });
    call(t + 25_000, SID); tool(t + 70_500, SID, i % 2 ? 'Read' : 'Bash', 31_250); call(t + 95_000, SID, { model: 'claude-haiku-5-5', cache_1h: 900 });
    if (i % 3 === 0) for (let k = 0; k < 4; k++) call(t + 80_000 + k * 45_000, SID, { model: 'claude-haiku-5-5', 'agent.id': 'sub1', 'agent.name': 'Explore' });
    add('user_prompt', t + 5 * M, OTHER, { 'prompt.id': `b${i}`, prompt_length: 9, 'prompt.source': 'typed' });
    call(t + 5 * M + 60_000, OTHER, { duration_ms: 55_000 }); call(t + 60_000, OTHER, { duration_ms: 58_000 });
  }
  const t = T0 + 100 * M;
  add('user_prompt', t, SID, { 'prompt.id': 'n1', prompt_length: 9, 'prompt.source': 'notification' });
  call(t + 30_000, SID);
  tool(t + 4 * M, SID, 'Bash', 9000, { wait_ms: 150_000 });
  add('tool_decision', t + 7 * M, SID, { tool_name: 'Bash', decision: 'accept', source: 'user_temporary', tool_use_id: 'w1' });
  tool(t + 8 * M, SID, 'Bash', 3 * M, { tool_use_id: 'w1' });
  tool(t + 11 * M, SID, 'AskUserQuestion', 90_000);
  add('interrupt', t + 13 * M, SID);
  add('user_prompt', t + 45 * M, SID, { 'prompt.id': 'c1', prompt_length: 9, 'prompt.source': 'command', 'prompt.command': 1 });
  call(t + 46 * M, SID); call(t + 47 * M, SID, { query_source: 'side', duration_ms: 4000 });
  add('code_lines', t + 46 * M, SID, { added: 12, removed: 3 });
  add('code_lines', t + 46 * M + 1, SID, { added: 40, removed: 5, rebuilt: 1 });
  add('code_lines', t + 46 * M + 2, SID, { added: 7, removed_unknown: 1 });
  return out;
}
export const presence = Array.from({ length: 60 }, (_, i) => [Math.floor((T0 + 100 * M) / M) * M + i * M, i > 18 && i < 38 || i > 39 && i < 43 ? 0 : 1]);

const sum = (list) => list.reduce((a, x) => a + x, 0), close = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${why}: ${a} and ${b}`);
export async function checkExplain(q, { user = 'u1', members = [user, 'u9'] } = {}) {
  const f = { from: FROM, to: TO, members, user: null }, o = { person: user, session: SID, tz: 0 };
  const project = (await q.workTree(f, { person: user, tz: 0 })).rows[0].name, conv = (await q.workTree(f, { person: user, project, all: true, tz: 0 })).rows.find((c) => c.session === SID);
  const ser = await q.workSeries(f, { person: user, project, session: SID, tz: 0 }), all = await q.workExplain(f, o), cost = await q.workExplain(f, { ...o, part: 'cost' }), code = await q.workExplain(f, { ...o, part: 'code' });
  assert.ok(conv.minutes > 10 && conv.human > 10 && conv.cost > 0, 'the conversation has work to explain');
  assert.deepEqual([all.minutes, all.human, all.prompts, cost.cost, cost.tokens], [conv.minutes, conv.human, conv.prompts, conv.cost, conv.tokens], 'the Work tree\'s numbers');
  assert.deepEqual([code.added, code.removed], [sum(ser.l), sum(ser.r)], 'lines as in the chart');
  assert.deepEqual(code.rows.map((r) => r.word), ['exact', 'rebuilt', 'unknown']);
  assert.equal(code.rows[2].removed, null, 'removed lines nobody knows are not a zero');
  let agent = 0, human = 0, still = 0, prompts = 0, requests = 0, paid = 0;
  const reasons = new Set(), words = new Set();
  for (let at = FROM; at < TO; at += H) {
    const m = await q.workExplain(f, { ...o, at, until: at + H });
    agent += sum(m.spans.map((x) => x[2])); human += sum(m.human.map((x) => x[1] - x[0])); still += sum(m.still.map((x) => x[1] - x[0]));
    for (const x of m.still) assert.ok(union(m.human.map((y) => y.slice(0, 2))).some((y) => y[0] <= x[0] && y[1] >= x[1]), 'a pause is part of the counted human time');
    const inn = m.records.filter((x) => x.at >= at && x.at < at + H);
    prompts += inn.filter((x) => x.counted).length; requests += inn.filter((x) => x.kind === 'request').length; paid += sum(inn.map((x) => x.cost || 0));
    assert.deepEqual(union(clip(m.records.flatMap((x) => x.spans), m.from, m.to)), m.spans.map((x) => x.slice(0, 2)), 'the records cover the counted intervals exactly');
    for (const x of m.human) assert.ok(m.records.some((r) => r.act === x[2]), 'every counted window has its action');
    for (const x of m.left) { reasons.add(x[2]); const on = x[2] === 'wait' ? m.spans : m.human; assert.ok(on.every((y) => y[1] <= x[0] || y[0] >= x[1]), 'what was not counted is outside what was'); }
    for (const x of m.records) { words.add(x.word); assert.ok(Object.keys(x).every((k) => ['id', 'kind', 'at', 'spans', 'act', 'ms', 'sub', 'title', 'name', 'failed', 'wait', 'word', 'counted', 'input', 'output', 'read', 'written', 'cost', 'added', 'removed'].includes(k)), Object.keys(x).join()); }
  }
  close(agent / M, conv.minutes, 0.06, 'agent marks'); close(human / M, conv.human, 0.06, 'human marks');
  close(sum(all.qs.map((x) => x[1])) / M, conv.minutes, 0.06, 'agent quarters'); close(sum(all.qs.map((x) => x[2])) / M, conv.human, 0.06, 'human quarters');
  assert.ok(still > 3 * M - 1000 && still <= 3 * M, `the pause of 3 minutes counts and is marked: ${still}`);
  assert.equal(prompts, conv.prompts); assert.equal(requests, cost.requests); close(paid, conv.cost, 0.006, 'request costs');
  close(sum(cost.rows.flatMap((r) => r.parts.map((x) => x.cost))) + cost.side.cost, conv.cost, 0.006, 'tokens times price');
  assert.ok(cost.rows.every((r) => r.parts.every((x) => x.kind !== 'reported')), 'the price table explains every cent');
  assert.equal(cost.side.n, 1);
  assert.ok(cost.rows.some((r) => r.parts.some((x) => x.kind === 'write1h')) && cost.rows.some((r) => r.parts.some((x) => x.kind === 'write5')));
  for (const k of ['wait', 'away', 'other']) assert.ok(reasons.has(k), k);
  for (const k of ['typed', 'command', 'notification', 'approved']) assert.ok(words.has(k), k);
  assert.ok(all.left.wait >= 150_000 && all.auto === 1 && all.left.shared > 0);
  assert.equal(await q.workExplain(f, { ...o, person: null }), null);
  assert.equal(await q.workExplain(f, { ...o, person: 'u9' }), null, 'another person\'s key opens nothing');
  assert.equal(await q.workExplain({ ...f, members: ['u9'] }, o), null, 'outside the members');
}
