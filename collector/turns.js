const SHARE = 9, KEPT = 32;
const cell = new Int32Array(new SharedArrayBuffer(4));
const rest = (ms) => { if (ms >= 1) Atomics.wait(cell, 0, 0, ms); };

export function makeTurns(db, { onBegin = () => {}, now = () => performance.now(), pause = rest } = {}) {
  const costs = [];
  let began = 0, opened = 0;
  const most = () => (costs.length ? SHARE * costs.reduce((a, b) => a + b, 0) / costs.length : 0);
  const begin = () => { db.exec('BEGIN IMMEDIATE'); began = now(); onBegin(); opened = now() - began; };
  const end = () => { const t = now(); db.exec('COMMIT'); costs.push(opened + now() - t); if (costs.length > KEPT) costs.shift(); };
  const back = () => { if (db.isTransaction) db.exec('ROLLBACK'); };
  const breathe = () => {
    const held = now() - began;
    if (held < most()) return false;
    end(); pause(held / SHARE); begin();
    return true;
  };
  return { begin, end, back, breathe, most };
}
