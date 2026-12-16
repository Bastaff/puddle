import { grouped } from './count.js';

const text = (v) => (v == null ? null : String(v));
const n = (v) => Number(v) || 0;

export default {
  name: 'subagents',
  version: 1,
  consumes: ['api_request'],
  columns: { org: 'TEXT', agent_id: 'TEXT', model: 'TEXT', title: 'TEXT', type: 'TEXT', n: 'BIG', t0: 'BIG', t1: 'BIG', cost: 'REAL', tokens: 'REAL', ctx: 'REAL' },
  fold: grouped((e) => (e.name === 'api_request' && e.a['agent.id'] != null ? { agent_id: text(e.a['agent.id']), model: e.model ?? null, title: text(e.a['agent.title']), type: text(e.a['agent.name']) } : null),
    (e) => ({ n: 1, t0: e.ts, t1: e.ts, cost: e.cost_usd == null ? null : Number(e.cost_usd),
      tokens: n(e.input_tokens) + n(e.output_tokens) + n(e.cache_read) + n(e.cache_creation), ctx: n(e.input_tokens) + n(e.cache_read) + n(e.cache_creation) }),
    { min: ['t0'], max: ['t1', 'ctx'] }),
};
