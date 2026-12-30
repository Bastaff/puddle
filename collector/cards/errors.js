import { grouped, num, byUser, people } from './count.js';
import { ask, sorted } from './ask.js';

export const SUMS = { from: 'errors', by: { kind: 'kind', label: 'label' }, sum: { n: 'n', errs: 'errs' }, max: { last_ts: 'last_ts', last_err: 'last_err' } };

export default {
  name: 'errors',
  uses: ['errors'],
  version: 2,
  consumes: ['api_error', 'hook_execution_complete', 'compaction'],
  columns: { org: 'TEXT', kind: 'TEXT', label: 'TEXT', n: 'BIG', errs: 'BIG', last_ts: 'BIG', last_err: 'BIG' },
  fold: grouped((e) => {
    if (e.name === 'api_error') return { kind: 'api', label: e.a.status_code == null ? null : String(parseInt(e.a.status_code, 10)) };
    if (e.name === 'hook_execution_complete') return { kind: 'hook', label: e.a.hook_name ?? null };
    if (e.name === 'compaction') return { kind: 'compact', label: e.a.trigger ?? null };
    return null;
  }, (e) => { const bad = e.name === 'hook_execution_complete' && Number(e.a.num_non_blocking_error) > 0; return { n: 1, errs: bad ? 1 : 0, last_ts: e.ts, last_err: bad ? e.ts : null }; }, { max: ['last_ts', 'last_err'] }),
  async read(S, q) {
    const rows = sorted(await ask(S, q, SUMS), 'kind', 'label');
    return { people: people(byUser(rows), (list) => ({
      apiErrors: Object.fromEntries(list.filter((r) => r.kind === 'api' && r.label != null).map((r) => [r.label, num(r.n)])),
      apiLast: Object.fromEntries(list.filter((r) => r.kind === 'api' && r.label != null).map((r) => [r.label, num(r.last_ts) || null])),
      hooks: list.filter((r) => r.kind === 'hook').map((r) => ({ name: r.label, runs: num(r.n), errors: num(r.errs), lastErr: num(r.last_err) || null })),
      autoCompactions: list.filter((r) => r.kind === 'compact' && r.label === 'auto').reduce((a, r) => a + num(r.n), 0),
      lastCompaction: Math.max(0, ...list.filter((r) => r.kind === 'compact' && r.label === 'auto').map((r) => num(r.last_ts))) || null,
    })) };
  },
};
