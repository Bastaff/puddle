import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const FILE = fileURLToPath(import.meta.url), POLICY = '/usr/sbin/taskpolicy';
const FLAGS = ['--disable-warning=ExperimentalWarning', '--disable-sigusr1'];

if (process.send && process.argv[2] === 'gentle') {
  const open = new Map();
  const tell = (m) => { if (process.connected) process.send({ ...m, used: { ...process.cpuUsage(), rss: process.memoryUsage.rss() } }, () => {}); };
  process.on('message', ({ id, start, data, msg, end }) => {
    if (start) {
      const w = new Worker(new URL(start), { workerData: data });
      open.set(id, w);
      w.on('message', (m) => tell({ id, msg: m }));
      w.on('error', (e) => tell({ id, error: e?.message || String(e) }));
      w.on('exit', (code) => { open.delete(id); tell({ id, exit: code }); });
    } else if (end) open.get(id)?.terminate();
    else open.get(id)?.postMessage(msg);
  });
  process.on('disconnect', () => process.exit(0));
}

export function makeGentle({ log = () => {}, policy = POLICY, node = process.execPath, env = process.env } = {}) {
  let child = null, n = 0, closed = false, off = process.platform !== 'darwin' || !fs.existsSync(policy);
  let last = { user: 0, system: 0, rss: 0 };
  const spent = { user: 0, system: 0 }, open = new Map();
  const ended = (p, why) => {
    if (child !== p) return;
    child = null;
    spent.user += last.user; spent.system += last.system; last = { user: 0, system: 0, rss: 0 };
    if (!closed) log(`reading process ended: ${why}`);
    const left = [...open.values()]; open.clear();
    for (const w of left) w.emit('exit', 1);
  };
  const up = () => {
    const { PUDDLE_SIGNER: _, ...rest } = env;
    const p = child = spawn(policy, ['-b', node, ...FLAGS, FILE, 'gentle'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'advanced', env: rest });
    p.on('message', ({ id, msg, error, exit, used }) => {
      if (used) last = used;
      const w = open.get(id);
      if (!w) return;
      if (error !== undefined) w.emit('error', new Error(error));
      else if (exit !== undefined) { open.delete(id); w.emit('exit', exit); }
      else w.emit('message', msg);
    });
    p.on('error', (e) => { off = true; ended(p, e.message); });
    p.on('exit', (code, signal) => ended(p, signal || `code ${code}`));
    p.unref(); p.channel?.unref();
    return p;
  };
  const send = (m) => { if (child?.connected) child.send(m, () => {}); };
  return {
    thread(url, { workerData } = {}) {
      if (off) return new Worker(url, { workerData });
      const id = ++n, w = new EventEmitter();
      if (!child) up();
      open.set(id, w);
      send({ id, start: String(url), data: workerData });
      return Object.assign(w, { postMessage: (msg) => send({ id, msg }), terminate: () => send({ id, end: true }), unref: () => {} });
    },
    used: () => ({ user: spent.user + last.user, system: spent.system + last.system, rss: last.rss }),
    pid: () => child?.pid ?? null,
    close() { closed = true; const p = child; if (p) setTimeout(() => { if (p.connected) p.disconnect(); }, 2000).unref?.(); },
  };
}
