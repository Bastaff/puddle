import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionSegments, workTime, resolveHuman, presenceIntervals } from '../collector/worktime.js';

const M = 60_000, T0 = Date.parse('2026-11-25T09:00:00Z');
const at = (min) => T0 + min * M;
const prompt = (min) => ({ name: 'user_prompt', ts: at(min), acted: true });
const step = (min, extra = {}) => ({ name: 'api_request', ts: at(min), ...extra });
const busy = (from, to, every = 1) => { const out = []; for (let m = from; m <= to; m += every) out.push(step(m)); return out; };
const run = (sessions, presence = null) => workTime(resolveHuman(Object.entries(sessions).flatMap(([session, { ev, scripted }]) => sessionSegments(ev, { scripted }).map((s) => ({ ...s, session }))), presence));
const minutes = (from, to, present = () => true) => { const r = []; for (let m = from; m < to; m++) r.push({ minute: at(m), present: present(m) ? 1 : 0 }); return presenceIntervals(r); };

test('one prompt, a 10-minute answer, 3 minutes of reading, one more step: agent 11, you 5 + 3', () => {
  const t = run({ a: { ev: [prompt(0), ...busy(1, 10), prompt(13), step(14)] } });
  assert.equal(t.agent, 11);
  assert.equal(t.you, 8, 'writing the first prompt counts too, at most 5 minutes without presence');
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
  assert.equal(t.you, 5 + 2);
  assert.equal(t.agent, 3);
});

test('a 40-minute gap before the next prompt: 5 minutes without presence, the minutes at the keyboard with it', () => {
  const ev = [prompt(0), ...busy(1, 5), prompt(45), step(46)];
  const t = run({ a: { ev } });
  assert.equal(t.you, 5 + 5);
  assert.equal(t.agent, 6);
  const away = run({ a: { ev } }, minutes(-30, 50, (m) => m < 0 || (m >= 41 && m < 45)));
  assert.equal(away.you, 5 + 4, 'at the keyboard for the last 4 minutes only (and 5 before the first prompt)');
  const there = run({ a: { ev } }, minutes(-30, 50));
  assert.equal(there.you, 5 + 5, 'a first prompt, or one after more than 30 minutes without an answer: at most 5 minutes before it');
  const mid = run({ a: { ev: [prompt(0), ...busy(1, 5), prompt(30), step(31)] } }, minutes(-30, 40));
  assert.equal(mid.you, 5 + 25, 'inside a conversation: every minute at the keyboard since the last answer, up to 30');
});

