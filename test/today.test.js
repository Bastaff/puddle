import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../collector/db.js';
import { eventRow } from '../collector/otlp.js';
import { makeCardKeeper } from '../collector/cards/mac.js';
import { makeMeAnswers } from '../companion/me-answers.js';

const NOW = Date.parse('2026-12-09T15:30:00Z');
const who = { 'user.account_uuid': 'u1', 'session.id': 's1' };
const turn = (start, id, minutes) => [eventRow('user_prompt', Date.parse(start), { ...who, 'prompt.id': id, prompt_length: 20, 'prompt.source': 'typed' }),
  ...Array.from({ length: minutes }, (_, m) => eventRow('api_request', Date.parse(start) + (m + 1) * 60_000, { ...who, 'prompt.id': id, model: 'claude-sonnet-5-5', input_tokens: 10, output_tokens: 5 }))];
const hours = (byHour) => Object.fromEntries(byHour.map((v, h) => [h, v]).filter(([, v]) => v));

async function withMac(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-today-'));
  const store = openDb(path.join(dir, 'personal.db'));
  const db = new DatabaseSync(path.join(dir, 'personal.db'));
  try { await fn({ store, db, me: makeMeAnswers(db) }); } finally { db.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('the menu bar\'s today: the person\'s own minutes today, by the hour, and the last 7 days, in the person\'s own time zone', async () => {
  await withMac(async ({ store, db, me }) => {
    store.insertEvents([...turn('2026-12-02T10:00:00Z', 'older', 30), ...turn('2026-12-06T10:00:00Z', 'sunday', 30), ...turn('2026-12-07T09:00:00Z', 'monday', 20), ...turn('2026-12-09T13:50:00Z', 'today', 40)]);
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();

    const utc = await me.today({ tz: 0, now: NOW });
    assert.equal(utc.person.today.minutes, 40, 'the agent\'s minutes stay apart');
    assert.equal(utc.person.today.you, 5, 'one prompt is 5 minutes of the person\'s own time');
    assert.deepEqual(hours(utc.byHour), { 13: 5 }, 'split over the hours they fell in');
    assert.equal(utc.weekMinutes, 15, 'Sunday, Monday and today; a week ago is not in 7D');
    assert.equal(utc.activeSeconds, 5 * 60, 'the menu bar label counts the same minutes as the picture');
    assert.equal(utc.person.now.lastTs, Date.parse('2026-12-09T14:30:00Z'), 'the last action, for working / away');

    const berlin = await me.today({ tz: 120, now: NOW });
    assert.deepEqual(hours(berlin.byHour), { 15: 5 }, 'hours are local hours');
    assert.equal(berlin.weekMinutes, 15);

    const honolulu = await me.today({ tz: -600, now: NOW });
    assert.deepEqual(hours(honolulu.byHour), { 3: 5 });
    assert.equal(honolulu.weekMinutes, 15);
  });
});

test('today on a new day with nothing yet: zero, and still the earlier days of 7D', async () => {
  await withMac(async ({ store, db, me }) => {
    store.insertEvents(turn('2026-12-07T09:00:00Z', 'monday', 20));
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    const t = await me.today({ tz: 0, now: NOW });
    assert.equal(t.person.today.minutes, 0);
    assert.deepEqual(hours(t.byHour), {});
    assert.equal(t.weekMinutes, 5);
  });
});

test('today while the Mac is still building its tables: an empty answer, never an error', async () => {
  await withMac(async ({ me }) => {
    assert.deepEqual(await me.today({ tz: 0, now: NOW }), { person: null, activeSeconds: 0, byHour: Array(24).fill(0), weekMinutes: 0 });
  });
});

test('today never runs the whole-team queries', async () => {
  const src = fs.readFileSync(new URL('../companion/me-answers.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('async today('));
  assert.ok(body.length > 50, 'today found');
  assert.doesNotMatch(body, /\bq\.\w+\(|sync\(\)/, 'today reads card tables only');
});
