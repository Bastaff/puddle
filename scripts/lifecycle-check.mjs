import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { keyed } from './local-key.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const prod = args.includes('--prod');
const expect = opt('expect', 'installed');
const app = opt('app', prod ? '/Applications/Puddle.app' : '/Applications/Puddle Dev.app');
const label = prod ? 'rip.puddle.mac.collector' : 'rip.puddle.mac.dev.collector';
const [api, me] = prod ? [4600, 4601] : [4610, 4611];
const data = path.join(os.homedir(), prod ? '.puddle' : '.puddle-dev');
const uid = process.getuid();

const sh = (cmd, a) => { const r = spawnSync(cmd, a, { encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout || '').trim() }; };
const get = async (port, p) => { try { const r = await keyed(data, api, me)(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(4000) }); return { status: r.status, body: await r.text() }; } catch { return { status: 0, body: '' }; } };
const nameOf = prod ? 'Puddle.app' : 'Puddle Dev.app';

const job = sh('/bin/launchctl', ['print', `gui/${uid}/${label}`]);
const collector = Number((job.out.match(/^\s*pid = (\d+)/m) || [])[1]) || null;
const helpers = sh('/bin/ps', ['-axo', 'pid=,ppid=,command=']).out.split('\n').map((l) => l.trim().split(/\s+/)).filter((w) => w.slice(2).join(' ').includes(`${nameOf}/Contents/MacOS/node`) && w.slice(2).join(' ').includes('companion/server.js')).map(([pid, ppid]) => ({ pid: Number(pid), ppid: Number(ppid) }));
const oldLogin = (prod ? ['Puddle', 'Joule'] : []).filter((l) => sh('/bin/launchctl', ['print', `gui/${uid}/${l}`]).ok || fs.existsSync(path.join(os.homedir(), 'Library/LaunchAgents', `${l}.plist`)));
const st = await get(api, '/api/status');
const status = st.status === 200 ? JSON.parse(st.body) : null;

const checks = [];
const check = (name, ok, got) => checks.push({ name, ok: Boolean(ok), got });
if (expect === 'installed') {
  const real = fs.existsSync(app) ? fs.realpathSync(app) : app;
  check('app exists', fs.existsSync(app), app);
  check('collector running', job.ok && collector, job.ok ? 'loaded, not running' : 'not loaded');
  check('one helper, started by the collector', helpers.length === 1 && helpers[0].ppid === collector, JSON.stringify(helpers));
  check('helper belongs to this app', status?.app === real, status?.app);
  check('helper runs from a permanent place', status?.place === 'permanent', status?.place);
  const page = await get(me, '/');
  const assets = [...page.body.matchAll(/(?:src|href)="(\/[^"#?]+\.(?:js|css))(?:\?[^"#]*)?"/g)].map((m) => m[1]);
  const bad = [];
  for (const a of assets) { const r = await get(me, a); if (r.status !== 200) bad.push(`${a} ${r.status}`); }
  check('Me page and its files load', page.status === 200 && assets.length > 0 && !bad.length, page.status === 200 ? `${assets.length} files${bad.length ? `, failing: ${bad.join(', ')}` : ''}` : page.status);
} else {
  check('collector job gone', !job.ok, job.ok ? `still loaded${collector ? `, pid ${collector}` : ''}` : 'gone');
  check('no helper', helpers.length === 0, helpers.length);
  check('nothing answers', !status, status ? status.app : 'quiet');
  check('app not where it was', !fs.existsSync(app), app);
  if (args.includes('--history-deleted')) check('history deleted', !fs.existsSync(data), data);
}
check('no old login items', oldLogin.length === 0, oldLogin.join(', ') || 'none');
for (const f of args.filter((a, i) => args[i - 1] === '--same')) {
  const [file, copy] = f.split('=');
  check(`${path.basename(file)} as before`, fs.existsSync(copy) ? fs.existsSync(file) && fs.readFileSync(file).equals(fs.readFileSync(copy)) : !fs.existsSync(file), file);
}

for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name}${c.ok ? '' : `: ${c.got}`}`);
const failed = checks.filter((c) => !c.ok).length;
console.log(failed ? `${failed} failed` : 'all good');
process.exit(failed ? 1 : 0);
