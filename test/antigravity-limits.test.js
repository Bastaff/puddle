import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { antigravityService, statusToPlan, makeAntigravityLimits } from '../companion/antigravity-limits.js';
import { clean } from '../companion/plan.js';

const NOW = Date.parse('2026-12-02T10:00:00Z');
const status = (configs) => ({ userStatus: { name: 'Someone', email: 'someone@example.test', cascadeModelConfigData: { clientModelConfigs: configs } } });

test('Antigravity\'s quota becomes a 7-day reading of what is used; models without a quota are skipped; nothing else is kept', () => {
  const r = statusToPlan(status([
    { label: 'Gemini 4 Hydrogen (High)', quotaInfo: { remainingFraction: 0.320292, resetTime: '2026-12-09T10:02:15Z' } },
    { label: 'Gemini 4 Hydrogen (Low)', quotaInfo: { remainingFraction: 0.5, resetTime: '2026-12-09T10:02:15Z' } },
    { label: 'Gemini 4 Neon (5h)', quotaInfo: { remainingFraction: 0.9, resetTime: '2026-12-02T13:00:00Z' } },
    { label: 'Claude Opus 5.5', quotaInfo: {} },
    { label: 'Claude Sonnet 5.5' },
  ]), NOW, 'google');
  assert.deepEqual(r, { agent: 'antigravity', org: 'google', five_pct: 10, five_reset: Date.parse('2026-12-02T13:00:00Z'), week_pct: 68, week_reset: Date.parse('2026-12-09T10:02:15Z'), month_pct: null, month_reset: null, ts: NOW });
  assert.ok(!JSON.stringify(r).includes('someone'));
  assert.ok(clean(r, NOW), 'the plan store accepts Antigravity readings');
  assert.equal(statusToPlan(status([{ label: 'x', quotaInfo: {} }]), NOW), null);
  assert.equal(statusToPlan(null, NOW), null);
});

test('the local service is found from Antigravity\'s own note, and nothing is asked when Antigravity is not running', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-lim-'));
  assert.equal(antigravityService(home), null);
  const dir = path.join(home, '.gemini', 'antigravity', 'daemon');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hub_123.json'), JSON.stringify({ pid: 1, httpPort: 57958, csrfToken: 'local-code' }));
  assert.deepEqual(antigravityService(home), { port: 57958, csrf: 'local-code' });
  const asked = [], got = [];
  const lim = makeAntigravityLimits({ home, record: (r) => got.push(r), account: () => 'google',
    read: async (svc) => { asked.push(svc.port); return status([{ quotaInfo: { remainingFraction: 0.25, resetTime: new Date(Date.now() + 6 * 864e5).toISOString() } }]); } });
  await lim.tick(); lim.close();
  assert.deepEqual(asked, [57958]);
  const early = makeAntigravityLimits({ home, record: (r) => got.push(r), account: () => null, read: async () => { asked.push('early'); return null; } });
  await early.tick(); early.close();
  assert.ok(!asked.includes('early'), 'no reading before the account is known, so it is never stored twice');
  assert.equal(got[0].week_pct, 75);
  assert.equal(got[0].org, 'google');
  fs.rmSync(home, { recursive: true, force: true });
});
