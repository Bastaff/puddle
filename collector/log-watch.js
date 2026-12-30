import fs from 'node:fs';
import path from 'node:path';

export const isLog = (name) => name.endsWith('.jsonl') || name.endsWith('.jsonl.zst');
export function listLogs(dir, out = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listLogs(p, out);
    else if (isLog(e.name)) out.push(p);
  }
  return out;
}

const PLAIN = /^[\x20-\x7e]+$/;
export function logsAt(dir, name) {
  if (typeof name !== 'string' || !PLAIN.test(name) || name === path.basename(dir)) return null;
  const at = path.join(dir, name);
  if (isLog(name)) return [at];
  try { return fs.lstatSync(at).isDirectory() ? listLogs(at) : []; } catch { return []; }
}

export function makeLogWatch({ folders, onChange, watch = fs.watch }) {
  const watchers = new Map(), names = new Map();
  let unsure = false;
  const lost = (dir, w) => { if (watchers.get(dir) !== w) return; w.close(); watchers.delete(dir); unsure = true; onChange(); };
  return {
    start() {
      for (const dir of folders) {
        if (watchers.has(dir)) continue;
        try {
          const w = watch(dir, { recursive: true }, (_, name) => { (names.get(dir) || names.set(dir, new Set()).get(dir)).add(name); onChange(); });
          watchers.set(dir, w);
          w.on('error', () => lost(dir, w));
          unsure = true;
        } catch {}
      }
    },
    take() {
      const files = new Set();
      for (const [dir, list] of names) for (const name of list) { const at = unsure ? null : logsAt(dir, name); if (at) for (const f of at) files.add(f); else unsure = true; }
      const all = unsure;
      names.clear(); unsure = false;
      return all ? null : [...files];
    },
    doubt() { unsure = true; },
    close() { for (const w of watchers.values()) w.close(); watchers.clear(); },
  };
}

export function makePacer({ run, soonMs, share, mostMs, now = () => Date.now(), timer = setTimeout, clear = clearTimeout }) {
  let at = Infinity, rest = 0, busy = false, armed = null, closed = false;
  const arm = () => {
    clear(armed); armed = null;
    if (closed || busy || at === Infinity) return;
    armed = timer(() => { at = Infinity; busy = true; if (run() === false) { busy = false; arm(); } }, Math.max(0, Math.max(at, rest) - now()));
    armed?.unref?.();
  };
  const want = (t) => { if (t < at) { at = t; arm(); } };
  return {
    soon: () => want(now() + soonMs),
    want,
    done(costMs = 0) { busy = false; rest = now() + Math.min(mostMs, (costMs * (1 - share)) / share); arm(); },
    close() { closed = true; clear(armed); },
  };
}
