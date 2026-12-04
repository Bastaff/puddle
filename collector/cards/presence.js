import { canonicalClient } from '../agents.js';

const ACT = new Set(['user_prompt', 'api_request', 'tool_result', 'tool_decision']), TOOL = new Set(['tool_result', 'tool_decision']);
const cat = (t) => (/^(Read|Grep|Glob|LS|NotebookRead)$/.test(t) ? 'read' : /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t) ? 'edit'
  : /^(Bash|BashOutput|KillShell|KillBash|Monitor)$/.test(t) ? 'run' : /^(WebFetch|WebSearch)$/.test(t) ? 'web'
  : /^(Agent|Task|Skill|Workflow)$/.test(t) ? 'agent' : /^mcp(__|_tool$)/.test(String(t)) ? 'mcp' : 'other');
const later = (a, e) => !a || e.ts > a.ts || (e.ts === a.ts && Number(e.id) > Number(a.id));

export default {
  name: 'presence',
  version: 1,
  consumes: [...ACT],
  columns: { org: 'TEXT', agent: 'TEXT', last_ts: 'BIG', last_id: 'BIG', last_name: 'TEXT', tool_ts: 'BIG', tool_id: 'BIG', tool_name: 'TEXT', prompt_ts: 'BIG', ever_ts: 'BIG' },
  fold(events) {
    let last = null, tool = null, prompt = null, ever = null, org = null, agent = null;
    for (const e of events) {
      if (!ACT.has(e.name)) continue;
      org = e.a['context.org'] ?? org; agent = e.agent ?? agent;
      if (later(last, e)) last = e;
      if (TOOL.has(e.name) && later(tool, e)) tool = e;
      if (e.name === 'user_prompt' && (!prompt || e.ts > prompt.ts)) prompt = e;
      if (e.name !== 'tool_decision' && (!ever || e.ts > ever.ts)) ever = e;
    }
    return last ? [{ org, agent, last_ts: last.ts, last_id: Number(last.id), last_name: last.name, tool_ts: tool?.ts ?? null, tool_id: tool ? Number(tool.id) : null, tool_name: tool?.tool_name ?? null, prompt_ts: prompt?.ts ?? null, ever_ts: ever?.ts ?? null }] : [];
  },
  async read(S, q) {
    const now = q.now ?? Date.now(), Q = 900_000;
    const w2 = (from, to) => q.whereFor({ ...q, from, to }, 'c');
    const d2 = w2(now - 2 * 864e5, now + 60_000), d10 = w2(now - 10 * 60_000 - Q, now + 60_000), all = w2(0, now + 60_000);
    const [lastR, toolR, promptR, everR, act] = await Promise.all([
      S.all(`SELECT user_key, last_ts ts, last_id id, last_name name FROM ${q.table} c WHERE ${d2.sql}`, d2.params),
      S.all(`SELECT user_key, tool_ts ts, tool_id id, tool_name FROM ${q.table} c WHERE tool_ts IS NOT NULL AND ${d2.sql}`, d2.params),
      S.all(`SELECT user_key, MAX(prompt_ts) ts FROM ${q.table} c WHERE ${d2.sql} GROUP BY 1`, d2.params),
      S.all(`SELECT user_key, MAX(ever_ts) ts FROM ${q.table} c WHERE ${all.sql} GROUP BY 1`, all.params),
      S.all(`SELECT c.user_key, c.session_id, c.agent, s.entrypoint, MAX(c.last_ts) ts FROM ${q.table} c LEFT JOIN sessions s ON s.session_id = c.session_id
        WHERE c.session_id IS NOT NULL AND c.last_ts >= ? AND ${d10.sql} GROUP BY 1, 2, 3, 4`, [now - 10 * 60_000, ...d10.params])]);
    const top = (rows) => { const m = new Map(); for (const r of rows) { const b = m.get(r.user_key); if (!b || Number(r.ts) > Number(b.ts) || (Number(r.ts) === Number(b.ts) && Number(r.id) > Number(b.id))) m.set(r.user_key, r); } return m; };
    const L = top(lastR), T = top(toolR), P = new Map(promptR.map((r) => [r.user_key, r.ts])), E = new Map(everR.map((r) => [r.user_key, r.ts]));
    const A = new Map(); for (const r of act) (A.get(r.user_key) || A.set(r.user_key, []).get(r.user_key)).push(r);
    const users = new Set([...L.keys(), ...E.keys()]);
    const n = (v) => (v == null ? null : Number(v));
    return { people: [...users].map((u) => ({ user_key: u, now: {
      lastTs: n(L.get(u)?.ts), last: L.get(u)?.name ?? null, toolTs: n(T.get(u)?.ts), doing: T.get(u) ? cat(T.get(u).tool_name) : null, tool: T.get(u)?.tool_name ?? null,
      promptTs: n(P.get(u)), everTs: n(E.get(u)),
      sessions: (A.get(u) || []).map((r) => ({ id: r.session_id, agent: r.agent, client: canonicalClient(r.entrypoint) || null, ts: Number(r.ts) })),
    } })) };
  },
};
