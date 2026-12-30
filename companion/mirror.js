import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { fingerprint, applied } from './cloud.js';
import { RULES } from '../collector/db.js';
import { CARDS, tableOf } from '../collector/cards/index.js';
import { SUMS_VERSION } from '../collector/cards/mac.js';
import { fileMemory } from '../collector/file-memory.js';
import { WORK_VERSION, QUARTERS } from '../collector/worktable.js';

const s = (key, v) => ({ key, value: { stringValue: String(v) } });
const COLS = { prompt_id: 'prompt.id', tool_name: 'tool_name', duration_ms: 'duration_ms', model: 'model', input_tokens: 'input_tokens', output_tokens: 'output_tokens',
  cache_read: 'cache_read_tokens', cache_creation: 'cache_creation_tokens', cost_usd: 'cost_usd', prompt_length: 'prompt_length', decision: 'decision' };

export const SENT = new Set(['event.sequence', 'recovered_from', 'cost_estimated', 'cache_1h', 'input_fresh', 'speed', 'service_tier', 'inference_geo', 'entrypoint', 'app.entrypoint', 'terminal.type',
  'app.version', 'user.country', 'added', 'removed', 'agent.name', 'agent.id', 'agent_type', 'plugin.name', 'skill.name', 'mcp_server.name', 'hook_name',
  'query_source', 'total_tokens', 'ttft_ms', 'context_window', 'effort', 'num_non_blocking_error', 'source', 'status_code', 'error_type', 'trigger',
  'prompt.source', 'prompt.subkind', 'prompt.queued', 'prompt.command', 'permission_mode', 'queued_ms', 'images', 'thinking_ms', 'thinking_tokens', 'reasoning_tokens', 'stop_reason', 'aborted', 'requested_model',
  'background', 'input_stream_ms', 'interrupted', 'denial', 'sandboxed', 'tool_ms', 'bg_ms', 'during_tool', 'attempt', 'retry_in_ms', 'max_retries',
  'total_ms', 'api_ms', 'api_ms_no_retry', 'codex.source', 'thread_source', 'parent_thread', 'mode', 'reason', 'cmd_kind', 'ext', 'agent.title',
  'rebuilt', 'removed_unknown', 'lines_added', 'lines_removed', 'shell_added', 'shell_removed', 'shell_files', 'files', 'files_uncounted', 'web_searches', 'run_start', 'span_from', 'span_to', 'grown_usd', 'logged_usd', 'cache_1h_assumed',
  'wait_ms', 'timed_out_ms', 'read_lines', 'read_total', 'read_bytes', 'cache_missed_tokens', 'cache_miss', 'prompt_index', 'turn_index', 'pre_tokens', 'post_tokens', 'took_ms', 'precomputed', 'tool_uses', 'hook_event', 'outcome', 'exit_code', 'hooks', 'blocks_sent', 'turns_sent', 'dropped_blocks', 'dropped_turns', 'consecutive', 'total']);

const LONGEST = 160;
const short = (v) => typeof v !== 'string' || v.length <= LONGEST;

const WINDOW = 90 * 86400_000;
const BATCH = 200, GAP = 1200, V = 6, KEEPS = 4, BODY_MOST = 8 * 1024 * 1024, BATCH_LEAST = 50, PACE_MAX = 10_000, TICK_BUDGET = 25_000, POST_WAIT = 120_000, PREVIEW_PART = 2 * 1024 * 1024, PREVIEW_BUSY = 300_000, COUNT_STEP = 1000;
const QUARTER = 900_000, PREVIEW_HOLD = 10 * 60_000, PREVIEW_TRIES = 3, ENDS = 20, PREVIEW_AGAIN = 3600_000, AGAIN_KEPT = 200_000;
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
    return { timeUnixNano: String(BigInt(r.ts) * 1000000n), body: { stringValue: `claude_code.${short(r.name) ? r.name : 'unknown'}` }, attributes: Object.entries(a).filter(([k, v]) => v != null && typeof v !== 'object' && (k === 'puddle.key' || short(v))).map(([k, v]) => s(k, v)) };
  }) }] }] };
}

