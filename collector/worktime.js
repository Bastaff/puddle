const MIN = 60_000, HOUR = 60 * MIN;
export const RUN_GAP = 5 * MIN;
export const AWAY = 15 * MIN;
const SUB_TOOLS = new Set(['Agent', 'Task']);
export const ASKS_YOU = new Set(['AskUserQuestion', 'ExitPlanMode', 'request_user_input']);

const chains = (list) => {
  const out = [];
  for (const [a, b] of list.filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a - last[1] < RUN_GAP) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

export function sessionSegments(events, { scripted = false } = {}) {
  const order = (e) => (e.name === 'user_prompt' ? 0 : e.name === 'tool_decision' ? 1 : 2);
  const ev = [...events].map((e) => ({ ...e, ts: Number(e.ts), dur: Math.max(0, Number(e.dur) || 0) })).sort((x, y) => x.ts - y.ts || order(x) - order(y));
  const approved = ev.filter((e) => e.name === 'tool_decision' && e.byUser).map((e) => e.ts);
  for (const e of ev) {
    if (e.name !== 'tool_result' || !e.dur) continue;
    const ok = approved.filter((t) => t >= e.ts - e.dur && t <= e.ts);
    if (ok.length) e.dur = e.ts - Math.max(...ok);
  }
  const out = [];
  const turns = [];
  for (const e of ev) {
    if (e.name === 'user_prompt' || !turns.length) turns.push({ start: e.ts, prompted: e.name === 'user_prompt', ev: [] });
    if (e.name !== 'user_prompt') turns.at(-1).ev.push(e);
  }
  turns.forEach((t, i) => {
    const next = turns[i + 1]?.prompted ? turns[i + 1].start : null;
    const groups = [[]], you = [];
    let end = t.start, youEnd = -Infinity;
    for (const e of t.ev) {
      if (e.name === 'tool_decision') {
        if (e.byUser && !scripted && e.ts > end && e.ts - end <= AWAY) { you.push([end, e.ts]); youEnd = e.ts; end = e.ts; groups.push([]); }
        continue;
      }
      if (e.name === 'tool_result' && ASKS_YOU.has(e.tool)) {
        const from = Math.max(e.ts - e.dur, end);
        if (!scripted && e.ts > from && e.ts - from <= AWAY) you.push([from, e.ts]);
        youEnd = Math.max(youEnd, e.ts); end = Math.max(end, e.ts); groups.push([]);
        continue;
      }
      const a = Math.max(e.ts - e.dur, t.start, youEnd), g = groups.at(-1);
      const from = !g.length && groups.length === 1 && t.prompted ? t.start : !g.length && groups.length > 1 ? youEnd : a;
      g.push([Math.min(from, a), e.ts]);
      end = Math.max(end, e.ts);
    }
    for (const g of groups) for (const [a, b] of chains(g)) if (b > a) out.push({ kind: 'agent', a, b });
    if (next != null && !scripted && next > end && next - end <= AWAY) you.push([end, next]);
    for (const [a, b] of you) out.push({ kind: 'you', a, b });
  });
  const by = new Map();
  for (const e of ev) if (e.sub && e.name !== 'user_prompt') { const k = e.sub === true ? '' : String(e.sub); (by.get(k) || by.set(k, []).get(k)).push([e.ts - e.dur, e.ts]); }
  if (by.size) { for (const list of by.values()) for (const [a, b] of chains(list)) if (b > a) out.push({ kind: 'sub', a, b }); }
  else for (const e of ev) if (e.name === 'tool_result' && SUB_TOOLS.has(e.tool) && e.dur > 0) out.push({ kind: 'sub', a: e.ts - e.dur, b: e.ts });
  return out;
}

const sweep = (pieces) => {
  const pts = new Map();
  for (const [a, b, w] of pieces) if (b > a && w) { pts.set(a, (pts.get(a) || 0) + w); pts.set(b, (pts.get(b) || 0) - w); }
  const keys = [...pts.keys()].sort((x, y) => x - y), out = [];
  let w = 0;
  for (let i = 0; i < keys.length; i++) { w += pts.get(keys[i]); if (i + 1 < keys.length && w > 1e-9) out.push([keys[i], keys[i + 1], Math.round(w * 1e6) / 1e6]); }
  return out;
};

function workers(segs) {
  const main = sweep(segs.filter((s) => s.kind === 'agent').map((s) => [s.a, s.b, 1])).map(([a, b]) => [a, b, 1]);
  const subs = sweep(segs.filter((s) => s.kind === 'sub').map((s) => [s.a, s.b, 1]));
  if (!subs.length) return main;
  const cover = sweep([...main, ...subs.map(([a, b]) => [a, b, 1])]).map(([a, b]) => [a, b, 1]);
  return sweep([...cover, ...subs.map(([a, b, w]) => [a, b, w - 1])]);
}

export function workTime(segs, { from = -Infinity, to = Infinity, tzMin = 0 } = {}) {
  const off = Math.round(tzMin) * MIN;
  const clip = (list) => list.map(([a, b, w]) => [Math.max(a, from), Math.min(b, to), w]).filter(([a, b]) => b > a);
  const bySession = new Map();
  for (const s of segs) { const k = s.session ?? ''; (bySession.get(k) || bySession.set(k, []).get(k)).push(s); }
  const work = clip(sweep([...bySession.values()].flatMap(workers)));
  const you = clip(sweep(segs.filter((s) => s.kind === 'you').map((s) => [s.a, s.b, 1]))).map(([a, b]) => [a, b, 1]);
  const busy = work.map(([a, b]) => [a, b, 1]);
  const both = sweep([...you, ...busy]).filter(([, , w]) => w >= 2).map(([a, b]) => [a, b, 1]);
  const hours = new Map();
  const hour = (h) => hours.get(h) || hours.set(h, { hour: h, you: 0, agent: 0, both: 0, agentHours: 0, peak: 0 }).get(h);
  const spread = (list, field, weighted) => {
    for (let [a, b, w] of list) while (a < b) {
      const h = Math.floor((a + off) / HOUR), e = Math.min(b, (h + 1) * HOUR - off), o = hour(h);
      o[field] += ((e - a) / MIN) * (weighted ? w : 1);
      if (field === 'agentHours') o.peak = Math.max(o.peak, Math.round(w));
      a = e;
    }
  };
  spread(you, 'you'); spread(busy, 'agent'); spread(both, 'both'); spread(work, 'agentHours', true);
  const days = new Map();
  for (const o of [...hours.values()].sort((x, y) => x.hour - y.hour)) {
    const k = new Date(o.hour * HOUR).toISOString().slice(0, 10);
    const d = days.get(k) || days.set(k, { day: k, you: 0, agent: 0, both: 0, agentHours: 0, peak: 0 }).get(k);
    for (const f of ['you', 'agent', 'both', 'agentHours']) d[f] += o[f];
    d.peak = Math.max(d.peak, o.peak);
  }
  const round = (o) => ({ ...o, you: Math.round(o.you), agent: Math.round(o.agent), both: Math.round(o.both), agentHours: Math.round(o.agentHours) });
  const total = [...days.values()].reduce((t, d) => ({ you: t.you + d.you, agent: t.agent + d.agent, both: t.both + d.both, agentHours: t.agentHours + d.agentHours, peak: Math.max(t.peak, d.peak) }),
    { you: 0, agent: 0, both: 0, agentHours: 0, peak: 0 });
  return { ...round(total), days: [...days.values()].map(round), hours: [...hours.values()].sort((x, y) => x.hour - y.hour).map((o) => ({ ...round(o), hour: o.hour * HOUR - off })) };
}

export function quarterSpread(segs, { from = -Infinity, to = Infinity } = {}) {
  const Q = 15 * MIN, clip = (list) => list.map(([a, b, w]) => [Math.max(a, from), Math.min(b, to), w]).filter(([a, b]) => b > a);
  const bySession = new Map();
  for (const s of segs) { const k = s.session ?? ''; (bySession.get(k) || bySession.set(k, []).get(k)).push(s); }
  const work = clip(sweep([...bySession.values()].flatMap(workers)));
  const you = clip(sweep(segs.filter((s) => s.kind === 'you').map((s) => [s.a, s.b, 1]))).map(([a, b]) => [a, b, 1]);
  const busy = work.map(([a, b]) => [a, b, 1]);
  const both = sweep([...you, ...busy]).filter(([, , w]) => w >= 2).map(([a, b]) => [a, b, 1]);
  const out = new Map();
  const at = (q) => out.get(q) || out.set(q, { you: 0, agent: 0, both: 0, agentHours: 0, peak: 0 }).get(q);
  const spread = (list, field, weighted) => {
    for (let [a, b, w] of list) while (a < b) {
      const q = Math.floor(a / Q) * Q, e = Math.min(b, q + Q), o = at(q);
      o[field] += ((e - a) / MIN) * (weighted ? w : 1);
      if (field === 'agentHours') o.peak = Math.max(o.peak, Math.round(w));
      a = e;
    }
  };
  spread(you, 'you'); spread(busy, 'agent'); spread(both, 'both'); spread(work, 'agentHours', true);
  return out;
}
