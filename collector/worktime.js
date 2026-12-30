import { actedEvent } from './cards/prompts.js';

const MIN = 60_000, HOUR = 60 * MIN;
export const PRESENT_S = MIN / 1000;
export const STILL = 5 * MIN;
export const RUN_GAP = 5 * MIN;
export const AWAY = 15 * MIN;
const SUB_TOOLS = new Set(['Agent', 'Task']);
export const ASKS_YOU = new Set(['AskUserQuestion', 'ExitPlanMode', 'request_user_input']);
export const WINDOW = 30 * MIN;
export const BG_CAP = 30 * MIN;
export const SPAN_CAP = 30 * MIN;
export const WORK_NAMES = ['user_prompt', 'api_request', 'tool_result', 'tool_decision', 'interrupt', 'turn'];

export const workEventCols = (J, e = 'e') => `${e}.user_key, ${e}.ts, ${e}.name, ${e}.tool_name tool, ${e}.duration_ms dur,
  COALESCE(${J(`${e}.attrs_json`, 'agent.id')}, ${J(`${e}.attrs_json`, 'agent_id')}, ${J(`${e}.attrs_json`, 'agent.name')}) sub,
  CASE WHEN ${e}.name = 'tool_decision' AND ${J(`${e}.attrs_json`, 'source')} LIKE 'user%' THEN 1 ELSE 0 END by_user,
  CASE WHEN ${actedEvent(J, `${e}.`)} THEN 1 ELSE 0 END acted, ${J(`${e}.attrs_json`, 'queued_ms')} queued, ${J(`${e}.attrs_json`, 'bg_ms')} bg`;
export const toWorkEvent = (r) => ({ ts: r.ts, name: r.name, tool: r.tool, dur: r.dur, sub: r.sub ?? null, byUser: Number(r.by_user) === 1,
  acted: Number(r.acted) === 1, queued: Number(r.queued) || 0, bg: Number(r.bg) || 0 });

