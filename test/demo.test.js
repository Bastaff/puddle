import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { makeDemo, DEMO_TEAM, demoSetup } from '../collector/demo.js';

const now = Date.parse('2026-10-14T13:00:00Z');
let dir, demo;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-demo-'));
  demo = makeDemo(path.join(dir, 'demo.db'), { now: () => now, firstDays: 40 });
});
after(() => {
  demo.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('demo team: separate database with every person and their way of working', async () => {
  const q = demo.queries();
  const team = (await q.team({ from: now - 7 * 86400_000, to: now }, 60));
  assert.equal(team.people.length, DEMO_TEAM.length);
  const by = Object.fromEntries(team.people.map((p) => [p.name, p]));
  assert.ok(by['Jonas Weber'].mix.run > by['Jonas Weber'].mix.edit, 'Jonas mostly runs commands');
  assert.ok(by['Jonas Weber'].flags.some((f) => f.kind === 'failures'));
  assert.ok(by['Amara Okafor'].autonomy > by['Lena Fischer'].autonomy, 'Amara delegates more');
  assert.ok(by['Sofia Rossi'].flags.some((f) => f.kind === 'quiet' && f.level === 'warn'), 'Sofia stopped');
  assert.ok(by['Yuki Tanaka'].flags.some((f) => f.kind === 'broken'), 'broken connector');
  assert.ok(!by['Ava Martin'].flags.length, 'occasional user is not flagged');
  assert.ok(!by['Lena Fischer'].flags.length, 'steady person is not flagged');
  const leaks = (await q.exportEvents({ from: 0, to: now + 60_000 })).filter((e) => e.error && !/^(exit_code|tool_error|overloaded|ShellError|rate_limit_error)$/.test(e.error));
  assert.equal(leaks.length, 0);
});

test('demo team: one person has a report due', async () => {
  const team = await demo.queries().team({ from: now - 7 * 86400_000, to: now, setup: demoSetup(now) }, 60);
  assert.deepEqual(team.people.filter((p) => p.flags.some((f) => f.kind === 'report')).map((p) => p.name), ['Mei Chen']);
});

test('team page data follows the picked period: each person\'s days, the team\'s hours, time per project', async () => {
  const q = demo.queries();
  const week = await q.team({ from: now - 7 * 86400_000, to: now }, 60);
  const month = await q.team({ from: now - 30 * 86400_000, to: now }, 60);
  for (const p of week.people) {
    assert.ok(Math.abs(p.work.days.reduce((a, d) => a + d[1], 0) - p.work.agent) <= p.work.days.length, `${p.name}: the days add up to the total`);
    assert.ok(p.work.days.every((d) => d[0] >= '2026-10-07' && d[1] <= 1440));
  }
  const heat = (t) => t.when.heat.flat().reduce((a, v) => a + v, 0);
  assert.equal(week.when.heat.length, 7);
  assert.ok(Math.abs(heat(week) - week.headline.activeMinutes) <= 7 * 24, 'the heat holds the team\'s agent time');
  assert.ok(heat(month) > heat(week), '30 days hold more than 7');
  assert.ok(week.when.peakHours.length >= 1);
  assert.ok(week.projectTime.length > 0);
  for (const x of week.projectTime) assert.ok(Math.abs(x.byPerson.reduce((a, [, m]) => a + m, 0) - x.minutes) <= x.byPerson.length, x.name);
});

test('demo personas come out as the people they were written to be', async () => {
  const t = await demo.queries().team({ from: now - 7 * 86400_000, to: now + 60_000 }, 60);
  const line = Object.fromEntries(t.people.map((p) => [p.name, p.profile.line]));
  assert.match(line['Amara Okafor'], /long hands-off runs/, 'Amara delegates big tasks');
  assert.match(line['Jonas Weber'], /operator/, 'Jonas mostly runs commands');
  assert.match(line['Jonas Weber'], /failed steps|stuck|failing/);
  assert.match(line['Tom Becker'], /approves step by step/);
  assert.doesNotMatch(line['Lena Fischer'], /fail|stuck|stopped|limit/, 'steady person: nothing alarming');
  assert.ok(t.headline.activeMinutes > 0 && t.headline.runPrompts > 0);
});
