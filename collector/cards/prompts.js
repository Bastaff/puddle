import { num, byUser } from './count.js';

const ANS = new Set(['api_request', 'assistant_response', 'tool_result']);
const LBIN = [80, 300, 1000, 4000], lbin = (n) => { const i = LBIN.findIndex((b) => n <= b); return i < 0 ? 4 : i; };
const TR = ['plan', 'image', 'command', 'scheduled', 'opener', 'interrupt', 'queued'];
const med = (a) => { const v = a.filter((x) => x != null && x >= 0).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
const medOf = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const int = (v) => (v == null ? null : num(v));
const STEP = Math.log(1.02);
export const binOf = (v) => (v == null || v < 0 ? null : v < 1 ? 0 : 1 + Math.floor(Math.log(v) / STEP));
export const valOf = (b) => (b <= 0 ? 0 : Math.round(Math.exp((b - 0.5) * STEP)));

export default {
  name: 'prompts',
  version: 5,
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
      command: int(first.a['prompt.command']), src: first.a['prompt.source'] ?? null, interrupted: int(first.a['prompt.interrupted']) ?? stops, queued: int(first.a['prompt.queued']) });
    if (first) { const gap = base.prev_ts == null ? null : first.ts - base.prev_ts; Object.assign(o, { wall_b: binOf(o.wall), len_b: o.len > 0 ? binOf(o.len) : null, gap_b: gap != null && gap >= 0 && gap < 4 * 3600_000 ? binOf(gap) : null }); }
    return [o];
  },
  async read(S, q) {
    const w = q.where('c'), T = q.table, P = w.params;
    const one = (c) => `SUM(CASE WHEN ${c} THEN 1 ELSE 0 END)`, up = 'up > 0', known = 'mode IS NOT NULL';
    const tasksOnly = q.only === 'tasks';
    const [sums, top, ...rest] = await Promise.all([
      S.all(`SELECT c.user_key, SUM(main_read) main_read, SUM(main_calls) main_calls${tasksOnly ? '' : `, ${one(up)} prompts, ${one(`${up} AND steps >= 20`)} long, ${one(`${up} AND steps = 0`)} chat, ${one(`${up} AND fails = 0`)} smooth, MAX(CASE WHEN ${up} THEN steps END) longest,
          ${one(up)} n, ${one(`${up} AND ${known}`)} known, COUNT(DISTINCT CASE WHEN ${up} THEN c.session_id END) opener,
          ${[[0, 80], [80, 300], [300, 1000], [1000, 4000]].map(([a, b], i) => `${one(`${up} AND len > ${a} AND len <= ${b}`)} l${i}`).join(', ')}, ${one(`${up} AND len > 4000`)} l4,
          ${one(`${up} AND ${known} AND mode = 'plan'`)} plan, ${one(`${up} AND ${known} AND images > 0`)} image, ${one(`${up} AND ${known} AND command > 0`)} command, ${one(`${up} AND ${known} AND src = 'scheduled'`)} scheduled,
          ${one(`${up} AND ${known} AND interrupted > 0`)} interrupt, ${one(`${up} AND ${known} AND queued > 0`)} queued,
          SUM(CASE WHEN ${up} AND ${known} AND mode = 'plan' THEN cost ELSE 0 END) cplan, ${one(`${up} AND ${known} AND mode = 'plan'`)} nplan,
          SUM(CASE WHEN ${up} AND ${known} AND (mode IS NULL OR mode <> 'plan') THEN cost ELSE 0 END) cother, ${one(`${up} AND ${known} AND (mode IS NULL OR mode <> 'plan')`)} nother`}
        FROM ${T} c WHERE ${w.sql} GROUP BY c.user_key`, P),
      S.all(`SELECT user_key, prompt_id, cost, agent_cost, agents FROM (SELECT c.user_key, c.prompt_id, cost, agent_cost, agents, ROW_NUMBER() OVER (PARTITION BY c.user_key ORDER BY cost DESC) rn FROM ${T} c WHERE ${w.sql}) x WHERE rn = 1`, P),
      ...(tasksOnly ? [] : [S.all(['wall_b', 'len_b', 'gap_b'].map((b) => `SELECT c.user_key, '${b[0]}' k, ${b} b, COUNT(*) n FROM ${T} c WHERE ${w.sql} AND ${up} AND ${b} IS NOT NULL GROUP BY c.user_key, ${b}`).join(' UNION ALL '), [...P, ...P, ...P])]),
    ]);
    const topBy = new Map(top.map((r) => [r.user_key, { prompt_id: r.prompt_id, cost: num(r.cost), agentCost: num(r.agent_cost), agents: num(r.agents) }]));
    const tasks = new Map(sums.map((r) => { const mr = num(r.main_read), mc = num(r.main_calls); return [r.user_key, { top: topBy.get(r.user_key) || null, mainRead: mr, mainCalls: mc, rereadPerCall: mc ? mr / mc : 0 }]; }));
    if (tasksOnly) return { people: [...tasks].map(([user_key, t]) => ({ user_key, tasks: t })) };
    const hist = { w: new Map(), l: new Map(), g: new Map() }, allH = { w: new Map(), l: new Map(), g: new Map() };
    for (const r of rest[0]) {
      const u = hist[r.k].get(r.user_key) || hist[r.k].set(r.user_key, new Map()).get(r.user_key), b = Number(r.b), n = Number(r.n);
      u.set(b, (u.get(b) || 0) + n); allH[r.k].set(b, (allH[r.k].get(b) || 0) + n);
    }
    const mid = (h) => { if (!h?.size) return null; const bins = [...h].sort((a, b) => a[0] - b[0]), n = bins.reduce((a, [, c]) => a + c, 0), at = Math.floor(n / 2); let seen = 0; for (const [b, c] of bins) { seen += c; if (seen > at) return valOf(b); } return null; };
    const med = (k) => new Map([...hist[k]].map(([u, h]) => [u, mid(h)]));
    const W = med('w'), L = med('l'), G = med('g'), wallAll = mid(allH.w), lenAll = mid(allH.l), gapAll = mid(allH.g);
    const tr = (r, len, gap) => ({ n: num(r.n), known: num(r.known), len: [0, 1, 2, 3, 4].map((i) => num(r[`l${i}`])), median: len ?? null, gap: gap ?? null,
      cost: { plan: [num(r.cplan), num(r.nplan)], other: [num(r.cother), num(r.nother)] }, plan: num(r.plan), image: num(r.image), command: num(r.command), scheduled: num(r.scheduled), opener: num(r.opener), interrupt: num(r.interrupt), queued: num(r.queued) });
    const asked = sums.filter((r) => num(r.n) > 0);
    const all = asked.reduce((o, r) => { for (const k of Object.keys(r)) if (k !== 'user_key') o[k] = num(o[k]) + num(r[k]); return o; }, {});
    return {
      headline: { medianWait: wallAll },
      promptTraits: asked.length ? { ...tr(all, lenAll, gapAll), bins: LBIN, byPerson: asked.map((r) => [r.user_key, tr(r, L.get(r.user_key), G.get(r.user_key))]).sort((a, b) => b[1].n - a[1].n) } : null,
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
