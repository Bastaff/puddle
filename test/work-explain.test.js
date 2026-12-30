import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeQueries } from '../collector/queries.js';
import { union, clip } from '../collector/explain.js';
import { startPersonal } from '../companion/personal.js';
import { freePort } from './port.js';
import { openDb } from '../collector/db.js';
import { setupCards, buildCards } from '../collector/cards/index.js';
import { FROM, TO, SID, explainRows, presence, checkExplain } from './explain-rows.js';

test('the explain view of a conversation adds up to the Work tree, on the Mac', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-explain-')), port = await freePort();
  fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ since: Date.now() }));
  const file = path.join(home, 'personal.db'), store = openDb(file), db = new DatabaseSync(file);
  store.insertEvents(explainRows());
  const put = db.prepare(`INSERT OR REPLACE INTO presence_min (user_key, minute, present) VALUES ('', ?, ?)`);
  for (const x of presence) put.run(...x);
  await checkExplain(makeQueries(db, { now: () => TO, rollup: () => false }));
  db.close();
  await setupCards(store.sql); await buildCards(store.sql); store.close();
  const p = startPersonal({ home, port, log: () => {} });
  try {
    const ask = (u) => fetch(`http://127.0.0.1:${port}/api/work/explain?from=${FROM}&to=${TO}&tz=0&session=${SID}&person=${u}`);
    const own = await ask('u1');
    assert.equal(own.status, 200);
    assert.equal((await own.json()).level, 'time');
    assert.equal((await ask('u2')).status, 404, 'nobody else on this Mac');
    const page = await (await fetch(`http://127.0.0.1:${port}/work`)).text();
    const linked = [...page.matchAll(/<(?:script|link)[^>]*\s(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
    for (const f of ['workwhy.js', 'workwhy.css']) {
      const [name, ext] = f.split('.'), url = linked.find((u) => { const [p] = u.split('?'); return p.endsWith(`.${ext}`) && p.slice(1, -ext.length - 1).split(/[/+]/).includes(name); });
      assert.ok(url, `${f} is linked`);
      const r = await fetch(`http://127.0.0.1:${port}${url}`), body = await r.text(), own = await (await fetch(`http://127.0.0.1:${port}/${f}`)).text();
      assert.ok(r.status === 200 && own.length > 100 && body.includes(own), `${f} arrives with the page`);
    }
  } finally { p.close(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(home, { recursive: true, force: true }); }
});

test('intervals join and clip without losing a millisecond', () => {
  assert.deepEqual(union([[5, 9], [1, 3], [2, 4]]), [[1, 4], [5, 9]]);
  assert.deepEqual(clip([[1, 4, 'x'], [5, 9]], 3, 6), [[3, 4, 'x'], [5, 6]]);
});
