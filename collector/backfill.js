import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { estimateCost } from './pricing.js';
import zlib from 'node:zlib';
import { makeFollower } from './lines.js';
import { parseRollout } from './codex-backfill.js';
import { parseAntigravityTranscript, antigravityConversations, antigravityOwner } from './antigravity-backfill.js';
import { canonicalClient } from './agents.js';
import { commandKind, fileExt } from './kinds.js';

const PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const CODEX = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
const ANTIGRAVITY_HOMES = process.env.ANTIGRAVITY_HOME
  ? [['antigravity-app', path.join(process.env.ANTIGRAVITY_HOME, 'brain')]]
  : [
      ['antigravity-app', path.join(os.homedir(), '.gemini', 'antigravity', 'brain')],
      ['antigravity-cli', path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain')],
      ['antigravity-ide', path.join(os.homedir(), '.gemini', 'antigravity-ide', 'brain')],
    ];
export const LOG_FOLDERS = [PROJECTS, CODEX, ...ANTIGRAVITY_HOMES.map(([, d]) => d)];
const SETTLE_MS = 60_000;

function account() {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).oauthAccount || {};
    return { email: a.emailAddress || null, account_uuid: a.accountUuid || null, organization_id: a.organizationUuid || null };
  } catch { return { email: null, account_uuid: null, organization_id: null }; }
}

const types = new Map();
const agentType = (file) => {
  if (!types.has(file)) { let t = null; try { t = JSON.parse(fs.readFileSync(file.replace(/\.jsonl(\.zst)?$/, '.meta.json'), 'utf8')).agentType || null; } catch {} types.set(file, typeof t === 'string' && /^[\w:.-]{1,60}$/.test(t) ? t : 'subagent'); }
  return types.get(file);
};

const newest = (files) => files.map((f) => { let t = 0; try { t = fs.statSync(f).mtimeMs; } catch {} return [f, t]; }).sort((a, b) => b[1] - a[1]).map(([f]) => f);
function walk(dir, out = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl') || e.name.endsWith('.jsonl.zst')) out.push(p);
  }
  return out;
}
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const labels = (name, input) => (name === 'Bash' ? { cmd_kind: commandKind(input?.command) } : EDITS.has(name) ? { ext: fileExt(input?.file_path || input?.notebook_path) } : {});
const readLog = (file) => (file.endsWith('.zst') ? zlib.zstdDecompressSync(fs.readFileSync(file)) : fs.readFileSync(file)).toString('utf8');

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  if (content.some((b) => b?.type === 'tool_result')) return null;
  const parts = content.filter((b) => b?.type === 'text' && !String(b.text).startsWith('<system-reminder>')).map((b) => b.text);
  return parts.length ? parts.join('') : null;
};

