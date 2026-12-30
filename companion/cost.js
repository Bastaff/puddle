import fs from 'node:fs';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const HOUR = 3600_000, DAY = 24 * HOUR, STALL_MS = 2000, KEEP = 14 * 24;
const r1 = (n) => Math.round(n * 10) / 10;

export const stopsFile = (dir) => path.join(dir, 'logs', 'stops.ndjson');
export function noteStop(dir, e, now = Date.now()) {
  try {
    const code = String(e?.code || e?.name || 'Error').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'Error';
    fs.mkdirSync(path.dirname(stopsFile(dir)), { recursive: true });
    fs.appendFileSync(stopsFile(dir), JSON.stringify({ t: now, code }) + '\n', { mode: 0o600 });
    const lines = fs.readFileSync(stopsFile(dir), 'utf8').split('\n').filter(Boolean), kept = lines.filter((l) => { try { return JSON.parse(l).t >= now - KEEP * HOUR; } catch { return false; } });
    if (kept.length < lines.length) fs.writeFileSync(stopsFile(dir), kept.join('\n') + '\n');
  } catch {}
}
function stopsSince(dir, from) {
  let rows = [];
  try { rows = fs.readFileSync(stopsFile(dir), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((r) => r && r.t >= from); } catch {}
  const kinds = {}; for (const r of rows) kinds[r.code] = (kinds[r.code] || 0) + 1;
  return { crashes: rows.length, crashKinds: rows.length ? kinds : undefined };
}

export function makeCost({ dir, errors = null, now = () => Date.now(), every = 60_000, timers = true,
  loop = monitorEventLoopDelay({ resolution: 20 }), cpuUsage = (since) => process.cpuUsage(since), also = () => ({ user: 0, system: 0, rss: 0 }) }) {
  const file = path.join(dir, 'logs', 'cost.ndjson');
  loop.enable();
  const hourOf = (t) => Math.floor(t / HOUR) * HOUR;
  const blank = (hour) => ({ hour, cpuS: 0, rssMb: 0, worstBlockMs: 0, blocks: 0, reads: 0, readMb: 0, readS: 0, worstReadMs: 0, historyMb: 0, statusRuns: 0 });
  const started = now(), past = [];
  let cur = blank(hourOf(started)), cpu = cpuUsage(), theirs = also(), lastRead = null;

  function keep(row) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify({ ...row, cpuS: r1(row.cpuS), readMb: r1(row.readMb), readS: r1(row.readS), historyMb: Math.round(row.historyMb) }) + '\n', { mode: 0o600 });
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      if (lines.length > KEEP + 24) fs.writeFileSync(file, lines.slice(-KEEP).join('\n') + '\n');
    } catch {}
  }
  function sample() {
    const t = now();
    if (hourOf(t) !== cur.hour) { keep(cur); past.push(cur); while (past.length > 24) past.shift(); cur = blank(hourOf(t)); }
    const c = cpuUsage(cpu), o = also(); cpu = cpuUsage();
    const usedMs = (c.user + c.system) / 1e3;
    cur.cpuS += (usedMs + (o.user + o.system - theirs.user - theirs.system) / 1e3) / 1e3; theirs = o;
    cur.rssMb = Math.max(cur.rssMb, Math.round((process.memoryUsage.rss() + o.rss) / 1e6));
    const worst = Math.min(loop.max / 1e6, usedMs); loop.reset();
    cur.worstBlockMs = Math.max(cur.worstBlockMs, Math.round(worst));
    if (worst >= STALL_MS) { cur.blocks++; errors?.note('slow'); }
  }
  function read(r) {
    if (!r?.lastRun || r.lastRun === lastRead) return;
    lastRead = r.lastRun; cur.reads++;
    cur.readMb += (r.bytesRead || 0) / 1e6; cur.readS += (r.lastDurationMs || 0) / 1000;
    cur.worstReadMs = Math.max(cur.worstReadMs, r.lastDurationMs || 0);
    cur.historyMb = (r.historyBytes || 0) / 1e6;
  }
  const timer = timers ? setInterval(sample, every) : null;
  timer?.unref?.();

  return {
    sample, read,
    statusLine() { cur.statusRuns++; },
    summary() {
      const t = now(), rows = [...past, cur].filter((h) => h.hour > t - DAY - HOUR);
      const sum = (k) => rows.reduce((a, h) => a + h[k], 0), max = (k) => Math.max(0, ...rows.map((h) => h[k]));
      const secs = Math.max(1, (t - Math.max(started, rows[0]?.hour ?? t, t - DAY)) / 1000);
      return { hours: r1(secs / 3600), cpuPct: r1((sum('cpuS') / secs) * 100), rssMb: max('rssMb'), worstBlockMs: max('worstBlockMs'), blocks: sum('blocks'),
        reads: sum('reads'), readMb: Math.round(sum('readMb')), worstReadMs: max('worstReadMs'), historyMb: Math.round(cur.historyMb || max('historyMb')), statusRuns: sum('statusRuns'), ...stopsSince(dir, t - DAY) };
    },
    close() { clearInterval(timer); loop.disable(); },
  };
}
