import { sessionSegments, toWorkEvent, presenceIntervals, ASKS_YOU } from './worktime.js';
import { priceFor, estimateCost, costOfRow } from './pricing.js';
import { sourceOf, isAsked, isCommand } from './cards/prompts.js';
import { SIDE } from './cards/count.js';

const QUARTER = 900_000, SEEN = 500;
const num = (v) => Number(v) || 0;

export const union = (list) => {
  const out = [];
  for (const [a, b] of list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};
export const clip = (list, from, to) => list.map(([a, b, ...x]) => [Math.max(a, from), Math.min(b, to), ...x]).filter(([a, b]) => b > a);
export function minus(list, cuts) {
  const out = [];
  let i = 0;
  for (const [a, b] of list) {
    let x = a;
    while (i > 0 && cuts[i - 1]?.[1] > a) i--;
    for (; i < cuts.length && cuts[i][0] < b; i++) { if (cuts[i][1] <= x) continue; if (cuts[i][0] > x) out.push([x, cuts[i][0]]); x = Math.max(x, cuts[i][1]); if (x >= b) break; }
    if (x < b) out.push([x, b]);
  }
  return out;
}
export const both = (list, others) => minus(list, minus(list, others));
export function byQuarter(list) {
  const out = new Map();
  for (const [x, b] of list) for (let a = x; a < b;) { const q = Math.floor(a / QUARTER) * QUARTER, e = Math.min(b, q + QUARTER); out.set(q, (out.get(q) || 0) + e - a); a = e; }
  return out;
}

export function countedIn(list, shares) {
  return list.map(([a, b]) => { let n = 0; for (const [q, ms] of byQuarter([[a, b]])) n += ms * (shares.get(q) ?? 1); return [a, b, n]; });
}

export function humanLeft(raw, mine, others, presence) {
  const { sampled, present } = presence || presenceIntervals([]), left = minus(union(raw.map((s) => [s.a, s.b])), union(mine.map(([a, b]) => [a, b])));
  const other = both(left, others), rest = minus(left, other), here = both(rest, present), away = both(minus(rest, here), sampled), blind = minus(minus(rest, here), away);
  return [...other.map((x) => [...x, 'other']), ...away.map((x) => [...x, 'away']), ...[...here, ...blind].map((x) => [...x, 'over'])].filter(([a, b]) => b - a >= SEEN).sort((x, y) => x[0] - y[0]);
}

const KIND = { api_request: 'request', tool_result: 'tool', user_prompt: 'prompt', tool_decision: 'decision', interrupt: 'interrupt', turn: 'turn', code_lines: 'lines' };
export function recordsOf(rows, { scripted = false } = {}) {
  const marks = new Map(), events = rows.filter((r) => r.name !== 'code_lines').map((r) => ({ ...toWorkEvent(r), mark: (a, b) => { const m = marks.get(r.id) || marks.set(r.id, { spans: [], act: null }).get(r.id); if (a == null) m.act = b; else m.spans.push([a, b]); } }));
  sessionSegments(events, { scripted });
  return rows.filter((r) => r.name !== 'tool_decision' || Number(r.by_user) === 1).map((r) => {
    const m = marks.get(r.id) || { spans: [], act: null }, at = num(r.ts), ms = r.dur == null || r.dur === '' ? null : Math.max(0, num(r.dur)), side = r.name === 'api_request' && r.query_source === SIDE;
    const x = { id: Number(r.id), kind: side ? 'side' : KIND[r.name], at, spans: union(m.spans) };
    if (m.act != null) x.act = m.act;
    if (ms != null) x.ms = ms;
    if (r.sub) { x.sub = String(r.sub); x.title = r.title || r.type || null; }
    if (r.name === 'tool_result') { x.name = r.tool || null; if (Number(r.success) === 0) x.failed = 1; if (num(r.wait) >= SEEN) x.wait = num(r.wait); }
    if (r.name === 'tool_decision') { x.name = r.tool || null; x.word = /reject/i.test(String(r.decision)) ? 'rejected' : 'approved'; }
    if (r.name === 'user_prompt') { const src = sourceOf(r.src, { command: r.command }); x.word = isCommand(src, r.command) ? 'command' : src; x.counted = isAsked(r.src, { command: r.command }) ? 1 : 0; if (num(r.queued)) x.wait = num(r.queued); }
    if (r.name === 'api_request') Object.assign(x, { name: r.model || null, input: num(r.input), output: num(r.output), read: num(r.cache_read), written: num(r.cache_creation), cost: r.cost == null ? null : num(r.cost) });
    if (r.name === 'code_lines') Object.assign(x, linesRow(r));
    return x;
  });
}
export const linesRow = (r) => ({ word: Number(r.removed_unknown) ? 'unknown' : Number(r.rebuilt) ? 'rebuilt' : 'exact', added: num(r.added), removed: r.removed == null ? null : num(r.removed) });

export function waitsOf(records, counted) {
  const out = [];
  for (const x of records) {
    if (x.kind !== 'tool') continue;
    const began = x.at - (x.ms || 0), ran = x.spans[0]?.[0] ?? x.at;
    if (ASKS_YOU.has(x.name)) out.push([began, x.at]);
    else { if (ran > began) out.push([began, ran]); if (x.wait) out.push([began - x.wait, began]); }
  }
  return minus(union(out), counted).filter(([a, b]) => b - a >= SEEN).map((x) => [...x, 'wait']);
}

const KINDS = [['input', 'input_tokens'], ['output', 'output_tokens'], ['read', 'cache_read_input_tokens'], ['write5', 'cache_creation_input_tokens'], ['write1h', 'cache_creation_input_tokens']];
export function costRows(rows) {
  const by = new Map(), side = { n: 0, cost: 0, tokens: 0 }, none = { n: 0, tokens: 0 }, rates = new Map();
  for (const r of rows) {
    const input = num(r.input), output = num(r.output), read = num(r.cache_read), written = num(r.cache_creation), tokens = input + output + read + written, had = r.cost == null ? null : num(r.cost), ts = num(r.ts);
    if (r.query_source === SIDE) { side.n++; side.cost += had || 0; side.tokens += tokens; continue; }
    if (had == null) { none.n++; none.tokens += tokens; continue; }
    const price = priceFor(r.model, ts), rule = price?.[5], fresh = r.agent === 'codex' && !r.input_fresh ? Math.max(0, input - written) : input, long = Boolean(rule?.long && fresh + read + written > rule.long[0]);
    const about = { speed: r.speed, service_tier: r.service_tier, inference_geo: r.inference_geo, input_fresh: 1 }, k = JSON.stringify([price?.[0] ?? r.model, price?.[4] || 0, long, r.speed === 'fast', r.service_tier || '', r.inference_geo || '']);
    let rate = rates.get(k);
    if (!rate) {
      const base = long ? rule.long[0] * 10 : 0, at = (u) => estimateCost(r.model, { ...about, input_tokens: base, ...u }, ts), zero = at({});
      rate = zero == null ? null : Object.fromEntries(KINDS.map(([name, key]) => {
        const u = name === 'input' ? { input_tokens: base + 1000 } : { [key]: 1000, ...(name === 'write1h' ? { cache_creation: { ephemeral_1h_input_tokens: 1000 } } : {}) };
        return [name, Math.round((at(u) - zero) * 1e9) / 1e6];
      }));
      rates.set(k, rate);
    }
    const o = by.get(k) || by.set(k, { model: price?.[0] ?? r.model ?? null, from: price?.[4] || 0, long, fast: r.speed === 'fast', tier: r.service_tier || null, n: 0, cost: 0, tokens: 0, searches: 0, sums: { input: 0, output: 0, read: 0, write5: 0, write1h: 0 }, rate }).get(k);
    const hour = !written ? 0 : r.cache_1h != null ? Math.min(written, num(r.cache_1h)) : hourIn(r, fresh, read, written, output, rate, had);
    o.n++; o.cost += had; o.tokens += tokens; o.searches += num(r.web_searches);
    for (const [name, v] of [['input', fresh], ['output', output], ['read', read], ['write5', written - hour], ['write1h', hour]]) o.sums[name] += v;
  }
  const list = [...by.values()].map(({ sums, rate, searches, ...o }) => {
    const parts = rate ? KINDS.filter(([k]) => sums[k] > 0).map(([k]) => ({ kind: k, tokens: sums[k], rate: rate[k], cost: (sums[k] * rate[k]) / 1e6 })) : [];
    if (searches) parts.push({ kind: 'search', tokens: searches, rate: 0.01, cost: searches * 0.01 });
    const left = o.cost - parts.reduce((a, x) => a + x.cost, 0);
    if (Math.abs(left) >= 0.005) parts.push({ kind: 'reported', tokens: null, rate: null, cost: left });
    return { ...o, parts };
  }).sort((a, b) => b.cost - a.cost);
  return { rows: list, side: side.n ? side : null, none: none.n ? none : null };
}
function hourIn(r, fresh, read, written, output, rate, had) {
  if (!rate) return 0;
  const cost = costOfRow({ ...r, input_tokens: r.input, output_tokens: r.output, cost_usd: had }), rest = (cost - num(r.web_searches) * 0.01) * 1e6 - fresh * rate.input - output * rate.output - read * rate.read - written * rate.write5, gap = rate.write1h - rate.write5;
  return gap > 0 ? Math.min(written, Math.max(0, Math.round(rest / gap))) : 0;
}
