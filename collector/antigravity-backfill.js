import path from 'node:path';
import { readOtherDb } from './other-db.js';
import { commandKind, fileExt } from './kinds.js';
import { fits, mcpTool } from './otlp.js';

function workspace(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    const u = Array.isArray(arr) ? arr[0] : null;
    if (!u || typeof u !== 'string') return null;
    return u.startsWith('file://') ? decodeURIComponent(new URL(u).pathname) : u;
  } catch { return null; }
}

const lastRead = new Map();

export function antigravityIndex(dir) {
  const { state, value } = readOtherDb(path.join(dir, 'conversation_summaries.db'), (db) => {
    const map = new Map();
    for (const r of db.prepare('SELECT conversation_id, title, workspace_uris, parent_conversation_id, nesting_depth, agent_name FROM conversation_summaries').all()) {
      const parent = r.parent_conversation_id || null;
      map.set(r.conversation_id, {
        title: r.title || null,
        cwd: workspace(r.workspace_uris),
        parent,
        isSubagent: Number(r.nesting_depth) > 0 || Boolean(parent),
        agentName: /^[\w:.-]{1,60}$/.test(r.agent_name || '') ? r.agent_name : null,
      });
    }
    return map;
  });
  if (state === 'read') lastRead.set(dir, value);
  return { state, convs: value || (state === 'busy' && lastRead.get(dir)) || new Map() };
}
export const antigravityConversations = (dir) => antigravityIndex(dir).convs;

export function antigravityOwner(map, id) {
  let cur = id;
  for (let i = 0; i < 8; i++) { const p = map.get(cur)?.parent; if (!p || p === cur) break; cur = p; }
  return cur;
}

const TOOL_MAP = {
  run_command: 'Bash',
  manage_task: 'BashOutput',
  edit_file: 'Edit',
  write_file: 'Write',
  read_file: 'Read',
  search_web: 'WebSearch',
  invoke_subagent: 'Agent',
  define_subagent: 'Agent',
  send_message: 'Agent',
  manage_subagents: 'Agent',
  ask_question: 'AskUserQuestion',
  schedule: 'CronCreate',
};

function mapTool(tc) {
  const raw = String(tc?.name || 'unknown');
  const args = tc?.args || {};
  if (raw === 'call_mcp_tool') return mcpTool(args.ServerName, args.ToolName);
  if (raw.startsWith('mcp_')) {
    const parts = raw.slice(4).split('_');
    const srv = parts[0] || 'mcp';
    const name = parts.slice(1).join('_') || 'call';
    return fits('tool', `mcp__${srv}__${name}`);
  }
  return Object.hasOwn(TOOL_MAP, raw) ? TOOL_MAP[raw] : fits('tool', raw);
}

const linesOf = (s) => { const n = s == null || s === '' ? [] : String(s).split('\n'); if (n.at(-1) === '') n.pop(); return n; };
function changed(from, to) {
  let a = linesOf(from), b = linesOf(to), s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  a = a.slice(s, a.length - e); b = b.slice(s, b.length - e);
  if (!a.length || !b.length || a.length * b.length > 4_000_000) return [b.length, a.length];
  let prev = new Uint32Array(b.length + 1), row = new Uint32Array(b.length + 1);
  for (const x of a) { for (let j = 0; j < b.length; j++) row[j + 1] = x === b[j] ? prev[j] + 1 : Math.max(prev[j + 1], row[j]); [prev, row] = [row, prev]; }
  return [b.length - prev[b.length], a.length - prev[b.length]];
}
function wrote(name, args) {
  if (name === 'write_file') return [linesOf(args.Content).length, 0];
  if (name !== 'edit_file') return [0, 0];
  const edits = Array.isArray(args.Edits) ? args.Edits : [args];
  return edits.map((e) => changed(e?.Target, e?.Replacement)).reduce((t, d) => [t[0] + d[0], t[1] + d[1]], [0, 0]);
}

