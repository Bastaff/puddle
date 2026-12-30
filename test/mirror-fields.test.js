import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toOtlp } from '../companion/mirror.js';
import { fingerprint } from '../companion/cloud.js';

test('mirrored history sends only allow-listed fields, and the account as its fingerprint', () => {
  const stored = { 'user.email': 'dev@acme.io', 'user.account_uuid': 'u-1', 'organization.id': 'org-acme', 'user.display_name': 'Dev',
    tool_input: '{"command":"cat .env"}', error: 'ENOENT /Users/dev/secret.txt', some_future_field: 'x',
    recovered_from: 'session log', 'app.entrypoint': 'cli', 'skill.name': 'review', status_code: 529, 'agent.name': 'Explore', 'agent.id': 'a1b2', 'agent.title': 'Build the settings page' };
  const rows = [{ dedupe: 'tr:t-1', ts: 1, name: 'tool_result', session_id: 'work-1', tool_name: 'Bash', success: 1, duration_ms: 40, attrs_json: JSON.stringify(stored) }];
  const rec = toOtlp(rows, 'Europe/Berlin', () => 'org-acme').resourceLogs[0].scopeLogs[0].logRecords[0];
  const a = Object.fromEntries(rec.attributes.map((x) => [x.key, x.value.stringValue]));
  assert.deepEqual(Object.keys(a).sort(), ['agent.id', 'agent.name', 'agent.title', 'app.entrypoint', 'context.org', 'duration_ms', 'event.name', 'recovered_from', 'session.id', 'skill.name',
    'status_code', 'success', 'tool_name', 'tool_use_id'].sort());
  assert.equal(a['context.org'], fingerprint('org-acme'));
  assert.ok(!JSON.stringify(rec).includes('org-acme') && !JSON.stringify(rec).includes('acme.io'), 'neither the account id nor the email leaves');
});

test('what a price depends on is sent with the call', () => {
  const rows = [{ dedupe: 'api:r', ts: 1, name: 'api_request', session_id: 's', model: 'claude-opus-5-6', attrs_json: JSON.stringify({ recovered_from: 'session log', cache_1h: 0, service_tier: 'batch', inference_geo: 'us' }) }];
  const rec = toOtlp(rows, 'Europe/Berlin', () => null).resourceLogs[0].scopeLogs[0].logRecords[0], a = Object.fromEntries(rec.attributes.map((x) => [x.key, Object.values(x.value)[0]]));
  assert.deepEqual([Number(a.cache_1h), a.service_tier, a.inference_geo], [0, 'batch', 'us']);
});

test('a text longer than any real value is left out, never cut', () => {
  const send = (attrs, more = {}) => Object.fromEntries(toOtlp([{ dedupe: 'cx:s:1', ts: 1, name: 'tool_result', session_id: 's', attrs_json: JSON.stringify(attrs), ...more }], 'UTC').resourceLogs[0].scopeLogs[0].logRecords[0].attributes.map((x) => [x.key, x.value.stringValue]));
  const long = send({ 'agent.title': 'x'.repeat(5000), 'skill.name': 'review', error_type: 'y'.repeat(161) }, { tool_name: 'z'.repeat(161) });
  assert.deepEqual(['agent.title', 'error_type', 'tool_name'].filter((k) => k in long), []);
  assert.equal(long['skill.name'], 'review');
  const real = send({ 'agent.title': '\u{1f600}'.repeat(80), 'agent.id': 'a'.repeat(85) }, { tool_name: 'm'.repeat(128), dedupe: `cx:${'s'.repeat(190)}` });
  assert.deepEqual([real['agent.title'].length, real['agent.id'].length, real.tool_name.length, real['puddle.key'].length], [160, 85, 128, 193]);
});
