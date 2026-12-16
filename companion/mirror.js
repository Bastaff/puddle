import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { fingerprint } from './cloud.js';
import { CARDS, tableOf } from '../collector/cards/index.js';
import { SUMS_VERSION } from '../collector/cards/mac.js';
import { WORK_VERSION } from '../collector/worktable.js';

const s = (key, v) => ({ key, value: { stringValue: String(v) } });
const COLS = { prompt_id: 'prompt.id', tool_name: 'tool_name', duration_ms: 'duration_ms', model: 'model', input_tokens: 'input_tokens', output_tokens: 'output_tokens',
  cache_read: 'cache_read_tokens', cache_creation: 'cache_creation_tokens', cost_usd: 'cost_usd', prompt_length: 'prompt_length', decision: 'decision' };

export const SENT = new Set(['event.sequence', 'recovered_from', 'cost_estimated', 'speed', 'entrypoint', 'app.entrypoint', 'terminal.type',
  'app.version', 'user.country', 'added', 'removed', 'agent.name', 'agent.id', 'agent_type', 'plugin.name', 'skill.name', 'mcp_server.name', 'hook_name',
  'query_source', 'total_tokens', 'ttft_ms', 'context_window', 'effort', 'num_non_blocking_error', 'source', 'status_code', 'error_type', 'trigger',
  'prompt.source', 'prompt.subkind', 'prompt.queued', 'prompt.command', 'permission_mode', 'queued_ms', 'images', 'thinking_ms', 'thinking_tokens', 'reasoning_tokens', 'stop_reason', 'aborted', 'requested_model',
  'background', 'input_stream_ms', 'interrupted', 'denial', 'sandboxed', 'tool_ms', 'bg_ms', 'during_tool', 'attempt', 'retry_in_ms', 'max_retries',
  'total_ms', 'api_ms', 'api_ms_no_retry', 'codex.source', 'thread_source', 'parent_thread', 'mode', 'reason', 'cmd_kind', 'ext', 'agent.title']);

const WINDOW = 90 * 86400_000;
const BATCH = 200, GAP = 1200, V = 4, BODY_MOST = 8 * 1024 * 1024, BATCH_LEAST = 50, PACE_MAX = 10_000, TICK_BUDGET = 25_000, POST_WAIT = 120_000, PREVIEW_PART = 2 * 1024 * 1024, PREVIEW_BUSY = 300_000;
const QUARTER = 900_000, PREVIEW_HOLD = 10 * 60_000, PREVIEW_TRIES = 3, ENDS = 20, PREVIEW_AGAIN = 3600_000;
const idsOf = (dedupe) => {
  const [, kind, id] = String(dedupe || '').match(/^(api|tr|td|up):(.+)$/) || [];
  return kind === 'api' ? { request_id: id } : kind === 'tr' || kind === 'td' ? { tool_use_id: id } : kind === 'up' ? { 'prompt.id': id } : {};
};
const keyOf = (dedupe) => {
  const d = String(dedupe || '');
  if (!d || /^(api|tr|td|up):./.test(d)) return {};
  return { 'puddle.key': /^[\w.:-]{1,200}$/.test(d) ? d : 'h:' + createHash('sha1').update(d).digest('hex') };
};
const GONE_NAMES = { api: 'api_request', tr: 'tool_result', td: 'tool_decision', up: 'user_prompt' };
export function goneItem(m) {
  const key = keyOf(m.dedupe)['puddle.key'];
  if (!key) return null;
  const name = GONE_NAMES[String(m.dedupe).match(/^cx:.+:(\w+):\d+$/)?.[1]];
  return { key, session: m.session_id ?? null, ts: Number.isFinite(Number(m.ts)) && m.ts != null ? Number(m.ts) : null, ...(name ? { name } : {}) };
}
export function toOtlp(rows, tz = Intl.DateTimeFormat().resolvedOptions().timeZone, orgOf = () => null) {
  return { resourceLogs: [{ resource: { attributes: [s('service.name', 'claude-code'), s('user.timezone', tz)] }, scopeLogs: [{ scope: { name: 'puddle.history' }, logRecords: rows.map((r) => {
    const stored = (() => { try { return JSON.parse(r.attrs_json || '{}'); } catch { return {}; } })();
    const a = Object.fromEntries(Object.entries(stored).filter(([k]) => SENT.has(k)));
    Object.assign(a, idsOf(r.dedupe), keyOf(r.dedupe), { 'event.name': r.name, 'session.id': r.session_id });
    const org = orgOf(r.session_id); if (org) a['context.org'] = fingerprint(org);
    for (const [col, key] of Object.entries(COLS)) if (r[col] != null) a[key] = r[col];
    if (r.success != null) a.success = r.success ? 'true' : 'false';
    if (r.agent && r.agent !== 'claude-code') a.agent = r.agent;
    return { timeUnixNano: String(BigInt(r.ts) * 1000000n), body: { stringValue: `claude_code.${r.name}` }, attributes: Object.entries(a).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => s(k, v)) };
  }) }] }] };
}

