import { commandKind, fileExt } from './kinds.js';
import { fits, mcpTool } from './otlp.js';
const CODEX_KNOWN = new Set(['session_meta', 'turn_context', 'response_item', 'event_msg', 'token_usage_record', 'world_state', 'compacted',
  'event_msg/item_completed', 'event_msg/task_complete', 'event_msg/task_started', 'event_msg/thread_settings_applied', 'event_msg/token_count', 'event_msg/turn_aborted',
  'event_msg/user_message', 'event_msg/agent_message', 'event_msg/agent_reasoning', 'event_msg/exec_command_end', 'event_msg/patch_apply_end',
  'response_item/additional_tools', 'response_item/custom_tool_call', 'response_item/custom_tool_call_output', 'response_item/function_call',
  'response_item/function_call_output', 'response_item/message', 'response_item/reasoning']);
let onUnseen = () => {};
export const watchCodexUnseen = (f) => { onUnseen = f; };

const NESTED = { WebSearch: 'WebSearch', ImageView: 'Read', ImageGeneration: 'ImageGeneration', CollabAgentToolCall: 'Agent' };
const EXTENSIONS = { 'web.search': 'WebSearch' };
const clean = (v) => (/^[/.]*\/|^~|\\/.test(v) ? null : fits('tool', String(v).replace(/[^\w-]/g, '_')));
const linesOf = (s) => { const n = String(s).split('\n'); return n.at(-1) === '' ? n.length - 1 : n.length; };
const MATCHED = ['input_tokens', 'cached_input_tokens', 'output_tokens'];
const sameUse = (a, b) => MATCHED.every((k) => (Number(a[k]) || 0) === (Number(b[k]) || 0));
const usedOf = (u) => Object.fromEntries(MATCHED.map((k) => [k, Number(u[k]) || 0]));

const word = (v) => fits('word', v), ident = (v) => fits('key', v);

export function makeRollout(had = null) {
  const at = had || { session: null, own: null, mode: null, model: null, effort: null, tier: null, n: -1, midLine: false, total: null, recorded: false, mistaken: null,
    waiting: [], userItems: [], userMsgs: [], calls: new Set(), unnamed: new Map(), reqs: [] };
  return {
    keep: () => at,
    session: () => at.session,
    replaced: (q) => at.userItems.length > 0 && !at.userItems.includes(q),
    feed: (text) => feed(at, text),
  };
}

export function parseRollout(text) {
  const r = makeRollout(), got = r.feed(text);
  return { session: r.session(), ...Object.fromEntries(Object.entries(got).map(([k, v]) => [k, [...v]])) };
}

