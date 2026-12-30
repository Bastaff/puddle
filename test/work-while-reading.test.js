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

const MIN = 60_000, H = 3600_000, DAY = 24 * H;

test('while older conversations are still being summed, Work reads the stored rows, and ends on the same numbers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-work-reading-')), file = path.join(dir, 'personal.db');
  const store = openDb(file), db = new DatabaseSync(file);
  try {
    const now = Date.now(), conv = (sid, t0) => {
      const who = { 'user.account_uuid': 'u1', 'session.id': sid, 'prompt.id': `p-${sid}` };
      return [eventRow('user_prompt', t0, { ...who, prompt_length: 5 }), ...[1, 2, 3, 4].flatMap((m) => [
        eventRow('api_request', t0 + m * MIN, { ...who, request_id: `r-${sid}-${m}`, model: 'claude-opus-5-5', input_tokens: 10, output_tokens: 20, cost_usd: 0.1 }),
        eventRow('tool_result', t0 + m * MIN + 20_000, { ...who, tool_name: 'Bash', success: 'true', duration_ms: 9000, cmd_kind: 'git' })])];
    };
    store.insertEvents([...conv('a', now - 5 * H), ...conv('b', now - 4 * DAY)]);
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    const contexts = Object.fromEntries(['a', 'b', 'c'].map((s) => [s, { repo: 'github.com/acme/web', folder: null, title: null }]));
    const seen = [], plain = db.prepare.bind(db);
    const answers = async (raw = false) => {
      const me = makeMeAnswers(db), out = {};
      if (raw) db.prepare = (t) => (/FROM rollup_state WHERE k IN/.test(t) ? { all: () => [] } : plain(t));
      else db.prepare = (t) => { seen.push(t); return plain(t); };
      try {
        for (const [span, from] of [['1D', now - DAY], ['7D', now - 7 * DAY], ['90D', now - 90 * DAY]]) for (const [what, more] of [['tree', ''], ['tree', '&person=u1&open=1'], ['tree', '&person=u1&project=github.com/acme/web'], ['series', '&person=u1'], ['series', '&person=u1&session=a'], ['tools', '&person=u1']])
          out[`${span} ${what} ${more}`] = await me.work({ what, search: `from=${from}&to=${now + MIN}&tz=0${more}`, tz: 0, contexts });
      } finally { db.prepare = plain; }
      return JSON.parse(JSON.stringify(out));
    };
    const before = await answers();
    assert.deepEqual(before, await answers(true), 'stored rows and raw events give the same numbers');
    store.insertEvents(conv('c', now - 2 * DAY));
    assert.ok(Number(db.prepare('SELECT COUNT(*) n FROM rollup_dirty').get().n) > 0);
    seen.length = 0;
    assert.deepEqual(await answers(), before, 'not summed yet: what was stored');
    assert.ok(seen.some((t) => /work_q\b/.test(t)) && !seen.some((t) => /FROM work_seg/.test(t)), 'read from the stored rows');
    await keeper.drain();
    const after = await answers();
    assert.deepEqual(after, await answers(true), 'summed: the same as counting the events');
    assert.equal(after['7D tree &person=u1&project=github.com/acme/web'].rows.length, 3);
  } finally { db.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