export const PREVIEW = ['event_rollup', 'prompt_rollup', 'task_rollup', 'active_run', 'work_seg', 'work_q'];
export const PREVIEW_CARDS = CARDS.map((c) => tableOf(c));
function summariesCurrent(db) {
  try {
    const has = (t) => Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t));
    if (has('card_state')) {
      const st = new Map(db.prepare('SELECT name, version, ready FROM card_state').all().map((r) => [r.name, r]));
      if (!CARDS.every((c) => Number(st.get(c.name)?.version) === c.version && Number(st.get(c.name)?.ready) === 1)) return false;
      const v = new Map(db.prepare(`SELECT k, v FROM rollup_state WHERE k IN ('sums', 'work', ?)`).all(`workq${WORK_VERSION}`).map((r) => [r.k, r.v]));
      if (v.get('sums') !== SUMS_VERSION || v.get('work') !== String(WORK_VERSION) || v.get(`workq${WORK_VERSION}`) !== 'done') return false;
    }
    return !(has('rollup_dirty') && db.prepare('SELECT 1 FROM rollup_dirty WHERE bucket < ? LIMIT 1').get(Date.now() - 2 * QUARTER));
  } catch { return false; }
}
async function sendPreview(db, cloud, orgOf) {
  const from = Date.now() - WINDOW, parts = [];
  let cur = null, used = 0;
  for (const t of [...PREVIEW, ...PREVIEW_CARDS]) {
    let all = []; try { all = db.prepare(`SELECT * FROM ${t} WHERE session_id IS NOT NULL`).all(); } catch { continue; }
    if (!all.length) continue;
    const cols = Object.keys(all[0]).filter((c) => c !== 'user_key'), at = cols.find((c) => ['bucket', 'start_ts', 'q'].includes(c));
    const rows = all.filter((r) => !at || r[at] >= from).map((r) => cols.map((c) => { if (c !== 'org') return r[c]; const org = orgOf(r.session_id); return org ? fingerprint(org) : null; }));
    const head = JSON.stringify(cols).length + t.length + 20;
    for (const row of rows) {
      const n = JSON.stringify(row).length + 1;
      if (cur && used + n + (cur[t] ? 0 : head) > PREVIEW_PART) { parts.push(cur); cur = null; used = 0; }
      cur ||= {};
      if (!cur[t]) { cur[t] = { cols, rows: [] }; used += head; }
      cur[t].rows.push(row); used += n;
    }
  }
  if (cur) parts.push(cur);
  if (!parts.length) return 200;
  let t0 = Date.now();
  for (let i = 0; i < parts.length;) {
    const r = await cloud.preview({ start: i === 0, done: i === parts.length - 1, tables: parts[i] }, POST_WAIT);
    const pace = Number(r.data?.pace);
    if (r.status === 429 && Number.isFinite(pace) && Date.now() - t0 < PREVIEW_BUSY) { await new Promise((ok) => setTimeout(ok, Math.min(Math.max(pace, 500), PACE_MAX))); continue; }
    const all = Object.entries(parts[i]);
    if (r.status === 413 && all.length > 1) { parts.splice(i, 1, ...all.map(([t, part]) => ({ [t]: part }))); continue; }
    const [[t, part]] = all;
    if (r.status === 413 && part.rows.length > 1) { const h = Math.ceil(part.rows.length / 2); parts.splice(i, 1, { [t]: { cols: part.cols, rows: part.rows.slice(0, h) } }, { [t]: { cols: part.cols, rows: part.rows.slice(h) } }); continue; }
    if (r.status !== 200) return r.status;
    i++; t0 = Date.now();
  }
  return 200;
}

