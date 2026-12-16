#!/usr/bin/env node
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RECORD_ALL = process.argv.includes('--record');
const named = process.argv.slice(2).filter((a) => a !== '--record');
const files = named.length ? named : fs.readdirSync('test').filter((f) => f.endsWith('.test.js')).map((f) => path.join('test', f));
const MAP = 'test/uses.json', ROOT = process.cwd();
const record = new Set(RECORD_ALL ? files.map((f) => path.basename(f)) : (process.env.PUDDLE_RECORD || '').split(',').filter(Boolean));
const map = (() => { try { return JSON.parse(fs.readFileSync(MAP, 'utf8')); } catch { return { files: [], tests: {} }; } })();
const hashOf = (file) => createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
const usesOf = (dir) => {
  const out = new Set();
  for (const f of fs.readdirSync(dir)) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    for (const r of j.result || []) {
      if (!r.url.startsWith('file://')) continue;
      const rel = path.relative(ROOT, decodeURIComponent(new URL(r.url).pathname));
      if (rel.startsWith('..') || /^(node_modules|test)\//.test(rel)) continue;
      if (r.functions.some((fn) => fn.ranges[0].count > 0 && !(fn.functionName === '' && fn.ranges[0].startOffset === 0))) out.add(rel);
    }
  }
  return [...out].sort();
};
const CORES = os.cpus().length, AT_ONCE = Math.max(1, Math.floor(CORES / 2));
const MIN_FREE = 1.5e9, MB = 2 ** 20, UNKNOWN_MB = 1000, BASE_MB = 150, KEEP = 5;
const FLOOR = 0.1 * os.totalmem();
const ALONE = /playwright|chromium|makeDemo\(|[?&]demo=1/;
const SEED = Object.assign({}, ...fs.readdirSync('test').filter((f) => /^weights.*\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(path.join('test', f), 'utf8'))));
const CACHE = 'node_modules/.cache/puddle-tests/weights.json';
const seen = (() => { try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { return {}; } })();
const free = () => { try { const s = fs.statfsSync(os.tmpdir()); return s.bavail * s.bsize; } catch { return Infinity; } };
const count = (out, k) => Number(out.match(new RegExp(`^(?:ℹ|#) ${k} (\\d+)`, 'm'))?.[1] || 0);
const median = (a) => (a?.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const slow = () => Math.max(1, os.loadavg()[0] / CORES);
const memFree = () => {
  try { const pct = Number(execFileSync('/usr/bin/memory_pressure', { encoding: 'utf8' }).match(/free percentage:\s*(\d+)%/)?.[1]); if (Number.isFinite(pct)) return (os.totalmem() * pct) / 100; } catch {}
  return os.freemem();
};
const weight = (file) => {
  const k = path.basename(file), seed = SEED[k], runs = seen[k];
  let src = ''; try { src = fs.readFileSync(file, 'utf8'); } catch {}
  const mb = runs?.mb?.length ? Math.max(...runs.mb) : seed ? seed[1] : UNKNOWN_MB;
  const s = median(runs?.s) ?? seed?.[0] ?? null;
  return { mb: Math.max(BASE_MB, mb), s, heavy: ALONE.test(src) };
};
const limitOf = (w) => (w.s == null ? 600 : Math.max(60, 3 * w.s));

const tree = () => {
  const kids = new Map(), rss = new Map();
  try {
    for (const line of execFileSync('/bin/ps', ['-A', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' }).split('\n')) {
      const [pid, ppid, kb] = line.trim().split(/\s+/).map(Number);
      if (!pid) continue;
      rss.set(pid, kb * 1024);
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push(pid);
    }
  } catch {}
  const under = (pid) => { const out = [pid]; for (let i = 0; i < out.length; i++) out.push(...(kids.get(out[i]) || [])); return out; };
  return { under, rss: (pid) => under(pid).reduce((n, p) => n + (rss.get(p) || 0), 0) };
};

const totals = { tests: 0, pass: 0, fail: 0, cancelled: 0 }, failed = [], running = new Map();
let peak = 0, memPeak = 0;
const started = Date.now();
const one = (file, w) => new Promise((done) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-tests-'));
  const t0 = Date.now(), factor = { at: slow() };
  const cov = record.has(path.basename(file)) ? path.join(tmp, 'coverage') : null;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', file], { env: { ...process.env, TMPDIR: tmp, PUDDLE_TEST_SLOW: factor.at.toFixed(2), ...(cov ? { NODE_V8_COVERAGE: cov } : {}) }, stdio: ['ignore', 'pipe', 'pipe'] });
  try { os.setPriority(child.pid, 19); } catch {}
  const run = { file, w, child, rss: 0, peak: 0, timedOut: null };
  running.set(child.pid, run);
  let out = '';
  child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const watch = setInterval(() => {
    peak = Math.max(peak, sizeOf(tmp));
    factor.at = Math.max(factor.at, slow());
    const limit = limitOf(w) * factor.at;
    if (!run.timedOut && (Date.now() - t0) / 1000 > limit) {
      run.timedOut = `timed out after ${Math.round((Date.now() - t0) / 1000)} s (limit ${Math.round(limit)} s at load ${factor.at.toFixed(2)} per core)`;
      const pids = tree().under(child.pid).reverse();
      for (const p of pids) try { process.kill(p, 'SIGTERM'); } catch {}
      setTimeout(() => { for (const p of pids) try { process.kill(p, 'SIGKILL'); } catch {} }, 5000).unref();
    }
  }, 5000);
  child.on('close', (code) => {
    clearInterval(watch);
    running.delete(child.pid);
    if (cov && code === 0 && !run.timedOut) {
      const uses = usesOf(cov);
      for (const u of uses) if (!map.files.includes(u)) map.files.push(u);
      map.tests[path.basename(file)] = { hash: hashOf(file), at: new Date().toISOString().slice(0, 10), uses: uses.map((u) => map.files.indexOf(u)) };
      fs.writeFileSync(MAP, JSON.stringify(map) + '\n');
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    const secs = (Date.now() - t0) / 1000;
    for (const k of Object.keys(totals)) totals[k] += count(out, k);
    if (code !== 0 || run.timedOut) failed.push(file);
    if (code === 0 && !run.timedOut) {
      const k = path.basename(file), r = (seen[k] ||= { s: [], mb: [] });
      r.s = [...r.s, Math.round(secs)].slice(-KEEP); r.mb = [...r.mb, Math.round(run.peak / MB)].slice(-KEEP);
      try { fs.mkdirSync(path.dirname(CACHE), { recursive: true }); fs.writeFileSync(CACHE, JSON.stringify(seen)); } catch {}
    }
    process.stdout.write(`\n── ${file} ${code === 0 && !run.timedOut ? '✓' : '✗'} ${Math.round(secs)} s, ${Math.round(run.peak / MB)} MB${run.timedOut ? `, ${run.timedOut}` : ''}\n${out}`);
    done();
  });
});
const sizeOf = (dir) => { let n = 0; try { for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) if (e.isFile()) try { n += fs.statSync(path.join(e.parentPath, e.name)).size; } catch {} } catch {} return n; };

const sample = setInterval(() => {
  if (!running.size) return;
  const t = tree();
  let all = 0;
  for (const [pid, r] of running) { r.rss = t.rss(pid); r.peak = Math.max(r.peak, r.rss); all += r.rss; }
  memPeak = Math.max(memPeak, all);
}, 1000);

const planned = files.map((file) => ({ file, w: weight(file) }));
const light = planned.filter((p) => !p.w.heavy).sort((a, b) => (b.w.s ?? 0) - (a.w.s ?? 0));
const heavy = planned.filter((p) => p.w.heavy).sort((a, b) => (a.w.s ?? Infinity) - (b.w.s ?? Infinity));
const queue = [...light, ...heavy];
let waitedSince = 0, timer = null;
await new Promise((all) => {
  const fits = (p) => {
    if (!running.size) return memFree() > FLOOR;
    if (p.w.heavy || [...running.values()].some((r) => r.w.heavy) || running.size >= AT_ONCE || free() < MIN_FREE) return false;
    const owed = [...running.values()].reduce((n, r) => n + Math.max(0, r.w.mb * MB - r.rss), 0);
    return memFree() - FLOOR - owed >= p.w.mb * MB;
  };
  const next = () => {
    if (!queue.length && !running.size) return all();
    while (queue.length && fits(queue[0])) { waitedSince = 0; const p = queue.shift(); one(p.file, p.w).then(next); }
    if (queue.length && !running.size) {
      if (!waitedSince) waitedSince = Date.now();
      else if (Date.now() - waitedSince > 30_000) { console.log(`waiting for memory: ${Math.round(memFree() / MB)} MB free, ${Math.round(FLOOR / MB)} MB kept`); waitedSince = Date.now(); }
    }
    if (queue.length && !timer) timer = setTimeout(() => { timer = null; next(); }, 2000);
  };
  next();
});
clearInterval(sample);

console.log(`\n${files.length} files, ${totals.tests} tests: ${totals.pass} passed, ${totals.fail} failed${totals.cancelled ? `, ${totals.cancelled} cancelled` : ''}. ${Math.round((Date.now() - started) / 1000)} s, ${Math.round(memPeak / MB)} MB at most. Largest temporary folder: ${Math.round(peak / 1e6)} MB.`);
if (failed.length) console.log(`Failed:\n${failed.map((f) => `  ${f}`).join('\n')}`);
process.exit(failed.length ? 1 : 0);
