import { grouped, num, byUser, people } from './count.js';
import { ask, sorted } from './ask.js';

export const SUMS = { from: 'tools', by: { tool: 'tool_name' }, sum: { calls: 'calls', fails: 'fails', asks: 'asks', rej: 'ask_rejects' }, max: { last_fail: 'last_fail', last_ask: 'last_ask', last_rej: 'last_rej' } };

export const catOf = (t) => (/^(Read|Grep|Glob|LS|NotebookRead)$/.test(t) ? 'read' : /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t) ? 'edit'
  : /^(Bash|BashOutput|KillShell|KillBash|Monitor)$/.test(t) ? 'run' : /^(WebFetch|WebSearch)$/.test(t) ? 'web'
  : /^(Agent|Task|Skill|Workflow)$/.test(t) ? 'agent' : /^mcp(__|_tool$)/.test(String(t)) ? 'mcp' : 'other');
const CATS = ['read', 'edit', 'run', 'web', 'agent', 'mcp', 'other'];

export default {
  name: 'tools',
  uses: ['tools'],
  version: 2,
  consumes: ['tool_result', 'tool_decision'],
  columns: { org: 'TEXT', tool_name: 'TEXT', calls: 'BIG', fails: 'BIG', asks: 'BIG', ask_rejects: 'BIG', accepted: 'BIG', rejected: 'BIG', last_fail: 'BIG', last_ask: 'BIG', last_rej: 'BIG' },
  fold: grouped((e) => (e.name === 'tool_result' || e.name === 'tool_decision' ? { tool_name: e.tool_name ?? null } : null), (e) => {
    if (e.name === 'tool_result') return Number(e.success) === 0 ? { calls: 1, fails: 1, last_fail: e.ts } : { calls: 1, fails: 0 };
    const user = String(e.a.source || '').startsWith('user'), rej = String(e.decision || '').includes('reject');
    return { asks: user ? 1 : 0, ask_rejects: user && rej ? 1 : 0, accepted: /accept/i.test(e.decision || '') ? 1 : 0, rejected: /accept/i.test(e.decision || '') ? 0 : 1, last_ask: user ? e.ts : null, last_rej: user && rej ? e.ts : null };
  }, { max: ['last_fail', 'last_ask', 'last_rej'] }),
  async read(S, q) {
    const rows = sorted(await ask(S, q, SUMS), 'tool');
    return { people: people(byUser(rows), (list) => {
      const mix = Object.fromEntries(CATS.map((c) => [c, 0]));
      for (const r of list) if (num(r.calls)) mix[r.tool == null ? 'other' : catOf(r.tool)] += num(r.calls);
      const used = list.filter((r) => num(r.calls) > 0).map((r) => ({ tool: r.tool || 'unknown', calls: num(r.calls), fails: num(r.fails), lastFail: num(r.last_fail) || null }));
      return {
        mix,
        toolList: [...used].sort((a, b) => b.calls - a.calls).slice(0, 8).map((r) => ({ tool: r.tool, calls: r.calls, failures: r.fails })),
        toolStats: used, asksBy: list.filter((r) => num(r.asks) > 0).map((r) => ({ tool: r.tool, n: num(r.asks), rej: num(r.rej), lastAsk: num(r.last_ask) || null, lastRej: num(r.last_rej) || null })),
      };
    }) };
  },
};
