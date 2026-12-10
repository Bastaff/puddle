import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { commandKind, fileExt } from './kinds.js';

function workspace(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    const u = Array.isArray(arr) ? arr[0] : null;
    if (!u || typeof u !== 'string') return null;
    return u.startsWith('file://') ? decodeURIComponent(new URL(u).pathname) : u;
  } catch { return null; }
}

export function antigravityConversations(dir) {
  const map = new Map();
  const file = path.join(dir, 'conversation_summaries.db');
  if (!fs.existsSync(file)) return map;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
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
  } catch {} finally {
    try { db?.close(); } catch {}
  }
  return map;
}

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
  const raw = tc?.name || 'unknown';
  const args = tc?.args || {};
  if (raw === 'call_mcp_tool') {
    const srv = String(args.ServerName || 'mcp').replace(/[^\w-]/g, '_');
    const name = String(args.ToolName || 'call').replace(/[^\w-]/g, '_');
    return `mcp__${srv}__${name}`;
  }
  if (raw.startsWith('mcp_')) {
    const parts = raw.slice(4).split('_');
    const srv = parts[0] || 'mcp';
    const name = parts.slice(1).join('_') || 'call';
    return `mcp__${srv}__${name}`;
  }
  return TOOL_MAP[raw] || raw;
}

function lineCount(s) {
  if (s == null || s === '') return 0;
  return String(s).split('\n').length;
}

function modelEffort(model) {
  const m = /-(low|medium|high|xhigh)$/.exec(String(model || '').toLowerCase());
  return m ? m[1] : null;
}

const AG_KNOWN = new Set(['USER_INPUT', 'PLANNER_RESPONSE', 'GENERIC', 'ERROR_MESSAGE', 'SYSTEM_MESSAGE']);
let onAgUnseen = () => {};
export const watchAntigravityUnseen = (f) => { onAgUnseen = f; };

export function parseAntigravityTranscript(text, { sessionId, entrypoint = 'antigravity-app', fullText = null } = {}) {
  const out = { session: { id: sessionId, entrypoint }, prompts: [], reqs: [], steps: [], lines: [], errors: [], interrupts: [] };
  if (!sessionId || !text) return out;
  const fullLines = fullText ? fullText.split('\n') : null;
  const lines = text.split('\n');
  let lastLine = -1;
  for (let i = lines.length - 1; i >= 0 && lastLine < 0; i--) if (lines[i].trim()) lastLine = i;
  let lastPromptId = null;
  let pendingSteps = [], prevTs = null, plannerTs = null, ran = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const ts = Date.parse(r.created_at);
    if (!ts) continue;
    if (r.type && !AG_KNOWN.has(r.type)) onAgUnseen(`antigravity type ${r.type}`);
    const idx = r.step_index ?? i;
    const key = (k, sub = '') => `ag:${sessionId}:${k}:${idx}${sub}`;
    const before = prevTs; prevTs = ts;

    if (r.type === 'USER_INPUT') {
      let len = typeof r.content === 'string' ? r.content.length : 0;
      if (Array.isArray(r.truncated_fields) && r.truncated_fields.includes('content') && fullLines?.[i]) {
        try {
          const fr = JSON.parse(fullLines[i]);
          if (typeof fr.content === 'string') len = fr.content.length;
        } catch {}
      }
      const id = `${sessionId}:p${idx}`;
      lastPromptId = id;
      out.prompts.push({ key: key('up'), ts, length: len, id, source: r.source === 'USER_EXPLICIT' ? 'typed' : 'other' });
      continue;
    }

    if (r.type === 'PLANNER_RESPONSE') {
      pendingSteps = []; plannerTs = ts; ran = 0;
      if (r.status === 'CANCELED') out.interrupts.push({ key: key('in'), ts });
      const open = i >= lastLine && !(r.status === 'DONE' && !(r.tool_calls || []).length);
      if (r.input_tokens != null || r.output_tokens != null || r.cache_read_tokens != null) {
        out.reqs.push({
          key: key('api'),
          ts,
          model: r.model || null,
          effort: modelEffort(r.model),
          input: Number(r.input_tokens) || 0,
          cached: Number(r.cache_read_tokens) || 0,
          cacheWrite: 0,
          output: Number(r.output_tokens) || 0,
          prompt_id: lastPromptId,
          ms: before != null && ts >= before ? ts - before : null,
          open,
        });
      }
      const tcs = Array.isArray(r.tool_calls) ? r.tool_calls : [];
      for (let j = 0; j < tcs.length; j++) {
        const tc = tcs[j];
        const tool = mapTool(tc);
        const args = tc?.args || {};
        const step = {
          key: key('tr', `:${j}`),
          ts,
          tool,
          ok: r.status !== 'ERROR',
          ms: null,
          cmd_kind: tool === 'Bash' ? commandKind(args.CommandLine) : undefined,
          ext: tool === 'Edit' || tool === 'Write' ? fileExt(args.Path) : undefined,
          open,
        };
        out.steps.push(step);
        pendingSteps.push(step);

        if (tc?.name === 'edit_file' && (args.Target != null || args.Replacement != null)) {
          const removed = lineCount(args.Target);
          const added = lineCount(args.Replacement);
          if (added || removed) out.lines.push({ key: key('cl', `:${j}`), ts, added, removed, open });
        } else if (tc?.name === 'write_file' && args.Content != null) {
          const added = lineCount(args.Content);
          if (added) out.lines.push({ key: key('cl', `:${j}`), ts, added, removed: 0, open });
        }
      }
      continue;
    }

    if (r.type === 'GENERIC' && plannerTs != null && ran < pendingSteps.length) {
      const st = pendingSteps[ran++];
      if (ts >= plannerTs) st.ms = ts - plannerTs;
      if (r.status === 'CANCELED') st.interrupted = true;
    }
    if (r.type === 'ERROR_MESSAGE') out.errors.push({ key: key('err'), ts });
    if ((r.type === 'ERROR_MESSAGE' || r.status === 'ERROR' || r.error) && pendingSteps.length) {
      for (const s of pendingSteps) s.ok = false;
    }
  }

  return out;
}