export function startMirror({ dir, cloud, log = () => {}, every = 30_000, orgOf = () => null, gap = 5_000 }) {
  const stateFile = path.join(dir, 'mirror.json');
  let busy = false, ran = 0, soon = null, again = false, paced = false, wait = GAP, size = BATCH, rowBytes = 0, noPreview = false, tries = 0, holdSince = 0, previewAfter = 0, goneAfter = 0;
  const tick = async () => {
    if (busy) { again = true; return; }
    if (!cloud.connected() || !fs.existsSync(path.join(dir, 'personal.db'))) return;
    busy = true; ran = Date.now();
    try {
      const who = cloud.signInKey?.() || cloud.email?.() || null;
      let last = 0, redo = 0, gone = 0, pre = false, ends = []; try { const st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (st.who === who && st.v === V) { last = st.last || 0; redo = st.redo || 0; gone = st.gone || 0; pre = st.pre === true; ends = Array.isArray(st.ends) ? st.ends : []; } } catch {}
      const save = () => fs.writeFileSync(stateFile, JSON.stringify({ last, who, v: V, redo, gone, pre, ends }));
      const db = new DatabaseSync(path.join(dir, 'personal.db'), { readOnly: true });
      try {
        const kept = (m) => Array.isArray(m) && db.prepare('SELECT dedupe FROM events WHERE id = ?').get(m[0])?.dedupe === m[1];
        if (last && ends.length && !kept(ends.at(-1))) {
          const good = ends.findLast(kept);
          ends = good ? ends.slice(0, ends.indexOf(good) + 1) : [];
          last = good ? good[0] : 0;
          save();
          log(`mirror: the newest sent rows were removed on this Mac, sending again from ${last ? 'an earlier row' : 'the start'}`);
        }
        if (!pre && !noPreview && Date.now() >= previewAfter && cloud.preview) {
          if (summariesCurrent(db)) {
            holdSince = 0;
            const st = await sendPreview(db, cloud, orgOf).catch((e) => { log(`mirror: preview ${e.message}`); return 0; });
            if (st === 200) { pre = true; save(); } else if (st === 404) noPreview = true; else if (st !== 429 && ++tries >= PREVIEW_TRIES) { tries = 0; previewAfter = Date.now() + PREVIEW_AGAIN; }
          } else {
            holdSince ||= Date.now();
            if (Date.now() - holdSince < PREVIEW_HOLD) return;
          }
        }
        for (let n = 0, held = 0; paced ? Date.now() - ran < TICK_BUDGET : n < 40; n++) {
          if (n) await new Promise((r) => setTimeout(r, wait));
          const rows = db.prepare(`SELECT * FROM events WHERE id > ? AND session_id IS NOT NULL AND ts >= ? ORDER BY id LIMIT ?`).all(last, Date.now() - WINDOW, size);
          const asked = size;
          if (!rows.length) break;
          const body = toOtlp(rows, undefined, orgOf);
          rowBytes = Buffer.byteLength(JSON.stringify(body)) / rows.length;
          const fits = (n) => Math.min(Math.max(Number(n) || BATCH, BATCH_LEAST), Math.max(BATCH_LEAST, Math.floor(BODY_MOST / rowBytes)));
          const r = await cloud.ingest(body, POST_WAIT);
          const pace = Number(r.data?.pace);
          if (r.status === 429 && Number.isFinite(pace) && (++held <= 5 || Date.now() - ran < TICK_BUDGET)) { wait = Math.min(Math.max(pace, 500), PACE_MAX); if (r.data.batch) size = fits(r.data.batch); continue; }
          if ((r.status === 400 || r.status === 413) && rows.length > 1) { size = Math.ceil(rows.length / 2); continue; }
          if (r.status === 400 || r.status === 413) log('mirror: the website refused one row, skipped it');
          else if (r.status !== 200) { log(`mirror: local website said ${r.status}`); break; }
          paced = Number.isFinite(pace);
          held = 0;
          wait = paced ? Math.min(Math.max(pace, 0), PACE_MAX) : GAP;
          size = paced ? fits(r.data.batch) : BATCH;
          last = rows[rows.length - 1].id;
          ends = [...ends, [last, rows[rows.length - 1].dedupe]].slice(-ENDS);
          save();
          if (rows.length < asked) break;
        }
        let has = false; try { has = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mirror_again'").get(); } catch {}
        for (let n = 0; has && n < 10; n++) {
          const marks = db.prepare(`SELECT a.id AS again_id, e.* FROM mirror_again a JOIN events e ON e.dedupe = a.dedupe WHERE a.id > ? ORDER BY a.id LIMIT ${BATCH}`).all(redo);
          if (!marks.length) break;
          const send = marks.filter((m) => m.session_id != null && m.ts >= Date.now() - WINDOW && m.id <= last).map(({ again_id, ...e }) => e);
          if (send.length) { const r = await cloud.ingest(toOtlp(send, undefined, orgOf), POST_WAIT); if (r.status !== 200) break; }
          redo = marks[marks.length - 1].again_id;
          save();
          if (marks.length < BATCH) break;
        }
        let removed = false; try { removed = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mirror_gone'").get(); } catch {}
        for (let n = 0; removed && cloud.forget && Date.now() >= goneAfter && n < 20; n++) {
          const marks = db.prepare(`SELECT id, dedupe, session_id, ts FROM mirror_gone WHERE id > ? ORDER BY id LIMIT ${BATCH}`).all(gone);
          if (!marks.length) break;
          const items = marks.map(goneItem).filter(Boolean);
          if (items.length) {
            const r = await cloud.forget({ gone: items }, POST_WAIT);
            const pace = Number(r.data?.pace);
            if (r.status === 404) { goneAfter = Date.now() + PREVIEW_AGAIN; break; }
            if (r.status === 429 && Number.isFinite(pace)) { await new Promise((ok) => setTimeout(ok, Math.min(Math.max(pace, 500), PACE_MAX))); continue; }
            if (r.status !== 200) { log(`mirror: removals, the website said ${r.status}`); break; }
          }
          gone = marks[marks.length - 1].id;
          save();
          if (marks.length < BATCH) break;
        }
      } finally { db.close(); }
    } catch (e) { log(`mirror: ${e.message}`); } finally { busy = false; if (again) { again = false; nudge(); } }
  };
  const nudge = () => { if (soon) return; soon = setTimeout(() => { soon = null; tick(); }, Math.max(1000, ran + gap - Date.now())); soon.unref?.(); };
  const t = setInterval(tick, every); t.unref?.();
  setTimeout(tick, 5_000).unref?.();
  let most = 0;
  const progress = () => {
    if (!cloud.connected() || !fs.existsSync(path.join(dir, 'personal.db'))) return null;
    try {
      const who = cloud.signInKey?.() || cloud.email?.() || null;
      let last = 0; try { const st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (st.who === who && st.v === V) last = st.last || 0; } catch {}
      const db = new DatabaseSync(path.join(dir, 'personal.db'), { readOnly: true });
      let left = 0; try { left = Number(db.prepare('SELECT COUNT(*) n FROM events WHERE id > ? AND session_id IS NOT NULL AND ts >= ?').get(last, Date.now() - WINDOW).n) || 0; } finally { db.close(); }
      most = left ? Math.max(most, left) : 0;
      return most >= 2000 && left ? { done: most - left, total: most } : null;
    } catch { return null; }
  };
  return { tick, nudge, progress, stop: () => { clearInterval(t); clearTimeout(soon); } };
}
