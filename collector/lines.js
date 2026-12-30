import fs from 'node:fs';

export const CHUNK = 32 * 1048576;
const STEP = 1048576;

function lineEnd(fd, from, size) {
  const b = Buffer.alloc(1048576);
  for (let at = from; at < size;) {
    const k = fs.readSync(fd, b, 0, Math.min(b.length, size - at), at);
    if (!k) break;
    const i = b.subarray(0, k).indexOf(10);
    if (i >= 0) return at + i + 1;
    at += k;
  }
  return null;
}

export const byteAt = (text, from) => {
  let at = 0, b = from;
  return (i) => { b += Buffer.byteLength(text.slice(at, i)); at = i; return b; };
};
export function eachPiece(b, fn) {
  for (let at = 0; at < b.length;) {
    let end = b.length - at <= STEP ? b.length : b.lastIndexOf(10, at + STEP) + 1;
    if (end <= at) end = b.indexOf(10, at + STEP) + 1 || b.length;
    fn(b.toString('utf8', at, end), at); at = end;
  }
}
export function lineAt(file, at) {
  const fd = fs.openSync(file, 'r');
  try {
    const parts = [];
    for (let size = 4096; ; size = Math.min(size * 4, STEP)) {
      const b = Buffer.alloc(size), k = fs.readSync(fd, b, 0, size, at), i = b.subarray(0, k).indexOf(10);
      parts.push(b.subarray(0, i < 0 ? k : i)); at += k;
      if (i >= 0 || !k) return Buffer.concat(parts).toString('utf8');
    }
  } finally { fs.closeSync(fd); }
}

export function newLines(file, from, size, max = CHUNK, had = null) {
  const fd = fs.openSync(file, 'r');
  try {
    const most = Math.max(0, Math.min(size - from, max));
    let b = Buffer.alloc(Math.min(most, Math.max(STEP, (had?.length || 0) + 1))), n = had ? had.copy(b) : 0, end = 0;
    for (;;) {
      while (n < b.length) { const k = fs.readSync(fd, b, n, b.length - n, from + n); if (!k) break; n += k; }
      end = b.subarray(0, n).lastIndexOf(10) + 1;
      if (end || n < b.length || n === most) break;
      const wider = Buffer.alloc(Math.min(most, n * 2)); b.copy(wider); b = wider;
    }
    if (end < n && from + n >= size) try { JSON.parse(b.subarray(end, n).toString('utf8')); end = n; } catch {}
    if (!end && n === max) return { text: '', end: lineEnd(fd, from + n, size) ?? from };
    return { text: b.subarray(0, end).toString('utf8'), end: from + end, rest: b.subarray(end, n) };
  } finally { fs.closeSync(fd); }
}

export function makeFollower(start, max = CHUNK) {
  const logs = new Map();
  return {
    logs,
    follow(file, st, { again = false, had = null } = {}) {
      let s = logs.get(file);
      if (again || !s || s.ino !== st.ino || st.size < s.offset) logs.set(file, (s = { ino: st.ino, offset: 0, ...start(again ? null : file, st) }));
      const from = s.offset;
      if (st.size <= from) return { s, text: '', from, bytes: 0, more: false };
      const { text, end, rest } = newLines(file, from, st.size, max, had), bytes = end - from;
      s.offset = end;
      return { s, text, from, bytes, rest, more: bytes > 0 && end < st.size };
    },
    read(file, st, fn, opts) {
      let r = this.follow(file, st, opts), bytes = 0;
      for (;;) {
        if (r.text) fn(r.text, r.s, r.from);
        bytes += r.bytes;
        if (!r.more || bytes + STEP > max) return { s: r.s, bytes, more: r.more };
        r = this.follow(file, st, { had: r.rest });
      }
    },
    keepOnly(seen) { for (const f of logs.keys()) if (!seen.has(f)) logs.delete(f); },
  };
}
