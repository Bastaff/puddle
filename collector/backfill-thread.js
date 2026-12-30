import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { makeBackfill } from './backfill.js';
import { makeCardKeeper } from './cards/mac.js';
import { watchLocks } from './lock-watch.js';
import { tidyOld } from './db.js';

const threadCpu = () => { const u = (process.threadCpuUsage || process.cpuUsage).call(process); return (u.user + u.system) / 1000; };

if (!isMainThread && workerData?.backfill) {
  const db = new DatabaseSync(workerData.file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 10000;');
  db.exec(`PRAGMA journal_size_limit = ${db.prepare('PRAGMA wal_autocheckpoint').get().wal_autocheckpoint * db.prepare('PRAGMA page_size').get().page_size}`);
  const log = (m) => parentPort.postMessage({ log: m });
  watchLocks(db, { log, who: 'reader' });
  let wrote = false;
  const b = makeBackfill(db, { home: workerData.home, notify: () => { wrote = true; }, log, progress: (x) => parentPort.postMessage({ progress: x || false }) });
  const cards = makeCardKeeper(db, { log });
  let chain = (async () => tidyOld(db))().catch((e) => log(`tidy: ${e.message}`)).then(() => cards.catchUp()).catch((e) => log(`cards: ${e.message}`)).then(() => parentPort.postMessage({ notify: true }));
  parentPort.on('message', (m) => {
    if (m.close) { chain.finally(() => { db.close(); process.exit(0); }); return; }
    chain = chain.then(async () => {
      let st, full = Boolean(m.full), slice = 1000;
      const used = threadCpu(), sum = { bytesRead: 0, lastDurationMs: 0, filesScanned: 0 };
      do {
        st = b.run({ full, only: m.only || null, budgetMs: slice });
        slice = 3000;
        full = false;
        for (const k of Object.keys(sum)) sum[k] += st[k];
        try { await cards.drain(); } catch (e) { log(`cards: ${e.message}`); }
        if (wrote) { wrote = false; parentPort.postMessage({ notify: true }); }
      } while (st.more);
      parentPort.postMessage({ status: JSON.parse(JSON.stringify({ ...st, ...sum, cpuMs: Math.round(threadCpu() - used) })) });
    });
  });
}

const IDLE = { running: false, lastRun: null, lastDurationMs: null, filesScanned: 0, bytesRead: 0, historyBytes: 0, settlesAt: null, lastRecovered: {}, check: null, error: null };

export function backfillThread({ file, home, notify = () => {}, log = () => {}, onStatus = () => {}, thread = (url, o) => new Worker(url, o), retry = 5000 }) {
  let worker = null, last = { ...IDLE }, busy = false, queued = null, closed = false, reading = null, asked = false, wait = retry, again = null;
  const start = () => {
    worker = thread(new URL(import.meta.url), { workerData: { backfill: true, file, home } });
    worker.unref();
    worker.on('message', (m) => {
      if (m.notify) return notify();
      if (m.log) return log(m.log);
      if (m.progress !== undefined) { reading = m.progress || null; return; }
      if (!m.status) return;
      last = m.status; busy = false; wait = retry;
      onStatus(last);
      if (queued && !closed) { const q = queued; queued = null; run(q); }
    });
    worker.on('error', (e) => { log(`backfill thread: ${e.message}`); last = { ...last, running: false, error: e.message }; busy = false; onStatus(last); });
    worker.on('exit', () => {
      const lost = busy;
      worker = null; busy = false; reading = null;
      if (!lost || closed) return;
      const full = asked || Boolean(queued?.full); queued = null;
      last = { ...last, running: false, error: 'reading stopped' };
      onStatus(last);
      clearTimeout(again); again = setTimeout(() => run({ full }), wait); again.unref?.();
      wait = Math.min(wait * 2, 5 * 60_000);
    });
  };
  function run(opts = {}) {
    if (closed) return last;
    const only = opts.full ? null : opts.only || null;
    if (busy) { queued = { full: Boolean(queued?.full || opts.full), only: only && (queued ? queued.only && [...queued.only, ...only] : only) }; return last; }
    if (!worker) start();
    busy = true; asked = Boolean(opts.full); last = { ...last, running: true };
    worker.postMessage({ full: Boolean(opts.full), only });
    return last;
  }
  return {
    run,
    status: () => last,
    reading: () => (busy ? reading : null),
    close: () => { closed = true; clearTimeout(again); if (worker) { worker.postMessage({ close: true }); const w = worker; setTimeout(() => w.terminate(), 2000).unref?.(); } },
  };
}
