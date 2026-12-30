import { priceFor } from '../pricing.js';
import { isSide } from './count.js';
import { ask, sorted } from './ask.js';

const TK = ['fresh', 'read', 'write', 'output', 'thinking'], CK = ['fresh', 'read', 'write', 'output'];

export const SUMS = { from: 'tokens', exact: CK.map((k) => `c_${k}`), sum: { calls: 'calls', ...Object.fromEntries([...TK.map((k) => `t_${k}`), ...CK.map((k) => `c_${k}`)].map((k) => [k, k])) } };

export default {
  name: 'tokens',
  uses: ['tokens'],
  version: 1,
  consumes: ['api_request'],
  columns: { org: 'TEXT', calls: 'BIG', ...Object.fromEntries(TK.map((k) => [`t_${k}`, 'REAL'])), ...Object.fromEntries(CK.map((k) => [`c_${k}`, 'REAL'])) },
  fold(events) {
    const by = new Map();
    for (const e of events) {
      if (e.name !== 'api_request') continue;
      const org = e.a['context.org'] ?? null;
      const r = by.get(org) || by.set(org, { org, calls: 0, ...Object.fromEntries([...TK.map((k) => [`t_${k}`, 0]), ...CK.map((k) => [`c_${k}`, 0])]) }).get(org);
      const out = Number(e.output_tokens) || 0;
      const t = { fresh: Number(e.input_tokens) || 0, read: Number(e.cache_read) || 0, write: Number(e.cache_creation) || 0, output: out, thinking: Math.min(Number(e.a.thinking_tokens ?? e.a.reasoning_tokens) || 0, out) };
      const [, pin, pout, prd] = priceFor(e.model, Number(e.ts)) || [null, 0, 0, 0];
      const raw = { fresh: t.fresh * pin, read: t.read * prd, write: t.write * pin * 1.25, output: t.output * pout }, rs = raw.fresh + raw.read + raw.write + raw.output, c = Number(e.cost_usd) || 0;
      const k = rs > 0 && c > 0 ? c / rs : 1e-6;
      if (!isSide(e)) r.calls++;
      for (const x of TK) r[`t_${x}`] += t[x];
      for (const x of CK) r[`c_${x}`] += raw[x] * k;
    }
    return [...by.values()];
  },
  async read(S, q) {
    const rows = sorted(await ask(S, q, SUMS), 'user_key'), n = (k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    return { tokenMix: { calls: n('calls'), tok: Object.fromEntries(TK.map((k) => [k, n(`t_${k}`)])), cost: Object.fromEntries(CK.map((k) => [k, n(`c_${k}`)])) } };
  },
};
