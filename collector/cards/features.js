import { grouped, num, byUser, people } from './count.js';
import { ask, sorted } from './ask.js';

export const SUMS = { from: 'features', by: { kind: 'kind', label: 'label', agent: 'agent' }, sum: { n: 'n' } };

const KIND = { skill_activated: ['skill', 'skill.name'], subagent_completed: ['agent', 'agent_type'], plugin_loaded: ['plugin', 'plugin.name'] };
export const mcpServer = (t) => { const m = /^mcp__(.+?)(?:__|$)/.exec(String(t || '')); return m ? m[1] : null; };
const keyOf = (e) => {
  if (e.name === 'tool_result') { const s = mcpServer(e.tool_name); return s != null ? { kind: 'mcp', label: s, agent: e.agent ?? null } : null; }
  const k = KIND[e.name]; const label = k && e.a[k[1]]; return label != null ? { kind: k[0], label: String(label), agent: e.agent ?? null } : null;
};

export default {
  name: 'features',
  uses: ['features'],
  version: 2,
  consumes: [...Object.keys(KIND), 'tool_result'],
  columns: { org: 'TEXT', kind: 'TEXT', label: 'TEXT', agent: 'TEXT', n: 'BIG' },
  fold: grouped(keyOf, () => ({ n: 1 })),
  async read(S, q) {
    const m = byUser(sorted(await ask(S, q, SUMS), '-n', 'label', 'agent'));
    return { people: people(m, (list) => {
      const nm = (kind) => list.filter((r) => r.kind === kind).map((r) => ({ label: r.label, n: num(r.n), agent: r.agent }));
      const plugins = list.filter((r) => r.kind === 'plugin').sort((a, b) => (a.label < b.label ? -1 : 1)).map((r) => ({ label: r.label, agent: r.agent }));
      return { featureNames: { skills: nm('skill'), mcp: nm('mcp'), subagents: nm('agent'), plugins }, pluginCount: plugins.length };
    }) };
  },
};
