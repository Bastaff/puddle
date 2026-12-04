#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync('test').filter((f) => f.endsWith('.test.js')).map((f) => path.join('test', f));
const AT_ONCE = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
const MIN_FREE = 1.5e9;
const free = () => { try { const s = fs.statfsSync(os.tmpdir()); return s.bavail * s.bsize; } catch { return Infinity; } };
const count = (out, k) => Number(out.match(new RegExp(`^(?:ℹ|#) ${k} (\\d+)`, 'm'))?.[1] || 0);

const totals = { tests: 0, pass: 0, fail: 0, cancelled: 0 }, failed = [];
let peak = 0, running = 0;
const one = (file) => new Promise((done) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-tests-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', file], { env: { ...process.env, TMPDIR: tmp }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const watch = setInterval(() => { peak = Math.max(peak, sizeOf(tmp)); }, 5000);
  child.on('close', (code) => {
    clearInterval(watch);
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const k of Object.keys(totals)) totals[k] += count(out, k);
    if (code !== 0) failed.push(file);
    process.stdout.write(`\n── ${file} ${code === 0 ? '✓' : '✗'}\n${out}`);
    done();
  });
});
const sizeOf = (dir) => { let n = 0; try { for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) if (e.isFile()) try { n += fs.statSync(path.join(e.parentPath, e.name)).size; } catch {} } catch {} return n; };

const queue = [...files];
await new Promise((all) => {
  const next = () => {
    if (!queue.length && !running) return all();
    while (queue.length && running < AT_ONCE && (running === 0 || free() > MIN_FREE)) {
      running++;
      one(queue.shift()).then(() => { running--; next(); });
    }
    if (queue.length && running < AT_ONCE) setTimeout(next, 2000);
  };
  next();
});

console.log(`\n${files.length} files, ${totals.tests} tests: ${totals.pass} passed, ${totals.fail} failed${totals.cancelled ? `, ${totals.cancelled} cancelled` : ''}. Largest temporary folder: ${Math.round(peak / 1e6)} MB.`);
if (failed.length) console.log(`Failed:\n${failed.map((f) => `  ${f}`).join('\n')}`);
process.exit(failed.length ? 1 : 0);
