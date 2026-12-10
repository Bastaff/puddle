import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../collector/db.js';
import { eventRow } from '../collector/otlp.js';
import { meThread } from '../companion/me-thread.js';
import { makeCardKeeper } from '../collector/cards/mac.js';
import { DatabaseSync } from 'node:sqlite';

test('Me\'s cards are read on their own thread, with project names', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-me-thread-'));
  const store = openDb(path.join(dir, 'personal.db'));
  const me = meThread({ file: path.join(dir, 'personal.db') }), db = new DatabaseSync(path.join(dir, 'personal.db'));
  try {
    const t = Date.now() - 3600_000, who = { 'user.account_uuid': 'u1', 'session.id': 's1' };
    store.insertEvents([
      eventRow('user_prompt', t, { ...who, 'prompt.id': 'p1', prompt_length: 20 }),
      eventRow('api_request', t + 5000, { ...who, 'prompt.id': 'p1', model: 'claude-sonnet-5-5', input_tokens: 100, output_tokens: 50 }),
      eventRow('tool_result', t + 9000, { ...who, 'prompt.id': 'p1', tool_name: 'Edit', success: 'true' }),
      eventRow('code_lines', t + 9500, { ...who, added: 12, removed: 3 }),
    ]);
    const sp = new URLSearchParams({ from: String(t - 864e5), to: String(Date.now() + 864e5), tz: '0' });
    assert.deepEqual(await me.ask({ kind: 'card', name: 'lines', search: sp.toString(), tz: 0 }), { building: true }, 'until the tables are built, a card says so');
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    const lines = await me.ask({ kind: 'card', name: 'lines', search: sp.toString(), tz: 0, projects: { s1: 'puddle' } });
    assert.equal(lines.codeLines?.[0]?.name, 'puddle', 'lines are filed under the project name');
    const totals = await me.ask({ kind: 'card', name: 'totals', search: sp.toString(), tz: 0 });
    assert.equal(totals.people[0].prompts, 1, 'the one prompt is counted');
    assert.ok((await me.ask({ kind: 'today', tz: 0 })).byHour.length === 24, 'today comes back from the same thread');
  } finally { me.close(); db.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
