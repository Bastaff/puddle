import assert from 'node:assert/strict';
import { eventRow } from '../collector/otlp.js';
import { makeQueries } from '../collector/queries.js';
import { readCard } from '../collector/cards/index.js';

const M = 60_000, H = 60 * M, DAY = 24 * H, T0 = Date.parse('2026-03-02T09:05:00Z');
export const KINDS = [
  ['typed', { 'prompt.source': 'typed' }, 100, true],
  ['typedcmd', { 'prompt.source': 'typed', 'prompt.command': 1 }, 50, true],
  ['typedlong', { 'prompt.source': 'typed' }, 300, true],
  ['old', { recovered_from: 'session log' }, 60, true],
  ['picture', { 'prompt.source': 'typed', images: 1 }, 0, true],
  ['unknown', {}, 90, true],
  ['oldcommand', { 'prompt.command': 1 }, 9000, false],
  ['newcommand', { 'prompt.source': 'command', 'prompt.command': 1 }, 9000, false],
  ...['notification', 'host', 'sdk', 'subagent', 'peer', 'coordinator', 'scheduled', 'output', 'other'].map((k) => [k, { 'prompt.source': k }, 9000, false]),
];
const ASKED = KINDS.filter((k) => k[3]).length;

function events() {
  const rows = [];
  for (const [d, kinds] of [[0, KINDS], [1, KINDS.slice(0, 1).concat(KINDS.slice(ASKED))], [2, KINDS.slice(ASKED)]]) kinds.forEach(([k, a, len], i) => {
    const t = T0 + d * DAY + i * 5 * M, who = { 'user.account_uuid': 'u1', 'session.id': `s${d}`, 'prompt.id': `${d}-${k}` };
    rows.push(eventRow('user_prompt', t, { ...who, ...a, prompt_length: len, 'prompt.mode': 'default' }),
      eventRow('api_request', t + 1000, { ...who, request_id: `r${d}-${k}`, model: 'claude-sonnet-5-5', input_tokens: 100, output_tokens: 20, cost_usd: 0.01 }),
      eventRow('tool_result', t + 2000, { ...who, tool_use_id: `t${d}-${k}`, tool_name: 'Bash', success: 'true' }));
  });
  return rows;
}

const pair = (d) => [d.day, d.prompts, d.tools];
const plain = (x) => JSON.parse(JSON.stringify(x));