const union = (list) => {
  const out = [];
  for (const [a, b] of list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

export function sessionSegments(events, { scripted = false } = {}) {
  const order = (e) => (e.name === 'user_prompt' ? 0 : e.name === 'tool_decision' ? 1 : 2);
  const ev = [...events].map((e) => ({ ...e, ts: Number(e.ts), timed: e.dur != null && e.dur !== '', dur: Math.max(0, Number(e.dur) || 0), bg: Math.max(0, Number(e.bg) || 0), queued: Math.max(0, Number(e.queued) || 0) }))
    .sort((x, y) => x.ts - y.ts || order(x) - order(y));
  const approved = ev.filter((e) => e.name === 'tool_decision' && e.byUser).map((e) => e.ts);
  for (const e of ev) {
    if (e.name !== 'tool_result' || !e.dur) continue;
    const ok = approved.filter((t) => t >= e.ts - e.dur && t <= e.ts);
    if (ok.length) e.dur = e.ts - Math.max(...ok);
  }
  const out = [], lanes = new Map(), prev = new Map();
  let lastOut = -Infinity;
  const lane = (e) => (e.sub == null || e.sub === '' ? '' : String(e.sub));
  const work = (e, a, b) => { const k = lane(e); (lanes.get(k) || lanes.set(k, []).get(k)).push([a, b]); };
  const act = (t) => {
    if (scripted) return;
    out.push({ kind: 'youw', a: Math.max(t - WINDOW, lastOut), b: t });
    out.push({ kind: 'you', a: Math.max(t - RUN_GAP, lastOut), b: t });
  };
  for (const e of ev) {
    const k = lane(e);
    if (e.name === 'user_prompt') {
      if (!k && e.acted) act(e.ts - Math.min(e.queued, WINDOW));
      if (!k && e.acted && !scripted) e.mark?.(null, e.ts - Math.min(e.queued, WINDOW));
    } else if (e.name === 'interrupt') {
      if (!k) act(e.ts);
      if (!k && !scripted) e.mark?.(null, e.ts);
    } else if (e.name === 'tool_decision') {
      if (e.byUser && !k) act(e.ts);
      if (e.byUser && !k && !scripted) e.mark?.(null, e.ts);
    } else if (e.name === 'tool_result' && ASKS_YOU.has(e.tool)) {
      if (!k) { lastOut = Math.max(lastOut, e.ts - e.dur); act(e.ts); lastOut = Math.max(lastOut, e.ts); }
      if (!k && !scripted) e.mark?.(null, e.ts);
    } else if (e.name === 'api_request' || e.name === 'tool_result' || e.name === 'turn') {
      const from = e.timed ? e.ts - Math.min(e.dur, SPAN_CAP) : e.name === 'turn' ? e.ts : Math.max(prev.get(k) ?? prev.get('*') ?? e.ts, e.ts - RUN_GAP);
      work(e, from, e.ts);
      e.mark?.(from, e.ts);
      if (e.name === 'tool_result' && e.bg > 0) work(e, e.ts - e.dur, e.ts - e.dur + Math.min(e.bg, BG_CAP));
      if (e.name === 'tool_result' && e.bg > 0) e.mark?.(e.ts - e.dur, e.ts - e.dur + Math.min(e.bg, BG_CAP));
      if (!k) lastOut = Math.max(lastOut, e.ts);
    }
    if (e.name !== 'tool_decision') { prev.set(k, e.ts); prev.set('*', e.ts); }
  }
  for (const [k, list] of lanes) for (const [a, b] of union(list)) out.push({ kind: k ? 'sub' : 'agent', a, b });
  if (![...lanes.keys()].some(Boolean)) for (const e of ev) if (e.name === 'tool_result' && SUB_TOOLS.has(e.tool) && e.dur > 0) out.push({ kind: 'sub', a: e.ts - e.dur, b: e.ts });
  if (![...lanes.keys()].some(Boolean)) for (const e of ev) if (e.name === 'tool_result' && SUB_TOOLS.has(e.tool) && e.dur > 0) e.mark?.(e.ts - e.dur, e.ts);
  return out.filter((x) => x.b > x.a);
}

export function presenceIntervals(rows) {
  const sampled = [], present = [], still = [], best = new Map();
  for (const r of rows) best.set(Number(r.minute), Math.max(best.get(Number(r.minute)) ?? -1, Number(r.present)));
  const put = (list, a, b) => { const last = list.at(-1); if (last && last[1] >= a) last[1] = Math.max(last[1], b); else list.push([a, b]); };
  let touch = null, end = null;
  for (const [a, v] of [...best].sort((x, y) => x[0] - y[0])) {
    const b = a + MIN;
    if (a !== end || v < 0) touch = null;
    put(sampled, a, b);
    if (v > 0) {
      if (touch != null && a > touch && a - touch <= STILL) { put(still, touch, a); put(present, touch, a); }
      put(present, a, b); touch = b;
    }
    end = b;
  }
  return { sampled, present, still };
}
const intersect = (a, b) => b[0] < a[1] && b[1] > a[0] ? [Math.max(a[0], b[0]), Math.min(a[1], b[1])] : null;
const minus = ([a, b], cuts) => { const out = []; let x = a; for (const [c, d] of cuts) { if (d <= x || c >= b) continue; if (c > x) out.push([x, c]); x = Math.max(x, d); if (x >= b) break; } if (x < b) out.push([x, b]); return out; };

export function resolveHuman(segs, presence = null) {
  const p = presence || presenceIntervals([]);
  const out = [];
  for (const s of segs) {
    if (s.kind === 'youw') { const a = s.b - s.a >= WINDOW - 1 ? s.b - RUN_GAP : s.a; for (const iv of p.present) { const x = intersect([a, s.b], iv); if (x && x[1] > x[0]) out.push({ ...s, kind: 'you', a: x[0], b: x[1], act: s.act ?? s.b }); } }
    else if (s.kind === 'you') { for (const [a, b] of minus([s.a, s.b], p.sampled)) out.push({ ...s, a, b, act: s.act ?? s.b }); }
    else out.push(s);
  }
  return out;
}

export function attributeHuman(segs) {
  const you = segs.filter((s) => s.kind === 'you' && s.b > s.a);
  if (you.length < 2) return segs;
  const act = (s) => s.act ?? s.b, sid = (s) => String(s.session ?? '');
  const first = (x, y) => act(x) < act(y) || (act(x) === act(y) && sid(x) < sid(y));
  const ev = you.flatMap((s, i) => [[s.a, 1, i], [s.b, -1, i]]).sort((x, y) => x[0] - y[0]);
  const on = new Set(), out = [];
  for (let k = 0, t = null; k < ev.length;) {
    const x = ev[k][0];
    if (on.size && x > t) {
      let w = null; for (const i of on) if (!w || first(you[i], w)) w = you[i];
      const last = out.at(-1);
      if (last && last.src === w && last.b === t) last.b = x; else out.push({ src: w, a: t, b: x });
    }
    while (k < ev.length && ev[k][0] === x) { const [, d, i] = ev[k++]; if (d > 0) on.add(i); else on.delete(i); }
    t = x;
  }
  return [...segs.filter((s) => s.kind !== 'you'), ...out.map(({ src, a, b }) => ({ ...src, a, b }))];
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
  const spent = new Map();
  const hourly = [...hours.values()].sort((x, y) => x.hour - y.hour).map((o) => {
    const k = new Date(o.hour * HOUR).toISOString().slice(0, 10), r = spent.get(k) || spent.set(k, { you: 0, agent: 0, both: 0, agentHours: 0 }).get(k), out = { ...o, hour: o.hour * HOUR - off };
    for (const f of Object.keys(r)) { const was = Math.round(r[f]); r[f] += o[f]; out[f] = Math.round(r[f]) - was; }
    return out;
  });
  const total = [...days.values()].reduce((t, d) => ({ you: t.you + d.you, agent: t.agent + d.agent, both: t.both + d.both, agentHours: t.agentHours + d.agentHours, peak: Math.max(t.peak, d.peak) }),
    { you: 0, agent: 0, both: 0, agentHours: 0, peak: 0 });
  return { ...round(total), days: [...days.values()].map(round), hours: hourly };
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