const SUMMARY_COLS = {
  event_rollup: ['session_id', 'bucket', 'name', 'agent', 'tool_name', 'model', 'decision', 'source', 'org', 'effort', 'sub', 'label', 'by_user', 'compact', 'n', 'fails', 'tok', 'cost', 'cache_read', 'input', 'output', 'cache_creation', 'input_all', 'ctx_max', 'win_max', 'plen_sum', 'plen_n', 'hook_err', 'min_ts', 'max_ts'],
  prompt_rollup: ['session_id', 'prompt_id', 'bucket', 'org', 'up', 'steps', 'fails', 'n', 'up_min', 'ans_max'],
  task_rollup: ['session_id', 'prompt_id', 'bucket', 'org', 'part', 'model', 'calls', 'input', 'output', 'cache_read', 'cache_creation', 'cost', 'tools', 'agents', 'agent_tokens', 'min_ts', 'max_ts'],
  active_run: ['session_id', 'org', 'start_ts', 'end_ts', 'n'],
  work_seg: ['session_id', 'kind', 'start_ts', 'end_ts', 'scripted'],
  work_q: ['session_id', 'q', 'you', 'agent', 'last'],
};
export const PREVIEW = Object.keys(SUMMARY_COLS);
export const PREVIEW_CARDS = CARDS.map((c) => tableOf(c));
export const PREVIEW_COLS = { ...SUMMARY_COLS, ...Object.fromEntries(CARDS.map((c) => [tableOf(c), ['session_id', 'bucket', ...Object.keys(c.columns).filter((k) => !['last_id', 'tool_id'].includes(k))]])) };
function summariesCurrent(db) {
  try {
    const has = (t) => Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t));
    if (has('card_state')) {
      const st = new Map(db.prepare('SELECT name, version, ready FROM card_state').all().map((r) => [r.name, r]));
      if (!CARDS.every((c) => Number(st.get(c.name)?.version) === c.version && Number(st.get(c.name)?.ready) === 1)) return false;
      const v = new Map(db.prepare(`SELECT k, v FROM rollup_state WHERE k IN ('sums', 'work', ?)`).all(QUARTERS).map((r) => [r.k, r.v]));
      if (v.get('sums') !== SUMS_VERSION || v.get('work') !== String(WORK_VERSION) || v.get(QUARTERS) !== 'done') return false;
    }
    return !(has('rollup_dirty') && db.prepare('SELECT 1 FROM rollup_dirty WHERE bucket < ? LIMIT 1').get(Date.now() - 2 * QUARTER));
  } catch { return false; }
}
async function sendPreview(db, cloud, orgOf) {
  const from = Date.now() - WINDOW, parts = [];
  let cur = null, used = 0;
  for (const t of [...PREVIEW, ...PREVIEW_CARDS]) {
    const has = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)), cols = PREVIEW_COLS[t].filter((c) => has.has(c));
    let all = []; try { all = db.prepare(`SELECT ${cols.join(', ')} FROM ${t} WHERE session_id IS NOT NULL`).all(); } catch { continue; }
    if (!all.length) continue;
    const at = cols.find((c) => ['bucket', 'start_ts', 'q'].includes(c));
    const rows = all.filter((r) => !at || r[at] >= from).map((r) => cols.map((c) => { if (c !== 'org') return short(r[c]) ? r[c] : null; const org = orgOf(r.session_id); return org ? fingerprint(org) : null; }));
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
  const stateFile = path.join(dir, 'mirror.json'), dbFile = path.join(dir, 'personal.db'), small = fileMemory();
  let held = null, stopped = false;
  const drop = () => { const h = held; held = null; try { h?.db.close(); } catch {} };
  const open = () => {
    const { ino } = fs.statSync(dbFile);
    if (held?.ino !== ino) { drop(); held = { ino, db: new DatabaseSync(dbFile, { readOnly: true }) }; }
    return held.db;
  };
  let busy = false, ran = 0, soon = null, again = false, paced = false, wait = GAP, size = BATCH, rowBytes = 0, noPreview = false, tries = 0, holdSince = 0, previewAfter = 0, goneAfter = 0, fine = null, askAfter = 0, restUntil = 0, wake = null;
  const tick = async () => {
    if (busy) { again = true; return; }
    if (!cloud.connected() || !fs.existsSync(path.join(dir, 'personal.db'))) return;
    busy = true; ran = Date.now();
    try {
      const who = cloud.signInKey?.() || cloud.email?.() || null;
      let last = 0, sure = 0, redo = 0, gone = 0, pre = false, ends = [];
      try {
        const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        if (st.who === who && st.v >= KEEPS) {
          redo = st.redo || 0; gone = st.gone || 0; pre = st.pre === true;
          if (Array.isArray(st.ends) && st.ends.length) { last = st.last || 0; ends = st.ends; sure = st.rules === RULES ? Math.min(st.sure || 0, last) : 0; }
        }
      } catch {}
      const save = () => fs.writeFileSync(stateFile, JSON.stringify({ last, sure, rules: RULES, who, v: V, redo, gone, pre, ends }));
      const db = open();
      try {
        const kept = (m) => Array.isArray(m) && db.prepare('SELECT dedupe FROM events WHERE id = ?').get(m[0])?.dedupe === m[1];
        if (last && !kept(ends.at(-1))) {
          const good = ends.findLast(kept);
          ends = good ? ends.slice(0, ends.indexOf(good) + 1) : [];
          last = good ? good[0] : 0;
          sure = Math.min(sure, last);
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
        const rest = (ms) => {
          wait = ms;
          if (Date.now() - ran + ms < TICK_BUDGET) return;
          wait = 0;
          restUntil = Date.now() + Math.min(ms, PREVIEW_AGAIN);
          clearTimeout(wake); wake = setTimeout(tick, restUntil - Date.now()); wake.unref?.();
        };
        let sent = 0;
        const send = async (next, done) => {
          for (let n = 0, held = 0; Date.now() >= restUntil && (paced ? Date.now() - ran < TICK_BUDGET : n < 40); n++) {
            const asked = size;
            if (sent && next(asked).rows.length) await new Promise((r) => setTimeout(r, wait));
            const { rows, skip, seen = rows.length } = next(asked);
            if (!rows.length) { if (!skip) return true; skip(); if (seen < asked) return true; continue; }
            sent++;
            const body = toOtlp(rows, undefined, orgOf);
            rowBytes = Buffer.byteLength(JSON.stringify(body)) / rows.length;
            const fits = (n) => Math.min(Math.max(Number(n) || BATCH, BATCH_LEAST), Math.max(BATCH_LEAST, Math.floor(BODY_MOST / rowBytes)));
            const r = await cloud.ingest(body, POST_WAIT);
            const pace = Number(r.data?.pace);
            if (r.status === 429 && Number.isFinite(pace) && (++held <= 5 || Date.now() - ran < TICK_BUDGET)) { rest(Math.max(pace, 500)); if (r.data.batch) size = fits(r.data.batch); continue; }
            const refused = r.status === 400 || r.status === 413;
            if (refused && rows.length > 1) { size = Math.ceil(rows.length / 2); continue; }
            if (refused) log('mirror: the website refused one row, skipped it');
            else if (r.status !== 200) { log(`mirror: local website said ${r.status}`); return false; }
            else {
              if (applied(r) !== fine) { fine = applied(r); if (!fine) log('mirror: corrections wait for the website'); }
              if (!fine) askAfter = Date.now() + PREVIEW_AGAIN;
              paced = Number.isFinite(pace);
              rest(paced ? Math.max(pace, 0) : GAP);
            }
            held = 0;
            size = paced && !refused ? fits(r.data.batch) : BATCH;
            done(rows, refused);
            save();
            if (seen < asked) return true;
          }
          return false;
        };
        const lately = () => Date.now() - WINDOW;
        const fresh = await send((n) => ({ rows: db.prepare('SELECT * FROM events WHERE id > ? AND session_id IS NOT NULL AND ts >= ? ORDER BY id LIMIT ?').all(last, lately(), n) }), (rows) => {
          const from = last;
          last = rows.at(-1).id;
          if (fine && sure === from) sure = last;
          ends = [...ends, [last, rows.at(-1).dedupe]].slice(-ENDS);
        });
        let has = false; try { has = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mirror_again'").get(); } catch {}
        if (has && fresh) {
          const top = Number(db.prepare('SELECT MAX(id) m FROM mirror_again').get().m) || 0;
          if (sure && top - AGAIN_KEPT > redo && !db.prepare('SELECT 1 FROM mirror_again WHERE id > ? AND id < ?').get(redo, top - AGAIN_KEPT)) { sure = 0; save(); }
          const marks = db.prepare('SELECT a.id AS again_id, e.* FROM mirror_again a JOIN events e ON e.dedupe = a.dedupe WHERE a.id > ? ORDER BY a.id LIMIT ?');
          const back = (rows) => { sure = Math.min(sure, ...rows.map((m) => m.id - 1)); };
          await send((n) => {
            const list = marks.all(redo, n), rows = list.filter((m) => m.session_id != null && m.ts >= lately() && m.id <= sure), to = list.at(-1)?.again_id;
            if (!list.length || (rows.length && fine !== false)) return { rows, seen: list.length };
            return { rows: [], seen: list.length, skip: () => { back(rows); redo = to; save(); } };
          }, (rows, refused) => { if (!fine && !refused) back(rows); redo = rows.at(-1).again_id; });
        }
        if (fresh && sure < last) await send((n) => {
          if (sure >= last || !(fine || Date.now() >= askAfter)) return { rows: [] };
          const rows = db.prepare('SELECT * FROM events WHERE id > ? AND id <= ? AND session_id IS NOT NULL AND ts >= ? ORDER BY id LIMIT ?').all(sure, last, lately(), fine ? n : Math.min(n, BATCH));
          return rows.length ? { rows, seen: n } : { rows, skip: () => { sure = last; save(); } };
        }, (rows, refused) => { if (fine || refused) sure = rows.at(-1).id; });
        let removed = false; try { removed = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mirror_gone'").get(); } catch {}
        for (let n = 0; removed && cloud.forget && Date.now() >= goneAfter && n < 20; n++) {
          const marks = db.prepare(`SELECT id, dedupe, session_id, ts FROM mirror_gone WHERE id > ? ORDER BY id LIMIT ${BATCH}`).all(gone);
          if (!marks.length) break;
          const back = db.prepare('SELECT 1 FROM events WHERE dedupe = ?'), items = marks.filter((m) => !back.get(m.dedupe)).map(goneItem).filter(Boolean);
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
      } catch (e) { drop(); throw e; }
    } catch (e) { log(`mirror: ${e.message}`); } finally { busy = false; if (stopped) drop(); else if (again) { again = false; nudge(); } }
  };
  const nudge = () => { if (soon) return; soon = setTimeout(() => { soon = null; tick(); }, Math.max(1000, ran + gap - Date.now())); soon.unref?.(); };
  const t = setInterval(tick, every); t.unref?.();
  setTimeout(tick, 5_000).unref?.();
  let most = 0, tally = null, counting = null;
  const progress = () => {
    clearImmediate(counting); counting = null;
    if (!cloud.connected() || !fs.existsSync(path.join(dir, 'personal.db'))) return null;
    try {
      const who = cloud.signInKey?.() || cloud.email?.() || null;
      let last = 0, sure = 0; try { const st = small(stateFile, JSON.parse); if (st.who === who && st.v === V) { last = st.last || 0; sure = fine && st.rules === RULES ? st.sure || 0 : last; } } catch {}
      const db = open(), from = Math.min(last, sure);
      try {
        const top = Number(db.prepare('SELECT MAX(id) m FROM events').get().m) || 0;
        const count = db.prepare('SELECT COUNT(*) n FROM events WHERE id > ? AND id <= ? AND session_id IS NOT NULL AND ts >= ?'), n = (a, b) => (b > a ? Number(count.get(a, b, Date.now() - WINDOW).n) || 0 : 0);
        if (!tally || tally.who !== who || from < tally.from || from >= tally.at || top < tally.at) tally = { who, from, at: from, left: 0 };
        else if (from - tally.from <= COUNT_STEP) { tally.left -= n(tally.from, from); tally.from = from; }
        else tally = { who, from, at: from, left: 0 };
        const to = Math.min(top, tally.at + COUNT_STEP);
        tally.left += n(tally.at, to); tally.at = Math.max(tally.at, to);
        if (tally.at < top) { counting = setImmediate(progress); counting.unref?.(); return null; }
      } catch (e) { if (!busy) drop(); throw e; }
      const left = Math.max(0, tally.left);
      most = left ? Math.max(most, left) : 0;
      return most >= 2000 && left ? { done: most - left, total: most } : null;
    } catch { return null; }
  };
  return { tick, nudge, progress, stop: () => { stopped = true; if (!busy) drop(); clearInterval(t); clearImmediate(counting); clearTimeout(soon); clearTimeout(wake); } };
}
