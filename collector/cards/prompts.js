import { num, byUser } from './count.js';
import { ask, sorted } from './ask.js';

const ANS = new Set(['api_request', 'assistant_response', 'tool_result']);
const LBIN = [80, 300, 1000, 4000], lbin = (n) => { const i = LBIN.findIndex((b) => n <= b); return i < 0 ? 4 : i; };
const TR = ['plan', 'image', 'command', 'scheduled', 'opener', 'interrupt', 'queued'];
const med = (a) => { const v = a.filter((x) => x != null && x >= 0).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
const medOf = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const int = (v) => (v == null ? null : num(v));
const TYPED = 'typed';
const YES = ['1', 'true'];
export const sourceOf = (src, { command = null } = {}) => src ?? (YES.includes(String(command)) ? null : TYPED);
export const isAsked = (src, more) => sourceOf(src, more) === TYPED;
export const isCommand = (src, command) => src === 'command' || (YES.includes(String(command)) && (src ?? TYPED) === TYPED);
const ran = `(src = 'command' OR (command > 0 AND COALESCE(src, '${TYPED}') = '${TYPED}'))`;
export const asked = (a = '') => `COALESCE(${a}src, '') = '${TYPED}'`;
export const askedEvent = (J, a = '') => {
  const at = (k) => J(`${a}attrs_json`, k), src = at('prompt.source');
  return `(${a}name = 'user_prompt' AND (COALESCE(${src}, '') = '${TYPED}' OR (${src} IS NULL AND COALESCE(CAST(${at('prompt.command')} AS TEXT), '') NOT IN (${YES.map((x) => `'${x}'`).join(', ')}))))`;
};
export const actedEvent = (J, a = '') => {
  return `(${a}name = 'user_prompt' AND COALESCE(${J(`${a}attrs_json`, 'prompt.source')}, '${TYPED}') IN ('${TYPED}', 'command'))`;
};
const STEP = Math.log(1.02);
export const binOf = (v) => (v == null || v < 0 ? null : v < 1 ? 0 : 1 + Math.floor(Math.log(v) / STEP));
export const valOf = (b) => (b <= 0 ? 0 : Math.round(Math.exp((b - 0.5) * STEP)));

const one = (c) => `CASE WHEN ${c} THEN 1 ELSE 0 END`, UP = `up > 0 AND ${asked()}`, KNOWN = 'mode IS NOT NULL';
export const TASKS = { from: 'prompts', sum: { main_read: 'main_read', main_calls: 'main_calls' } };
export const TOP = { from: 'prompts', first: { most: 'cost', then: 'prompt_id', cols: ['prompt_id', 'cost', 'agent_cost', 'agents'] } };
export const TRAITS = { from: 'prompts', exact: ['cplan', 'cother'], max: { longest: `CASE WHEN ${UP} THEN steps END` }, set: { opener: ['c.session_id', UP] }, sum: { ...TASKS.sum,
  prompts: one(UP), long: one(`${UP} AND steps >= 20`), chat: one(`${UP} AND steps = 0`), smooth: one(`${UP} AND fails = 0`), n: one(UP), known: one(`${UP} AND ${KNOWN}`),
  ...Object.fromEntries([[-1, 80], [80, 300], [300, 1000], [1000, 4000]].map(([a, b], i) => [`l${i}`, one(`${UP} AND len > ${a} AND len <= ${b}`)])), l4: one(`${UP} AND len > 4000`),
  plan: one(`${UP} AND ${KNOWN} AND mode = 'plan'`), image: one(`${UP} AND ${KNOWN} AND images > 0`), command: one(`up > 0 AND ${ran}`), sent: one(`up > 0 AND (${asked()} OR ${ran})`), scheduled: one(`up > 0 AND src = 'scheduled'`),
  interrupt: one(`${UP} AND ${KNOWN} AND interrupted > 0`), queued: one(`${UP} AND ${KNOWN} AND queued > 0`),
  cplan: `CASE WHEN ${UP} AND ${KNOWN} AND mode = 'plan' THEN cost ELSE 0 END`, nplan: one(`${UP} AND ${KNOWN} AND mode = 'plan'`),
  cother: `CASE WHEN ${UP} AND ${KNOWN} AND mode <> 'plan' THEN cost ELSE 0 END`, nother: one(`${UP} AND ${KNOWN} AND mode <> 'plan'`) } };
export const SPREAD = ['wall_b', 'len_b', 'gap_b'].map((b) => ({ from: 'prompts', where: `${UP} AND ${b} IS NOT NULL`, by: { b }, sum: { n: '1' } }));
export const STUCK = { from: 'prompts', where: `streak >= 4 AND up > 0 AND ${asked('c.')}`, by: { prompt_id: 'c.prompt_id', streak_tool: 'streak_tool', streak: 'streak', end_ts: 'c.ts + COALESCE(wall, 0)' } };

export default {
  name: 'prompts',
  uses: ['prompts'],
  version: 6,
  grain: 'prompt',
  consumes: ['user_prompt', 'api_request', 'assistant_response', 'tool_result', 'subagent_completed', 'interrupt'],
  columns: { prompt_id: 'TEXT', org: 'TEXT', ts: 'BIG', up: 'BIG', steps: 'BIG', fails: 'BIG', cost: 'REAL', wall: 'BIG', agent_cost: 'REAL', agents: 'BIG', main_read: 'REAL', main_calls: 'BIG',
    len: 'BIG', mode: 'TEXT', images: 'BIG', command: 'BIG', src: 'TEXT', interrupted: 'BIG', queued: 'BIG', wall_b: 'BIG', len_b: 'BIG', gap_b: 'BIG', streak: 'BIG', streak_tool: 'TEXT' },
  indexes: ['prompt_id'],
  fold(events, base) {
    const o = { org: null, ts: null, up: 0, steps: 0, fails: 0, cost: 0, agent_cost: 0, agents: 0, main_read: 0, main_calls: 0, wall: null, streak: 0, streak_tool: null };
    let first = null, ans = null, cur = null, run = 0, stops = 0;
    for (const e of events) {
      o.org = o.org ?? e.a['context.org'] ?? null;
      if (e.name === 'user_prompt') { o.up++; if (!first) first = e; }
      if (e.name === 'tool_result') {
        o.steps++;
        if (Number(e.success) === 0) { o.fails++; if (cur === e.tool_name) run++; else { cur = e.tool_name; run = 1; } if (run > o.streak) { o.streak = run; o.streak_tool = e.tool_name; } } else { cur = null; run = 0; }
      }
      if (e.name === 'api_request') {
        o.cost += num(e.cost_usd);
        const qs = String(e.a.query_source ?? '');
        if (qs.startsWith('agent:') || e.a['agent.name'] != null) o.agent_cost += num(e.cost_usd);
        else if (['', 'main', 'sdk', 'repl_main_thread'].includes(qs)) { o.main_read += num(e.cache_read); o.main_calls++; }
      }
      if (e.name === 'subagent_completed') o.agents++;
      if (e.name === 'interrupt') stops++;
      if (ANS.has(e.name)) ans = ans == null ? e.ts : Math.max(ans, e.ts);
    }
    if (first) Object.assign(o, { ts: first.ts, wall: ans == null ? null : ans - first.ts, len: int(first.prompt_length), mode: first.a['prompt.mode'] ?? first.a.permission_mode ?? null, images: int(first.a['prompt.images'] ?? first.a.images),
      command: int(first.a['prompt.command']), src: sourceOf(first.a['prompt.source'], { command: first.a['prompt.command'] }), interrupted: int(first.a['prompt.interrupted']) ?? stops, queued: int(first.a['prompt.queued']) });
    if (first) { const gap = base.prev_ts == null ? null : first.ts - base.prev_ts; Object.assign(o, { wall_b: binOf(o.wall), len_b: o.len != null ? binOf(o.len) : null, gap_b: gap != null && gap >= 0 && gap < 4 * 3600_000 ? binOf(gap) : null }); }
    return [o];
  },
  async read(S, q) {
    const tasksOnly = q.only === 'tasks';
    const [people, top, ...spread] = await Promise.all([ask(S, q, tasksOnly ? TASKS : TRAITS), ask(S, q, TOP), ...(tasksOnly ? [] : SPREAD.map((x) => ask(S, q, x)))]);
    const sums = sorted(people, 'user_key');
    const topBy = new Map(top.map((r) => [r.user_key, { prompt_id: r.prompt_id, cost: num(r.cost), agentCost: num(r.agent_cost), agents: num(r.agents) }]));
    const tasks = new Map(sums.map((r) => { const mr = num(r.main_read), mc = num(r.main_calls); return [r.user_key, { top: topBy.get(r.user_key) || null, mainRead: mr, mainCalls: mc, rereadPerCall: mc ? mr / mc : 0 }]; }));
    if (tasksOnly) return { people: [...tasks].map(([user_key, t]) => ({ user_key, tasks: t })) };
    const hist = { w: new Map(), l: new Map(), g: new Map() }, allH = { w: new Map(), l: new Map(), g: new Map() };
    for (const [i, k] of ['w', 'l', 'g'].entries()) for (const r of spread[i]) {
      const u = hist[k].get(r.user_key) || hist[k].set(r.user_key, new Map()).get(r.user_key), b = Number(r.b), n = Number(r.n);
      u.set(b, (u.get(b) || 0) + n); allH[k].set(b, (allH[k].get(b) || 0) + n);
    }
    const mid = (h) => { if (!h?.size) return null; const bins = [...h].sort((a, b) => a[0] - b[0]), n = bins.reduce((a, [, c]) => a + c, 0), at = Math.floor(n / 2); let seen = 0; for (const [b, c] of bins) { seen += c; if (seen > at) return valOf(b); } return null; };
    const med = (k) => new Map([...hist[k]].map(([u, h]) => [u, mid(h)]));
    const W = med('w'), L = med('l'), G = med('g'), wallAll = mid(allH.w), lenAll = mid(allH.l), gapAll = mid(allH.g);
    const tr = (r, len, gap) => ({ n: num(r.n), known: num(r.known), len: [0, 1, 2, 3, 4].map((i) => num(r[`l${i}`])), median: len ?? null, gap: gap ?? null,
      cost: { plan: [num(r.cplan), num(r.nplan)], other: [num(r.cother), num(r.nother)] }, plan: num(r.plan), image: num(r.image), command: num(r.command), sent: num(r.sent), scheduled: num(r.scheduled), opener: num(r.opener), interrupt: num(r.interrupt), queued: num(r.queued) });
    const active = sums.filter((r) => num(r.n) > 0);
    const all = sums.reduce((o, r) => { for (const k of Object.keys(r)) if (k !== 'user_key') o[k] = num(o[k]) + num(r[k]); return o; }, {});
    return {
      headline: { medianWait: wallAll },
      promptTraits: active.length ? { ...tr(all, lenAll, gapAll), bins: LBIN, byPerson: active.map((r) => [r.user_key, tr(r, L.get(r.user_key), G.get(r.user_key))]).sort((a, b) => b[1].n - a[1].n) } : null,
      people: [...tasks].map(([u, t]) => {
        const r = sums.find((x) => x.user_key === u) || {};
        return { user_key: u, tasks: t, medianWait: W.get(u) ?? null, runs: { prompts: num(r.prompts), long: num(r.long), chat: num(r.chat), smooth: num(r.smooth), longest: num(r.longest) } };
      }),
    };
  },
};

function tasksOf(rows) {
  const tasks = new Map();
  for (const r of rows) {
    const x = tasks.get(r.user_key) || tasks.set(r.user_key, { top: null, mainRead: 0, mainCalls: 0 }).get(r.user_key), cost = num(r.cost);
    x.mainRead += num(r.main_read); x.mainCalls += num(r.main_calls);
    if (!x.top || cost > x.top.cost) x.top = { prompt_id: r.prompt_id, cost, agentCost: num(r.agent_cost), agents: num(r.agents) };
  }
  for (const x of tasks.values()) x.rereadPerCall = x.mainCalls ? x.mainRead / x.mainCalls : 0;
  return tasks;
}
