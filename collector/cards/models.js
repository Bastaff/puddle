import { grouped, num, byUser, people, isSide } from './count.js';
import { ask, sorted } from './ask.js';

export const SUMS = { from: 'models', by: { model: 'model', effort: `COALESCE(effort, 'default')` }, sum: { tokens: 'tokens', n: 'calls' } };

export default {
  name: 'models',
  uses: ['models'],
  version: 1,
  consumes: ['api_request'],
  columns: { org: 'TEXT', model: 'TEXT', effort: 'TEXT', agent: 'TEXT', calls: 'BIG', tokens: 'REAL' },
  fold: grouped((e) => (e.name === 'api_request' ? { model: e.model ?? null, effort: e.a.effort ?? null, agent: e.agent ?? null } : null),
    (e) => ({ calls: isSide(e) ? 0 : 1, tokens: num(e.input_tokens) + num(e.cache_read) + num(e.cache_creation) + num(e.output_tokens) })),
  async read(S, q) {
    const rows = await ask(S, q, SUMS);
    const sums = (list, k, v) => [...list.reduce((m, r) => m.set(r[k], (m.get(r[k]) || 0) + num(r[v])), new Map())].map(([x, n]) => ({ [k]: x, n }));
    return { people: people(byUser(rows), (list) => ({
      models: sorted(sums(list, 'model', 'tokens'), '-n', 'model').map((r) => ({ model: r.model, tokens: r.n })),
      effort: Object.fromEntries(sorted(sums(list, 'effort', 'n'), 'effort').map((r) => [r.effort, r.n])),
    })) };
  },
};
