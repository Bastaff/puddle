import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './port.js';

const DAY = 864e5;

test('Me shows a report is due until a report is saved, also for someone who worked today', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-report-due-')), home = path.join(root, 'home');
  for (const [k, d] of [['HOME', 'mac'], ['CLAUDE_CONFIG_DIR', 'claude'], ['CODEX_HOME', 'codex'], ['ANTIGRAVITY_HOME', 'antigravity']]) { process.env[k] = path.join(root, d); fs.mkdirSync(process.env[k], { recursive: true }); }
  const { openDb } = await import('../collector/db.js');
  const { setupCards, buildCards } = await import('../collector/cards/index.js');
  const { eventRow } = await import('../collector/otlp.js');
  const { startPersonal } = await import('../companion/personal.js');
  fs.mkdirSync(home, { recursive: true });
  const now = Date.now(), seed = openDb(path.join(home, 'personal.db'));
  seed.insertEvents([3.5, 0.01].map((d, i) => eventRow('user_prompt', now - d * DAY, { 'user.account_uuid': 'u1', 'session.id': `s${i}`, 'prompt.id': `p${i}`, prompt_length: 5, 'prompt.source': 'typed' })));
  await setupCards(seed.sql); await buildCards(seed.sql);
  seed.close();
  const port = await freePort(), me = startPersonal({ home, port, listen: true });
  const due = async () => { const r = await fetch(`http://127.0.0.1:${port}/api/card/flags?from=${now - 7 * DAY}&to=${now + 60_000}&tz=0`); assert.equal(r.status, 200); return (await r.json()).people.flatMap((p) => p.flags).filter((f) => f.kind === 'report'); };
  try {
    const [f] = await due();
    assert.equal(f?.text, 'Run puddle-report');
    assert.equal(f.at, f.evidence.since);
    fs.mkdirSync(path.join(home, 'reports'));
    fs.writeFileSync(path.join(home, 'reports', `${new Date(now).toISOString().replace(/[-:]|\.\d+/g, '')}.json`), JSON.stringify({ projects: [] }));
    assert.deepEqual(await due(), []);
  } finally { me.close(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(root, { recursive: true, force: true }); }
});
