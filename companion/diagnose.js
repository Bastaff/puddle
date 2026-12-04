import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dns from 'node:dns/promises';
import { execFile } from 'node:child_process';
import { appBundle } from './update.js';
import { LOG_LINES, LOG_WIDTH, scrubLine } from '../collector/scrub.js';

const run = (cmd, args, ms = 5000) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: ms, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ ok: !err, code: err?.code ?? 0, out: String(stdout || ''), err: String(stderr || '') }));
});
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const APP = /^(Puddle|Joule)( Dev)?\.app$/;

export { LOG_LINES, LOG_WIDTH, scrubLine };
export function tailLog(file, home) {
  try {
    const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, len = Math.min(size, 256 * 1024), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
    return buf.toString('utf8').split('\n').filter(Boolean).slice(-LOG_LINES).map((l) => scrubLine(l, home));
  } catch { return []; }
}

export function placeOf(bundle, home = os.homedir()) {
  if (!bundle) return process.execPath.includes('/AppTranslocation/') ? 'translocated' : 'source';
  if (bundle.startsWith('/Applications/')) return 'applications';
  if (bundle.startsWith(path.join(home, 'Applications') + '/')) return 'user-applications';
  if (bundle.startsWith(path.join(home, 'Downloads') + '/')) return 'downloads';
  return 'other';
}

export function copies(home = os.homedir(), self = null) {
  const out = { applications: 0, 'user-applications': 0, downloads: 0 };
  const look = (dir, key, depth) => {
    let list = []; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (APP.test(e.name) && p !== self) out[key]++;
      else if (depth > 0 && e.isDirectory() && !e.name.endsWith('.app') && !e.name.startsWith('.')) look(p, key, depth - 1);
    }
  };
  look('/Applications', 'applications', 0); look(path.join(home, 'Applications'), 'user-applications', 0); look(path.join(home, 'Downloads'), 'downloads', 2);
  return out;
}

export function gkFacts(text) {
  const lines = String(text).split('\n').filter((l) => /syspolicyd/.test(l)), results = {};
  for (const l of lines) { const m = /evaluateScanResult:\s*(\d{1,3})/.exec(l); if (m) results[m[1]] = (results[m[1]] || 0) + 1; }
  return { lines: lines.length, results, blocked: lines.filter((l) => /reject|denied|deny|blocked|prompt shown|terminat|malware|damaged|not allowed/i.test(l)).length, unsigned: lines.filter((l) => /team: \(null\)/.test(l)).length };
}
const codeOf = (s) => (String(s || '').match(/\b(E[A-Z0-9_]{2,}|ERR_[A-Z0-9_]+)\b/) || [])[1] || (s ? 'other' : null);

