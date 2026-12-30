import { grouped, num, byUser, people, isSide } from './count.js';
import { contextWindow } from '../pricing.js';
import { ask } from './ask.js';

export const PEAKS = { from: 'context', by: { session_id: 'c.session_id', model: 'c.model' }, max: { used: 'used', win: 'win', last: 'c.bucket' } };

const FULL = 0.9, SMALLEST = 200_000;
const nearlyFull = (S, q) => { const w = q.where('c'); return S.all(`SELECT c.user_key, c.session_id, c.model, MAX(used) used, MAX(win) win, MAX(c.bucket) last FROM ${q.tableOf('context')} c WHERE ${w.sql}
  GROUP BY c.user_key, c.session_id, c.model HAVING MAX(used) >= ${FULL - 0.01} * COALESCE(NULLIF(MAX(win), 0), ${SMALLEST})`, w.params); };

export default {
  name: 'context',
  uses: ['context'],
  version: 1,
  consumes: ['api_request'],
  columns: { org: 'TEXT', model: 'TEXT', used: 'REAL', win: 'REAL' },
  fold: grouped((e) => (e.name === 'api_request' && e.a.query_source !== 'compact' && !isSide(e) ? { model: e.model ?? null } : null),
    (e) => ({ used: num(e.input_tokens) + num(e.cache_read) + num(e.cache_creation), win: e.a.context_window == null ? null : parseInt(e.a.context_window, 10) || null }), { max: ['used', 'win'] }),
  async read(S, q) {
    const rows = await (q.only === 'full' ? nearlyFull(S, q) : ask(S, q, PEAKS));
    return { people: people(byUser(rows), (list) => {
      const peakOf = (r) => Math.min(1, num(r.used) / (num(r.win) || contextWindow(r.model)));
      const at = list.map(peakOf), peaks = at.filter((x) => x > 0).sort((a, b) => a - b);
      const fullAt = Math.max(0, ...list.filter((r, i) => at[i] >= FULL).map((r) => Math.min(Date.now(), num(r.last) + 900_000))) || null;
      if (!peaks.length) return { context: null };
      return { context: { typical: Math.round(peaks[Math.floor((peaks.length - 1) / 2)] * 100), max: Math.round(peaks.at(-1) * 100), full: peaks.filter((x) => x >= FULL).length, fullAt, sessions: new Set(list.filter((r, i) => at[i] > 0).map((r) => r.session_id)).size } };
    }) };
  },
};
