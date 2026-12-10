import { test } from 'node:test';
import assert from 'node:assert/strict';
import context from '../collector/cards/context.js';
import work from '../collector/cards/work.js';

const q = (more = {}) => ({ table: 't', tableOf: () => 't', where: () => ({ sql: '1 = 1', params: [] }), from: 0, to: 864e5, tz: 0, now: 864e5 - 1, ...more });

test('context counts conversations, not one per model used in a conversation', async () => {
  const S = { all: async () => [
    { user_key: 'u', session_id: 'a', model: 'claude-opus-4', used: 50_000, win: 200_000, last: 0 },
    { user_key: 'u', session_id: 'a', model: 'claude-haiku-4', used: 20_000, win: 200_000, last: 0 },
    { user_key: 'u', session_id: 'b', model: 'claude-opus-4', used: 190_000, win: 200_000, last: 0 }] };
  const out = await context.read(S, q());
  assert.equal(out.people[0].context.sessions, 2);
  assert.equal(out.people[0].context.max, 95);
});

test('work lists no project that rounds to 0 minutes', async () => {
  const S = { all: async (sql) => (sql.includes('work_q')
    ? [{ session_id: 'a', q: 0, agent: 30, last: 1000 }, { session_id: 'b', q: 0, agent: 0.3, last: 1000 }]
    : [{ user_key: 'u', session_id: 'a', repo: 'big', folder: null, title: 'A', entrypoint: 'cli' }, { user_key: 'u', session_id: 'b', repo: 'tiny', folder: null, title: 'B', entrypoint: 'cli' }]) };
  const out = await work.read(S, q());
  assert.deepEqual(out.projectTime.map((p) => [p.name, p.minutes]), [['big', 30]]);
  assert.ok(out.projectTime.every((p) => p.byPerson.every(([, m]) => m >= 1)));
});

test("a teammate's Needs a look is judged against the whole team, and lists only that person", async () => {
  const { default: flags } = await import('../collector/cards/flags.js');
  const S = { all: async (sql) => (sql.includes('app_version') ? [{ user_key: 'a', v: '2.0.10' }, { user_key: 'b', v: '2.1.40' }] : []) };
  const asked = [];
  const read = async (name, qq) => { asked.push([name, qq.members.join()]); return name === 'totals' ? { people: qq.members.map((u) => ({ user_key: u, prompts: 5 })) } : { people: [] }; };
  const base = { table: null, tableOf: () => 't', where: () => ({ sql: '1 = 1', params: [] }), whereFor: () => ({ sql: '1 = 1', params: [] }), whereEvents: () => ({ sql: '1 = 1', params: [] }), from: 0, to: 864e5, tz: 0, now: 864e5, limits: { people: [] } };
  const team = await flags.read(S, { ...base, members: ['a', 'b'] }, read);
  const alone = await flags.read(S, { ...base, members: ['a'], team: ['a', 'b'] }, read);
  const kinds = (out, u) => out.people.find((p) => p.user_key === u)?.flags.map((f) => f.kind);
  assert.deepEqual(kinds(team, 'a'), ['version']);
  assert.deepEqual(kinds(alone, 'a'), kinds(team, 'a'));
  assert.deepEqual(alone.people.map((p) => p.user_key), ['a']);
  assert.ok(asked.every(([, m]) => m === 'a,b'), JSON.stringify(asked));
});
