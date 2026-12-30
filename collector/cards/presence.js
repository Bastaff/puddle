import { canonicalClient } from '../agents.js';
import { asked } from './prompts.js';

const ACT = new Set(['user_prompt', 'api_request', 'tool_result', 'tool_decision']), TOOL = new Set(['tool_result', 'tool_decision']);
const cat = (t) => (/^(Read|Grep|Glob|LS|NotebookRead)$/.test(t) ? 'read' : /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t) ? 'edit'
  : /^(Bash|BashOutput|KillShell|KillBash|Monitor)$/.test(t) ? 'run' : /^(WebFetch|WebSearch)$/.test(t) ? 'web'
  : /^(Agent|Task|Skill|Workflow)$/.test(t) ? 'agent' : /^mcp(__|_tool$)/.test(String(t)) ? 'mcp' : 'other');
const later = (a, e) => !a || e.ts > a.ts || (e.ts === a.ts && Number(e.id) > Number(a.id));

export default {
  name: 'presence',
  uses: ['presence', 'prompts'],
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
    const d2 = w2(now - 2 * 864e5, now + 60_000), d10 = w2(now - 10 * 60_000 - Q, now + 60_000);
    const [recent, promptR, act] = await Promise.all([
      S.all(`SELECT user_key, last_ts, last_id, last_name, tool_ts, tool_id, tool_name, ever_ts FROM ${q.table} c WHERE ${d2.sql}`, d2.params),
      S.all(`SELECT user_key, MAX(ts) ts FROM ${q.tableOf('prompts')} c WHERE up > 0 AND ${asked('c.')} AND ${d2.sql} GROUP BY 1`, d2.params),
      S.all(`SELECT c.user_key, c.session_id, c.agent, s.entrypoint, MAX(c.last_ts) ts FROM ${q.table} c LEFT JOIN sessions s ON s.session_id = c.session_id
        WHERE c.session_id IS NOT NULL AND c.last_ts >= ? AND ${d10.sql} GROUP BY 1, 2, 3, 4`, [now - 10 * 60_000, ...d10.params])]);
    const lastR = recent.map((r) => ({ user_key: r.user_key, ts: r.last_ts, id: r.last_id, name: r.last_name })), toolR = recent.filter((r) => r.tool_ts != null).map((r) => ({ user_key: r.user_key, ts: r.tool_ts, id: r.tool_id, tool_name: r.tool_name }));
    const everR = await everOf(S, q, recent, now + 60_000);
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

async function everOf(S, q, recent, to) {
  const at = new Map();
  for (const r of recent) if (r.ever_ts != null) at.set(r.user_key, Math.max(at.get(r.user_key) || 0, Number(r.ever_ts)));
  const members = q.members || (q.user ? [q.user] : null);
  const older = members ? await Promise.all([...new Set(members)].filter((u) => !at.has(u)).map((u) => {
    const w = q.whereFor({ ...q, from: 0, to, user: null, members: [u], scope: q.scope?.filter((m) => m.account_id === u) }, 'c');
    return S.one(`SELECT user_key, ever_ts ts FROM ${q.table} c WHERE ever_ts IS NOT NULL AND ${w.sql} ORDER BY c.bucket DESC, ever_ts DESC LIMIT 1`, w.params);
  })) : await (async () => { const w = q.whereFor({ ...q, from: 0, to }, 'c'); return S.all(`SELECT user_key, MAX(ever_ts) ts FROM ${q.table} c WHERE ${w.sql} GROUP BY 1`, w.params); })();
  return members ? [...[...at].map(([user_key, ts]) => ({ user_key, ts })), ...older.filter(Boolean)] : older;
}
