import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomBytes, timingSafeEqual } from 'node:crypto';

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
        let plain = item.body;
        if (item.encoding === 'gzip') { try { plain = zlib.gunzipSync(item.body, { maxOutputLength: 64 * 1024 * 1024 }); } catch { plain = null; } }
        if (!plain) { queue.shift(); bytes -= item.body.length; dropped++; onError('forward'); continue; }
        const r = await send(item.path, item.body, { encoding: item.encoding, type: item.type, plain }).catch((e) => ({ status: 0, error: e.cause?.code || e.name }));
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
    take(p, body, { encoding = null, type = 'application/json' } = {}) {
      if (closed || !body?.length) return;
      queue.push({ path: p, body, encoding, type, tries: 0, at: now() }); bytes += body.length;
      while (bytes > maxBytes && queue.length > 1) { const old = queue.shift(); bytes -= old.body.length; dropped++; onError('forward'); }
      pump();
    },
    stats: () => ({ queued: queue.length, bytes, sent, dropped }),
    close() { closed = true; },
  };
}
