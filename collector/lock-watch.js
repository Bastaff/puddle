export function watchLocks(db, { log = () => {}, slowMs = 1000, who = '' } = {}) {
  const exec = db.exec.bind(db);
  let began = 0, waited = 0, at = null;
  db.exec = (sql) => {
    const begin = /^\s*BEGIN\b/i.test(sql), end = /^\s*(COMMIT|ROLLBACK)\b/i.test(sql);
    if (!begin && !end) return exec(sql);
    const t0 = Date.now();
    if (begin) at = new Error();
    try { return exec(sql); } finally {
      const now = Date.now();
      if (begin) { began = now; waited = now - t0; }
      else if (began) {
        const held = now - began;
        if (held > slowMs || waited > slowMs) log(`${who} held the database ${held} ms after waiting ${waited} ms (${String(at?.stack || '').split('\n').slice(2, 5).map((l) => l.trim().replace(/^at /, '').replace(/\(?file:\/\/.*\/([^/]+)\)?$/, '$1')).join(' < ')})`);
        began = 0; at = null;
      }
    }
  };
  return db;
}