async function check(S) {
  const f = { from: T0 - H, to: T0 + 3 * DAY, user: null }, now = T0 + 3 * DAY, user = (await S.one(`SELECT user_key FROM users`)).user_key;
  const q = { from: f.from, to: f.to, tz: 0, now, members: [user], user: null }, all = 3 * KINDS.length - 2 * ASKED + 1, asked = ASKED + 1;
  const t = (await readCard(S, 'totals', q)).people[0];
  assert.equal(t.prompts, asked);
  assert.equal(t.avgPrompt, Math.round((100 + 50 + 300 + 60 + 0 + 90 + 100) / 7));
  assert.equal(t.autonomy, all / asked);
  assert.equal(t.toolsPerPrompt, all / asked);
  assert.deepEqual([t.sessions, t.activeDays, t.tools, t.requests], [3, 3, all, all], 'everything else counts every row');

  const p = await readCard(S, 'prompts', q);
  assert.deepEqual([p.people[0].runs.prompts, p.people[0].runs.smooth, p.promptTraits.n, p.promptTraits.known], [asked, asked, asked, asked]);
  assert.deepEqual([p.promptTraits.len, p.promptTraits.image, (await S.one(`SELECT MIN(len_b) b FROM card_prompts_v6 WHERE len = 0`)).b], [[3, 4, 0, 0, 0], 1, 0]);
  assert.deepEqual([p.promptTraits.command, p.promptTraits.sent, p.promptTraits.scheduled, p.promptTraits.opener], [7, asked + 6, 3, 2]);
  assert.equal(p.people[0].tasks.mainCalls, all, 'cost and calls keep every row');
  const idle = await readCard(S, 'totals', { ...q, from: T0 + 2 * DAY - H });
  assert.deepEqual([idle.people[0].prompts, idle.people[0].autonomy, idle.people[0].avgPrompt], [0, null, null]);
  assert.equal((await readCard(S, 'prompts', { ...q, from: T0 + 2 * DAY - H })).promptTraits, null);

  const raw = makeQueries(S, { now: () => now, fast: () => false }), sum = makeQueries(S, { now: () => now, rollup: () => true });
  const mine = { ...f, members: [user] }, want = [['2026-03-02', ASKED, KINDS.length], ['2026-03-03', 1, KINDS.length - ASKED + 1], ['2026-03-04', 0, KINDS.length - ASKED]];
  for (const [name, w] of [['events', raw], ['cards', sum]]) {
    assert.deepEqual((await w.days(mine, 0)).map(pair), want, name);
    assert.deepEqual((await w.teamDaily(mine, 0)).daily.map(pair), want, name);
    assert.deepEqual((await w.days({ ...mine, from: T0 + M }, 0)).map(pair)[0], ['2026-03-02', ASKED - 1, KINDS.length - 1], `${name}: a window that starts inside a quarter`);
    const person = (await w.person(mine, 0, user)).person;
    assert.deepEqual([person.prompts, person.avgPrompt, person.autonomy, person.toolsPerPrompt, person.runs.prompts, person.sessions], [t.prompts, t.avgPrompt, t.autonomy, t.toolsPerPrompt, asked, 3], name);
    assert.equal((await w.team({ ...mine, from: T0 + DAY - H, to: T0 + 2 * DAY - H }, 0)).people[0].prev.prompts, ASKED, `${name}: the days before`);
    assert.deepEqual((({ n, len, opener, command, sent, scheduled }) => ({ n, len, opener, command, sent, scheduled }))(plain((await w.person(mine, 0, user)).promptTraits)), { n: asked, len: [3, 4, 0, 0, 0], opener: 2, command: 7, sent: asked + 6, scheduled: 3 }, name);
    assert.equal((await w.summary(mine)).prompts, asked, name);
    assert.equal((await w.timeseries(mine)).prompts.reduce((a, r) => a + r.n, 0), asked, name);
    assert.equal((await w.prompts(mine)).length, asked, name);
    assert.equal((await w.workSeries(mine, { person: user })).p.reduce((a, n) => a + n, 0), asked, name);
    const per = { s0: ASKED, s1: 1, s2: 0 }, cents = (n) => Math.round(n) / 100;
    const tree = await w.workTree(mine, { person: user, project: 'web' });
    assert.deepEqual(Object.fromEntries(tree.rows.map((r) => [r.session, r.prompts])), per, name);
    const list = await w.work(mine);
    assert.deepEqual(Object.fromEntries(list.rows.map((r) => [r.session_id, r.prompts])), per, `${name}: the list of conversations`);
    assert.equal(cents(list.rows.reduce((a, r) => a + r.cost, 0) * 100), cents(all), `${name}: spend keeps every row`);
    const pj = await w.project(mine, 'web');
    assert.deepEqual([pj.totals.prompts, pj.prompts.length, pj.people[0].prompts, pj.totals.cost, pj.people[0].cost, pj.totals.perPrompt], [asked, asked, asked, cents(all), cents(all), 0.01], `${name}: a project`);
    assert.deepEqual(Object.fromEntries(pj.conversations.map((c) => [c.session_id, c.prompts])), per, `${name}: its conversations`);
    assert.deepEqual(pj.prompts.map((p) => p[0]), [0, 5, 10, 15, 20, 25].map((m) => T0 + m * M).concat(T0 + DAY), `${name}: only what the person sent is a prompt row`);
    assert.equal((await w.team(mine, 0)).projects[0].series.length, asked, `${name}: the project's chart`);
    assert.equal((await w.users(mine)).find((u) => u.user_key === user).prompts, asked, name);
    assert.equal((await w.insights(mine)).promptLengths.length, asked, name);
    const line = await w.timeline(mine, 0, 0), n = (rows) => rows.reduce((a, r) => a + Number(r.prompts), 0);
    assert.deepEqual([n(line.buckets), n(line.sessions)], [asked, asked], name);
    const feed = await w.feed(mine, 1000);
    assert.deepEqual([feed.filter((r) => r.asked).length, feed.filter((r) => r.name === 'user_prompt').length], [asked, all], `${name}: live rows say which prompts to count`);
  }
}

async function contexts(S) {
  await S.exec(`CREATE TABLE IF NOT EXISTS session_contexts (session_id TEXT, account_id TEXT NOT NULL, agent TEXT, repo TEXT, folder TEXT, source TEXT, ts BIGINT NOT NULL, title TEXT, branch TEXT, PRIMARY KEY (session_id, account_id))`);
  for (const u of ['u1', 'u2']) for (let d = 0; d < 5; d++) await S.run(`INSERT INTO session_contexts (session_id, account_id, agent, folder, ts) VALUES (?, ?, 'claude-code', 'web', ?) ON CONFLICT DO NOTHING`, [`s${d}`, u, T0]);
}