export function makeTranscriptParser() {
  const reqs = new Map(), uses = new Map(), results = [], prompts = new Map(), meta = new Map(), lines = [];
  const lastTotals = new Map(); let lastTs = 0, costN = 0;
  const current = new Map(), limits = [];
  function feed(text) {
    const changed = { reqs: new Set(), results: [], prompts: new Set(), lines: [] };
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let r; try { r = JSON.parse(line); } catch { continue; }
      if (r.type === 'cost-state' && r.sessionId) {
        const n = costN++, a = Number(r.totalLinesAdded) || 0, d = Number(r.totalLinesRemoved) || 0, prev = lastTotals.get(r.sessionId);
        const da = prev && a >= prev.a ? a - prev.a : a, dd = prev && d >= prev.d ? d - prev.d : d;
        lastTotals.set(r.sessionId, { a, d });
        if ((da || dd) && (lastTs || r.startTime)) { const l = { key: `cl:${r.sessionId}:${n}`, ts: lastTs || Number(r.startTime), session_id: r.sessionId, added: da, removed: dd }; lines.push(l); changed.lines.push(l); }
        continue;
      }
      const ts = Date.parse(r.timestamp);
      if (!ts || !r.sessionId) continue;
      lastTs = ts;
      if (r.isApiErrorMessage && (r.apiError === 'usage_limit_reached' || r.error === 'rate_limit')) {
        const q = r.quotaLimits || r.apiErrorParams?.rate_limit_info || {}, kind = String(q.rateLimitType || ''), reset = Number(q.resetsAt);
        if (kind === 'five_hour' || kind === 'seven_day') limits.push({ ts, kind, resets: reset ? reset * (reset < 1e12 ? 1000 : 1) : null });
      }
      if (!meta.has(r.sessionId) || r.version) meta.set(r.sessionId, { entrypoint: r.entrypoint || null, version: r.version || null });
      const m = r.message;
      if (r.type === 'assistant' && m && r.requestId && m.usage && m.model && m.model !== '<synthetic>') {
        const prev = reqs.get(r.requestId);
        reqs.set(r.requestId, { ts: prev ? Math.min(prev.ts, ts) : ts, model: m.model, usage: m.usage, session_id: r.sessionId, prompt_id: r.promptId || prev?.prompt_id || current.get(r.sessionId) || null,
          effort: r.effort || prev?.effort || null, agent: r.isSidechain && r.agentId ? String(r.agentId) : prev?.agent || null });
        changed.reqs.add(r.requestId);
        for (const b of Array.isArray(m.content) ? m.content : []) if (b?.type === 'tool_use') uses.set(b.id, { name: b.name, ts, session_id: r.sessionId, ...labels(b.name, b.input) });
      } else if (r.type === 'user' && m) {
        if (r.promptId && !r.isMeta && !r.isCompactSummary) current.set(r.sessionId, r.promptId);
        if (Array.isArray(m.content) && m.content.some((b) => b?.type === 'tool_result')) {
          for (const b of m.content) {
            if (b?.type !== 'tool_result') continue;
            const x = { id: b.tool_use_id, is_error: !!b.is_error, ts, session_id: r.sessionId, decision: r.permissionDecision || null, prompt_id: r.promptId || null };
            results.push(x); changed.results.push(x);
          }
        } else if (r.promptId && !r.isMeta && !r.isCompactSummary && !prompts.has(r.promptId)) {
          const t = textOf(m.content);
          if (t != null) { prompts.set(r.promptId, { ts, length: t.length, session_id: r.sessionId }); changed.prompts.add(r.promptId); }
        }
      }
    }
    return changed;
  }
  return { feed, reqs, uses, results, prompts, meta, lines, limits };
}

export function parseTranscript(text) {
  const p = makeTranscriptParser(); p.feed(text);
  return p;
}

