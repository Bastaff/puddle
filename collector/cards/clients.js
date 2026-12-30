import { grouped, num, byUser, people } from './count.js';
import { sorted } from './ask.js';

const CLIENT = `COALESCE(s.entrypoint, s.terminal_type, 'unknown')`;

export const HELD = { from: 'clients', list: { ids: 'c.session_id' } };

export default {
  name: 'clients',
  uses: ['clients'],
  version: 1,
  consumes: ['user_prompt'],
  columns: { org: 'TEXT', prompts: 'BIG' },
  fold: grouped((e) => (e.name === 'user_prompt' && e.session_id != null ? {} : null), () => ({ prompts: 1 })),
  async read(S, q) {
    const kept = await q.kept?.(q, HELD), w = q.where('c');
    const rows = kept ? await counted(S, kept) : await S.all(`SELECT c.user_key, ${CLIENT} client, COUNT(DISTINCT c.session_id) n FROM ${q.table} c JOIN sessions s ON s.session_id = c.session_id WHERE ${w.sql} GROUP BY 1, 2`, w.params);
    return { people: people(byUser(sorted(rows, '-n', 'client')), (list) => ({ clients: list.map((r) => ({ client: r.client, sessions: num(r.n) })) })) };
  },
};

async function counted(S, kept) {
  const ids = [...new Set(kept.flatMap((r) => r.ids))], client = new Map(), n = new Map();
  if (ids.length) for (const r of await S.all(`SELECT s.session_id, ${CLIENT} client FROM sessions s WHERE s.session_id = ANY(CAST(? AS TEXT[]))`, [ids])) client.set(r.session_id, r.client);
  for (const r of kept) for (const id of r.ids) if (client.has(id)) { const k = JSON.stringify([r.user_key, client.get(id)]); n.set(k, (n.get(k) || 0) + 1); }
  return [...n].map(([k, v]) => { const [user_key, name] = JSON.parse(k); return { user_key, client: name, n: v }; });
}
