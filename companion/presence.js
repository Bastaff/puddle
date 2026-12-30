import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fromPuddle } from '../collector/env.js';
import { RULES } from '../collector/db.js';
import { applied } from './cloud.js';
import { WINDOW, PRESENT_S, STILL } from '../collector/worktime.js';

const MIN = 60_000, QUARTER = 15 * MIN;
export const PAUSE = 1.5 * MIN;
export const FOLLOW = MIN / 3;
const RETRY = 25;
export const LOOK_BACK = 2 * WINDOW;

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
const report = (file, args) => new Promise((resolve) => { execFile(file, args, { timeout: 5000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err ? null : out)); });
export const idleSeconds = async () => parseIdle(await report('/usr/sbin/ioreg', ['-c', 'IOHIDSystem', '-d', '4']));
export const parseDisplay = (text) => (/Assertion status system-wide/.test(text || '') ? /named: "Powerd - Prevent sleep while display is on"/.test(text) : null);
export const parseLocked = (text) => { const m = String(text || '').match(/"IOConsoleLocked"\s*=\s*(Yes|No)/); return m ? m[1] === 'Yes' : null; };
export const screenState = async () => {
  const [power, root] = await Promise.all([report('/usr/bin/pmset', ['-g', 'assertions']), report('/usr/sbin/ioreg', ['-r', '-d', '1', '-n', 'Root'])]);
  return { display: parseDisplay(power), locked: parseLocked(root) };
};

export const presenceTable = (db) => {
  db.exec(`CREATE TABLE IF NOT EXISTS presence_min (user_key TEXT NOT NULL DEFAULT '', minute INTEGER NOT NULL, present INTEGER NOT NULL, PRIMARY KEY (user_key, minute));
CREATE TABLE IF NOT EXISTS presence_read (at INTEGER PRIMARY KEY, idle_ms INTEGER NOT NULL, after_pause INTEGER NOT NULL, usable INTEGER)`);
  if (!db.prepare('PRAGMA table_info(presence_read)').all().some((c) => c.name === 'usable')) db.exec('ALTER TABLE presence_read ADD COLUMN usable INTEGER');
};

export function recount(db, minute) {
  if (db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'table' AND name IN ('rollup_dirty', 'work_seg')").get().n < 2) return;
  db.prepare("INSERT OR IGNORE INTO rollup_dirty (session_id, user_key, bucket) SELECT DISTINCT session_id, user_key, ? FROM work_seg WHERE kind = 'you' AND end_ts > ? AND user_key IN (SELECT user_key FROM users)").run(Math.floor((minute - STILL) / QUARTER) * QUARTER, minute - STILL);
}

export function startPresence({ dir, db, every = MIN, follow = FOLLOW, idle = idleSeconds, screen = screenState, now = () => Date.now(), onSample = () => {}, log = () => {} }) {
  presenceTable(db);
  const put = db.prepare(`INSERT OR REPLACE INTO presence_min (user_key, minute, present) VALUES ('', ?, MAX(?, COALESCE((SELECT present FROM presence_min WHERE user_key = '' AND minute = ?), -1)))`);
  const keep = db.prepare('INSERT OR REPLACE INTO presence_read (at, idle_ms, after_pause, usable) VALUES (?, ?, ?, ?)');
  const away = db.prepare("INSERT OR IGNORE INTO presence_min (user_key, minute, present) SELECT '', value, -1 FROM json_each(?)");
  let busy = false, stopped = false, last = null, woke = null, asleep = null, again = null, lit = false;
  const usableNow = ({ display = null, locked = null } = {}) => { if (display) lit = true; return locked || (lit && display === false) ? 0 : display || locked === false ? 1 : null; };
  const waiting = [];
  let retry = null;
  const flush = () => {
    clearTimeout(retry); retry = null;
    while (waiting.length) {
      try { db.exec('BEGIN IMMEDIATE'); }
      catch (e) { if (!/locked|busy/i.test(e.message)) log(`presence: ${e.message}`); if (!stopped) { retry = setTimeout(flush, RETRY); retry.unref?.(); } return; }
      try { waiting[0](); db.exec('COMMIT'); } catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); log(`presence: ${e.message}`); }
      waiting.shift();
    }
  };
  const write = (run) => { waiting.push(run); flush(); };
  const said = (what) => { if (asleep) log(`presence: asleep ${Math.round(asleep.ms / 1000)} s, ${asleep.minutes} min away, ${what}`); asleep = null; };
  const paused = (t) => {
    said('asleep again');
    if (last != null && t > last) {
      const minutes = [];
      for (let m = Math.floor(Math.max(last, t - LOOK_BACK) / MIN) * MIN + MIN; m < Math.floor(t / MIN) * MIN; m += MIN) minutes.push(m);
      asleep = { ms: t - last, minutes: minutes.length };
      if (minutes.length) write(() => away.run(JSON.stringify(minutes)));
    }
    woke = t;
    clearTimeout(again); again = setTimeout(sample, follow); again.unref?.();
  };
  const sample = async () => {
    if (busy) return null;
    if (!presenceState(dir).on) { last = null; return null; }
    busy = true;
    try {
      const asked = now(), [s, seen] = await Promise.all([idle(), screen()]);
      if (stopped) return null;
      const t = now(), first = last == null || t < last || t - last > PAUSE;
      if (first) paused(t);
      last = t;
      if (s == null) return null;
      const minute = Math.floor(t / MIN) * MIN, usable = usableNow(seen ?? {}), present = !first && usable !== 0 && s < PRESENT_S && s * 1000 < asked - woke ? 1 : 0;
      write(() => { keep.run(t, Math.round(s * 1000), first ? 1 : 0, usable); put.run(minute, usable === 0 ? -1 : present, minute); recount(db, minute); onSample({ minute, present }); });
      if (!first) said(present ? 'touched' : 'not touched');
      return { minute, present };
    } catch (e) { log(`presence: ${e.message}`); return null; } finally { busy = false; }
  };
  const t = setInterval(sample, every); t.unref?.();
  const first = setTimeout(sample, 5_000); first.unref?.();
  return { sample, stop: () => { stopped = true; clearInterval(t); clearTimeout(first); clearTimeout(again); try { flush(); } catch {} } };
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