test('a long gap inside an answer: a step without its own duration counts at most 5 minutes', () => {
  const t = run({ a: { ev: [prompt(0), ...busy(1, 5), ...busy(20, 25)] } });
  assert.equal(t.agent, 15);
  const timed = run({ a: { ev: [prompt(0), step(5, { dur: 5 * M }), step(25, { dur: 5 * M })] } });
  assert.equal(timed.agent, 10, 'measured steps count exactly');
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
  assert.equal(t.you, 5 + 5);
  assert.equal(t.both, 5);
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

test('a question or a plan waiting for you is your time: up to 5 minutes, or the minutes at the keyboard', () => {
  const ask = (min, dur, tool = 'AskUserQuestion') => ({ name: 'tool_result', tool, ts: at(min), dur: dur * M });
  const short = run({ a: { ev: [prompt(0), step(2), ask(6, 4), step(7), step(8)] } });
  assert.equal(short.you, 5 + 4);
  assert.equal(short.agent, 4);
  const long = run({ a: { ev: [prompt(0), step(2), ask(162, 160, 'ExitPlanMode'), step(163), step(165)] } });
  assert.equal(long.you, 5 + 5, '160 minutes on a plan: 5 without presence');
  assert.equal(long.agent, 5);
});

test('a tool you had to approve: the agent\'s time starts at your answer', () => {
  const t = run({ a: { ev: [prompt(0), step(1), { name: 'tool_decision', byUser: true, ts: at(5) }, { name: 'tool_result', tool: 'Bash', ts: at(5), dur: 4 * M }, step(6)] } });
  assert.equal(t.you, 5 + 4, 'the 4 minutes before the approval were the person deciding');
  assert.equal(t.agent, 2);
});

test('background subagents: their own requests count, not the instant the tool call returned', () => {
  const ev = [prompt(0), step(1), { name: 'tool_result', tool: 'Agent', ts: at(1.1), dur: 3000 }, { name: 'tool_result', tool: 'Agent', ts: at(1.2), dur: 3000 }, step(2)];
  for (let m = 2; m <= 12; m++) ev.push(step(m, { sub: 'a1' }), step(m, { sub: 'a2' }));
  const t = run({ a: { ev } });
  assert.equal(t.agent, 12);
  assert.equal(t.agentHours, 2 + 20);
});

test('automatic turns are not the person: notifications, teammates and scripts add no human time', () => {
  const ev = [prompt(0), ...busy(1, 5), { name: 'user_prompt', ts: at(20), acted: false }, ...busy(21, 25), { name: 'user_prompt', ts: at(40), acted: false }, step(41)];
  const t = run({ a: { ev } });
  assert.equal(t.you, 5, 'only the typed prompt');
  const typed = run({ a: { ev: ev.map((e) => (e.acted === false ? { ...e, acted: true } : e)) } });
  assert.equal(typed.you, 15);
});

test('a prompt queued while the agent works counts from when it was sent; an interrupt is an action', () => {
  const ev = [prompt(0), ...busy(1, 10), { name: 'user_prompt', ts: at(12), acted: true, queued: 4 * M }, step(13)];
  const t = run({ a: { ev } }, minutes(-10, 20));
  assert.equal(t.you, 5 + 0, 'sent at minute 8, while the agent was still answering');
  const stop = run({ a: { ev: [prompt(0), ...busy(1, 10), { name: 'interrupt', ts: at(14) }] } });
  assert.equal(stop.you, 5 + 4);
});

test('a background command is agent work until it finishes, at most 30 minutes', () => {
  const bg = (mins) => ({ name: 'tool_result', tool: 'Bash', ts: at(2), dur: 1000, bg: mins * M });
  assert.equal(run({ a: { ev: [prompt(0), step(1), bg(10), step(3)] } }).agent, 11);
  assert.equal(run({ a: { ev: [prompt(0), step(1), bg(240), step(3)] } }).agent, 31, 'a server left running counts 30 minutes');
});

test('Codex turns count by their own duration', () => {
  const t = run({ a: { ev: [prompt(0), { name: 'turn', ts: at(8), dur: 7 * M }, { name: 'api_request', ts: at(4) }] } });
  assert.equal(t.agent, 8);
});

test('one call left open across a night counts at most 30 minutes; long runs with their own work keep it', () => {
  const night = 35 * 60, ev = [prompt(0), step(1), { name: 'tool_result', tool: 'Bash', ts: at(1 + night), dur: night * M }, step(2 + night)];
  const longest = Math.max(...sessionSegments(ev).filter((s) => s.kind === 'agent').map((s) => s.b - s.a)) / M;
  assert.ok(longest <= 31, `longest agent stretch ${longest} minutes`);
  assert.equal(run({ a: { ev } }).agent, 1 + 30 + 1);
  assert.equal(run({ a: { ev: [prompt(0), { name: 'api_request', ts: at(1 + night), dur: (1 + night) * M }] } }).agent, 30);
  assert.equal(run({ a: { ev: [prompt(0), { name: 'turn', ts: at(600), dur: 600 * M }] } }).agent, 30);
  assert.equal(run({ a: { ev: [prompt(0), step(1), { name: 'tool_result', tool: 'Bash', ts: at(11), dur: 10 * M }, step(12)] } }).agent, 12, 'a 10-minute command keeps all 10');
  assert.equal(run({ a: { ev: [prompt(0), step(2), { name: 'tool_result', tool: 'Agent', ts: at(92), dur: 90 * M }, step(95)] } }).agent, 95, 'a 90-minute subagent still counts');
});

test('the hours of a day add up to the day: rounded once, not once an hour', () => {
  const at = Date.parse('2026-12-09T09:00:00Z'), you = [[50.4, 65.4], [110.4, 121.2], [175.2, 184.6]].map(([a, b], i) => ({ kind: 'you', session: `s${i}`, a: at + a * 60_000, b: at + b * 60_000 }));
  const t = workTime(you);
  assert.equal(t.you, 35);
  assert.equal(t.days[0].you, 35);
  assert.equal(t.hours.reduce((n, h) => n + h.you, 0), 35);
  assert.ok(t.hours.every((h) => Number.isInteger(h.you) && h.you >= 0));
});

const spanOf = (text, from = 0) => presenceIntervals([...text].map((c, i) => ({ minute: at(from + i), present: { x: 1, o: 0, d: -1 }[c] })).filter((r) => r.present != null));
const inMin = (list) => list.map(([a, b]) => [(a - T0) / M, (b - T0) / M]);
test('a pause closed by a touch within 5 untouched minutes is present; longer, dark, unknown or never closed is not', () => {
  assert.deepEqual(inMin(spanOf('xooooox').present), [[0, 7]], 'exactly 5');
  assert.deepEqual(inMin(spanOf('xooooox').still), [[1, 6]]);
  assert.deepEqual(inMin(spanOf('xoooooox').present), [[0, 1], [7, 8]], '6');
  assert.deepEqual(inMin(spanOf('xodox').present), [[0, 1], [4, 5]], 'a dark minute breaks it');
  assert.deepEqual(inMin(spanOf('xo ox').present), [[0, 1], [4, 5]], 'an unknown minute breaks it');
  assert.deepEqual(inMin(spanOf('xooo').present), [[0, 1]], 'never closed');
  assert.deepEqual(inMin(spanOf('ooox').present), [[3, 4]], 'never opened');
  assert.deepEqual(inMin(spanOf('xoxoooooox').present), [[0, 3], [9, 10]], 'each pause on its own');
  assert.deepEqual(inMin(spanOf('xoox', 13).present), [[13, 17]], 'across a quarter hour');
  assert.deepEqual(inMin(spanOf('xoox', 15 * 60 - 2).present), [[898, 902]], 'across midnight');
  const mixed = [...'xddx'].map((c, i) => ({ minute: at(i), present: c === 'x' ? 1 : -1 }));
  assert.deepEqual(inMin(presenceIntervals([...mixed, { minute: at(1), present: 0 }, { minute: at(2), present: 1 }]).present), [[0, 4]], 'the best of two rows for one minute counts');
});

test('a pause and the 5 minutes without readings never count one minute twice', () => {
  const ev = [prompt(0), ...busy(1, 5), prompt(20), step(21)], rows = (text, from) => [...text].map((c, i) => ({ minute: at(from + i), present: c === 'x' ? 1 : 0 }));
  const you = (r) => run({ a: { ev } }, presenceIntervals(r)).you - 5;
  assert.equal(you([]), 5);
  assert.equal(you(rows('xooox', 15)), 5, 'the same 5 minutes, known');
  assert.equal(you(rows('xoox', 12)), 4 + 4, '4 known minutes, then 4 unknown before the prompt');
  assert.equal(you(rows('xoox', 14)), 4 + 2);
  assert.equal(run({ a: { ev }, b: { ev } }, presenceIntervals(rows('xooooox', 13))).you, 5 + 7, 'two conversations share the pause');
});
