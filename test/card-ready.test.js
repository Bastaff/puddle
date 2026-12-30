import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../collector/db.js';
import { sqliteSql } from '../collector/sql.js';
import { makeCardKeeper } from '../collector/cards/mac.js';
import { makeMeAnswers } from '../companion/me-answers.js';
import { CASES, history, inFolders, setPrompts } from './card-ready-cases.js';

async function withMac(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-card-ready-')), file = path.join(dir, 'a.db'), store = openDb(file);
  try {
    store.insertEvents(history());
    const keeper = makeCardKeeper(store.db);
    await keeper.catchUp(); await keeper.drain();
    const S = sqliteSql(store.db);
    await inFolders(S);
    await fn(S, file);
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

for (const [what, run] of CASES) test(`SQLite: ${what}`, () => withMac(run));

test('Me: time answers while the prompts are rebuilt, and waits while it cannot tell who you are', () => withMac(async (S, file) => {
  const search = new URLSearchParams({ from: String(Date.now() - 3 * 864e5), to: String(Date.now()) }).toString();
  const ask = async (fn) => { const db = new DatabaseSync(file); try { return await fn(makeMeAnswers(db)); } finally { db.close(); } };
  const time = (me) => me.card({ name: 'time', search, tz: 0 }), today = (me) => me.today({ tz: 0 });
  await setPrompts(S, 5, 1);
  assert.equal((await ask(time)).people.length, 1);
  assert.deepEqual(await ask((me) => me.card({ name: 'prompts', search, tz: 0 })), { building: true });
  const t = await ask(today);
  assert.ok(t.person && t.person.now === null);
  await S.run(`UPDATE card_state SET ready = 2 WHERE name = 'totals'`);
  assert.deepEqual(await ask(time), { building: true });
  assert.equal((await ask(today)).person, null);
}));
