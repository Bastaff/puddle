import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { makeMeAnswers } from './me-answers.js';

const REST = 60_000;
export function sameReads(db) {
  const prepare = db.prepare.bind(db), version = prepare('PRAGMA data_version'), kept = new Map();
  let at = null, rest = null;
  const read = (sql, how, args) => {
    const v = version.get().data_version, key = JSON.stringify([how, sql, args]);
    if (v !== at) { kept.clear(); at = v; }
    if (!kept.has(key)) { kept.set(key, prepare(sql)[how](...args)); rest ??= setTimeout(() => { rest = null; kept.clear(); }, REST).unref(); }
    const r = kept.get(key);
    return Array.isArray(r) ? r.slice() : r;
  };
  db.prepare = (sql) => ({ all: (...args) => read(sql, 'all', args), get: (...args) => read(sql, 'get', args) });
  return db;
}

if (!isMainThread && workerData?.meAnswers) {
  const db = new DatabaseSync(workerData.file, { readOnly: true, timeout: 10_000 });
  db.exec('PRAGMA cache_size = -16000');
  const me = makeMeAnswers(sameReads(db), { log: (m) => parentPort.postMessage({ log: m }) });
  parentPort.on('message', async (m) => {
    if (m.close) { db.close(); process.exit(0); }
    const cpu = (from) => (process.threadCpuUsage ? process.threadCpuUsage(from) : process.cpuUsage(from));
    const began = Date.now(), c0 = cpu(), u0 = process.resourceUsage();
    const cost = () => { const c = cpu(c0), u = process.resourceUsage(); return { began, ms: Date.now() - began, cpu: Math.round((c.user + c.system) / 1000), pageIns: u.majorPageFault - u0.majorPageFault, reads: u.fsRead - u0.fsRead }; };
    try { const r = await me[m.job.kind](m.job); parentPort.postMessage({ id: m.id, r, ...cost() }); }
    catch (e) { parentPort.postMessage({ id: m.id, error: e?.message || String(e) }); }
  });
}

function lane({ file, log }) {
  let worker = null, n = 0;
  const waiting = new Map();
  const start = () => {
    worker = new Worker(new URL(import.meta.url), { workerData: { meAnswers: true, file }, resourceLimits: { maxYoungGenerationSizeMb: 6 } });
    worker.unref();
    worker.on('message', (m) => { if (m.log) return log(m.log); const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); const all = Date.now() - w.at; w.told?.({ all, ms: m.ms ?? 0, wait: Math.max(0, (m.began ?? w.at) - w.at) }); if (all > 1000) log(`me ${w.kind} took ${all} ms (${m.ms ?? '?'} ms counting, ${m.cpu ?? '?'} ms cpu, ${m.pageIns ?? '?'} page-ins, ${m.reads ?? '?'} disk reads)`); if (m.error) w.no(new Error(m.error)); else w.ok(m.r); });
    worker.on('error', (e) => { log(`me thread: ${e.message}`); for (const w of waiting.values()) w.no(e); waiting.clear(); });
    worker.on('exit', () => { worker = null; for (const w of waiting.values()) w.no(new Error('me thread stopped')); waiting.clear(); });
  };
  return {
    ask(job, told) {
      if (!worker) start();
      const id = ++n;
      return new Promise((ok, no) => { waiting.set(id, { ok, no, told, at: Date.now(), kind: job.name || job.kind }); worker.postMessage({ id, job }); });
    },
    close() { try { worker?.postMessage({ close: true }); } catch {} setTimeout(() => worker?.terminate(), 1000).unref?.(); },
  };
}

export function meThread({ file, log = () => {} }) {
  const work = lane({ file, log }), cards = lane({ file, log });
  let closed = false;
  return {
    ask(job, told) {
      if (closed) return Promise.reject(new Error('closed'));
      return (job.kind === 'work' ? work : cards).ask(job, told);
    },
    close() { closed = true; work.close(); cards.close(); },
  };
}
