import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { codexPlan, classifyCodex } from './agents/codex.js';

const exe = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };

export function codexBinary(home, env = {}) {
  const fixed = ['/opt/homebrew/bin/codex', '/usr/local/bin/codex', path.join(home, '.local/bin/codex'), path.join(home, '.npm-global/bin/codex'),
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex', '/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex', '/Applications/Codex.app/Contents/Resources/codex'];
  const onPath = String(env.PATH || '').split(':').filter(Boolean).map((d) => path.join(d, 'codex'));
  const ext = [];
  for (const d of ['.vscode', '.vscode-insiders', '.cursor', '.windsurf']) {
    let list = []; try { list = fs.readdirSync(path.join(home, d, 'extensions')).filter((n) => /^openai\.chatgpt-/.test(n)).sort().reverse(); } catch {}
    for (const n of list) for (const arch of ['macos-aarch64', 'macos-x86_64']) ext.push(path.join(home, d, 'extensions', n, 'bin', arch, 'codex'));
  }
  return [...onPath, ...fixed, ...ext].find(exe) || null;
}

export function readCodexLimits(bin, { home, timeout = 15_000, spawnImpl = spawn } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const p = spawnImpl(bin, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], env: { HOME: home, PATH: '/usr/bin:/bin', ...(process.env.CODEX_HOME ? { CODEX_HOME: process.env.CODEX_HOME } : {}) } });
    const finish = (v) => { if (done) return; done = true; clearTimeout(t); try { p.kill(); } catch {} resolve(v); };
    const t = setTimeout(() => finish(null), timeout); t.unref?.();
    p.on('error', () => finish(null)); p.on('exit', () => finish(null));
    const send = (m) => { try { p.stdin.write(JSON.stringify(m) + '\n'); } catch {} };
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.id === 1) { if (m.error) return finish(null); send({ method: 'initialized' }); send({ id: 2, method: 'account/rateLimits/read' }); }
      else if (m.id === 2) finish(m.error ? null : m.result || null);
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'puddle', title: 'Puddle', version: '1' } } });
  });
}

export function limitsToPlan(result, ts = Date.now()) {
  const rl = result?.rateLimits;
  if (!rl) return null;
  const w = (x) => (x ? { used_percent: x.usedPercent, window_minutes: x.windowDurationMins, resets_at: x.resetsAt } : null);
  return codexPlan({ primary: w(rl.primary), secondary: w(rl.secondary) }, ts, typeof result.accountId === 'string' ? result.accountId : null);
}

export function makeCodexLimits({ home, env = process.env, record, log = () => {}, every = 2 * 60_000, read = readCodexLimits }) {
  let timer = null, closed = false, bin = null, found = 0;
  async function tick() {
    if (closed) return;
    if (fs.existsSync(path.join(env.CODEX_HOME || path.join(home, '.codex'), 'auth.json'))) {
      if (!bin || Date.now() - found > 3600_000) { bin = codexBinary(home, env); found = Date.now(); }
      if (bin) {
        const plan = limitsToPlan(await read(bin, { home }).catch(() => null));
        let id = null; try { id = classifyCodex(JSON.parse(fs.readFileSync(path.join(env.CODEX_HOME || path.join(home, '.codex'), 'auth.json'), 'utf8')))?.id || null; } catch {}
        if (plan) record({ ...plan, org: id || plan.org });
      }
    }
    if (!closed) { timer = setTimeout(tick, every); timer.unref?.(); }
  }
  timer = setTimeout(tick, 5_000); timer.unref?.();
  return { tick, close() { closed = true; clearTimeout(timer); } };
}