const stuckEvents = () => [['a', 'typed'], ['b', 'typed'], ['c', 'notification'], ['d', 'subagent'], ['e', 'host']].flatMap(([k, src], i) => {
  const t = T0 + i * 20 * M, who = { 'user.account_uuid': 'u1', 'session.id': 'k', 'prompt.id': k };
  return [eventRow('user_prompt', t, { ...who, 'prompt.source': src, prompt_length: 5 }),
    ...[1, 2, 3, 4, 5].map((n) => eventRow('tool_result', t + n * 1000, { ...who, tool_use_id: `${k}${n}`, tool_name: 'Bash', success: 'false' }))];
});
async function checkStuck(S) {
  const now = T0 + 3 * H, user = (await S.one(`SELECT user_key FROM users`)).user_key, f = { from: T0 - H, to: now, members: [user], user: null };
  const of = (p) => p.flags.find((x) => x.kind === 'stuck')?.evidence.prompts;
  const card = await readCard(S, 'flags', { ...f, tz: 0, now, limits: { people: [] } });
  assert.equal(of(card.people[0]), 2, 'the card');
  for (const rollup of [false, true]) assert.equal(of((await makeQueries(S, { now: () => now, rollup: () => rollup, fast: () => false }).team(f, 0)).people[0]), 2, `team, rollup ${rollup}`);
}

export const at = (m) => T0 + m * M, tele = (user, sid, id, m, extra = {}) => [
  eventRow('user_prompt', at(m), { 'user.account_uuid': user, 'session.id': sid, 'prompt.id': id, 'event.sequence': m, prompt_length: 40 + m, ...extra }),
  eventRow('api_request', at(m) + 1000, { 'user.account_uuid': user, 'session.id': sid, 'prompt.id': id, request_id: `r-${user}-${m}`, query_source: 'sdk', model: 'claude-sonnet-5-5', input_tokens: 10, output_tokens: 5, cost_usd: 0.01, ...(extra.agent ? { agent: extra.agent } : {}) })];
export const logged = (sid, id, m, source, { agent, key, from = 'session log', late = 0, command } = {}) => {
  const r = eventRow('user_prompt', at(m) + late, { 'user.account_uuid': 'u1', 'session.id': sid, 'prompt.id': id, prompt_length: 40 + m, recovered_from: from, ...(source ? { 'prompt.source': source } : {}), ...(command ? { 'prompt.command': 1 } : {}), ...(agent ? { agent } : {}) });
  return key ? { ...r, dedupe: key } : r;
};
export const LIVE = [...tele('u1', 's0', 'typed', 0), ...tele('u1', 's0', 'peer', 5), ...tele('u1', 's0', 'notice', 10), ...tele('u1', 's1', null, 15, { agent: 'codex' }),
  ...tele('u2', 's2', 'old1', 20), ...tele('u2', 's2', 'old2', 25)];
export const LOGS = [logged('s0', 'typed', 0, 'typed'), logged('s0', 'notice', 10, 'notification'), logged('s0', 'queued', 30, 'typed'),
  logged('s1', null, 15, 'typed', { agent: 'codex', key: 'cxp:1', from: 'codex log', late: 800 }), logged('s1', null, 35, 'subagent', { agent: 'codex', key: 'cxp:2', from: 'codex log' }),
  logged('s1', 'ag', 40, 'typed', { agent: 'antigravity', from: 'antigravity log' })];