export async function diagnose({ dir, home = os.homedir(), serviceUrl = null, scan = null, agents = null, cost = null, errors = [], update = null, seal = process.env.PUDDLE_SEAL || null, signer = null, history = null, connected = false, team = null, version = null, built = null, statusline = null }) {
  const bundle = appBundle(), started = Date.now();
  const [sw, hw, chip, pm, proxy, sig, gk, quar, refused, dev] = await Promise.all([
    run('/usr/bin/sw_vers', []),
    run('/usr/sbin/sysctl', ['-n', 'hw.model', 'hw.memsize']),
    run('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string']),
    run('/usr/bin/pmset', ['-g']),
    run('/usr/sbin/scutil', ['--proxy']),
    bundle ? run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], 20_000) : null,
    bundle ? run('/usr/sbin/spctl', ['-a', '-t', 'exec', bundle], 20_000) : null,
    bundle ? run('/usr/bin/xattr', ['-p', 'com.apple.quarantine', bundle]) : null,
    run('/usr/bin/log', ['show', '--last', '1d', '--style', 'compact', '--predicate', 'process == "syspolicyd" AND (eventMessage CONTAINS[c] "puddle" OR eventMessage CONTAINS[c] "joule")'], 30_000),
    signer?.enabled ? signer.device() : null,
  ]);
  const logState = signer?.enabled ? await signer.log() : null;
  const swv = Object.fromEntries(sw.out.split('\n').map((l) => l.split(':').map((x) => x.trim())).filter((x) => x[1]));
  const [model, mem] = hw.out.trim().split('\n');
  let freeGb = null; try { const st = fs.statfsSync(home); freeGb = Math.round((st.bavail * st.bsize) / 1e9 * 10) / 10; } catch {}
  let net = { dns: null, ms: null, status: null, error: null };
  if (serviceUrl) {
    const host = new URL(serviceUrl).hostname, t = Date.now();
    net.dns = await dns.lookup(host).then(() => true, () => false);
    try { const r = await fetch(`${serviceUrl}/api/app/latest`, { signal: AbortSignal.timeout(10_000) }); net.status = r.status; net.ms = Date.now() - t; } catch (e) { net.error = codeOf(e.cause?.code || e.name); }
  }
  net.proxy = /HTTPSEnable\s*:\s*1|HTTPEnable\s*:\s*1|ProxyAutoConfigEnable\s*:\s*1/.test(proxy.out);
  const stops = (() => { try { return fs.readFileSync(path.join(dir, 'logs', 'stops.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((s) => s.t > Date.now() - 14 * 864e5); } catch { return []; } })();
  const kinds = {}; for (const s of stops) { const k = String(s.code || 'other').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'other'; kinds[k] = (kinds[k] || 0) + 1; }
  const days = (() => { try { return fs.readFileSync(path.join(dir, 'logs', 'cost.ndjson'), 'utf8').split('\n').filter(Boolean).slice(-14 * 24).map((l) => JSON.parse(l)); } catch { return []; } })()
    .reduce((m, h) => {
      const d = new Date(num(h.hour) || 0).toISOString().slice(0, 10), x = m.get(d) || { day: d, hours: 0, cpuS: 0, rssMb: 0, worstBlockMs: 0, blocks: 0, worstReadMs: 0, historyMb: 0 };
      x.hours++; x.cpuS += num(h.cpuS) || 0; x.blocks += num(h.blocks) || 0;
      for (const k of ['rssMb', 'worstBlockMs', 'worstReadMs', 'historyMb']) x[k] = Math.max(x[k], num(h[k]) || 0);
      return m.set(d, x);
    }, new Map());
  const daily = [...days.values()].map((x) => ({ ...x, cpuS: Math.round(x.cpuS) }));
  const found = {}, clients = {}, lastSeen = {};
  for (const t of scan?.tools || []) {
    const k = String(t.id || '').replace(/[^a-z0-9-]/g, '').slice(0, 30);
    if (k) found[k] = { found: Boolean(t.found), installs: (t.installs || []).map((i) => String(i.kind || '').replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 30)).slice(0, 6), sessions: Number(t.sessions) || 0 };
  }
  for (const s of scan?.sessions || []) {
    const c = String(s.surface || 'unknown').toLowerCase().replace(/[^a-z0-9:._-]/g, '-').slice(0, 40);
    clients[c] = (clients[c] || 0) + 1;
    if (s.end && (!lastSeen[c] || s.end > lastSeen[c])) lastSeen[c] = s.end;
  }
  const report = {
    v: 1,
    app: {
      version, built, seal, log: logState, signer: dev?.tier || (signer?.enabled ? 'none' : 'off'), place: placeOf(bundle, home),
      signature: !sig ? null : sig.ok ? 'ok' : /not signed/i.test(sig.err) ? 'unsigned' : 'broken',
      gatekeeper: !gk ? null : gk.ok ? 'ok' : 'refused', quarantined: quar ? quar.ok : null,
      copies: copies(home, bundle), gatekeeper24h: refused.ok ? gkFacts(refused.out) : null,
      loginItem: fs.existsSync(path.join(home, 'Library', 'LaunchAgents', 'Puddle.plist')),
      uptimeMin: Math.round(process.uptime() / 60), stops: stops.length, stopKinds: kinds, signedIn: Boolean(connected), team: typeof team === 'boolean' ? team : null,
      update: update ? { status: String(update.status || ''), latest: update.latest || null, available: Boolean(update.available), error: codeOf(update.error) } : null,
    },
    mac: {
      os: swv.ProductVersion || os.release(), build: swv.BuildVersion || null, chip: chip.out.trim().slice(0, 60) || os.arch(), model: (model || '').trim().slice(0, 40),
      ramGb: mem ? Math.round(Number(mem) / 1e9) : Math.round(os.totalmem() / 1e9), freeGb, tzOffsetMin: -new Date().getTimezoneOffset(),
      lang: (Intl.DateTimeFormat().resolvedOptions().locale || '').slice(0, 20), uptimeH: Math.round(os.uptime() / 3600), lowPower: /lowpowermode\s+1/.test(pm.out),
    },
    net,
    agents: { found, connections: agents || {}, statusline, clients, historyEdited: Number(history?.historyEdited) || 0, lastSeenMin: Object.fromEntries(Object.entries(lastSeen).map(([k, t]) => [k, Math.round((Date.now() - t) / 60_000)])) },
    health: { cost, errors: errors || [], days: daily },
    took: Date.now() - started,
  };
  return report;
}
