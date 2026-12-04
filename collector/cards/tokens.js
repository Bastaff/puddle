import { priceFor } from '../pricing.js';

const TK = ['fresh', 'read', 'write', 'output', 'thinking'], CK = ['fresh', 'read', 'write', 'output'];

export default {
  name: 'tokens',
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
      const [, pin, pout, prd] = priceFor(e.model) || [null, 0, 0, 0];
      const raw = { fresh: t.fresh * pin, read: t.read * prd, write: t.write * pin * 1.25, output: t.output * pout }, rs = raw.fresh + raw.read + raw.write + raw.output, c = Number(e.cost_usd) || 0;
      const k = rs > 0 && c > 0 ? c / rs : 1e-6;
      r.calls++;
      for (const x of TK) r[`t_${x}`] += t[x];
      for (const x of CK) r[`c_${x}`] += raw[x] * k;
    }
    return [...by.values()];
  },
  async read(S, q) {
    const w = q.where('c');
    const r = await S.one(`SELECT SUM(calls) calls, ${TK.map((k) => `SUM(t_${k}) t_${k}`).join(', ')}, ${CK.map((k) => `SUM(c_${k}) c_${k}`).join(', ')} FROM ${q.table} c WHERE ${w.sql}`, w.params);
    const n = (v) => Number(v) || 0;
    return { tokenMix: { calls: n(r?.calls), tok: Object.fromEntries(TK.map((k) => [k, n(r?.[`t_${k}`])])), cost: Object.fromEntries(CK.map((k) => [k, n(r?.[`c_${k}`])])) } };
  },
};
