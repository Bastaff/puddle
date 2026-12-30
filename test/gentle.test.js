import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { makeGentle } from '../companion/gentle.js';
import { freePort } from './port.js';
import { keyed } from '../scripts/local-key.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-gentle-'));
Object.assign(process.env, { HOME: dir, CLAUDE_CONFIG_DIR: path.join(dir, '.claude'), CODEX_HOME: path.join(dir, 'codex'), ANTIGRAVITY_HOME: path.join(dir, 'antigravity') });
const { startPersonal } = await import('../companion/personal.js');
const file = path.join(dir, 'echo.mjs');
fs.writeFileSync(file, `import { parentPort, workerData } from 'node:worker_threads';
parentPort.on('message', (m) => { if (m.boom) throw new Error('boom'); if (m.stop) process.exit(0); parentPort.postMessage({ said: m, from: workerData.name, pid: process.pid, signer: process.env.PUDDLE_SIGNER ?? null }); });`);
const url = new URL(`file://${file}`), next = (w, ev = 'message') => new Promise((ok) => w.once(ev, ok));
const ends = async (pid) => { for (let i = 0; i < 100; i++) { try { process.kill(pid, 0); } catch { return true; } await new Promise((ok) => setTimeout(ok, 50)); } return false; };

test('reading runs in one process at background priority; answering stays in this one', { skip: process.platform !== 'darwin' }, async () => {
  const said = [], g = makeGentle({ log: (m) => said.push(m), env: { ...process.env, PUDDLE_SIGNER: '3' } });
  try {
    const a = g.thread(url, { workerData: { name: 'a' } }), b = g.thread(url, { workerData: { name: 'b' } });
    const got = [next(a), next(b)];
    a.postMessage({ n: 1 }); b.postMessage({ when: new Map([['x', 2]]) });
    const [ra, rb] = await Promise.all(got);
    assert.deepEqual([ra.from, ra.said, rb.from, rb.said], ['a', { n: 1 }, 'b', { when: new Map([['x', 2]]) }]);
    assert.equal(ra.pid, rb.pid, 'one process for both');
    assert.notEqual(ra.pid, process.pid);
    assert.equal(ra.signer, null, 'the signing pipe stays with the helper');
    const pri = (pid) => Number(execFileSync('/bin/ps', ['-o', 'pri=', '-p', String(pid)]).toString());
    assert.ok(pri(ra.pid) <= 4, `background priority, was ${pri(ra.pid)}`);
    assert.ok(g.used().rss > 0 && g.used().user > 0, 'what it uses is counted');

    const err = next(a, 'error'), out = next(a, 'exit');
    a.postMessage({ boom: true });
    assert.equal((await err).message, 'boom');
    assert.equal(await out, 1);

    const gone = next(b, 'exit'), before = g.used().user;
    process.kill(ra.pid, 'SIGKILL');
    await gone;
    assert.equal(said.length, 1);
    const c = g.thread(url, { workerData: { name: 'c' } }), again = next(c);
    c.postMessage({ n: 3 });
    const rc = await again;
    assert.notEqual(rc.pid, ra.pid, 'a new process after the first ended');
    assert.ok(g.used().user >= before, 'what the first one used stays counted');
    g.close();
    assert.ok(await ends(rc.pid), 'it ends with the helper');
  } finally { g.close(); }
});

test('where macOS\'s background policy is missing, reading stays on a thread here', async () => {
  const g = makeGentle({ policy: path.join(dir, 'missing') }), w = g.thread(url, { workerData: { name: 'w' } });
  const got = next(w);
  w.postMessage({ n: 1 });
  assert.equal((await got).pid, process.pid);
  assert.equal(g.pid(), null);
  w.postMessage({ stop: true }); await next(w, 'exit');
  g.close();
});

const mac = { skip: process.platform !== 'darwin' };
const until = async (what, ms = 60_000) => { for (const t = Date.now(); Date.now() - t < ms;) { const r = await what(); if (r) return r; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('took too long'); };

test('a reader that dies while reading starts again by itself, pages answer meanwhile, and each log line counts once', mac, async () => {
  const at = (s) => new Date(Date.now() - 3600_000 + s * 1000).toISOString(), logs = path.join(dir, '.claude', 'projects', 'p'), home = path.join(dir, 'home');
  fs.mkdirSync(logs, { recursive: true }); fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ since: new Date(Date.now() - 864e5).toISOString() }));
  fs.writeFileSync(path.join(logs, '11111111-1111-4111-8111-111111111111.jsonl'), [
    { type: 'user', sessionId: 's1', promptId: 'p1', timestamp: at(0), origin: { kind: 'human' }, message: { role: 'user', content: 'hello' } },
    ...Array.from({ length: 50 }, (_, i) => ({ type: 'assistant', sessionId: 's1', promptId: 'p1', requestId: `r${i}`, timestamp: at(i + 1), message: { model: 'claude-opus-5-5', content: [], usage: { input_tokens: 2, output_tokens: 10 } } })),
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const said = [], g = makeGentle({ log: (m) => said.push(m) }), port = await freePort(2), p = startPersonal({ home, port, gentle: g, log: (m) => said.push(m) });
  try {
    const first = await until(() => g.pid());
    process.kill(first, 'SIGKILL');
    await until(() => said.some((m) => /reading process ended: SIGKILL/.test(m)));
    const r = await keyed(home, port)(`http://127.0.0.1:${port}/api/today?tz=0`);
    assert.equal(r.status, 200, 'pages answer while nothing reads');
    await until(() => { const st = p.backfill.status(); return st.lastRun && !st.running && !st.error; });
    assert.notEqual(g.pid(), first);
    const n = () => p.store.db.prepare("SELECT name, COUNT(*) n FROM events WHERE name IN ('api_request', 'user_prompt') GROUP BY name ORDER BY name").all().map((x) => [x.name, x.n]);
    assert.deepEqual(n(), [['api_request', 50], ['user_prompt', 1]]);
    p.backfill.run({ full: true });
    await until(() => !p.backfill.status().running);
    assert.deepEqual(n(), [['api_request', 50], ['user_prompt', 1]]);
  } finally { p.close(); g.close(); }
  await new Promise((ok) => setTimeout(ok, 2500));
});

test('the reader ends when the helper is killed', mac, async () => {
  const code = `import { makeGentle } from ${JSON.stringify(new URL('../companion/gentle.js', import.meta.url).href)};
const g = makeGentle(), w = g.thread(new URL(${JSON.stringify(url.href)}), { workerData: { name: 'k' } });
w.on('message', (m) => console.log(m.pid)); w.postMessage({ n: 1 }); setInterval(() => {}, 1000);`;
  const helper = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const pid = Number(await new Promise((ok) => helper.stdout.once('data', (d) => ok(String(d)))));
  process.kill(pid, 0);
  helper.kill('SIGKILL');
  assert.ok(await ends(pid));
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
