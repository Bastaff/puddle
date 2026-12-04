import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../collector/db.js';
import { trackedRollup } from '../collector/rollup.js';
import { sqliteSql } from '../collector/sql.js';
import { workTime } from '../collector/worktime.js';
import { workSegments, workReady, fillWork } from '../collector/worktable.js';
import { H, turns, expected } from './work-turns.js';

test('Me on the Mac keeps the same work table through its summary sync', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-work-'));
  const file = path.join(dir, 'personal.db');
  const store = openDb(file), db = new DatabaseSync(file);
  try {
    const now = Date.now(), t0 = now - 5 * H;
    store.insertEvents(turns('s1', t0, 12));
    const sums = trackedRollup(db, sqliteSql(db), { pauseMs: 1, budgetMs: 5000 });
    assert.equal(await sums.sync(), true);
    assert.equal(await workReady(sqliteSql(db)), true);
    const t = workTime(await workSegments(sqliteSql(db), { from: t0 - H, to: now + H }));
    assert.equal(t.agent, expected.agent);
    assert.equal(t.you, expected.you);

    store.insertEvents(turns('s2', t0, 12));
    await sums.sync();
    const both = workTime(await workSegments(sqliteSql(db), { from: t0 - H, to: now + H }));
    assert.equal(both.agent, expected.agent, 'two sessions at the same times count once on the clock');
    assert.equal(both.agentHours, 2 * expected.agent);
    assert.equal(both.peak, 2);
  } finally { db.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('catching up in small steps gives the same table as building it at once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-work-'));
  const file = path.join(dir, 'personal.db');
  const store = openDb(file), db = new DatabaseSync(file), S = sqliteSql(db);
  try {
    const now = Date.now();
    store.insertEvents(turns('s1', now - 50 * H, 3));
    await trackedRollup(db, S, { pauseMs: 1 }).sync();
    store.insertEvents(turns('s3', now - 9 * 24 * H, 100));
    while (!(await trackedRollup(db, S, { step: 5, budgetMs: 0 }).sync()));
    const stepped = workTime(await workSegments(S, { from: 0, to: now + H }));
    await S.run(`DELETE FROM work_seg`);
    await S.run(`DELETE FROM rollup_state WHERE k = 'work'`);
    while (!(await fillWork(S, { most: 1 })));
    assert.deepEqual(workTime(await workSegments(S, { from: 0, to: now + H })), stepped);
  } finally { db.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
