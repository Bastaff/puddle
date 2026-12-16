import { test } from 'node:test';
import assert from 'node:assert/strict';
import totals from '../collector/cards/totals.js';
import tools, { catOf } from '../collector/cards/tools.js';
import features from '../collector/cards/features.js';
import work from '../collector/cards/work.js';
import flags from '../collector/cards/flags.js';

const ev = (name, more = {}, a = {}) => ({ name, ts: 1000, a, ...more });
const sum = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
const fakeRead = (rows) => ({ all: async () => [{ user_key: 'u', ...Object.fromEntries(Object.keys(totals.columns).filter((k) => k !== 'org').map((k) => [k, sum(rows, k)])) }] });
const q = (more = {}) => ({ table: 't', tableOf: () => 't', where: () => ({ sql: '1 = 1', params: [] }), from: 0, to: 864e5, tz: 0, now: 864e5 - 1, ...more });

const DECISIONS = [
  ev('tool_decision', { decision: 'accept', tool_name: 'Bash' }, { source: 'user_temporary' }),
  ev('tool_decision', { decision: 'reject', tool_name: 'Bash' }, { source: 'user_reject' }),
  ev('tool_decision', { decision: 'accept', tool_name: 'Edit' }, { source: 'user_permanent' }),
  ev('tool_decision', { decision: 'reject', tool_name: 'Bash' }, { source: 'config' }),
  ev('tool_decision', { decision: 'reject', tool_name: 'Bash' }, { source: 'config' }),
  ev('tool_decision', { decision: 'reject', tool_name: 'Write' }, { source: 'hook' }),
  ev('tool_decision', { decision: 'accept', tool_name: 'Read' }, { source: 'config' }),
  ev('tool_decision', { decision: 'accept', tool_name: 'Read' }, { source: 'config' }),
];

test('said no stays a share of the OK requests when rules and hooks also block steps', async () => {
  const rows = totals.fold(DECISIONS);
  const p = (await totals.read(fakeRead(rows), q())).people[0];
  assert.equal(p.asks, 3);
  assert.equal(p.rejects, 1);
  assert.equal(p.blocked, 3);
  assert.equal(p.decisions, 8);
  assert.ok(p.rejects <= p.asks);
  const shares = { no: p.rejects / p.asks, auto: (p.decisions - p.asks - p.blocked) / p.decisions };
  for (const [k, v] of Object.entries(shares)) assert.ok(v >= 0 && v <= 1, `${k} = ${v}`);
  assert.equal(shares.auto, 2 / 8);
  const t = tools.fold(DECISIONS);
  assert.equal(sum(t, 'ask_rejects'), p.rejects);
  assert.equal(sum(t, 'asks'), p.asks);
});

test('plugins count every MCP call by server, the same total as the steps card', async () => {
  const calls = [
    ...Array.from({ length: 5 }, () => ev('tool_result', { tool_name: 'mcp__github__get_issue', success: 1 })),
    ...Array.from({ length: 3 }, () => ev('tool_result', { tool_name: 'mcp__claude_ai_Drive__search', success: 1 })),
    ev('tool_result', { tool_name: 'mcp__github__list_prs', success: 0 }),
    ev('tool_result', { tool_name: 'Bash', success: 1 }),
    ev('api_request', { input_tokens: 1 }, { 'mcp_server.name': 'github' }),
    ev('skill_activated', {}, { 'skill.name': 'deploy' }),
  ];
  const f = features.fold(calls);
  const mcp = f.filter((r) => r.kind === 'mcp');
  assert.deepEqual(Object.fromEntries(mcp.map((r) => [r.label, r.n])), { github: 6, claude_ai_Drive: 3 });
  assert.deepEqual(f.filter((r) => r.kind === 'skill').map((r) => [r.label, r.n]), [['deploy', 1]]);
  const steps = tools.fold(calls).filter((r) => r.tool_name && r.tool_name.startsWith('mcp__') && catOf(r.tool_name) === 'mcp');
  assert.equal(sum(mcp, 'n'), sum(steps, 'calls'));
  assert.equal(sum(totals.fold(calls), 'mcp'), sum(steps, 'calls'));
});

test('the same person, team and window shows the same flags on Team and on Me', async () => {
  const S = { all: async () => [] };
  const tasks = { a: 400_000, b: 60_000, c: 70_000, d: 80_000 };
  const read = async (name, qq) => {
    if (name === 'totals') return { people: qq.members.map((u) => ({ user_key: u, prompts: 20 })) };
    if (name === 'prompts') return { people: qq.members.map((u) => ({ user_key: u, tasks: { mainCalls: 80, rereadPerCall: tasks[u] } })) };
    return { people: [] };
  };
  const base = { table: null, tableOf: () => 't', where: () => ({ sql: '1 = 1', params: [] }), whereFor: () => ({ sql: '1 = 1', params: [] }), whereEvents: () => ({ sql: '1 = 1', params: [] }),
    from: 0, to: 864e5, tz: 0, now: 864e5, limits: { people: [] } };
  const team = ['a', 'b', 'c', 'd'];
  const onTeam = await flags.read(S, { ...base, members: team }, read);
  const onMe = await flags.read(S, { ...base, members: ['a'], team }, read);
  const kinds = (out, u) => (out.people.find((p) => p.user_key === u)?.flags || []).map((x) => x.kind).sort();
  assert.ok(kinds(onTeam, 'a').includes('longconvos'));
  assert.deepEqual(kinds(onMe, 'a'), kinds(onTeam, 'a'));
  assert.deepEqual(onMe.people.map((p) => p.user_key), ['a']);
  assert.ok(!JSON.stringify(onMe).match(/"user_key":"[bcd]"/));
});

test('work rows share the clock time of parallel conversations and add up to When', async () => {
  const sessions = [
    { user_key: 'u', session_id: 'a', repo: 'one', folder: null, title: 'A', entrypoint: 'cli' },
    { user_key: 'u', session_id: 'b', repo: 'two', folder: null, title: 'B', entrypoint: 'cli' },
    { user_key: 'u', session_id: 'c', repo: 'one', folder: null, title: 'C', entrypoint: 'cli' },
  ];
  const wq = [
    { session_id: 'a', q: 0, agent: 15, last: 100 }, { session_id: 'b', q: 0, agent: 15, last: 200 },
    { session_id: 'a', q: 900_000, agent: 10, last: 900_100 }, { session_id: 'b', q: 900_000, agent: 5, last: 900_200 }, { session_id: 'c', q: 900_000, agent: 9, last: 900_300 },
    { session_id: 'c', q: 1_800_000, agent: 12, last: 1_800_300 },
  ];
  const wqu = [{ user_key: 'u', q: 0, agent: 15 }, { user_key: 'u', q: 900_000, agent: 14 }, { user_key: 'u', q: 1_800_000, agent: 12 }];
  const S = { all: async (sql) => (sql.includes('FROM work_qu') ? wqu : sql.includes('FROM work_q') ? wq : sql.includes('session_contexts') ? sessions : sessions.map(({ user_key, session_id }) => ({ user_key, session_id }))) };
  const out = await work.read(S, q());
  const total = out.projectTime.reduce((s, p) => s + p.minutes, 0), clock = sum(wqu, 'agent');
  assert.ok(Math.abs(total - clock) <= out.projectTime.length, `${total} vs ${clock}`);
  assert.ok(sum(wq, 'agent') > clock);
});
