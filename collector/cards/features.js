import { grouped, num, byUser, people } from './count.js';

const KIND = { skill_activated: ['skill', 'skill.name'], subagent_completed: ['agent', 'agent_type'], api_request: ['mcp', 'mcp_server.name'], plugin_loaded: ['plugin', 'plugin.name'] };

export default {
  name: 'features',
  version: 1,
  consumes: Object.keys(KIND),
  columns: { org: 'TEXT', kind: 'TEXT', label: 'TEXT', agent: 'TEXT', n: 'BIG' },
  fold: grouped((e) => { const k = KIND[e.name]; const label = k && e.a[k[1]]; return label != null ? { kind: k[0], label: String(label), agent: e.agent ?? null } : null; }, () => ({ n: 1 })),
  async read(S, q) {
    const w = q.where('c');
    const rows = await S.all(`SELECT c.user_key, kind, label, agent, SUM(n) n FROM ${q.table} c WHERE ${w.sql} GROUP BY 1, 2, 3, 4 ORDER BY 5 DESC, 3`, w.params);
    const m = byUser(rows);
    return { people: people(m, (list) => {
      const nm = (kind) => list.filter((r) => r.kind === kind).map((r) => ({ label: r.label, n: num(r.n), agent: r.agent }));
      const plugins = list.filter((r) => r.kind === 'plugin').sort((a, b) => (a.label < b.label ? -1 : 1)).map((r) => ({ label: r.label, agent: r.agent }));
      return { featureNames: { skills: nm('skill'), mcp: nm('mcp'), subagents: nm('agent'), plugins }, pluginCount: plugins.length };
    }) };
  },
};
