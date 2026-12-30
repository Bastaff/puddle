import fs from 'node:fs';
import v8 from 'node:v8';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { makeFollower } from '../collector/lines.js';

const LEAST = 1048576, SHARE = 9;
const hash = (b) => createHash('sha256').update(b).digest('hex').slice(0, 24);
const bytesAt = (file, from, to) => { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(Math.max(0, to - from)); fs.readSync(fd, b, 0, b.length, from); return b; } finally { fs.closeSync(fd); } };
const marks = (file, offset) => ({ at: offset, head: hash(bytesAt(file, 0, Math.min(offset, 65536))), tail: hash(bytesAt(file, Math.max(0, offset - 4096), offset)) });

const followers = [];
let store = null, rows = new Map(), size = 0;

export function placedFollower(kind, { start, pack, open }) {
  const read = makeFollower((file, st) => {
    const r = file && rows.get(hash(kind + file));
    if (!r) return start();
    rows.delete(hash(kind + file));
    try {
      const mark = r.ino === st.ino && st.size >= r.offset && marks(file, r.offset);
      if (mark && mark.head === r.head && mark.tail === r.tail) return { ...start(), ...open(r.state, file), offset: r.offset, saved: r.offset, mark };
    } catch {}
    return start();
  });
  followers.push({ kind, read, pack });
  return read;
}

export function openPlaces(file, v) {
  if (file === store) return;
  store = file; rows = new Map(); size = 0;
  if (!file) return;
  try {
    const b = fs.readFileSync(file), was = v8.deserialize(zlib.zstdDecompressSync(b));
    if (was.v === v) { rows = new Map(was.rows); size = b.length; }
  } catch {}
}

export function savePlaces(v) {
  if (!store) return;
  const all = followers.flatMap(({ kind, read, pack }) => [...read.logs].filter(([, s]) => s.offset && s.size == null).map(([file, s]) => ({ kind, file, s, pack })));
  if (all.reduce((n, { s }) => n + s.offset - (s.saved || 0), 0) < Math.max(LEAST, SHARE * size)) return;
  const out = [];
  for (const { kind, file, s, pack } of all) {
    try {
      if (s.mark?.at !== s.offset) s.mark = marks(file, s.offset);
      out.push([hash(kind + file), { ino: s.ino, offset: s.offset, head: s.mark.head, tail: s.mark.tail, state: pack(s) }]);
    } catch {}
  }
  const b = zlib.zstdCompressSync(v8.serialize({ v, rows: out })), next = `${store}.new`;
  try { fs.writeFileSync(next, b, { mode: 0o600 }); fs.renameSync(next, store); } catch { return; }
  size = b.length;
  for (const { s } of all) s.saved = s.offset;
}