export async function everyPlace(S, account) {
  await contexts(S);
  const now = T0 + 2 * H, user = (await S.one(`SELECT user_key FROM users WHERE account_uuid = ?`, [account])).user_key, f = { from: T0 - H, to: now, members: [user], user: null };
  const q = { ...f, tz: 0, now }, sum = (rows, k = 'prompts') => rows.reduce((a, r) => a + Number(r[k]), 0);
  const out = { totals: (await readCard(S, 'totals', q)).people[0].prompts, runs: (await readCard(S, 'prompts', q)).people[0].runs.prompts };
  for (const rollup of [false, true]) {
    const w = makeQueries(S, { now: () => now, rollup: () => rollup, fast: () => rollup }), k = rollup ? 'cards' : 'events';
    const person = (await w.person(f, 0, user)).person, team = await w.team(f, 0), line = await w.timeline(f, 0, 0), pj = await w.project(f, 'web');
    Object.assign(out, { [`${k} summary`]: (await w.summary(f)).prompts, [`${k} timeseries`]: sum((await w.timeseries(f)).prompts, 'n'), [`${k} days`]: sum(await w.days(f, 0)), [`${k} teamDaily`]: sum((await w.teamDaily(f, 0)).daily),
      [`${k} person`]: person.prompts, [`${k} person runs`]: person.runs.prompts, [`${k} team`]: team.people[0].prompts, [`${k} users`]: sum(await w.users(f)), [`${k} list`]: (await w.prompts(f)).length,
      [`${k} insights`]: (await w.insights(f)).promptLengths.length, [`${k} timeline`]: sum(line.buckets), [`${k} timeline sessions`]: sum(line.sessions), [`${k} work chart`]: (await w.workSeries(f, { person: user })).p.reduce((a, n) => a + n, 0),
      [`${k} work tree`]: sum((await w.workTree(f, { person: user, project: 'web' })).rows), [`${k} work list`]: sum((await w.work(f)).rows), [`${k} project`]: pj.totals.prompts, [`${k} project list`]: pj.prompts.length,
      [`${k} project people`]: sum(pj.people), [`${k} project conversations`]: sum(pj.conversations), [`${k} feed`]: sum(await w.feed(f, 1000), 'asked') });
  }
  return out;
}

export const answered = (sid, id, m) => eventRow('api_request', at(m) - 10 * M, { 'user.account_uuid': 'u1', 'session.id': sid, 'prompt.id': `before-${id}`, request_id: `b-${id}`, model: 'claude-sonnet-5-5', input_tokens: 10, output_tokens: 5, cost_usd: 0.01 });
export async function person(S) {
  const now = T0 + 2 * H, user = (await S.one(`SELECT user_key FROM users WHERE account_uuid = 'u1'`)).user_key, f = { from: T0 - H, to: now, members: [user], user: null }, q = { ...f, tz: 0, now };
  const last = (await readCard(S, 'presence', q)).people[0]?.now.promptTs ?? null, you = (await readCard(S, 'time', q)).people.find((p) => p.user_key === user)?.work.you ?? 0;
  for (const rollup of [false, true]) {
    const p = (await makeQueries(S, { now: () => now, rollup: () => rollup, fast: () => rollup }).team(f, 0)).people[0];
    assert.deepEqual([p.now.promptTs, Math.round(p.work.you)], [last, you], `team, rollup ${rollup}: the last prompt and the person's time`);
  }
  return [last == null ? null : (last - T0) / M, you];
}
const OLD = [['plain', 0], ['command', 20, { command: true }], ['notice', 40, {}, 'notification']];
const oldRows = () => [...OLD.flatMap(([id, m, o, src]) => [answered('s0', id, m), logged('s0', id, m, src, o)])];
async function checkOld(S, add) {
  const every = async (n, who, when) => {
    const got = await everyPlace(S, 'u1');
    assert.deepEqual(got, Object.fromEntries(Object.keys(got).map((k) => [k, n])), when);
    assert.deepEqual(await person(S), who, when);
  };
  await every(1, [0, 10], 'only the plain row an old reader wrote; the command is the person acting');
  await add([logged('s0', 'plain', 0, 'notification')]);
  await every(0, [null, 5], 'read again: not the person');
  await add([logged('s0', 'command', 20, 'command', { command: true })]);
  await every(0, [null, 5], 'read again: still a command the person ran');
  await add(['output', 'other', 'sdk', 'host', 'subagent', 'scheduled'].flatMap((k, i) => [answered('s0', k, 70 + i * 5), logged('s0', k, 70 + i * 5, k, { command: k === 'sdk' })]));
  await every(0, [null, 5], 'no other word is the person');
  await add([logged('s0', 'late', 110, 'typed'), answered('s0', 'late', 110)]);
  await every(1, [110, 10], 'and a typed one counts in both');
}

export const CASES = [['a row from a reader before sources counts until a newer one says otherwise', oldRows, checkOld], ['every prompts number counts what the person asked, not what machines sent', events, async (S) => { await contexts(S); await check(S); }], ['a stuck flag counts the person\'s prompts', stuckEvents, checkStuck]];
export const OLD_CODEX = [tele('u1', 's1', null, 15, { agent: 'codex' }), [logged('s1', null, 15, null, { agent: 'codex', key: 'cxp:1', from: 'codex log', late: 800 })], [logged('s1', null, 15, 'subagent', { agent: 'codex', key: 'cxp:1', from: 'codex log', late: 800 })]];
