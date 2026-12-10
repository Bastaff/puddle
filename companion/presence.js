import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fromPuddle } from '../collector/env.js';

export const PRESENT_S = 60;
const MIN = 60_000;

export const readPresence = (dir) => { try { const t = fs.readFileSync(path.join(dir, 'presence'), 'utf8').trim(); return t === 'on' || t === 'off' ? t : null; } catch { return null; } };
export function writePresence(dir, v) {
  if (v !== 'on' && v !== 'off') return false;
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'presence'), v); return true; } catch { return false; }
}
export const readTeams = (dir) => { try { const n = Number(JSON.parse(fs.readFileSync(path.join(dir, 'teams.json'), 'utf8')).n); return Number.isFinite(n) ? n : 0; } catch { return 0; } };
export function noteTeams(dir, n) {
  if (!Number.isFinite(Number(n))) return;
  try { if (readTeams(dir) !== Number(n) || !fs.existsSync(path.join(dir, 'teams.json'))) fs.writeFileSync(path.join(dir, 'teams.json'), JSON.stringify({ n: Number(n), at: Date.now() })); } catch {}
}
export const presenceState = (dir) => { const set = readPresence(dir), team = readTeams(dir) > 0; return { on: set ? set === 'on' : team, set, team }; };

export const parseIdle = (text) => { const m = String(text || '').match(/"HIDIdleTime"\s*=\s*(\d+)/); return m ? Number(m[1]) / 1e9 : null; };
export const idleSeconds = () => new Promise((resolve) => {
  execFile('/usr/sbin/ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err ? null : parseIdle(out)));
});

export const presenceTable = (db) => db.exec(`CREATE TABLE IF NOT EXISTS presence_min (user_key TEXT NOT NULL DEFAULT '', minute INTEGER NOT NULL, present INTEGER NOT NULL, PRIMARY KEY (user_key, minute))`);

export function startPresence({ dir, db, every = MIN, idle = idleSeconds, now = () => Date.now(), onSample = () => {}, log = () => {} }) {
  presenceTable(db);
  const put = db.prepare(`INSERT OR REPLACE INTO presence_min (user_key, minute, present) VALUES ('', ?, MAX(?, COALESCE((SELECT present FROM presence_min WHERE user_key = '' AND minute = ?), 0)))`);
  let busy = false, stopped = false;
  const store = (minute, present, tries) => {
    if (stopped) return;
    try { put.run(minute, present, minute); onSample({ minute, present }); }
    catch (e) { if (tries > 0 && /locked|busy/i.test(e.message)) setTimeout(store, 500, minute, present, tries - 1).unref?.(); else log(`presence: ${e.message}`); }
  };
  const sample = async () => {
    if (busy || !presenceState(dir).on) return null;
    busy = true;
    try {
      const s = await idle();
      if (s == null) return null;
      const t = now(), minute = Math.floor(t / MIN) * MIN, present = s < PRESENT_S ? 1 : 0;
      store(minute, present, 40);
      return { minute, present };
    } catch (e) { log(`presence: ${e.message}`); return null; } finally { busy = false; }
  };
  const t = setInterval(sample, every); t.unref?.();
  const first = setTimeout(sample, 5_000); first.unref?.();
  return { sample, stop: () => { stopped = true; clearInterval(t); clearTimeout(first); } };
}

export async function presenceRoute(req, res, dir, json, onChange = () => {}) {
  if (req.method !== 'POST') return json(res, 200, presenceState(dir));
  if (!fromPuddle(req) || (req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin))) return json(res, 403, { error: 'forbidden' });
  let b = ''; for await (const c of req) { b += c; if (b.length > 1000) break; }
  let v = null; try { const on = JSON.parse(b || '{}').on; v = on === true ? 'on' : on === false ? 'off' : null; } catch {}
  if (!writePresence(dir, v)) return json(res, 400, { error: 'on must be true or false' });
  onChange(presenceState(dir));
  return json(res, 200, presenceState(dir));
}

export function startPresenceSend({ dir, cloud, every = 120_000, batch = 1440, log = () => {}, onError = () => {} }) {
  const stateFile = path.join(dir, 'presence-sent.json');
  let busy = false;
  const tick = async () => {
    if (busy || !cloud.connected() || !fs.existsSync(path.join(dir, 'personal.db'))) return;
    busy = true;
    try {
      const who = cloud.signInKey?.() || cloud.email?.() || null;
      let last = 0; try { const st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (st.who === who) last = st.last || 0; } catch {}
      const db = new DatabaseSync(path.join(dir, 'personal.db'), { readOnly: true });
      try {
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'presence_min'").get()) return;
        for (let n = 0; n < 20; n++) {
          const rows = db.prepare(`SELECT rowid r, minute, present FROM presence_min WHERE user_key = '' AND rowid > ? AND minute >= ? ORDER BY rowid LIMIT ${batch}`).all(last, Date.now() - 90 * 86400_000);
          if (!rows.length) break;
          const r = await cloud.presence({ minutes: rows.map((x) => [Number(x.minute), Number(x.present)]) });
          if (r.status !== 200) { if (r.status !== 401) { onError('presence-send', r.status >= 500 ? 'http-5xx' : `http-${r.status}`); log(`presence: website said ${r.status}`); } break; }
          last = Number(rows[rows.length - 1].r);
          fs.writeFileSync(stateFile, JSON.stringify({ last, who }));
          if (rows.length < batch) break;
        }
      } finally { db.close(); }
    } catch (e) { onError('presence-send', e.cause?.code || e.name); log(`presence: ${e.message}`); } finally { busy = false; }
  };
  const t = setInterval(tick, every); t.unref?.();
  return { tick, stop: () => clearInterval(t) };
}
