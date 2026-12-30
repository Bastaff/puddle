import assert from 'node:assert/strict';
import { CARDS, READERS, readCard, needsOf } from '../collector/cards/index.js';
import { demoHistory } from '../collector/demo.js';

const DAY = 864e5, NOW = Date.now();
export const WAIT = ['flags', 'presence', 'prompts', 'totals'], CLOCK = ['rhythm', 'time', 'work'];
export const history = () => structuredClone(demoHistory({ seed: 7, now: NOW - 3600_000, days: 3 }).rows);
export const started = (S) => ({ ...S, raw: {} });
export const setPrompts = (S, version, ready) => S.run(`UPDATE card_state SET version = ?, ready = ? WHERE name = 'prompts'`, [version, ready]);
export async function inFolders(S) {
  await S.exec(`CREATE TABLE IF NOT EXISTS session_contexts (session_id TEXT NOT NULL, account_id TEXT NOT NULL, agent TEXT, repo TEXT, folder TEXT, source TEXT, ts BIGINT NOT NULL, title TEXT, branch TEXT, PRIMARY KEY (session_id, account_id))`);
  await S.run(`INSERT INTO session_contexts (session_id, account_id, folder, ts) SELECT session_id, user_key, 'web', 0 FROM sessions WHERE user_key IS NOT NULL`);
}
const VERSION = CARDS.find((c) => c.name === 'prompts').version;

const names = READERS.map((c) => c.name);
const query = async (S, more) => ({ from: NOW - 3 * DAY, to: NOW, tz: 0, now: NOW, user: null, members: (await S.all(`SELECT user_key FROM users ORDER BY 1`)).map((r) => r.user_key), ...more });
const answers = async (S, more) => { const q = await query(S, more), o = {}; for (const n of names) o[n] = await readCard(S, n, q); return o; };
const building = (got) => names.filter((n) => got[n]?.building).sort();

export const CASES = [
  ['a card waits only for the tables it reads', async (S) => {
    const whole = await answers(started(S));
    assert.deepEqual(building(whole), []);
    for (const n of ['time', 'people', 'work', ...WAIT]) assert.ok(Object.values(whole[n]).some((v) => v?.length), `${n} has something to say`);
    for (const [version, ready] of [[VERSION, 2], [VERSION - 1, 1]]) {
      await setPrompts(S, version, ready);
      const now = started(S), got = await answers(now);
      assert.deepEqual(building(got), WAIT);
      for (const n of names) assert.deepEqual(got[n], WAIT.includes(n) ? { building: true } : whole[n], n);
      await setPrompts(S, VERSION, 1);
      assert.deepEqual(await answers(now), whole, 'ready: every card answers');
      await setPrompts(S, VERSION, 2);
      assert.deepEqual(building(await answers(now)), [], 'and it is remembered');
      await setPrompts(S, VERSION, 1);
    }
  }],
  ['each card says every table it reads', async (S) => {
    for (const card of READERS) {
      const seen = new Set(), all = started(S), look = (how) => (sql, p) => { for (const m of sql.matchAll(/\bcard_([a-z]+)_v\d+|\b(work_qu?)\b/g)) seen.add(m[1] || m[2]); return S[how](sql, p); };
      const spy = { ...all, all: look('all'), one: look('one') };
      for (const more of [{}, { members: null }, { kept: async (q, a) => { seen.add(a.from); return null; } }]) await readCard(spy, card.name, await query(S, more));
      assert.deepEqual([...seen].sort(), [...needsOf(card)].sort(), card.name);
    }
  }],
  ['a card that does not say what it reads waits for every table', async () => {
    const every = CARDS.map((c) => c.name);
    assert.deepEqual(needsOf({ name: 'new' }), every);
    assert.deepEqual(needsOf({ name: 'new', uses: ['unknown'] }), every);
  }],
  ['without card_state only the cards that need no table answer', async (S) => {
    const blind = { ...started(S), all: (sql, p) => (sql.includes('card_state') ? Promise.reject(new Error('no such table')) : S.all(sql, p)) };
    const got = await answers(blind);
    assert.deepEqual(names.filter((n) => !got[n]?.building).sort(), ['limits', 'people', 'rhythm', 'time']);
  }],
  ['time waits while its own table was never filled, unless every card table is ready', async (S) => {
    const v = (await S.one(`SELECT v FROM rollup_state WHERE k = 'work'`)).v;
    await S.run(`DELETE FROM rollup_state WHERE k = 'work'`);
    await setPrompts(S, VERSION, 2);
    assert.deepEqual(building(await answers(started(S))), [...WAIT, ...CLOCK].sort());
    await setPrompts(S, VERSION, 1);
    assert.deepEqual(building(await answers(started(S))), []);
    await S.run(`INSERT INTO rollup_state (k, v) VALUES ('work', ?)`, [v]);
  }],
];
