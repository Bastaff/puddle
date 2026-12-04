import { grouped, num, byUser, people } from './count.js';

export default {
  name: 'models',
  version: 1,
  consumes: ['api_request'],
  columns: { org: 'TEXT', model: 'TEXT', effort: 'TEXT', agent: 'TEXT', calls: 'BIG', tokens: 'REAL' },
  fold: grouped((e) => (e.name === 'api_request' ? { model: e.model ?? null, effort: e.a.effort ?? null, agent: e.agent ?? null } : null),
    (e) => ({ calls: 1, tokens: num(e.input_tokens) + num(e.cache_read) + num(e.cache_creation) + num(e.output_tokens) })),
  async read(S, q) {
    const w = q.where('c');
    const [m, ef] = await Promise.all([
      S.all(`SELECT c.user_key, model, SUM(tokens) tokens FROM ${q.table} c WHERE ${w.sql} GROUP BY 1, 2 ORDER BY 3 DESC, 2`, w.params),
      S.all(`SELECT c.user_key, COALESCE(effort, 'default') effort, SUM(calls) n FROM ${q.table} c WHERE ${w.sql} GROUP BY 1, 2 ORDER BY 1, 2`, w.params)]);
    const mm = byUser(m), em = byUser(ef), all = new Set([...mm.keys(), ...em.keys()]);
    return { people: people(new Map([...all].map((u) => [u, u])), (u) => ({
      models: (mm.get(u) || []).map((r) => ({ model: r.model, tokens: num(r.tokens) })),
      effort: Object.fromEntries((em.get(u) || []).map((r) => [r.effort, num(r.n)])),
    })) };
  },
};
