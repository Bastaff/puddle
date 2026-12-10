import { test, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

vm.runInThisContext(fs.readFileSync(new URL('../collector/public/cardload.js', import.meta.url), 'utf8'));
const { load, merge, TEAM } = globalThis.PuddleCards;

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());
const settle = () => new Promise((r) => setImmediate(r));
const later = async (ms) => { mock.timers.tick(ms); await settle(); await settle(); };
const answer = (n) => ({ [`${n}Card`]: `${n} answer`, people: [{ user_key: 'u1', [`${n}Count`]: 1 }] });
const building = () => Promise.reject(new Error('view 503'));

function server(fail) {
  const asked = {};
  const get = (u) => {
    const n = u.slice('/api/card/'.length, u.indexOf('?'));
    asked[n] = (asked[n] || 0) + 1;
    const f = fail[n];
    if (f && f.left-- > 0) return f.how();
    return Promise.resolve(answer(n));
  };
  return { get, asked };
}

test('one card fails, one is still building, one answers bad JSON: the other cards arrive at once', async () => {
  const { get } = server({ tokens: { left: 9, how: () => Promise.reject(new Error('view 500')) }, models: { left: 9, how: building }, tools: { left: 9, how: () => Promise.reject(new SyntaxError('bad json')) } });
  const rs = await load(get, TEAM, 'from=1&to=2', { live: () => true, got: () => {} });
  const m = merge(rs);
  for (const n of TEAM.filter((x) => !['tokens', 'models', 'tools'].includes(x))) assert.equal(m[`${n}Card`], `${n} answer`, n);
  assert.equal(m.tokensCard, undefined);
  assert.equal(m.people[0].promptsCount, 1);
});

test('a failed card is asked again after a short, growing wait and arrives by itself', async () => {
  const { get, asked } = server({ models: { left: 2, how: building } });
  const got = [];
  const rs = await load(get, TEAM, 'q', { live: () => true, got: (x) => got.push(merge(x)) });
  assert.equal(merge(rs).modelsCard, undefined);
  assert.equal(asked.models, 1);
  await later(1999);
  assert.equal(asked.models, 1, 'not asked again at once');
  await later(1);
  assert.equal(asked.models, 2);
  assert.equal(got.length, 0);
  await later(3999);
  assert.equal(asked.models, 2, 'the second wait is longer');
  await later(1);
  assert.equal(asked.models, 3);
  assert.equal(got.length, 1);
  assert.equal(got[0].modelsCard, 'models answer');
  assert.equal(got[0].promptsCard, 'prompts answer', 'the cards that answered first are kept');
  await later(600_000);
  assert.equal(asked.models, 3, 'no more asks once it answered');
  assert.equal(TEAM.filter((n) => n !== 'models').every((n) => asked[n] === 1), true, 'the others are asked once');
});

test('it keeps trying while the view is current, never waiting more than a minute', async () => {
  const { get, asked } = server({ work: { left: 1e9, how: building } });
  await load(get, TEAM, 'q', { live: () => true, got: () => {} });
  for (const ms of [2000, 4000, 8000, 16000, 32000]) await later(ms);
  assert.equal(asked.work, 6);
  await later(60_000);
  assert.equal(asked.work, 7);
  await later(60_000);
  assert.equal(asked.work, 8);
});

test('after the page moves to another period, an old card is neither asked again nor drawn', async () => {
  const { get, asked } = server({ models: { left: 1, how: building }, tools: { left: 9, how: building } });
  let live = true;
  const got = [];
  await load(get, TEAM, 'q', { live: () => live, got: (x) => got.push(x) });
  live = false;
  await later(600_000);
  assert.equal(asked.models, 1);
  assert.equal(asked.tools, 1);
  assert.deepEqual(got, []);
});

test('an answer that lands after the page moved on is dropped', async () => {
  let release;
  let live = true;
  const asked = {};
  const get = (u) => {
    const n = u.slice(10, u.indexOf('?'));
    asked[n] = (asked[n] || 0) + 1;
    if (n === 'models') return asked[n] === 1 ? building() : new Promise((r) => { release = () => r(answer(n)); });
    return Promise.resolve(answer(n));
  };
  const got = [];
  await load(get, TEAM, 'q', { live: () => live, got: (x) => got.push(x) });
  await later(2000);
  assert.equal(asked.models, 2);
  live = false;
  release();
  await settle();
  assert.deepEqual(got, []);
});

test('an aborted view stops: nothing is delivered and nothing is asked again', async () => {
  const abort = () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
  const { get, asked } = server({ models: { left: 9, how: abort } });
  await assert.rejects(load(get, TEAM, 'q', { live: () => true, got: () => assert.fail('delivered') }), { name: 'AbortError' });
  await later(600_000);
  assert.equal(asked.models, 1);
});

test('when every card fails, or the list of people fails, the view fails as a whole as before', async () => {
  const all = Object.fromEntries(TEAM.map((n) => [n, { left: 9, how: building }]));
  await assert.rejects(load(server(all).get, TEAM, 'q', { live: () => true, got: () => {} }), /503/);
  await assert.rejects(load(server({ people: { left: 9, how: building } }).get, TEAM, 'q', { live: () => true, got: () => {} }), /503/);
  await later(600_000);
});

test('without a way to deliver late cards (a prefetch), any failure fails the view as before', async () => {
  const { get, asked } = server({ models: { left: 9, how: building } });
  await assert.rejects(load(get, TEAM, 'q'), /503/);
  await later(600_000);
  assert.equal(asked.models, 1);
});
