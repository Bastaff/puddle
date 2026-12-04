import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionSegments, workTime } from '../collector/worktime.js';

const M = 60_000, T0 = Date.parse('2026-11-25T09:00:00Z');
const at = (min) => T0 + min * M;
const prompt = (min) => ({ name: 'user_prompt', ts: at(min) });
const step = (min, extra = {}) => ({ name: 'api_request', ts: at(min), ...extra });
const busy = (from, to, every = 1) => { const out = []; for (let m = from; m <= to; m += every) out.push(step(m)); return out; };
const run = (sessions) => workTime(Object.entries(sessions).flatMap(([session, { ev, scripted }]) => sessionSegments(ev, { scripted }).map((s) => ({ ...s, session }))));

test('one prompt, a 10-minute answer, 3 minutes of reading, one more step: agent 11, you 3', () => {
  const t = run({ a: { ev: [prompt(0), ...busy(1, 10), prompt(13), step(14)] } });
  assert.equal(t.agent, 11);
  assert.equal(t.you, 3);
  assert.equal(t.both, 0);
});

test('3 sessions in parallel for an hour: 60 on the clock, 180 agent-minutes, 3 at once', () => {
  const s = (k) => ({ ev: [prompt(0), ...busy(1, 60)] });
  const t = run({ a: s(), b: s(), c: s() });
  assert.equal(t.agent, 60);
  assert.equal(t.agentHours, 180);
  assert.equal(t.peak, 3);
});

test('one subagent adds no extra agent time: the main agent only waits for it', () => {
  const t = run({ a: { ev: [prompt(0), step(2), { name: 'tool_result', tool: 'Agent', ts: at(22), dur: 20 * M }, step(25)] } });
  assert.equal(t.agent, 25);
  assert.equal(t.agentHours, 25);
});

test('3 subagents at once for 20 minutes inside a 25-minute turn: 65 agent-minutes', () => {
  const sub = (k) => ({ name: 'tool_result', tool: 'Agent', ts: at(22), dur: 20 * M });
  const t = run({ a: { ev: [prompt(0), step(2), sub(1), sub(2), sub(3), step(25)] } });
  assert.equal(t.agent, 25);
  assert.equal(t.agentHours, 25 - 20 + 60);
  assert.equal(t.peak, 3);
});

test('subagents without durations (session logs): their own request times, per subagent', () => {
  const ev = [prompt(0), step(1)];
  for (let m = 2; m <= 12; m++) ev.push(step(m, { sub: 'x' }), step(m, { sub: 'y' }));
  ev.push(step(13));
  const t = run({ a: { ev } });
  assert.equal(t.agent, 13);
  assert.equal(t.agentHours, 13 - 10 + 20);
});

test('approving a tool after 2 minutes is your time, not the agent\'s', () => {
  const t = run({ a: { ev: [prompt(0), step(1), { name: 'tool_decision', byUser: true, ts: at(3) }, { name: 'tool_result', ts: at(4), dur: M }, step(5)] } });
  assert.equal(t.you, 2);
  assert.equal(t.agent, 3);
});

test('a 40-minute gap before the next prompt is away: you 0', () => {
  const t = run({ a: { ev: [prompt(0), ...busy(1, 5), prompt(45), step(46)] } });
  assert.equal(t.you, 0);
  assert.equal(t.agent, 6);
});

test('a long gap inside an answer is a pause, not agent time', () => {
  const t = run({ a: { ev: [prompt(0), ...busy(1, 5), ...busy(20, 25)] } });
  assert.equal(t.agent, 10);
});

test('300 one-shot scripted sessions, half a minute each across an hour: agent time only', () => {
  const s = {};
  for (let i = 0; i < 300; i++) s['r' + i] = { scripted: true, ev: [prompt(i % 60), step(i % 60 + 0.5), prompt(i % 60 + 1)] };
  const t = run(s);
  assert.equal(t.you, 0);
  assert.equal(t.agent, 30);
  assert.equal(t.peak, 5);
});

test('you in one session while the agent works in another counts as both', () => {
  const t = run({ a: { ev: [prompt(0), ...busy(1, 30)] }, b: { ev: [prompt(0), step(1), prompt(11), step(12)] } });
  assert.equal(t.you, 10);
  assert.equal(t.both, 10);
  assert.equal(t.agent, 30);
});

test('days and hours follow the time zone, and a day never holds more than 24 hours', () => {
  const ev = [prompt(-60 * 10)];
  for (let m = -600; m <= 30 * 60; m += 2) ev.push(step(m));
  const t = workTime(sessionSegments(ev).map((s) => ({ ...s, session: 'a' })), { tzMin: 120 });
  for (const d of t.days) assert.ok(d.agent <= 1440, d.day);
  assert.deepEqual(t.days.map((d) => d.day), ['2026-11-25', '2026-11-26']);
  assert.equal(t.days[0].agent, 23 * 60, 'from 01:00 local, the first event');
  assert.equal(t.days[1].agent, 17 * 60);
  for (const h of t.hours) assert.ok(h.agent <= 60);
});

test('a question or a plan waiting for you is your time; reading it for over 15 minutes is away', () => {
  const ask = (min, dur, tool = 'AskUserQuestion') => ({ name: 'tool_result', tool, ts: at(min), dur: dur * M });
  const short = run({ a: { ev: [prompt(0), step(2), ask(6, 4), step(7), step(8)] } });
  assert.equal(short.you, 4);
  assert.equal(short.agent, 4);
  const long = run({ a: { ev: [prompt(0), step(2), ask(162, 160, 'ExitPlanMode'), step(163), step(165)] } });
  assert.equal(long.you, 0, '160 minutes on a plan is mostly away');
  assert.equal(long.agent, 5);
});

test('a tool you had to approve: the agent\'s time starts at your answer', () => {
  const t = run({ a: { ev: [prompt(0), step(1), { name: 'tool_decision', byUser: true, ts: at(5) }, { name: 'tool_result', tool: 'Bash', ts: at(5), dur: 4 * M }, step(6)] } });
  assert.equal(t.you, 4, 'the 4 minutes before the approval were the person deciding');
  assert.equal(t.agent, 2);
});

test('background subagents: their own requests count, not the instant the tool call returned', () => {
  const ev = [prompt(0), step(1), { name: 'tool_result', tool: 'Agent', ts: at(1.1), dur: 3000 }, { name: 'tool_result', tool: 'Agent', ts: at(1.2), dur: 3000 }, step(2)];
  for (let m = 2; m <= 12; m++) ev.push(step(m, { sub: 'a1' }), step(m, { sub: 'a2' }));
  const t = run({ a: { ev } });
  assert.equal(t.agent, 12);
  assert.equal(t.agentHours, 2 + 20);
});
