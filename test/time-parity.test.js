import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-parity-'));
process.env.CLAUDE_CONFIG_DIR = home;
process.env.CODEX_HOME = path.join(home, 'codex');
process.env.ANTIGRAVITY_HOME = path.join(home, 'antigravity');
const { openDb } = await import('../collector/db.js');
const { makeBackfill } = await import('../collector/backfill.js');
const { makeCardKeeper } = await import('../collector/cards/mac.js');
const { makeMeAnswers } = await import('../companion/me-answers.js');
await import('../collector/public/fmt.js');
await import('../companion/public/me/picks.js');

const MIN = 60_000, NOW = Date.parse('2026-12-09T15:30:00Z');
const at = (iso, plus = 0) => new Date(Date.parse(iso) + plus * MIN).toISOString();
const asked = (pid, ts, extra = {}) => ({ type: 'user', sessionId: 's1', promptId: pid, origin: { kind: 'human' }, entrypoint: 'cli', timestamp: ts, message: { role: 'user', content: 'x'.repeat(20) }, ...extra });
const did = (rid, pid, ts, extra = {}) => ({ type: 'assistant', sessionId: 's1', promptId: pid, requestId: rid, timestamp: ts, message: { model: 'claude-opus-5-5', content: [], usage: { input_tokens: 2, output_tokens: 10 } }, ...extra });
const day = (d, start) => [asked(`${d}a`, at(start)), ...[1, 2, 3, 4, 5].map((m) => did(`${d}a${m}`, `${d}a`, at(start, m))),
  asked(`${d}b`, at(start, 9)), ...[10, 12, 14, 16, 18, 20, 22, 24].map((m) => did(`${d}b${m}`, `${d}b`, at(start, m)))];
const aside = { isSidechain: true, agentId: 'x1' };
const TODAY = '2026-12-09T13:50:00Z';

const popover = async (answer, card) => {
  const drawn = [], els = new Map();
  const el = () => ({ innerHTML: '', children: [], addEventListener() {}, classList: { add() {}, remove() {} }, getBoundingClientRect: () => ({ height: 0 }) });
  const ctx = new Proxy({ measureText: () => ({ width: 40 }), fillText: (t) => drawn.push(t) }, { get: (o, k) => o[k] ?? (() => {}), set: () => true });
  const reply = (u) => (u.startsWith('/api/today') ? answer : u.startsWith('/api/card/time') ? card : u === '/api/popover' ? {} : null);
  const w = { console, URLSearchParams, AbortSignal, Date, Promise, Map, Set, Math, setInterval() {}, setTimeout() {}, addEventListener() {}, location: { search: '', href: '' }, navigator: { onLine: true },
    PuddleFmt: globalThis.PuddleFmt, PuddlePicks: globalThis.PuddlePicks, TeamCards: { presence: () => ({ kind: 'online' }) }, fetch: async (u) => { const r = reply(u); return { ok: r != null, json: async () => r }; },
    document: { visibilityState: 'visible', documentElement: el(), querySelectorAll: () => [], createElement: () => ({ getContext: () => ctx, toDataURL: () => 'data:image/png;base64,AA' }),
      querySelector: (s) => (['#team', '#upd', '#picks'].includes(s) ? null : els.get(s) || els.set(s, el()).get(s)) } };
  w.window = w;
  const src = fs.readFileSync(new URL('../companion/public/me/popover.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '');
  vm.runInNewContext(src, w);
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  await w.trayTick(false);
  const html = els.get('#pp').innerHTML;
  return { icon: drawn[0], stats: Object.fromEntries([...html.matchAll(/<b>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map((m) => [m[2], m[1]])), week: els.get('#me .pm-v').innerHTML };
};

test('time worked is one number: the icon, the menu, the Today card and 7D agree, and a subagent does not move it', async () => {
  const logs = path.join(home, 'projects', 'proj'), sub = path.join(logs, 's1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const write = (file, rows) => fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  write(path.join(logs, 's1.jsonl'), [...day('old', '2026-12-02T09:00:00Z'), ...day('fri', '2026-12-04T09:00:00Z'), ...day('mon', '2026-12-07T09:00:00Z'), ...day('now', TODAY)]);
  write(path.join(sub, 'agent-x1.jsonl'), [asked('nowb', at(TODAY, 15), { ...aside, origin: undefined, message: { role: 'user', content: 'y'.repeat(900) } }), did('x1a', 'nowb', at(TODAY, 17), aside)]);
  fs.utimesSync(path.join(sub, 'agent-x1.jsonl'), new Date(NOW), new Date(NOW));
  fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ on: true, since: '2026-11-30T00:00:00Z' }));
  const store = openDb(path.join(home, 'personal.db')), db = new DatabaseSync(path.join(home, 'personal.db'));
  try {
    makeBackfill(store.db, { home, notify() {}, log() {} }).run();
    const keeper = makeCardKeeper(db);
    await keeper.catchUp(); await keeper.drain();
    const me = makeMeAnswers(db), t = await me.today({ tz: 0, now: NOW });
    const from = Date.parse('2026-12-03T00:00:00Z'), card = await me.card({ name: 'time', search: `from=${from}&to=${Date.parse('2026-12-10T00:00:00Z')}`, tz: 0 });
    const work = card.people[0].work, clock = globalThis.PuddleFmt.clock;
    const own = new Map(work.days.map(([d, , you]) => [d, you]));

    assert.equal(own.get('2026-12-09'), 9, '5 minutes for the first prompt, 4 from the agent\'s last answer to the second');
    assert.equal(t.person.today.you, own.get('2026-12-09'), 'the Today card');
    assert.equal(t.activeSeconds, t.person.today.you * 60, 'the label');
    assert.equal(t.byHour.reduce((a, v) => a + v, 0), t.person.today.you, 'its hours');
    assert.equal(work.you, 27, 'three days of 7D; the fourth is older');
    assert.equal(t.weekMinutes, work.you, '7D');
    assert.ok(t.person.today.minutes > t.person.today.you && work.agent > work.you, 'agent time is a different number');

    const shown = await popover(t, card);
    assert.equal(shown.icon, clock(t.person.today.you), 'the menu bar icon');
    const d = new Date(), local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const bars = await popover(t, { people: [{ work: { days: [[local, 125, 7]] } }] });
    assert.match(bars.week, /0:07"/, 'the week bars, own time');
    assert.deepEqual(shown.stats, { Today: clock(t.person.today.you), '7D': clock(work.you) }, 'the menu');
  } finally { db.close(); store.close(); fs.rmSync(home, { recursive: true, force: true }); }
});
