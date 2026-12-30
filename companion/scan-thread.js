import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { scan } from './scan.js';
import { faultOf } from '../collector/otlp.js';

if (!isMainThread && workerData?.scan) {
  parentPort.on('message', (m) => {
    if (m.close) process.exit(0);
    let data = null, error = null;
    try { data = scan({ home: workerData.home, env: workerData.env, titles: m.titles || null, placesFile: workerData.placesFile }); } catch (e) { error = faultOf(e); }
    parentPort.postMessage({ data, error });
  });
}

export function scanThread({ home, env, placesFile = null, log = () => {}, thread = (url, o) => new Worker(url, o) }) {
  let worker = null, waiting = [], busy = false, closed = false;
  const start = () => {
    worker = thread(new URL(import.meta.url), { workerData: { scan: true, home, env: { ...env }, placesFile } });
    worker.unref();
    worker.on('message', ({ data, error }) => {
      const done = waiting; waiting = []; busy = false;
      if (error) log(`scan: ${error}`);
      for (const w of done) w(data);
    });
    worker.on('error', (e) => { log(`scan thread: ${faultOf(e)}`); const done = waiting; waiting = []; busy = false; for (const w of done) w(null); });
    worker.on('exit', () => { worker = null; const done = waiting; waiting = []; busy = false; for (const w of done) w(null); });
  };
  const send = (titles) => { if (!worker) start(); busy = true; worker.postMessage({ titles }); };
  return {
    request(titles) {
      if (closed) return Promise.resolve(null);
      return new Promise((r) => { waiting.push(r); if (!busy) send(titles); });
    },
    close() { closed = true; if (worker) { worker.postMessage({ close: true }); const w = worker; setTimeout(() => w.terminate(), 2000).unref?.(); } },
  };
}