function feed(at, text) {
  const out = { prompts: new Set(), reqs: new Set(), steps: new Set(), lines: new Set(), compactions: new Set(), turns: new Set(), aborts: new Set(), gone: [], stale: [] };
  if (!text) return out;
  let { mode, own, model, effort, tier, n, total, recorded, mistaken } = at;
  const { waiting, userItems, userMsgs, calls, unnamed, reqs } = at, itemsWere = userItems.length, msgsWere = userMsgs.at(-1), steps = [], called = [];
  const pieces = text.split('\n'), last = pieces.length - 1;
  if (at.midLine) n--;
  at.midLine = pieces[last] !== '';
  if (!at.midLine) pieces.pop();
  for (const line of pieces) {
    n++;
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const ts = Date.parse(r.timestamp), p = r.payload || {};
    if (!CODEX_KNOWN.has(r.type)) onUnseen(`codex type ${r.type}`);
    else if ((r.type === 'event_msg' || r.type === 'response_item') && p.type && !CODEX_KNOWN.has(`${r.type}/${p.type}`)) onUnseen(`codex ${r.type} ${p.type}`);
    if (r.type === 'session_meta') {
      if (at.session) { const id = ident(p.id || p.session_id); mistaken = id !== own ? id : null; continue; }
      own = ident(p.id || p.session_id);
      const root = p.thread_source === 'subagent' ? ident(p.session_id || p.parent_thread_id) : null;
      at.session = { id: root || own, entrypoint: fits('app', p.originator), version: fits('app', p.cli_version), ...(p.thread_source === 'guardian_review' ? { background: true } : {}),
        ...(root && root !== own ? { agent: { id: own, name: word(p.agent_role) || 'subagent' } } : {}),
        ...Object.fromEntries(Object.entries({ source: word(p.source), thread_source: word(p.thread_source), parent: ident(p.parent_thread_id) }).filter(([, v]) => v != null)) };
      continue;
    }
    if (!ts || !at.session?.id) continue;
    const sid = own, key = (k) => { if (mistaken) out.stale.push([`cx:${mistaken}:${k}:${n}`, ts]); return `cx:${sid}:${k}:${n}`; };
    if (r.type === 'event_msg' && p.type === 'thread_settings_applied' && p.thread_settings) { tier = word(p.thread_settings.service_tier); continue; }
    if (p.thread_id && p.thread_id !== sid && (r.type === 'token_usage_record' || p.type === 'item_completed')) {
      if (r.type === 'token_usage_record') recorded = true;
      if (p.item?.type === 'UserMessage') userMsgs.length = 0;
      out.gone.push(...['api', 'up', 'tr', 'cl', 'cc'].map(key));
      continue;
    }
    const call = (u, more) => ({ model, effort, service_tier: tier, input: Math.max(0, (Number(u.input_tokens) || 0) - (Number(u.cached_input_tokens) || 0) - (Number(u.cache_write_input_tokens) || 0)), input_fresh: true,
      cached: Number(u.cached_input_tokens) || 0, cacheWrite: Number(u.cache_write_input_tokens) || 0, output: Number(u.output_tokens) || 0, thinking: Number(u.reasoning_output_tokens) || 0, ...more });
    if (r.type === 'token_usage_record' && p.usage) {
      recorded = true;
      const q = call(p.usage, { key: key('api'), ts, window: null, ...(p.model ? { model: fits('model', p.model) } : {}) });
      reqs.push(q); out.reqs.add(q); waiting.push([usedOf(p.usage), q]);
      continue;
    }
    if (r.type === 'turn_context') { const m = p.model || p.collaboration_mode?.settings?.model, e = p.effort || p.reasoning_effort; model = m ? fits('model', m) : model; effort = e ? word(e) : effort; continue; }
    if (r.type === 'response_item' && /call$/.test(p.type || '') && typeof p.call_id === 'string' && ident(p.call_id) && !calls.has(p.call_id)) { calls.add(p.call_id); called.push(p.call_id); }
    if (r.type === 'response_item' && p.type === 'message' && p.role === 'user') {
      const t = (p.content || []).filter((b) => b?.type === 'input_text' && !String(b.text || '').startsWith('<')).map((b) => b.text).join('');
      if (t) userMsgs.push({ key: key('up'), ts, length: t.length, id: `${sid}:p${n}` });
      continue;
    }
    if (r.type === 'event_msg' && p.type === 'token_count' && p.info?.last_token_usage) {
      const u = p.info.last_token_usage, sum = p.info.total_token_usage?.total_tokens, window = Number(p.info.model_context_window) || null;
      const i = waiting.findIndex(([w]) => sameUse(w, u)), repeat = Number.isFinite(sum) && sum === total;
      if (Number.isFinite(sum)) total = sum;
      if (i >= 0) { const [[, q]] = waiting.splice(i, 1); out.gone.push(q.key); q.key = key('api'); q.window = window; out.reqs.add(q); continue; }
      if (repeat || recorded || !((Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0))) { out.gone.push(key('api')); continue; }
      const q = call(u, { key: key('api'), ts, window }); reqs.push(q); out.reqs.add(q);
      continue;
    }
    if (r.type === 'event_msg' && p.type === 'task_started') { mode = word(p.collaboration_mode_kind) || mode; continue; }
    if (r.type === 'event_msg' && p.type === 'task_complete') {
      const ms = Number(p.duration_ms);
      out.turns.add({ key: key('turn'), ts, ms: Number.isFinite(ms) ? ms : null, ttft: Number.isFinite(Number(p.time_to_first_token_ms)) ? Number(p.time_to_first_token_ms) : null, mode });
      continue;
    }
    if (r.type === 'event_msg' && p.type === 'turn_aborted') { out.aborts.add({ key: key('abort'), ts, reason: word(p.reason) }); continue; }
    if (r.type === 'event_msg' && p.type === 'item_completed' && p.item) {
      const it = p.item, took = p.started_at_ms > 0 ? Number(p.completed_at_ms) - Number(p.started_at_ms) : NaN;
      const ms = it.duration ? (Number(it.duration.secs) || 0) * 1000 + Math.round((Number(it.duration.nanos) || 0) / 1e6) : took >= 0 ? took : null;
      const done = !['failed', 'declined', 'interrupted'].includes(it.status);
      if (it.type === 'UserMessage') {
        const t = (it.content || []).filter((b) => b?.type === 'text').map((b) => b.text || '').join('');
        if (t) userItems.push({ key: key('up'), ts, length: t.length, id: ident(it.id) });
      } else if (it.type === 'CommandExecution') {
        const kind = it.parsed_cmd?.[0]?.type;
        const tool = kind === 'read' ? 'Read' : kind === 'search' ? 'Grep' : kind === 'list_files' ? 'Glob' : 'Bash';
        steps.push([it.id, { key: key('tr'), ts, tool, ok: it.exit_code === 0 || (it.exit_code == null && it.status === 'completed'), ms, cmd_kind: tool === 'Bash' ? commandKind(it.command) : undefined }]);
      } else if (it.type === 'McpToolCall') {
        steps.push([it.id, { key: key('tr'), ts, tool: mcpTool(it.server || 'tool', it.tool), ok: !it.result?.isError && it.status !== 'failed', ms }]);
      } else if (it.type === 'FileChange') {
        steps.push([it.id, { key: key('tr'), ts, tool: 'Edit', ok: done, ms, ext: fileExt(Object.keys(it.changes || {})[0]) }]);
        let added = 0, removed = 0;
        for (const c of done ? Object.values(it.changes || {}) : []) {
          if (c?.unified_diff) {
            const all = String(c.unified_diff).split('\n'), hunk = all.findIndex((l) => l.startsWith('@@'));
            for (const l of hunk < 0 ? all.filter((l) => !/^(\+\+\+|---)/.test(l)) : all.slice(hunk)) { if (l.startsWith('+')) added++; else if (l.startsWith('-')) removed++; }
          } else if (c?.content != null) { const k = linesOf(c.content); if (c.type === 'delete') removed += k; else added += k; }
        }
        if (added || removed) out.lines.add({ key: key('cl'), ts, added, removed });
        else out.gone.push(key('cl'));
      } else if (NESTED[it.type] || EXTENSIONS[it.kind] || (it.type === 'DynamicToolCall' && it.tool)) {
        steps.push([it.id, { key: key('tr'), ts, tool: NESTED[it.type] || EXTENSIONS[it.kind] || clean(it.tool), ok: done && it.success !== false, ms }]);
      } else if (it.type === 'ContextCompaction') out.compactions.add({ key: key('cc'), ts });
    }
  }
  const prompts = userItems.length ? userItems : userMsgs, moved = userItems.length ? userItems.length > itemsWere : userMsgs.at(-1) !== msgsWere;
  if (moved) for (const p of userItems.length ? userItems.slice(itemsWere) : prompts) out.prompts.add(p);
  const named = (id, q) => { out.gone.push(q.key); q.key = `tr:${id}`; out.steps.add(q); };
  for (const id of called) { for (const q of unnamed.get(id) || []) named(id, q); unnamed.delete(id); }
  for (const [id, q] of steps) { out.steps.add(q); if (typeof id !== 'string' || !ident(id)) continue; if (calls.has(id)) named(id, q); else (unnamed.get(id) || unnamed.set(id, []).get(id)).push(q); }
  const ps = prompts.filter((p) => p.id).sort((a, b) => a.ts - b.ts);
  const before = (ts) => { let a = 0, b = ps.length; while (a < b) { const m = (a + b) >> 1; if (ps[m].ts > ts) b = m; else a = m + 1; } return a ? ps[a - 1].id : null; };
  for (const q of moved ? reqs : out.reqs) { const id = before(q.ts); if (q.prompt_id !== id) { q.prompt_id = id; out.reqs.add(q); } }
  Object.assign(at, { mode, own, model, effort, tier, n, total, recorded, mistaken });
  return out;
}