export function makeBackfill(db, { home, notify, log, progress = () => {} }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS backfill_files (path TEXT PRIMARY KEY, size INTEGER, mtime_ms REAL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY, down_from INTEGER, down_to INTEGER, reason TEXT, recovered INTEGER DEFAULT 0);
  `);
  const getMeta = (k) => db.prepare('SELECT value FROM meta WHERE key = ?').get(k)?.value ?? null;
  const setMeta = (k, v) => db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));

  const ins = db.prepare(`
    INSERT INTO events (dedupe, ts, name, user_key, session_id, prompt_id, tool_name, success, duration_ms, model,
      input_tokens, output_tokens, cache_read, cache_creation, cost_usd, prompt_length, decision, error, attrs_json, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'transcript')
    ON CONFLICT(dedupe) DO UPDATE SET
      ts = excluded.ts, model = excluded.model, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
      cache_read = excluded.cache_read, cache_creation = excluded.cache_creation, cost_usd = excluded.cost_usd,
      success = excluded.success, prompt_length = excluded.prompt_length, decision = excluded.decision, attrs_json = excluded.attrs_json,
      prompt_id = COALESCE(excluded.prompt_id, events.prompt_id)
    WHERE events.source = 'transcript'`);
  const insCodex = db.prepare(`
    INSERT INTO events (dedupe, ts, name, user_key, session_id, prompt_id, tool_name, success, duration_ms, model,
      input_tokens, output_tokens, cache_read, cache_creation, cost_usd, prompt_length, decision, error, attrs_json, source, agent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'transcript', ?)
    ON CONFLICT(dedupe) DO UPDATE SET
      ts = excluded.ts, model = excluded.model, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
      cache_read = excluded.cache_read, cache_creation = excluded.cache_creation, cost_usd = COALESCE(excluded.cost_usd, events.cost_usd),
      success = excluded.success, prompt_length = excluded.prompt_length, attrs_json = excluded.attrs_json, agent = excluded.agent
    WHERE events.source = 'transcript'`);
  const label = db.prepare("UPDATE events SET attrs_json = json_set(COALESCE(attrs_json, '{}'), '$.cmd_kind', ?, '$.ext', ?) WHERE dedupe = ?");
  const timed = db.prepare("UPDATE events SET duration_ms = ? WHERE dedupe = ? AND source = 'transcript'");
  const dropSession = db.prepare("DELETE FROM events WHERE session_id = ? AND source = 'transcript'");
  const existing = db.prepare('SELECT source, input_tokens, output_tokens, cache_read, cache_creation, cost_usd, prompt_length FROM events WHERE dedupe = ?');
  const upUser = db.prepare(`INSERT INTO users (user_key, email, account_uuid, organization_id, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_key) DO UPDATE SET email = COALESCE(users.email, excluded.email), first_seen = MIN(users.first_seen, excluded.first_seen), last_seen = MAX(users.last_seen, excluded.last_seen)`);
  const upSession = db.prepare(`INSERT INTO sessions (session_id, user_key, entrypoint, app_version, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET user_key = COALESCE(sessions.user_key, excluded.user_key), entrypoint = COALESCE(sessions.entrypoint, excluded.entrypoint),
      app_version = COALESCE(sessions.app_version, excluded.app_version), first_seen = MIN(sessions.first_seen, excluded.first_seen), last_seen = MAX(sessions.last_seen, excluded.last_seen)`);
  const fcols = db.prepare('PRAGMA table_info(backfill_files)').all().map((c) => c.name);
  for (const c of ['head', 'tail']) if (!fcols.includes(c)) db.exec(`ALTER TABLE backfill_files ADD COLUMN ${c} TEXT`);
  const fileRow = db.prepare('SELECT size, mtime_ms, head, tail FROM backfill_files WHERE path = ?');
  const setFileRow = db.prepare('INSERT INTO backfill_files (path, size, mtime_ms, head, tail) VALUES (?, ?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms, head = excluded.head, tail = excluded.tail');
  const bytesAt = (file, from, to) => { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(Math.max(0, to - from)); fs.readSync(fd, b, 0, b.length, from); return b; } finally { fs.closeSync(fd); } };
  const marks = (file, size) => { try { const h = (b) => createHash('sha256').update(b).digest('hex').slice(0, 24); return { head: h(bytesAt(file, 0, Math.min(size, 65536))), tail: h(bytesAt(file, Math.max(0, size - 4096), size)) }; } catch { return { head: null, tail: null }; } };
  const setFile = { run: (file, size, mtime) => { const m = marks(file, size); setFileRow.run(file, size, mtime, m.head, m.tail); } };
  const rewritten = (file, seen, st) => {
    if (!seen?.head) return false;
    if (st.size < seen.size) return true;
    const m = marks(file, Number(seen.size));
    return m.head !== seen.head || m.tail !== seen.tail;
  };
  const noted = new Map();
  const noteRewritten = (file, seen) => {
    const k = `${seen.size}:${seen.head}`; if (noted.get(file) === k) return; noted.set(file, k);
    setMeta('history_edited', (Number(getMeta('history_edited')) || 0) + 1); setMeta('history_edited_at', Date.now());
  };

  const nothing = () => ({ reqs: new Set(), results: new Set(), prompts: new Set(), lines: new Set() });
  const followed = makeFollower(() => ({ parser: makeTranscriptParser(), later: nothing() }));
  const IDLE_MS = 2 * 3600_000;
  const codexRead = new Map(), CODEX_EVERY_MS = 30_000, AG_EVERY_MS = 3_000;

  const status = { running: false, lastRun: null, lastDurationMs: null, filesScanned: 0, bytesRead: 0, historyBytes: 0, settlesAt: null, lastRecovered: {}, check: null, error: null };

  function floor() {
    let since = 0;
    try { since = Date.parse(JSON.parse(fs.readFileSync(path.join(home, 'state.json'), 'utf8')).since) || 0; } catch {}
    return Math.max(since, Number(getMeta('reset_at')) || 0);
  }

  const VERSION = 7;
  let resume = null;
  function run({ full = false, budgetMs = 0 } = {}) {
    if (status.running) return status;
    if ((Number(getMeta('backfill_version')) || 1) < VERSION) { full = true; setMeta('backfill_version', VERSION); }
    if (resume) full = true;
    status.running = true;
    const t0 = Date.now(), deadline = budgetMs ? t0 + budgetMs : Infinity, done = resume?.done || new Set(), readBefore = resume?.read || 0;
    let more = false;
    const stop = () => { if (Date.now() > deadline) more = true; return more; };
    const already = (file) => { if (!full) return false; if (done.has(file)) return true; done.add(file); return false; };
    const recovered = { api_request: 0, tool_result: 0, tool_decision: 0, user_prompt: 0, code_lines: 0 };
    const check = { requests: 0, tokenMismatch: 0, costMismatch: 0, costUnknown: 0, prompts: 0, promptMismatch: 0, examples: [] };
    let files = 0, bytesRead = 0, historyBytes = 0, settles = Infinity;
    try {
      const lo = floor();
      const hi = Date.now() - SETTLE_MS;
      const me = account();
      const userKey = me.account_uuid || me.email || 'unknown';
      const isAg = (f) => path.basename(f) === 'transcript.jsonl' && f.endsWith(path.join('.system_generated', 'logs', 'transcript.jsonl'));
      const pending = () => { let t = 0; const add = (f) => { let st; try { st = fs.statSync(f); } catch { return; } if (st.mtimeMs < lo) return; const seen = fileRow.get(f); if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs) return; t += Math.max(0, st.size - (!full && seen && seen.size < st.size ? seen.size : 0)); };
        for (const f of walk(PROJECTS)) add(f); for (const f of walk(CODEX).filter((x) => path.basename(x).startsWith('rollout-'))) add(f); for (const [, d] of ANTIGRAVITY_HOMES) for (const f of walk(d).filter(isAg)) add(f); return t; };
      const total = resume?.total ?? (!status.lastRun || full ? pending() : 0);
      let shown = 0;
      const prog = () => { if (total && Date.now() - shown > 500) { shown = Date.now(); progress({ done: Math.min(readBefore + bytesRead, total), total }); } };
      for (const file of newest(walk(PROJECTS))) {
        if (stop()) break;
        if (already(file)) continue;
        let st; try { st = fs.statSync(file); } catch { continue; }
        if (st.mtimeMs < lo) continue;
        historyBytes += st.size;
        const seen = fileRow.get(file);
        if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs) { if (st.mtimeMs < Date.now() - IDLE_MS) followed.logs.delete(file); continue; }
        if (seen && rewritten(file, seen, st)) noteRewritten(file, seen);
        files++;
        const { s, text, bytes, more } = followed.follow(file, st, { again: full });
        if (more) { settles = Math.min(settles, Date.now() + 1000); done.delete(file); }
        const todo = s.later;
        if (text) { const got = s.parser.feed(text); for (const k of Object.keys(todo)) for (const x of got[k]) todo[k].add(x); }
        for (const h of s.parser.limits.splice(0)) {
          const was = JSON.parse(getMeta(`limit_${h.kind}`) || 'null');
          if (!was || h.ts > was.ts) setMeta(`limit_${h.kind}`, JSON.stringify(h));
        }
        bytesRead += bytes; prog();
        const p = s.parser, later = nothing();
        const inWindow = (ts) => ts >= lo && ts <= hi;

        db.exec('BEGIN IMMEDIATE');
        try {
          const touched = new Set();
          const ep = (sid) => p.meta.get(sid)?.entrypoint || null;
          const touch = (sid, ts) => {
            const m = p.meta.get(sid) || {};
            upSession.run(sid, userKey, m.entrypoint, m.version, ts, ts);
            if (!touched.has(sid)) { upUser.run(userKey, me.email, me.account_uuid, me.organization_id, ts, ts); touched.add(sid); }
          };
          for (const rid of todo.reqs) {
            const q = p.reqs.get(rid);
            if (q.ts > hi) { later.reqs.add(rid); settles = Math.min(settles, q.ts + SETTLE_MS); }
            if (!inWindow(q.ts)) continue;
            const u = q.usage;
            const tok = [u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0];
            const cost = estimateCost(q.model, u);
            const ex = existing.get('api:' + rid);
            if (ex && ex.source !== 'transcript') {
              check.requests++;
              const got = [ex.input_tokens, ex.output_tokens, ex.cache_read, ex.cache_creation];
              if (got.some((v, i) => v !== tok[i])) {
                check.tokenMismatch++;
                if (check.examples.length < 10) check.examples.push({ kind: 'tokens', request_id: rid, model: q.model, log: tok, telemetry: got });
              } else if (cost == null) check.costUnknown++;
              else if (Math.abs((ex.cost_usd || 0) - cost) > 1e-6) {
                check.costMismatch++;
                if (check.examples.length < 10) check.examples.push({ kind: 'cost', request_id: rid, model: q.model, log: +cost.toFixed(7), telemetry: ex.cost_usd });
              }
              continue;
            }
            touch(q.session_id, q.ts);
            const attrs = { request_id: rid, recovered_from: 'session log', cost_estimated: true, speed: u.speed || null, 'session.id': q.session_id,
              effort: q.effort, thinking_tokens: u.output_tokens_details?.thinking_tokens ?? null, 'app.entrypoint': ep(q.session_id),
              ...(q.agent ? { 'agent.id': q.agent, 'agent.name': agentType(file) } : {}) };
            const r = ins.run('api:' + rid, q.ts, 'api_request', userKey, q.session_id, q.prompt_id, null, null, q.model,
              tok[0], tok[1], tok[2], tok[3], cost, null, null, JSON.stringify(attrs));
            if (!ex && Number(r.changes)) recovered.api_request++;
          }
          for (const res of todo.results) {
            if (res.ts > hi) { later.results.add(res); settles = Math.min(settles, res.ts + SETTLE_MS); }
            if (!inWindow(res.ts)) continue;
            const use = p.uses.get(res.id) || {};
            const params = null;
            for (const [name, key, decision] of [['tool_result', 'tr:', null], ['tool_decision', 'td:', res.decision?.decision || null]]) {
              if (name === 'tool_decision' && !decision) continue;
              const ex = existing.get(key + res.id);
              if (ex && ex.source !== 'transcript') { if (use.cmd_kind || use.ext) label.run(use.cmd_kind || null, use.ext || null, key + res.id); continue; }
              touch(res.session_id, res.ts);
              const attrs = { tool_use_id: res.id, tool_parameters: params, cmd_kind: use.cmd_kind, ext: use.ext, source: res.decision?.source || null, recovered_from: 'session log', 'session.id': res.session_id, 'app.entrypoint': ep(res.session_id) };
              const r = ins.run(key + res.id, res.ts, name, userKey, res.session_id, res.prompt_id, use.name || null,
                name === 'tool_result' ? (res.is_error ? 0 : 1) : null, null, null, null, null, null, null, null, decision, JSON.stringify(attrs));
              if (!ex && Number(r.changes)) recovered[name]++;
              if (name === 'tool_result' && use.ts && res.ts >= use.ts) timed.run(res.ts - use.ts, key + res.id);
            }
          }
          for (const pid of todo.prompts) {
            const pr = p.prompts.get(pid);
            if (pr.ts > hi) { later.prompts.add(pid); settles = Math.min(settles, pr.ts + SETTLE_MS); }
            if (!inWindow(pr.ts)) continue;
            const ex = existing.get('up:' + pid);
            if (ex && ex.source !== 'transcript') {
              check.prompts++;
              if (ex.prompt_length !== pr.length) {
                check.promptMismatch++;
                if (check.examples.length < 10) check.examples.push({ kind: 'prompt length', prompt_id: pid, log: pr.length, telemetry: ex.prompt_length });
              }
              continue;
            }
            touch(pr.session_id, pr.ts);
            const attrs = { 'prompt.id': pid, prompt_length: pr.length, recovered_from: 'session log', 'session.id': pr.session_id, 'app.entrypoint': ep(pr.session_id) };
            const r = ins.run('up:' + pid, pr.ts, 'user_prompt', userKey, pr.session_id, pid, null, null, null, null, null, null, null, null, pr.length, null, JSON.stringify(attrs));
            if (!ex && Number(r.changes)) recovered.user_prompt++;
          }
          for (const l of todo.lines) {
            if (l.ts > hi) { later.lines.add(l); settles = Math.min(settles, l.ts + SETTLE_MS); }
            if (!inWindow(l.ts)) continue;
            const ex = existing.get(l.key);
            if (ex && ex.source !== 'transcript') continue;
            touch(l.session_id, l.ts);
            const attrs = { added: l.added, removed: l.removed, recovered_from: 'session log', 'session.id': l.session_id, 'app.entrypoint': ep(l.session_id) };
            const r = ins.run(l.key, l.ts, 'code_lines', userKey, l.session_id, null, null, null, null, null, null, null, null, null, null, null, JSON.stringify(attrs));
            if (!ex && Number(r.changes)) recovered.code_lines++;
          }
          s.later = later;
          if (!more && !Object.values(later).some((x) => x.size)) setFile.run(file, st.size, st.mtimeMs);
          db.exec('COMMIT');
        } catch (e) { db.exec('ROLLBACK'); followed.logs.delete(file); throw e; }
      }
      for (const file of newest(walk(CODEX).filter((f) => path.basename(f).startsWith('rollout-')))) {
        if (stop()) break;
        if (already(file)) continue;
        let st; try { st = fs.statSync(file); } catch { continue; }
        if (st.mtimeMs < lo) continue;
        historyBytes += st.size;
        const seen = fileRow.get(file);
        if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs) { codexRead.delete(file); continue; }
        if (seen && rewritten(file, seen, st)) noteRewritten(file, seen);
        const at = codexRead.get(file) || 0;
        if (!full && Date.now() - at < CODEX_EVERY_MS) { settles = Math.min(settles, at + CODEX_EVERY_MS); continue; }
        codexRead.set(file, Date.now());
        files++; bytesRead += st.size; prog();
        let x; try { x = parseRollout(readLog(file)); } catch { setFile.run(file, st.size, st.mtimeMs); continue; }
        if (!x.session?.id) { setFile.run(file, st.size, st.mtimeMs); continue; }
        if (x.session.background) { dropSession.run(x.session.id); setFile.run(file, st.size, st.mtimeMs); continue; }
        const sid = x.session.id, entry = canonicalClient(x.session.entrypoint) || null;
        const attrs = (o) => JSON.stringify({ ...o, recovered_from: 'codex log', 'session.id': sid, 'app.entrypoint': entry });
        let complete = true;
        const put = (key, ts, name, row, a) => {
          if (ts > hi) { complete = false; settles = Math.min(settles, ts + SETTLE_MS); return; }
          if (ts < lo) return;
          const ex = existing.get(key);
          if (ex && ex.source !== 'transcript') return;
          upSession.run(sid, userKey, entry, x.session.version, ts, ts);
          upUser.run(userKey, me.email, me.account_uuid, me.organization_id, ts, ts);
          const r = insCodex.run(key, ts, name, userKey, sid, row.prompt_id ?? null, row.tool ?? null, row.success ?? null, row.model ?? null,
            row.input ?? null, row.output ?? null, row.cacheRead ?? null, row.cacheCreation ?? null, row.cost ?? null, row.length ?? null, null, attrs(a), 'codex');
          if (!ex && Number(r.changes)) recovered[name] = (recovered[name] || 0) + 1;
        };
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const q of x.prompts) put(q.key, q.ts, 'user_prompt', { length: q.length, prompt_id: q.id }, { prompt_length: q.length });
          for (const q of x.reqs) put(q.key, q.ts, 'api_request', { model: q.model, input: q.input, output: q.output, cacheRead: q.cached, cacheCreation: q.cacheWrite, prompt_id: q.prompt_id,
            cost: estimateCost(q.model, { input_tokens: Math.max(0, q.input - q.cacheWrite), cache_read_input_tokens: q.cached, cache_creation_input_tokens: q.cacheWrite, output_tokens: q.output }) },
            { effort: q.effort, thinking_tokens: q.thinking, context_window: q.window });
          for (const q of x.steps) put(q.key, q.ts, 'tool_result', { tool: q.tool, success: q.ok ? 1 : 0 }, { duration_ms: q.ms, cmd_kind: q.cmd_kind, ext: q.ext });
          for (const q of x.lines) put(q.key, q.ts, 'code_lines', {}, { added: q.added, removed: q.removed });
          for (const q of x.compactions) put(q.key, q.ts, 'compaction', {}, { trigger: 'auto' });
          if (complete) setFile.run(file, st.size, st.mtimeMs);
          db.exec('COMMIT');
        } catch (e) { db.exec('ROLLBACK'); throw e; }
      }
      for (const [surface, dir] of ANTIGRAVITY_HOMES) {
        let convs = null;
        for (const file of walk(dir).filter((f) => path.basename(f) === 'transcript.jsonl' && f.endsWith(path.join('.system_generated', 'logs', 'transcript.jsonl')))) {
          if (stop()) break;
          if (already(file)) continue;
          let st; try { st = fs.statSync(file); } catch { continue; }
          if (st.mtimeMs < lo) continue;
          historyBytes += st.size;
          const seen = fileRow.get(file);
          if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs) { codexRead.delete(file); continue; }
          if (seen && rewritten(file, seen, st)) noteRewritten(file, seen);
          const at = codexRead.get(file) || 0;
          if (!full && Date.now() - at < AG_EVERY_MS) { settles = Math.min(settles, at + AG_EVERY_MS); continue; }
          codexRead.set(file, Date.now());
          files++; bytesRead += st.size; prog();
          const rel = path.relative(dir, file);
          const sid = rel.split(path.sep)[0];
          if (!sid) { setFile.run(file, st.size, st.mtimeMs); continue; }
          let text, fullText = null;
          try {
            text = readLog(file);
            if (text.includes('"truncated_fields"')) {
              const ff = path.join(path.dirname(file), 'transcript_full.jsonl');
              if (fs.existsSync(ff)) fullText = readLog(ff);
            }
          } catch { setFile.run(file, st.size, st.mtimeMs); continue; }
          const x = parseAntigravityTranscript(text, { sessionId: sid, entrypoint: surface, fullText });
          const entry = canonicalClient(surface) || null;
          convs ||= antigravityConversations(path.dirname(dir));
          const owner = antigravityOwner(convs, sid);
          const sub = owner !== sid ? { 'agent.id': sid, 'agent.name': convs.get(sid)?.agentName || 'subagent' } : {};
          const attrs = (o) => JSON.stringify({ ...o, ...sub, recovered_from: 'antigravity log', 'session.id': owner, 'app.entrypoint': entry });
          let complete = true;
          const put = (key, ts, name, row, a, open = false) => {
            if (open && ts > hi) { complete = false; settles = Math.min(settles, ts + SETTLE_MS); return; }
            if (ts < lo) return;
            const ex = existing.get(key);
            if (ex && ex.source !== 'transcript') return;
            upSession.run(owner, userKey, entry, null, ts, ts);
            upUser.run(userKey, me.email, me.account_uuid, me.organization_id, ts, ts);
            const r = insCodex.run(key, ts, name, userKey, owner, row.prompt_id ?? null, row.tool ?? null, row.success ?? null, row.model ?? null,
              row.input ?? null, row.output ?? null, row.cacheRead ?? null, row.cacheCreation ?? null, row.cost ?? null, row.length ?? null, null, attrs(a), 'antigravity');
            if (!ex && Number(r.changes)) recovered[name] = (recovered[name] || 0) + 1;
          };
          db.exec('BEGIN IMMEDIATE');
          try {
            for (const q of x.prompts) put(q.key, q.ts, 'user_prompt', { length: q.length, prompt_id: q.id }, { prompt_length: q.length });
            for (const q of x.reqs) put(q.key, q.ts, 'api_request', { model: q.model, input: q.input, output: q.output, cacheRead: q.cached, cacheCreation: q.cacheWrite, prompt_id: q.prompt_id,
              cost: estimateCost(q.model, { input_tokens: q.input, cache_read_input_tokens: q.cached, cache_creation_input_tokens: 0, output_tokens: q.output }) },
              { effort: q.effort, cost_estimated: true }, q.open);
            for (const q of x.steps) put(q.key, q.ts, 'tool_result', { tool: q.tool, success: q.ok ? 1 : 0 }, { duration_ms: q.ms, cmd_kind: q.cmd_kind, ext: q.ext }, q.open);
            for (const q of x.lines) put(q.key, q.ts, 'code_lines', {}, { added: q.added, removed: q.removed }, q.open);
            if (complete) setFile.run(file, st.size, st.mtimeMs);
            db.exec('COMMIT');
          } catch (e) { db.exec('ROLLBACK'); throw e; }
        }
      }
      status.error = null;
      status.total = total;
      if (total && !more) progress(null);
    } catch (e) {
      status.error = e.message;
      log(`backfill error: ${e.stack || e.message}`);
    } finally {
      resume = more && full ? { done, total: status.total, read: readBefore + bytesRead } : null;
      status.more = more;
      status.running = false;
      status.lastRun = Date.now();
      status.lastDurationMs = Date.now() - t0;
      status.filesScanned = files;
      status.bytesRead = bytesRead;
      status.historyBytes = historyBytes;
      status.settlesAt = Number.isFinite(settles) ? settles : null;
      status.lastRecovered = recovered;
      if (files) status.check = check;
      const n = Object.values(recovered).reduce((a, b) => a + b, 0);
      if (n) {
        log(`backfill recovered ${JSON.stringify(recovered)} from ${files} session logs`);
        setMeta('recovered_total', (Number(getMeta('recovered_total')) || 0) + n);
        const inc = db.prepare('SELECT id FROM incidents ORDER BY id DESC LIMIT 1').get();
        if (inc) db.prepare('UPDATE incidents SET recovered = recovered + ? WHERE id = ?').run(n, inc.id);
        notify();
      }
    }
    return status;
  }

  const HEARTBEAT_MS = 15_000;
  let beat = null;
  function startup() {
    const last = Number(getMeta('heartbeat')) || 0;
    const reason = getMeta('shutdown') === 'clean' ? 'stopped' : 'crashed or killed';
    if (last && Date.now() - last > HEARTBEAT_MS * 3) {
      db.prepare('INSERT INTO incidents (down_from, down_to, reason) VALUES (?, ?, ?)').run(last, Date.now(), reason);
      log(`collector was down for ${Math.round((Date.now() - last) / 1000)}s (${reason}); recovering from session logs`);
    }
    setMeta('started_at', Date.now());
    setMeta('shutdown', 'running');
    setMeta('heartbeat', Date.now());
    clearInterval(beat);
    beat = setInterval(() => { try { setMeta('heartbeat', Date.now()); } catch (e) { log(`heartbeat: ${e.code || e.message}${e.errstr ? ` (${e.errstr})` : ''}`); } }, HEARTBEAT_MS); beat.unref();
  }

  return {
    run,
    startup,
    stop() { clearInterval(beat); beat = null; },
    markCleanShutdown() { clearInterval(beat); beat = null; setMeta('shutdown', 'clean'); setMeta('heartbeat', Date.now()); },
    markReset() {
      setMeta('reset_at', Date.now());
      setMeta('recovered_total', 0);
      db.exec('DELETE FROM incidents; DELETE FROM backfill_files;');
    },
    status() {
      return {
        ...status,
        startedAt: Number(getMeta('started_at')) || null,
        recoveredTotal: Number(getMeta('recovered_total')) || 0,
        limitHits: ['five_hour', 'seven_day'].map((k) => JSON.parse(getMeta(`limit_${k}`) || 'null')).filter(Boolean),
        historyEdited: Number(getMeta('history_edited')) || 0, historyEditedAt: Number(getMeta('history_edited_at')) || null,
        floor: floor(),
        incidents: db.prepare('SELECT * FROM incidents ORDER BY id DESC LIMIT 10').all(),
      };
    },
  };
}