export function startPresenceSend({ dir, cloud, every = 120_000, batch = 1440, askEvery = 3600_000, log = () => {}, onError = () => {} }) {
  const stateFile = path.join(dir, 'presence-sent.json');
  let busy = false, fine = false, askAfter = 0;
  const tick = async () => {
    if (busy || !cloud.connected() || !fs.existsSync(path.join(dir, 'personal.db'))) return;
    busy = true;
    try {
      const who = cloud.signInKey?.() || cloud.email?.() || null;
      let last = 0, sure = 0; try { const st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (st.who === who) { last = st.last || 0; sure = st.rules === RULES ? Math.min(st.sure || 0, last) : 0; } } catch {}
      const save = () => fs.writeFileSync(stateFile, JSON.stringify({ last, sure, rules: RULES, who }));
      const db = new DatabaseSync(path.join(dir, 'personal.db'), { readOnly: true });
      try {
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'presence_min'").get()) return;
        for (let n = 0; n < 20; n++) {
          const after = (from, to) => db.prepare(`SELECT rowid r, minute, present FROM presence_min WHERE user_key = '' AND rowid > ? AND rowid <= ? AND minute >= ? ORDER BY rowid LIMIT ${batch}`).all(from, to, Date.now() - 90 * 86400_000);
          const fresh = after(last, Number.MAX_SAFE_INTEGER), old = !fresh.length && sure < last && (fine || Date.now() >= askAfter), rows = old ? after(sure, last) : fresh;
          if (!rows.length) { if (old && fine) { sure = last; save(); } break; }
          const told = rows.filter((x) => fine || Number(x.present) >= 0);
          const r = await cloud.presence({ minutes: told.map((x) => (Number(x.present) < 0 ? [Number(x.minute), 0, 1] : [Number(x.minute), Number(x.present)])) });
          if (r.status !== 200) { if (r.status !== 401) { onError('presence-send', r.status >= 500 ? 'http-5xx' : `http-${r.status}`); log(`presence: website said ${r.status}`); } break; }
          fine = applied(r);
          if (!fine) askAfter = Date.now() + askEvery;
          const to = Number(rows[rows.length - 1].r);
          if (fine && told.length === rows.length && (old || sure === last)) sure = to;
          if (!old) last = to;
          save();
        }
      } finally { db.close(); }
    } catch (e) { onError('presence-send', e.cause?.code || e.name); log(`presence: ${e.message}`); } finally { busy = false; }
  };
  const t = setInterval(tick, every); t.unref?.();
  return { tick, stop: () => clearInterval(t) };
}
