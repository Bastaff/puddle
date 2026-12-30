import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../collector/db.js';
import { sqliteSql } from '../collector/sql.js';
import { setupCards } from '../collector/cards/index.js';
import { isAsked, isCommand } from '../collector/cards/prompts.js';
import { KINDS, CASES } from './asked-prompts-cases.js';

test('the rule reads the same in SQL and in code', () => {
  for (const [, a, , want] of KINDS) assert.equal(isAsked(a['prompt.source'], { command: a['prompt.command'] }), want, JSON.stringify(a));
  assert.deepEqual([isAsked(null), isAsked(undefined), isAsked('unlogged'), isCommand('unlogged', 1)], [true, true, false, false]);
});

for (const [what, rows, run] of CASES) {
  test(`SQLite: ${what}`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-asked-')), store = openDb(path.join(dir, 'a.db'));
    try {
      const S = sqliteSql(store.db);
      store.insertEvents(rows());
      const { makeCardKeeper } = await import('../collector/cards/mac.js');
      await setupCards(S);
      const keeper = makeCardKeeper(store.db);
      await keeper.catchUp();
      await run(S, async (more) => { store.insertEvents(more); await keeper.drain(); });
    } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
}
