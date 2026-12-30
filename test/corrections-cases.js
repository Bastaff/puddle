import assert from 'node:assert/strict';
import { parseLogs, eventRow } from '../collector/otlp.js';
import { toOtlp } from '../companion/mirror.js';
import { estimateCost } from '../collector/pricing.js';

export const MIN = 60_000, Q = 15 * MIN, H = 60 * MIN;
export const T0 = Math.floor((Date.now() - 6 * H) / Q) * Q + MIN;
export const claim = (user) => (r) => {
  for (const k of ['user.email', 'user.account_uuid', 'user.account_id', 'user.id', 'organization.id']) delete r.attrs[k];
  r.identity = { key: user, email: null, account_uuid: null, organization_id: null, user_id: null, name: user, country: null, timezone: null };
  return r;
};
export const macRow = (dedupe, name, ts, extra = {}, attrs = {}) => ({ id: 1, dedupe, name, ts, session_id: 's1', attrs_json: JSON.stringify({ recovered_from: 'session log', ...attrs }), ...extra });
export const history = (rows, user = 'U') => parseLogs(toOtlp(rows, 'UTC')).map(claim(user));
export const live = (name, ts, attrs, user = 'U') => claim(user)(eventRow(name, ts, { 'user.account_uuid': user, 'session.id': 's1', ...attrs }));
export const row = async (store, key) => { const r = await store.sql.one('SELECT ts, prompt_length, input_tokens, output_tokens, cache_read, cost_usd, duration_ms, user_key, attrs_json FROM events WHERE dedupe = ?', [key]); return { ...r, ts: Number(r.ts), attrs: JSON.parse(r.attrs_json) }; };
export const prompt = (ts, len, attrs = {}, extra = {}) => macRow('up:p1', 'user_prompt', ts, { prompt_id: 'p1', prompt_length: len, ...extra }, attrs);
export const priceOf = (inp, out) => estimateCost('claude-opus-5-5', { input_tokens: inp, output_tokens: out });
export const call = (ts, inp, out, extra = {}) => macRow('api:r1', 'api_request', ts, { prompt_id: 'p1', model: 'claude-opus-5-5', input_tokens: inp, output_tokens: out, cache_read: 0, cache_creation: 0, cost_usd: priceOf(inp, out), ...extra });

export const CORRECTS = 'a row from the Mac\'s session log corrects the live one, a later log row corrects an earlier one, a late live copy changes nothing';
export async function corrects(store) {
  await store.insertEvents([live('user_prompt', T0 + 100_000, { 'prompt.id': 'p1', prompt_length: 900, 'prompt.mode': 'plan' }), live('api_request', T0 + 2 * MIN, { request_id: 'r1', 'prompt.id': 'p1', model: 'claude-opus-5-5', input_tokens: 5, output_tokens: 6, cost_usd: 0.4, duration_ms: 3000, ttft_ms: 40 })]);
  await store.insertEvents(history([prompt(T0, 20, { 'prompt.source': 'typed', queued_ms: 4000 }), call(T0 + MIN, 7, 8)]));
  let p = await row(store, 'up:p1'), a = await row(store, 'api:r1');
  assert.deepEqual([p.ts, p.prompt_length, p.attrs['prompt.source'], Number(p.attrs.queued_ms)], [T0, 20, 'typed', 4000]);
  assert.equal(p.attrs['prompt.mode'], 'plan', 'what only live telemetry says is kept');
  assert.deepEqual([a.ts, a.input_tokens, a.output_tokens, a.cost_usd], [T0 + MIN, 7, 8, priceOf(7, 8)]);
  assert.equal(a.duration_ms, 3000, 'what the log does not know is not erased');

  assert.equal(await store.insertEvents(history([prompt(T0 + 20 * MIN, 30, { 'prompt.source': 'subagent' }), call(T0 + MIN, 7, 9)])), 2);
  p = await row(store, 'up:p1');
  assert.deepEqual([p.ts, p.prompt_length, p.attrs['prompt.source'], p.attrs.queued_ms], [T0 + 20 * MIN, 30, 'subagent', undefined], 'a wait the log no longer gives is gone');
  assert.equal((await row(store, 'api:r1')).output_tokens, 9);

  const was = [await row(store, 'up:p1'), await row(store, 'api:r1')].map((r) => [r.ts, r.prompt_length, r.output_tokens]);
  assert.equal(await store.insertEvents(history([prompt(T0 + 20 * MIN, 30, { 'prompt.source': 'subagent' }), call(T0 + MIN, 7, 9)])), 0, 'the same row again is no change');
  await store.insertEvents([live('user_prompt', T0 + 100_000, { 'prompt.id': 'p1', prompt_length: 900 }), live('api_request', T0 + 2 * MIN, { request_id: 'r1', model: 'claude-opus-5-5', input_tokens: 5, output_tokens: 6 })]);
  await store.insertEvents(history([prompt(T0 - H, 1), call(T0 - H, 1, 1)], 'V'));
  assert.deepEqual([await row(store, 'up:p1'), await row(store, 'api:r1')].map((r) => [r.ts, r.prompt_length, r.output_tokens]), was, 'nor does live telemetry or another account');
  assert.equal((await row(store, 'up:p1')).user_key, 'U');
}
