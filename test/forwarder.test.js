import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { makeForwarder, ingestKey, sameKey } from '../companion/forwarder.js';

const settle = () => new Promise((r) => setTimeout(r, 20));

test('the forwarder sends each batch once, waits out a busy website, drops what it refuses', async () => {
  const got = [], answers = [503, 0, 200, 400, 200];
  const f = makeForwarder({ send: async (p, body, o) => { const s = answers.shift(); if (s === 0) throw Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } }); got.push([p, String(o.plain), s]); return { status: s }; }, wait: async () => {} });
  f.take('/v1/logs', Buffer.from('a'));
  f.take('/v1/metrics', Buffer.from('b'));
  f.take('/v1/logs', zlib.gzipSync(Buffer.from('c')), { encoding: 'gzip' });
  await settle();
  assert.deepEqual(got, [['/v1/logs', 'a', 503], ['/v1/logs', 'a', 200], ['/v1/metrics', 'b', 400], ['/v1/logs', 'c', 200]], 'retried after 503 and a dropped connection; gzip signed as its content');
  assert.deepEqual(f.stats(), { queued: 0, bytes: 0, sent: 2, dropped: 1 });
});

test('the queue is bounded: the oldest batches go first when the website is away too long', async () => {
  let open = false;
  const f = makeForwarder({ send: async () => ({ status: open ? 200 : 503 }), wait: () => new Promise((r) => setTimeout(r, 5)), maxBytes: 10 });
  for (let i = 0; i < 6; i++) f.take('/v1/logs', Buffer.from('xxxx'));
  await settle();
  assert.ok(f.stats().bytes <= 10 && f.stats().dropped >= 3);
  open = true; await new Promise((r) => setTimeout(r, 60));
  assert.equal(f.stats().queued, 0); f.close();
});

test('the local key: made once, kept private, compared in constant time', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-ingest-'));
  try {
    const k = ingestKey(dir);
    assert.match(k, /^pl_[A-Za-z0-9_-]{30,}$/); assert.equal(ingestKey(dir), k);
    assert.equal(fs.statSync(path.join(dir, 'ingest-key')).mode & 0o777, 0o600);
    assert.ok(sameKey(`Bearer ${k}`, k)); assert.ok(!sameKey('Bearer pl_nope', k)); assert.ok(!sameKey(undefined, k));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