const unquoted = (tc) => ({ ...tc, args: Object.fromEntries(Object.entries(tc?.args || {}).map(([k, v]) => {
  if (typeof v !== 'string' || !/^["[{]/.test(v)) return [k, v];
  try { return [k, JSON.parse(v)]; } catch { return [k, v]; }
})) });

function fields(b) {
  const out = new Map();
  let i = 0;
  const int = () => { let n = 0, at = 1; for (;;) { if (i >= b.length) throw new RangeError('cut'); const x = b[i++]; n += (x & 127) * at; if (!(x & 128)) return n; at *= 128; } };
  while (i < b.length) {
    const tag = int(), kind = tag % 8, f = Math.floor(tag / 8);
    let v = null;
    if (kind === 0) v = int();
    else if (kind === 2) { const n = int(); if (i + n > b.length) throw new RangeError('cut'); v = b.subarray(i, i += n); }
    else if (kind === 1) i += 8;
    else if (kind === 5) i += 4;
    else throw new RangeError('kind');
    if (!out.has(f)) out.set(f, v);
  }
  return out;
}
const inner = (m, f) => (m?.get(f) instanceof Uint8Array ? fields(m.get(f)) : null);
const timeOf = (m) => (m?.get(1) ? m.get(1) * 1000 + Math.floor((m.get(2) || 0) / 1e6) : null);
const count = (m, f) => (typeof m?.get(f) === 'number' ? m.get(f) : 0);
function ints(b) {
  const out = [];
  let n = 0, at = 1;
  for (const x of b instanceof Uint8Array ? b : []) { n += (x & 127) * at; if (x & 128) at *= 128; else { out.push(n); n = 0; at = 1; } }
  return out;
}
const modelId = (name) => (/^[\w. -]{3,40}( \((low|medium|high|xhigh)\))?$/i.test(name) ? name.toLowerCase().replace(/[()]/g, '').trim().replace(/\s+/g, '-') : null);

export function antigravitySteps(file) {
  const { state, stamp, value } = readOtherDb(file, (db) => {
    const steps = new Map();
    for (const r of db.prepare('SELECT idx, metadata FROM steps').all()) {
      try {
        const m = fields(r.metadata), use = inner(m, 9);
        steps.set(Number(r.idx), { start: timeOf(inner(m, 1)), end: timeOf(inner(m, 8)), run: timeOf(inner(m, 32)),
          use: use && { input: count(use, 2), cached: count(use, 5), output: count(use, 3), thinking: count(use, 9) } });
      } catch {}
    }
    for (const r of db.prepare('SELECT data FROM gen_metadata').all()) {
      try {
        const m = fields(r.data), name = inner(m, 1)?.get(21), model = name instanceof Uint8Array ? modelId(Buffer.from(name).toString('utf8')) : null;
        if (model) for (const i of ints(m.get(2))) if (steps.has(i)) steps.get(i).model = model;
      } catch {}
    }
    return steps;
  });
  return { state, stamp, steps: value || new Map() };
}

function modelEffort(model) {
  const m = /-(low|medium|high|xhigh)$/.exec(String(model || '').toLowerCase());
  return m ? m[1] : null;
}

const AG_KNOWN = new Set(['USER_INPUT', 'PLANNER_RESPONSE', 'GENERIC', 'ERROR_MESSAGE', 'SYSTEM_MESSAGE']);
let onAgUnseen = () => {};
export const watchAntigravityUnseen = (f) => { onAgUnseen = f; };

export function parseAntigravityTranscript(text, { sessionId, entrypoint = 'antigravity-app', fullText = null, details = null } = {}) {
  const out = { session: { id: sessionId, entrypoint }, prompts: [], reqs: [], steps: [], lines: [], errors: [], interrupts: [], gone: [] };
  if (!sessionId || !text) return out;
  const known = details?.steps || new Map(), awaited = Boolean(details) && details.state !== 'none';
  const fullLines = fullText ? fullText.split('\n') : null;
  const lines = text.split('\n');
  let lastLine = -1;
  for (let i = lines.length - 1; i >= 0 && lastLine < 0; i--) if (lines[i].trim()) lastLine = i;
  let lastPromptId = null;
  const turns = [];
  let calls = [], asked = null, ran = 0, last = null;
  const full = (i, r) => {
    if (!fullLines?.[i]) return null;
    try { const f = JSON.parse(fullLines[i]); return f.step_index === r.step_index ? f : null; } catch { return null; }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const ts = Date.parse(r.created_at);
    if (!ts) continue;
    if (r.type && !AG_KNOWN.has(r.type)) onAgUnseen(`antigravity type ${r.type}`);
    const idx = Number.isSafeInteger(r.step_index) ? r.step_index : i;
    const key = (k, sub = '') => `ag:${sessionId}:${k}:${idx}${sub}`;
    const seen = known.get(idx), own = seen?.start && Math.floor(seen.start / 1000) * 1000 === ts ? seen : null, from = own?.start ?? ts;
    if (last && r.type !== 'GENERIC') {
      if (r.type !== 'USER_INPUT' && ts >= last.ts) { if (calls.length === 1) last.ms = ts - last.ts; last.ts = ts; }
      last = null;
    }

    if (r.type === 'USER_INPUT') {
      const cutShort = Array.isArray(r.truncated_fields) && r.truncated_fields.includes('content'), whole = cutShort ? full(i, r) : null;
      const said = (whole || r).content, len = typeof said === 'string' ? said.length : 0;
      const id = `${sessionId}:p${idx}`;
      lastPromptId = id;
      out.prompts.push({ key: key('up'), ts: from, length: len, id, source: r.source === 'USER_EXPLICIT' ? 'typed' : 'other', weak: !own, short: cutShort && !whole });
      continue;
    }

    if (r.type === 'PLANNER_RESPONSE') {
      calls = []; asked = null; ran = 0;
      if (r.status === 'CANCELED') out.interrupts.push({ key: key('in'), ts: own?.end ?? ts, weak: !own?.end });
      const open = i >= lastLine && !(r.status === 'DONE' && !(r.tool_calls || []).length);
      if (r.input_tokens != null || r.output_tokens != null || r.cache_read_tokens != null) {
        const input = Number(r.input_tokens) || 0, cached = Number(r.cache_read_tokens) || 0, output = Number(r.output_tokens) || 0;
        const same = own?.use && own.use.input === input && own.use.cached === cached && own.use.output === output ? own : null;
        const model = fits('model', r.model) || same?.model || null, timed = same?.end >= same?.start;
        const q = { key: key('api'), ts: timed ? same.end : ts, model, effort: modelEffort(model), input, cached, cacheWrite: 0, output,
          thinking: same ? same.use.thinking : null, prompt_id: lastPromptId, ms: timed ? same.end - same.start : null, open: open || (awaited && !timed), weak: !timed };
        out.reqs.push(q);
        if (!timed) asked = { q, ts };
      }
      const short = Array.isArray(r.tool_calls) ? r.tool_calls : [], whole = short.length ? full(i, r)?.tool_calls : null;
      const complete = whole?.length === short.length, tcs = complete ? whole : short.map(unquoted), cutShort = !complete && Array.isArray(r.truncated_fields) && r.truncated_fields.includes('tool_calls');
      for (let j = 0; j < tcs.length; j++) {
        const tc = tcs[j];
        const tool = mapTool(tc);
        const args = tc?.args || {};
        const step = {
          key: key('tr', `:${j}`),
          ts: out.reqs.at(-1)?.key === key('api') ? out.reqs.at(-1).ts : ts,
          tool,
          ok: r.status !== 'ERROR',
          ms: null,
          cmd_kind: tool === 'Bash' ? commandKind(args.CommandLine) : undefined,
          ext: tool === 'Edit' || tool === 'Write' ? fileExt(args.Path) : undefined,
          open,
          weak: true,
          short: cutShort,
        };
        out.steps.push(step);
        const [added, removed] = wrote(tc?.name, args), line = { key: key('cl', `:${j}`), added, removed, short: cutShort };
        calls.push([step, line]);
      }
      for (const c of calls) turns.push(c);
      continue;
    }

    if (r.type === 'GENERIC' && ran < calls.length) {
      const [st] = calls[ran++], end = own?.end, run = own?.run;
      if (asked) { asked.q.ts = ts; asked.q.ms = ts - asked.ts; }
      st.ts = end ?? ts; st.ms = run && end >= run ? end - run : null; st.back = true; st.weak = !end; st.open ||= awaited && !end;
      last = end ? null : st;
      if (r.status === 'CANCELED') { st.interrupted = true; st.cut = true; }
      if (r.status === 'ERROR' || r.error) st.ok = false;
    }
    if (r.type === 'ERROR_MESSAGE') {
      out.errors.push({ key: key('err'), ts: from, weak: !own });
      for (const [st] of calls.slice(ran)) st.ok = false;
    }
  }
  for (const [st, line] of turns) {
    if (st.ok && st.back && !st.cut && (line.added || line.removed)) out.lines.push({ ...line, ts: st.ts, open: st.open, weak: st.weak });
    else if (!line.short) out.gone.push(line.key);
    delete st.cut; delete st.back;
  }

  return out;
}
