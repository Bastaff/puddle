import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const mark = (file) => { const s = fs.statSync(file, { bigint: true, throwIfNoEntry: false }); return s ? `${s.ino}:${s.size}:${s.mtimeNs}` : ''; };
export const dbStamp = (file) => { const main = mark(file); return main && `${main} ${mark(`${file}-wal`)}`; };
const isWal = (file) => { const fd = fs.openSync(file, 'r'), b = Buffer.alloc(1); try { fs.readSync(fd, b, 0, 1, 18); } finally { fs.closeSync(fd); } return b[0] === 2; };

function wayToOpen(file) {
  if (!isWal(file)) return {};
  if (!fs.statSync(`${file}-wal`, { throwIfNoEntry: false })?.size) return { immutable: '1' };
  return fs.existsSync(`${file}-shm`) ? { readonly_shm: '1' } : null;
}

export function readOtherDb(file, read) {
  let stamp = '';
  for (let i = 0; i < 2; i++) {
    let db;
    try {
      stamp = dbStamp(file);
      if (!stamp) return { state: 'none', stamp };
      const way = wayToOpen(file);
      if (!way) return { state: 'busy', stamp };
      const url = pathToFileURL(file);
      for (const [k, v] of Object.entries(way)) url.searchParams.set(k, v);
      db = new DatabaseSync(url, { readOnly: true });
      db.exec('BEGIN');
      const value = read(db);
      db.close(); db = null;
      if (!way.immutable || dbStamp(file) === stamp) return { state: 'read', stamp, value };
    } catch {} finally { try { db?.close(); } catch {} }
  }
  return { state: 'busy', stamp };
}
