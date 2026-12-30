import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estimateCost, priceFor, costOfRow, hasOldPrice, changedSince, priceAttrs, pricesWere, PRICES_NOTE } from '../collector/pricing.js';
import { openDb } from '../collector/db.js';

const M1 = 1_000_000, DEC = Date.UTC(2026, 11, 22), JAN = Date.UTC(2027, 0, 1);
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why || ''} ${a} is ${b}`);

test('each model has its published price', () => {
  for (const [id, input, output, read] of [
    ['claude-fable-5-2', 8, 40, 0.2], ['claude-mythos-5-2', 8, 40, 0.2], ['claude-fable-5-1', 10, 50, 0.25], ['claude-mythos-5-1', 10, 50, 0.25], ['claude-fable-5', 10, 50, 1], ['claude-mythos-5', 10, 50, 1],
    ['claude-opus-5-6', 4, 20, 0.2], ['claude-opus-5-5', 4, 20, 0.2], ['claude-opus-5', 5, 25, 0.5], ['claude-opus-4-8', 5, 25, 0.5], ['claude-opus-4-7', 5, 25, 0.5], ['claude-opus-4-6', 5, 25, 0.5], ['claude-opus-4-5', 5, 25, 0.5],
    ['claude-opus-4-1', 15, 75, 1.5], ['claude-opus-4', 15, 75, 1.5], ['claude-sonnet-5-6', 2, 10, 0.1], ['claude-sonnet-5-5', 2, 10, 0.1], ['claude-sonnet-5', 2, 10, 0.2],
    ['claude-sonnet-4-6', 3, 15, 0.3], ['claude-sonnet-4-5', 3, 15, 0.3], ['claude-sonnet-4', 3, 15, 0.3], ['claude-haiku-5-5', 0.1, 0.5, 0.01], ['claude-haiku-4-5', 1, 5, 0.1],
    ['gpt-6.3-astra', 8, 40, 0.4], ['gpt-6.2-astra', 8, 40, 0.4], ['gpt-6.2-sol', 2, 10, 0.1], ['gpt-6.1-terra', 1, 5, 0.05], ['gpt-6.1-sol', 2, 10, 0.1], ['gpt-6-luna', 0.1, 0.5, 0.01], ['gpt-6-astra', 10, 50, 1], ['gpt-6-sol', 2, 10, 0.2],
    ['gpt-5.6-sol', 5, 30, 0.5], ['gpt-5.6-terra', 2, 12, 0.2], ['gpt-5.6-luna', 0.2, 1.2, 0.02], ['gpt-5.5', 5, 30, 0.5], ['gpt-5.5-pro', 30, 180, 30], ['gpt-5.4', 2.5, 15, 0.25], ['gpt-5.4-pro', 30, 180, 30], ['gpt-5.4-mini', 0.75, 4.5, 0.075], ['gpt-5.4-nano', 0.2, 1.25, 0.02],
    ['gpt-5.3-codex', 1.75, 14, 0.175], ['gpt-5.2', 1.75, 14, 0.175], ['gpt-5.2-pro', 21, 168, 21], ['gpt-5.1', 1.25, 10, 0.125], ['gpt-5', 1.25, 10, 0.125], ['gpt-5-mini', 0.25, 2, 0.025], ['gpt-4.1', 2, 8, 0.5], ['gpt-4.1-mini', 0.4, 1.6, 0.1], ['gpt-4o', 2.5, 10, 1.25], ['gpt-4o-mini', 0.15, 0.6, 0.075],
    ['o4-mini', 1.1, 4.4, 0.275], ['o3', 2, 8, 0.5], ['gpt-6.2-cyber', 40, 200, 2], ['gpt-6-cyber', 20, 100, 2], ['gpt-5.6-cyber', 12.5, 75, 1.25], ['gpt-5.5-cyber', 12.5, 75, 1.25],
    ['gemini-4-carbon', 4, 20, 0.2], ['gemini-4-argon', 4, 20, 0.2], ['gemini-4-neon', 3, 15, 0.15], ['gemini-4-hydrogen', 1.5, 7.5, 0.075], ['gemini-helium', 1.5, 7.5, 0.075], ['gemini-3.7-flash', 0.75, 3.75, 0.075],
    ['gemini-3.5-flash-lite', 0.3, 2.5, 0.03], ['gemini-3.1-flash-lite', 0.25, 1.5, 0.025], ['gemini-3.1-pro', 2, 12, 0.2],
  ]) assert.deepEqual(priceFor(id, DEC).slice(0, 4), [id, input, output, read]);
});

test('a price covers its own model only: dates and words fit, another version or size does not', () => {
  const name = (id) => priceFor(id, DEC)?.[0] ?? null;
  for (const [id, model] of [['claude-opus-5-5[1m]', 'claude-opus-5-5'], ['claude-haiku-4-5-20251001', 'claude-haiku-4-5'], ['claude-opus-4-20250514', 'claude-opus-4'], ['claude-sonnet-4@20250514', 'claude-sonnet-4'], ['claude-opus-4-1-20250805', 'claude-opus-4-1'],
    ['claude-opus-5-6-latest', 'claude-opus-5-6'], ['gemini-4-hydrogen-high', 'gemini-4-hydrogen'], ['gemini-4-hydrogen-medium', 'gemini-4-hydrogen'], ['gemini-4-hydrogen-low', 'gemini-4-hydrogen'], ['gemini-3.1-pro-preview', 'gemini-3.1-pro'],
    ['gpt-5.5-cyber-preview', 'gpt-5.5-cyber'], ['gpt-5.6-terra', 'gpt-5.6-terra'], ['gpt-5.4-2026-03-05', 'gpt-5.4'], ['gpt-4o-mini-2024-07-18', 'gpt-4o-mini']]) assert.equal(name(id), model, id);
  for (const id of ['claude-opus-4-9', 'claude-fable-5-3', 'claude-fable-5-3[1m]', 'claude-fable-5-3-20270101', 'claude-opus-5-7', 'claude-opus-5@7', 'claude-sonnet-5-10', 'gpt-5.7', 'gpt-5.7-sol', 'gpt-5.5-codex', 'gpt-5.3-codex-spark', 'claude-opus-5-5-fast', 'gpt-5.6-terra-turbo', 'gpt-6-luna-pro', 'gemini-3.8-flash-lite', 'claude-opus-55', 'codex-auto-review', '', null]) {
    assert.equal(name(id), null, String(id));
    assert.equal(estimateCost(id, { input_tokens: 1 }), null);
  }
});

test('Gemini Flash costs what it cost on the day; long prompts, fast mode and cache writes keep their rates', () => {
  const each = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 1000 };
  for (const m of ['gemini-3.8-flash', 'gemini-3.6-flash-high']) {
    near(estimateCost(m, each, JAN - 1), 0.004575);
    near(estimateCost(m, each, JAN), 0.00915);
    assert.equal(estimateCost(m, each), estimateCost(m, each, Date.now()), 'without a time: today');
  }
  near(estimateCost('gpt-6.3-astra', { input_tokens: 272_000 }), 2.176);
  near(estimateCost('gpt-6.3-astra', { input_tokens: 1000, cache_read_input_tokens: 272_000, output_tokens: 1000 }), (2000 * 8 + 544_000 * 0.4 + 1500 * 40) / M1);
  near(estimateCost('gpt-5.3-codex', { input_tokens: 300_000 }), 0.525, 'no long rate');
  near(estimateCost('claude-haiku-5-5', { input_tokens: 100_001 }), 0.0500005);
  near(estimateCost('gemini-3.1-pro', { input_tokens: 200_001, output_tokens: 1000 }), (200_001 * 4 + 18_000) / M1);
  near(estimateCost('claude-opus-5-6', { input_tokens: 1000, output_tokens: 1000, speed: 'fast' }), 0.048);
  near(estimateCost('claude-fable-5-2', { cache_creation_input_tokens: 3000, cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 } }), 0.042);
});

const rowOf = (model, hour, five, was, more = {}) => {
  const u = { input_tokens: 7, output_tokens: 431, cache_read_input_tokens: 51_234, cache_creation_input_tokens: hour + five, cache_creation: { ephemeral_1h_input_tokens: hour, ephemeral_5m_input_tokens: five }, speed: more.speed };
  return { agent: 'claude-code', model, ts: DEC, input_tokens: 7, output_tokens: 431, cache_read: 51_234, cache_creation: hour + five, cost_usd: estimateCost(model, u, DEC, was), right: estimateCost(model, u, DEC), ...more };
};
test('a stored call keeps its own mix of 1-hour and 5-minute cache writes when its price changes', () => {
  const was = pricesWere(null);
  for (const model of ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5']) for (const [hour, five] of [[0, 0], [9001, 0], [0, 9001], [4000, 5001]]) for (const speed of [null, 'fast']) {
    const r = rowOf(model, hour, five, was, { speed });
    assert.equal(costOfRow(r, was), r.right, `${model} ${hour} ${five} ${speed}`);
    assert.equal(costOfRow({ ...r, cost_usd: r.right }, was), r.right, 'a right cost stays');
  }
  assert.equal(costOfRow({ ...rowOf('claude-fable-5-2', 0, 0, was), model: 'claude-fable-5-3' }, was), null, 'no price, no guess');
  near(costOfRow({ agent: 'codex', model: 'gpt-5.6-sol', ts: DEC, input_tokens: 1000, cache_creation: 400, cost_usd: 1 }), (600 * 5 + 400 * 6.25) / M1, 'Codex input holds its cache writes');
});

const old = (r) => [r.model, r.ts, r.input_tokens, r.output_tokens, r.cache_read, r.cache_creation, r.cost_usd];
test('stored costs follow the price table once: read calls change and are sent again, live Claude Code calls stay', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-price-'));
  process.env.CLAUDE_CONFIG_DIR = process.env.CODEX_HOME = process.env.ANTIGRAVITY_HOME = path.join(dir, 'none');
  const { makeBackfill } = await import('../collector/backfill.js?price=' + Date.now());
  const { makeCardKeeper } = await import('../collector/cards/mac.js');
  const store = openDb(path.join(dir, 'u.db')), db = store.db, keeper = makeCardKeeper(db), logs = [];
  try {
    await keeper.catchUp();
    const was = pricesWere(null), put = db.prepare(`INSERT INTO events (dedupe, model, ts, input_tokens, output_tokens, cache_read, cache_creation, cost_usd, name, user_key, session_id, source, agent, attrs_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'api_request', 'u', 's', ?, ?, '{}')`);
    const fable = rowOf('claude-fable-5-2', 9001, 0, was), opus = rowOf('claude-opus-5-5', 0, 500, was);
    put.run('api:fable', ...old(fable), 'transcript', 'claude-code');
    put.run('api:opus', ...old(opus), 'transcript', 'claude-code');
    put.run('api:live', ...old({ ...fable, cost_usd: 0.123 }), 'otel', 'claude-code');
    put.run('codex-live', 'gpt-5.6-sol', DEC, 1000, 0, 0, 0, 0.004, 'otel', 'codex');
    put.run('api:unknown', ...old({ ...opus, model: 'claude-opus-4-9', cost_usd: 0.2 }), 'transcript', 'claude-code');
    put.run('unsent', ...old(fable), 'transcript', 'claude-code');
    fs.writeFileSync(path.join(dir, 'mirror.json'), JSON.stringify({ last: 5, redo: 0 }));
    await keeper.drain();
    const costs = () => Object.fromEntries(db.prepare('SELECT dedupe, cost_usd c FROM events').all().map((r) => [r.dedupe, r.c]));
    const queued = () => db.prepare('SELECT dedupe FROM mirror_again ORDER BY id').all().map((r) => r.dedupe);
    const bf = () => makeBackfill(db, { home: dir, notify() {}, log: (m) => logs.push(m) });
    const st = bf().run();
    assert.equal(st.error, null);
    const right = { 'api:fable': fable.right, 'api:opus': opus.cost_usd, 'api:live': 0.123, 'codex-live': 0.005, 'api:unknown': null, unsent: fable.right };
    assert.deepEqual(costs(), right);
    const sent = queued().filter((k) => k !== 'unsent');
    assert.deepEqual(sent, ['api:fable', 'codex-live', 'api:unknown']);
    assert.equal(db.prepare(`SELECT value v FROM meta WHERE key = 'prices'`).get().v, PRICES_NOTE);
    await keeper.drain();
    near(db.prepare('SELECT SUM(cost) c FROM event_rollup').get().c, Object.values(right).reduce((a, b) => a + b, 0), 'the summaries follow');

    db.exec('DELETE FROM mirror_again');
    db.prepare(`UPDATE events SET cost_usd = 9 WHERE dedupe = 'api:opus'`).run();
    bf().run();
    assert.equal(costs()['api:opus'], 9, 'the same prices: nothing is looked at again');
    assert.deepEqual(queued(), []);

    const before = JSON.parse(PRICES_NOTE); before.prices.find(([p]) => p === 'claude-opus-5-5')[1] = 6;
    const dearer = rowOf('claude-opus-5-5', 0, 500, before);
    db.prepare(`UPDATE events SET cost_usd = ? WHERE dedupe = 'api:opus'`).run(dearer.cost_usd);
    db.prepare(`UPDATE meta SET value = ? WHERE key = 'prices'`).run(JSON.stringify(before));
    bf().run();
    assert.equal(costs()['api:opus'], dearer.right, 'the next price change needs only the table');
    assert.deepEqual(queued(), ['api:opus']);
    assert.equal(logs.filter((l) => /^prices:/.test(l)).length, 2);
  } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('every row of the table is reachable, and each family of names finds its own model', () => {
  const { prices } = JSON.parse(PRICES_NOTE), froms = new Map();
  for (const [id, input, output, read, from = 0] of prices) {
    assert.deepEqual(priceFor(id, from).slice(0, 4), [id, input, output, read], id);
    if (froms.has(id)) assert.ok(from < froms.get(id), `${id}: newest first`);
    froms.set(id, from);
  }
  for (const [id, model] of [['claude-opus-5-5-20261001', 'claude-opus-5-5'], ['claude-opus-5-5-20261001[1m]', 'claude-opus-5-5'], ['claude-opus-5-5@20261001', 'claude-opus-5-5'], ['claude-opus-4-0', 'claude-opus-4'], ['gpt-6.1-sol-high', 'gpt-6.1-sol'], ['gpt-6-luna-xhigh', 'gpt-6-luna'],
    ['gpt-5-chat-latest', 'gpt-5'], ['gpt-5.3-chat-latest', 'gpt-5.3-chat'], ['gpt-5.2-codex', 'gpt-5.2-codex'], ['gpt-5.1-codex-mini', 'gpt-5.1-codex-mini'], ['codex-mini-latest', 'codex-mini'], ['gemini-3.1-pro-preview-customtools', 'gemini-3.1-pro'], ['gemini-2.5-flash-lite-preview-09-2025', 'gemini-2.5-flash-lite']])
    assert.equal(priceFor(id, DEC)?.[0], model, id);
});

test('a price, a tier and a cache-write charge change on their day', () => {
  const u = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 1000 };
  const on = (m, day, use = u) => estimateCost(m, use, day);
  for (const [m, day, before, after] of [['claude-sonnet-5-5', Date.UTC(2026, 9, 7), 12.2, 12.1], ['gpt-5.6-terra', Date.UTC(2026, 6, 30), 17.75, 14.2], ['gpt-5.6-sol', Date.UTC(2026, 7, 21), 35.5, 24.4], ['gpt-5.6-sol', Date.UTC(2026, 10, 22), 24.4, 35.5],
    ['gemini-4-carbon', Date.UTC(2026, 11, 1), 12.1, 24.2], ['gemini-3.8-flash', JAN, 4.575, 9.15]]) { near(on(m, day - 1) * 1000, before, m); near(on(m, day) * 1000, after, m); }
  const march = Date.UTC(2027, 2, 1, 8), write = { input_tokens: 0, cache_creation_input_tokens: 1000 }, jan12 = Date.UTC(2027, 0, 12);
  near(on('gpt-6.2-sol', march - 1, { output_tokens: 1000, service_tier: 'ultrafast' }), 0.03); near(on('gpt-6.2-sol', march, { output_tokens: 1000, service_tier: 'ultrafast' }), 0.06);
  near(on('gemini-4-hydrogen', jan12 - 1, write), 0.0015); near(on('gemini-4-hydrogen', jan12, write), 0.001875);
  assert.equal(on('gemini-3.5-flash', DEC), null, 'no published price');
});

test('tier, speed and region multiply the price; standard and unknown words do not', () => {
  const cost = (m, more) => estimateCost(m, { output_tokens: 1000, ...more }, DEC) * 1000;
  for (const service_tier of [undefined, null, 'default', 'standard', 'auto', 'constructor', 'new-tier']) near(cost('gpt-6.1-sol', { service_tier }), 10, String(service_tier));
  for (const [m, more, want] of [['gpt-6.1-sol', { service_tier: 'priority' }, 20], ['gpt-6.1-sol', { service_tier: 'fast' }, 20], ['gpt-6.1-sol', { service_tier: 'flex' }, 5], ['gpt-6.1-sol', { service_tier: 'batch' }, 5], ['gpt-6.1-sol', { service_tier: 'ultrafast' }, 60], ['gpt-5.5', { service_tier: 'priority' }, 75],
    ['claude-opus-5-6', { service_tier: 'batch' }, 10], ['claude-opus-5-6', { speed: 'fast', inference_geo: 'us' }, 44], ['claude-opus-5-6', { inference_geo: 'global' }, 20], ['claude-sonnet-4-5', { inference_geo: 'us' }, 15], ['claude-opus-4-6', { speed: 'fast' }, 150]]) near(cost(m, more), want, `${m} ${JSON.stringify(more)}`);
  const r = { agent: 'codex', model: 'gpt-6.1-sol', ts: DEC, output_tokens: 1000 };
  near(costOfRow({ ...r, service_tier: 'priority' }), 0.02); near(costOfRow({ ...r, service_tier: 'default' }), 0.01); near(costOfRow(r), 0.01);
});

test('the log\'s own 1-hour count is used, and only without it is the mix worked out from the cost', () => {
  const was = pricesWere(null), r = rowOf('claude-fable-5-2', 4000, 5001, was);
  assert.equal(costOfRow({ ...r, cache_1h: 4000 }, was), r.right);
  assert.equal(costOfRow({ ...r, cache_1h: 4000, cost_usd: 123 }, was), r.right, 'whatever cost was stored');
  assert.equal(costOfRow({ ...r, cache_1h: 4000, cost_usd: null }, was), r.right);
  assert.equal(costOfRow({ ...r, cache_1h: 0 }, was), rowOf('claude-fable-5-2', 0, 9001).right);
  assert.deepEqual(priceAttrs({ cache_creation_input_tokens: 9001, cache_creation: { ephemeral_1h_input_tokens: 4000 }, service_tier: 'standard', inference_geo: 'global' }), { cache_1h: 4000, service_tier: null, inference_geo: null });
  assert.deepEqual(priceAttrs({ cache_creation_input_tokens: 0, cache_creation: { ephemeral_1h_input_tokens: 0 }, service_tier: 'batch', inference_geo: 'us' }), { cache_1h: null, service_tier: 'batch', inference_geo: 'us' });
  for (const [hour, five] of [[0, 0], [9001, 0], [0, 9001], [4000, 5001]]) {
    const x = rowOf('claude-fable-5-2', hour, five, was);
    assert.equal(hasOldPrice(x, was), true, `${hour} ${five}`);
    assert.equal(hasOldPrice({ ...x, cost_usd: x.right }, was), false);
    assert.equal(hasOldPrice({ ...x, cost_usd: 0.123, cache_1h: hour }, was), false, 'a cost from the agent itself');
  }
  const only = { agent: 'claude-code', model: 'claude-opus-5-6', ts: DEC, input_tokens: 0, output_tokens: 0, cache_read: 0, cache_creation: 12_000 };
  assert.equal(hasOldPrice({ ...only, cost_usd: 12_000 * 6.25 / M1 }, was), true, 'one kind of write at the old price, not a mix at the new one');
});

test('an older price note still reads, and tells which models moved', () => {
  const note = JSON.stringify({ prices: [['claude-fable-5-2', 9, 45, 0.2], ['claude-opus-5-5', 4, 20, 0.2], ['claude-haiku-5-5', 0.1, 0.5, 0.01], ['gemini-3.8-flash', 1.5, 7.5, 0.15, JAN], ['gemini-3.8-flash', 0.75, 3.75, 0.075]], long: { 'claude-haiku-5-5': { over: 100_000, input: 5, output: 5 } } });
  const was = pricesWere(note), moved = changedSince(was);
  near(estimateCost('claude-fable-5-2', { output_tokens: 1000, cache_creation_input_tokens: 2000, cache_creation: { ephemeral_1h_input_tokens: 1000 } }, DEC, was), (45_000 + 9000 * 3.25) / M1);
  near(estimateCost('claude-haiku-5-5', { input_tokens: 100_001 }, DEC, was), 0.0500005);
  near(estimateCost('claude-opus-5-5', { output_tokens: 1000, speed: 'fast' }, DEC, was), 0.04);
  assert.deepEqual(['claude-fable-5-2', 'claude-fable-5-2[1m]', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-new-9'].map((m) => moved(m, DEC)), [true, true, false, false, true, false]);
  const same = changedSince(pricesWere(PRICES_NOTE));
  for (const [id, , , , from = 0] of JSON.parse(PRICES_NOTE).prices) assert.equal(same(id, from), false, id);
  const later = JSON.parse(PRICES_NOTE); later.prices.find(([p, , , , from]) => p === 'gemini-3.8-flash' && from)[1] = 9;
  assert.deepEqual([DEC, JAN].map((t) => changedSince(later)('gemini-3.8-flash-high', t)), [false, true], 'only from its day');
  for (const bad of [undefined, '', 'null', '{']) assert.equal(estimateCost('claude-fable-5-2', { output_tokens: 1000 }, DEC, pricesWere(bad)), 0.05);
});
