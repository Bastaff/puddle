import { grouped, num, people, isSide } from './count.js';
import { ask } from './ask.js';
import { asked } from './prompts.js';

const EDIT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']), WEB = new Set(['WebFetch', 'WebSearch']);
const M = ['prompts', 'requests', 'main_requests', 'tokens', 'cost', 'cache_read', 'input_all', 'tools', 'tool_fail', 'api_errors', 'plen_sum', 'plen_n',
  'asks', 'rejects', 'blocked', 'decisions', 'skills', 'subagents', 'web', 'edits', 'mentions', 'mcp', 'compactions'];

export const SUMS = { from: 'totals', sum: Object.fromEntries(M.map((k) => [k, k])), exact: ['cost'], max: { last_active: 'last_active' }, set: { sessions: ['c.session_id', 'prompts > 0'] }, day: { active_days: 'prompts > 0' } };
export const ASKED = { from: 'prompts', where: `up > 0 AND ${asked('c.')}`, sum: { n: '1', len: 'len', len_n: 'CASE WHEN len IS NOT NULL THEN 1 ELSE 0 END' } };

export default {
  name: 'totals',
  uses: ['totals', 'prompts'],
  version: 2,
  consumes: ['user_prompt', 'api_request', 'tool_result', 'tool_decision', 'api_error', 'skill_activated', 'subagent_completed', 'at_mention', 'compaction'],
  columns: { org: 'TEXT', ...Object.fromEntries(M.map((k) => [k, 'REAL'])), last_active: 'BIG' },
  fold: grouped(() => ({}), (e) => {
    const n = e.name, inAll = num(e.input_tokens) + num(e.cache_read) + num(e.cache_creation);
    const o = {};
    if (n === 'user_prompt') { o.prompts = 1; if (e.prompt_length != null) { o.plen_sum = num(e.prompt_length); o.plen_n = 1; } }
    if (n === 'api_request') {
      o.requests = isSide(e) ? 0 : 1; o.tokens = inAll + num(e.output_tokens); o.cost = num(e.cost_usd); o.cache_read = num(e.cache_read); o.input_all = inAll;
      if (e.a['agent.name'] == null) o.main_requests = o.requests;
    }
    if (n === 'tool_result') { o.tools = 1; if (Number(e.success) === 0) o.tool_fail = 1; if (EDIT.has(e.tool_name)) o.edits = 1; if (WEB.has(e.tool_name)) o.web = 1; if (String(e.tool_name || '').startsWith('mcp__')) o.mcp = 1; }
    if (n === 'tool_decision') {
      const user = String(e.a.source || '').startsWith('user'), rej = String(e.decision || '').includes('reject');
      o.decisions = 1; if (user) o.asks = 1; if (user && rej) o.rejects = 1; if (!user && rej) o.blocked = 1;
    }
    if (n === 'api_error') o.api_errors = 1;
    if (n === 'skill_activated') o.skills = 1;
    if (n === 'subagent_completed') o.subagents = 1;
    if (n === 'at_mention') o.mentions = 1;
    if (n === 'compaction') o.compactions = 1;
    if (n === 'user_prompt' || n === 'api_request' || n === 'tool_result') o.last_active = e.ts;
    return Object.keys(o).length ? o : null;
  }, { max: ['last_active'] }),
  async read(S, q) {
    const [rows, mine] = await Promise.all([ask(S, q, SUMS), ask(S, q, ASKED)]);
    const askedBy = new Map(mine.map((r) => [r.user_key, r]));
    return { people: people(new Map(rows.map((r) => [r.user_key, r])), (r) => {
      const v = (k) => num(r[k]), a = askedBy.get(r.user_key) || {}, pr = num(a.n);
      return {
        prompts: pr, sessions: v('sessions'), tokens: v('tokens'), cost: v('cost'), requests: v('requests'),
        avgPrompt: num(a.len_n) ? Math.round(num(a.len) / num(a.len_n)) : null,
        autonomy: pr ? v('main_requests') / pr : null, toolsPerPrompt: pr ? v('tools') / pr : null,
        tools: v('tools'), toolFail: v('tool_fail'), apiErrors: v('api_errors'), failRate: v('tools') ? v('tool_fail') / v('tools') : null,
        asks: v('asks'), rejects: v('rejects'), blocked: v('blocked'), decisions: v('decisions'), cacheHit: v('input_all') ? v('cache_read') / v('input_all') : null,
        features: { skills: v('skills'), mcp: v('mcp'), subagents: v('subagents'), web: v('web'), edits: v('edits'), mentions: v('mentions') },
        compactions: v('compactions'), activeDays: v('active_days'), lastActive: r.last_active == null ? null : Number(r.last_active),
      };
    }) };
  },
};
