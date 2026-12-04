import { grouped, num, byUser, people } from './count.js';

const CLIENT = `COALESCE(s.entrypoint, s.terminal_type, 'unknown')`;

export default {
  name: 'clients',
  version: 1,
  consumes: ['user_prompt'],
  columns: { org: 'TEXT', prompts: 'BIG' },
  fold: grouped((e) => (e.name === 'user_prompt' && e.session_id != null ? {} : null), () => ({ prompts: 1 })),
  async read(S, q) {
    const w = q.where('c');
    const rows = await S.all(`SELECT c.user_key, ${CLIENT} client, COUNT(DISTINCT c.session_id) n FROM ${q.table} c JOIN sessions s ON s.session_id = c.session_id WHERE ${w.sql} GROUP BY 1, 2 ORDER BY 3 DESC, 2`, w.params);
    return { people: people(byUser(rows), (list) => ({ clients: list.map((r) => ({ client: r.client, sessions: num(r.n) })) })) };
  },
};
