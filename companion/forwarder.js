import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { scrubPayload, scrubMetrics } from '../collector/otlp.js';

export function ingestKey(dir) {
  const f = path.join(dir, 'ingest-key');
  try { const k = fs.readFileSync(f, 'utf8').trim(); if (/^pl_[A-Za-z0-9_-]{30,}$/.test(k)) return k; } catch {}
  const k = 'pl_' + randomBytes(24).toString('base64url');
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, k, { mode: 0o600 }); } catch {}
  return k;
}

export const sameKey = (header, key) => {
  const got = Buffer.from(String(header || '').replace(/^Bearer\s+/i, '')), want = Buffer.from(key);
  return got.length === want.length && timingSafeEqual(got, want);
};

export function makeForwarder({ send, log = () => {}, onError = () => {}, maxBytes = 20 * 1024 * 1024, now = () => Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms).unref?.()) }) {
  const queue = [];
  let bytes = 0, running = false, closed = false, sent = 0, dropped = 0;
  async function pump() {
    if (running) return;
    running = true;
    try {
      let backoff = 1000;
      while (queue.length && !closed) {
        const item = queue[0];
        let body = item.body;
        if (item.encoding === 'gzip') { try { body = zlib.gzipSync(item.body); } catch { body = null; } }
        if (!body) { queue.shift(); bytes -= item.body.length; dropped++; onError('forward'); continue; }
        const r = await send(item.path, body, { encoding: item.encoding, type: 'application/json', plain: item.body }).catch((e) => ({ status: 0, error: e.cause?.code || e.name }));
        if (r.status >= 200 && r.status < 300) { queue.shift(); bytes -= item.body.length; sent++; backoff = 1000; continue; }
        if (r.status === 401 || (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408)) {
          queue.shift(); bytes -= item.body.length; dropped++; onError('forward'); log(`forward: dropped a batch (${r.status})`); continue;
        }
        if (item.tries++ > 30 || now() - item.at > 6 * 3600_000) { queue.shift(); bytes -= item.body.length; dropped++; onError('forward'); continue; }
        await wait(backoff); backoff = Math.min(60_000, backoff * 2);
      }
    } finally { running = false; }
  }
  return {
    take(p, raw, { encoding = null } = {}) {
      if (closed || !raw?.length) return;
      let body = null;
      try {
        const plain = encoding === 'gzip' ? zlib.gunzipSync(raw, { maxOutputLength: 64 * 1024 * 1024 }) : raw, data = JSON.parse(plain);
        if (data && typeof data === 'object') body = Buffer.from(JSON.stringify(p === '/v1/metrics' ? scrubMetrics(data) : scrubPayload(data)));
      } catch {}
      if (!body) { dropped++; onError('forward'); return; }
      queue.push({ path: p, body, encoding, tries: 0, at: now() }); bytes += body.length;
      while (bytes > maxBytes && queue.length > 1) { const old = queue.shift(); bytes -= old.body.length; dropped++; onError('forward'); }
      pump();
    },
    stats: () => ({ queued: queue.length, bytes, sent, dropped }),
    close() { closed = true; },
  };
}
