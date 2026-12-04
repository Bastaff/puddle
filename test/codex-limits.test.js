import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readCodexLimits, limitsToPlan, codexBinary } from '../companion/codex-limits.js';

const FAKE = `#!${process.execPath}
const rl = require('readline').createInterface({ input: process.stdin });
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
rl.on('line', (l) => { const m = JSON.parse(l);
  if (m.id === 1) { out({ method: 'account/updated', params: {} }); out({ id: 1, result: {} }); }
  if (m.id === 2) out({ id: 2, result: { accountId: 'acct-1', rateLimits: { primary: { usedPercent: 37, windowDurationMins: 300, resetsAt: 1798638076 }, secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1799000000 }, planType: 'pro' } } });
});`;

test('Codex limits come from its own app-server: exact %, the window decides 5-hour, week or month', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-cx-'));
  try {
    const bin = path.join(dir, 'codex'); fs.writeFileSync(bin, FAKE, { mode: 0o755 });
    const r = await readCodexLimits(bin, { home: dir, timeout: 5000 });
    assert.equal(r.rateLimits.primary.usedPercent, 37);
    const p = limitsToPlan(r, 1000);
    assert.deepEqual(p, { agent: 'codex', org: 'acct-1', five_pct: 37, five_reset: 1798638076000, week_pct: 12, week_reset: 1799000000000, month_pct: null, month_reset: null, ts: 1000 });
    assert.equal(limitsToPlan({ rateLimits: { primary: { usedPercent: 0, windowDurationMins: 43200, resetsAt: 1 } } }, 5).month_pct, 0, 'a 30-day window is the month');
    assert.equal(limitsToPlan(null), null);
    assert.equal(await readCodexLimits(path.join(dir, 'missing'), { home: dir, timeout: 2000 }), null, 'no binary: nothing, no crash');
    fs.mkdirSync(path.join(dir, 'bin')); fs.copyFileSync(bin, path.join(dir, 'bin', 'codex')); fs.chmodSync(path.join(dir, 'bin', 'codex'), 0o755);
    assert.equal(codexBinary(dir, { PATH: path.join(dir, 'bin') }), path.join(dir, 'bin', 'codex'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
