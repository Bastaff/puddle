import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fingerprint } from './cloud.js';

const s = (key, v) => ({ key, value: { stringValue: String(v) } });
const COLS = { prompt_id: 'prompt.id', tool_name: 'tool_name', duration_ms: 'duration_ms', model: 'model', input_tokens: 'input_tokens', output_tokens: 'output_tokens',
  cache_read: 'cache_read_tokens', cache_creation: 'cache_creation_tokens', cost_usd: 'cost_usd', prompt_length: 'prompt_length', decision: 'decision' };

export const SENT = new Set(['event.sequence', 'recovered_from', 'cost_estimated', 'speed', 'entrypoint', 'app.entrypoint', 'terminal.type',
  'app.version', 'user.country', 'added', 'removed', 'agent.name', 'agent.id', 'agent_type', 'plugin.name', 'skill.name', 'mcp_server.name', 'hook_name',
  'query_source', 'total_tokens', 'ttft_ms', 'context_window', 'effort', 'num_non_blocking_error', 'source', 'status_code', 'error_type', 'trigger']);

const WINDOW = 90 * 86400_000;
const BATCH = 200, GAP = 1200;
const idsOf = (dedupe) => {
  const [, kind, id] = String(dedupe || '').match(/^(api|tr|td|up):(.+)$/) || [];
  return kind === 'api' ? { request_id: id } : kind === 'tr' || kind === 'td' ? { tool_use_id: id } : kind === 'up' ? { 'prompt.id': id } : {};
};
export function toOtlp(rows, tz = Intl.DateTimeFormat().resolvedOptions().timeZone, orgOf = () => null) {
  return { resourceLogs: [{ resource: { attributes: [s('service.name', 'claude-code'), s('user.timezone', tz)] }, scopeLogs: [{ logRecords: rows.map((r) => {
    const stored = (() => { try { return JSON.parse(r.attrs_json || '{}'); } catch { return {}; } })();
    const a = Object.fromEntries(Object.entries(stored).filter(([k]) => SENT.has(k)));
    Object.assign(a, idsOf(r.dedupe), { 'event.name': r.name, 'session.id': r.session_id });
    const org = orgOf(r.session_id); if (org) a['context.org'] = fingerprint(org);
    for (const [col, key] of Object.entries(COLS)) if (r[col] != null) a[key] = r[col];
    if (r.success != null) a.success = r.success ? 'true' : 'false';
    if (r.agent && r.agent !== 'claude-code') a.agent = r.agent;
    return { timeUnixNano: String(BigInt(r.ts) * 1000000n), body: { stringValue: `claude_code.${r.name}` }, attributes: Object.entries(a).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => s(k, v)) };
  }) }] }] };
}

export function startMirror({ dir, cloud, log = () => {}, every = 30_000, orgOf = () => null, gap = 5_000 }) {
  const stateFile = path.join(dir, 'mirror.json');
  let busy = false, ran = 0, soon = null, again = false;
  const tick = async () => {
    if (busy) { again = true; return; }
    if (!cloud.connected() || !fs.existsSync(path.join(dir, 'personal.db'))) return;
    busy = true; ran = Date.now();
    try {
      const who = cloud.signInKey?.() || cloud.email?.() || null;
      const V = 4;
      let last = 0; try { const st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (st.who === who && st.v === V) last = st.last || 0; } catch {}
      const db = new DatabaseSync(path.join(dir, 'personal.db'), { readOnly: true });
      try {
        for (let n = 0; n < 40; n++) {
          if (n) await new Promise((r) => setTimeout(r, GAP));
          const rows = db.prepare(`SELECT * FROM events WHERE id > ? AND session_id IS NOT NULL AND ts >= ? ORDER BY id LIMIT ${BATCH}`).all(last, Date.now() - WINDOW);
          if (!rows.length) break;
          const r = await cloud.ingest(toOtlp(rows, undefined, orgOf));
          if (r.status !== 200) { log(`mirror: local website said ${r.status}`); break; }
          last = rows[rows.length - 1].id;
          fs.writeFileSync(stateFile, JSON.stringify({ last, who, v: V }));
          if (rows.length < BATCH) break;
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
      let last = 0; try { const st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (st.who === who && st.v === 4) last = st.last || 0; } catch {}
      const db = new DatabaseSync(path.join(dir, 'personal.db'), { readOnly: true });
      let left = 0; try { left = Number(db.prepare('SELECT COUNT(*) n FROM events WHERE id > ? AND session_id IS NOT NULL AND ts >= ?').get(last, Date.now() - WINDOW).n) || 0; } finally { db.close(); }
      most = left ? Math.max(most, left) : 0;
      return most >= 2000 && left ? { done: most - left, total: most } : null;
    } catch { return null; }
  };
  return { tick, nudge, progress, stop: () => { clearInterval(t); clearTimeout(soon); } };
}
