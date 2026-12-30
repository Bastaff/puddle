import { SIDE } from './cards/count.js';

const day = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h);
const CLAUDE = { write: [1.25, 2], tier: { batch: 0.5 } }, CLAUDE_US = { ...CLAUDE, geo: { us: 1.1 } }, claudeFast = (fast) => ({ ...CLAUDE_US, tier: { batch: 0.5, fast } });
const HALF = { batch: 0.5, flex: 0.5 }, LONG = { long: [272_000, 2, 1.5] }, fastBy = (fast, more) => ({ tier: { ...HALF, priority: fast, fast, ...more } });
const GPT = { write: [1.25, 2.5], ...LONG, ...fastBy(2) }, gptUltra = (ultrafast) => ({ ...GPT, ...fastBy(2, { ultrafast }) });
const GEMINI_4_WRITES = { write: [1.25, 1.25] };
const PRICES = [
  ['claude-fable-5-2', 8, 40, 0.2, 0, claudeFast(2)],
  ['claude-mythos-5-2', 8, 40, 0.2, 0, claudeFast(2)],
  ['claude-fable-5-1', 10, 50, 0.25, 0, CLAUDE_US],
  ['claude-mythos-5-1', 10, 50, 0.25, 0, CLAUDE_US],
  ['claude-fable-5', 10, 50, 1, 0, CLAUDE_US],
  ['claude-mythos-5', 10, 50, 1, 0, CLAUDE_US],
  ['claude-opus-5-6', 4, 20, 0.2, 0, claudeFast(2)],
  ['claude-opus-5-5', 4, 20, 0.2, 0, claudeFast(2)],
  ['claude-opus-5', 5, 25, 0.5, 0, claudeFast(2)],
  ['claude-opus-4-8', 5, 25, 0.5, 0, claudeFast(2)],
  ['claude-opus-4-7', 5, 25, 0.5, 0, claudeFast(6)],
  ['claude-opus-4-6', 5, 25, 0.5, 0, claudeFast(6)],
  ['claude-opus-4-5', 5, 25, 0.5, 0, CLAUDE],
  ['claude-opus-4-1', 15, 75, 1.5, 0, CLAUDE],
  ['claude-opus-4', 15, 75, 1.5, 0, CLAUDE],
  ['claude-sonnet-5-6', 2, 10, 0.1, 0, CLAUDE_US],
  ['claude-sonnet-5-5', 2, 10, 0.1, day(2026, 10, 7), CLAUDE_US],
  ['claude-sonnet-5-5', 2, 10, 0.2, 0, CLAUDE_US],
  ['claude-sonnet-5', 2, 10, 0.2, 0, CLAUDE_US],
  ['claude-sonnet-4-6', 3, 15, 0.3, 0, CLAUDE_US],
  ['claude-sonnet-4-5', 3, 15, 0.3, 0, CLAUDE],
  ['claude-sonnet-4', 3, 15, 0.3, 0, CLAUDE],
  ['claude-haiku-5-5', 0.1, 0.5, 0.01, 0, { ...CLAUDE_US, long: [100_000, 5, 5] }],
  ['claude-haiku-4-5', 1, 5, 0.1, 0, CLAUDE],
  ['gpt-6.3-astra', 8, 40, 0.4, 0, GPT],
  ['gpt-6.2-astra', 8, 40, 0.4, day(2027, 3, 1, 8), gptUltra(6)],
  ['gpt-6.2-astra', 8, 40, 0.4, 0, gptUltra(3)],
  ['gpt-6.2-sol', 2, 10, 0.1, day(2027, 3, 1, 8), gptUltra(6)],
  ['gpt-6.2-sol', 2, 10, 0.1, 0, gptUltra(3)],
  ['gpt-6.2-cyber', 40, 200, 2, 0, { write: [1.25, 2.5], ...LONG }],
  ['gpt-6.1-terra', 1, 5, 0.05, 0, GPT],
  ['gpt-6.1-sol', 2, 10, 0.1, 0, gptUltra(6)],
  ['gpt-6-astra', 10, 50, 1, 0, gptUltra(6)],
  ['gpt-6-sol', 2, 10, 0.2, 0, GPT],
  ['gpt-6-luna', 0.1, 0.5, 0.01, 0, GPT],
  ['gpt-6-cyber', 20, 100, 2, 0, { write: [1.25, 2.5], ...LONG }],
  ['gpt-6-rosalind', 10, 50, 1, 0, { write: [1.25, 2.5], ...LONG }],
  ['gpt-rosalind-research', 5, 25, 0.5, day(2026, 10, 5)],
  ['gpt-rosalind-discovery', 5, 25, 0.5],
  ['gpt-5.6-cyber', 12.5, 75, 1.25, 0, { write: [1.25, 2.5] }],
  ['gpt-5.6-sol', 5, 30, 0.5, day(2026, 11, 22), GPT],
  ['gpt-5.6-sol', 4, 20, 0.4, day(2026, 8, 21), GPT],
  ['gpt-5.6-sol', 5, 30, 0.5, 0, GPT],
  ['gpt-5.6-terra', 2, 12, 0.2, day(2026, 7, 30), GPT],
  ['gpt-5.6-terra', 2.5, 15, 0.25, 0, GPT],
  ['gpt-5.6-luna', 0.2, 1.2, 0.02, day(2026, 7, 30), GPT],
  ['gpt-5.6-luna', 1, 6, 0.1, 0, GPT],
  ['gpt-5.5-cyber', 12.5, 75, 1.25],
  ['gpt-5.5-pro', 30, 180, 30, 0, { ...LONG, tier: HALF }],
  ['gpt-5.5', 5, 30, 0.5, 0, { ...LONG, ...fastBy(2.5) }],
  ['gpt-5.4-pro', 30, 180, 30, 0, { ...LONG, tier: HALF }],
  ['gpt-5.4-mini', 0.75, 4.5, 0.075, 0, fastBy(2)],
  ['gpt-5.4-nano', 0.2, 1.25, 0.02, 0, { tier: HALF }],
  ['gpt-5.4', 2.5, 15, 0.25, 0, { ...LONG, ...fastBy(2) }],
  ['gpt-5.3-codex', 1.75, 14, 0.175, 0, fastBy(2)],
  ['gpt-5.3-chat', 1.75, 14, 0.175],
  ['gpt-5.2-codex', 1.75, 14, 0.175],
  ['gpt-5.2-pro', 21, 168, 21, 0, { tier: HALF }],
  ['gpt-5.2', 1.75, 14, 0.175, 0, fastBy(2)],
  ['gpt-5.1-codex-mini', 0.25, 2, 0.025],
  ['gpt-5.1-codex-max', 1.25, 10, 0.125],
  ['gpt-5.1-codex', 1.25, 10, 0.125],
  ['gpt-5.1', 1.25, 10, 0.125, 0, fastBy(2)],
  ['gpt-5-codex', 1.25, 10, 0.125],
  ['gpt-5-pro', 15, 120, 15],
  ['gpt-5-mini', 0.25, 2, 0.025],
  ['gpt-5-nano', 0.05, 0.4, 0.005],
  ['gpt-5', 1.25, 10, 0.125],
  ['codex-mini', 1.5, 6, 0.375],
  ['chat-latest', 5, 30, 0.5],
  ['gpt-4.1-mini', 0.4, 1.6, 0.1, 0, fastBy(1.75)],
  ['gpt-4.1-nano', 0.1, 0.4, 0.025],
  ['gpt-4.1', 2, 8, 0.5, 0, fastBy(1.75)],
  ['gpt-4o-mini', 0.15, 0.6, 0.075, 0, fastBy(5 / 3)],
  ['gpt-4o', 2.5, 10, 1.25, 0, fastBy(1.7)],
  ['o4-mini', 1.1, 4.4, 0.275],
  ['o3-mini', 1.1, 4.4, 0.55],
  ['o3-pro', 20, 80, 20],
  ['o3', 2, 8, 0.5],
  ['gemini-4-carbon', 4, 20, 0.2, day(2027, 1, 12), GEMINI_4_WRITES],
  ['gemini-4-carbon', 4, 20, 0.2, day(2026, 12, 1)],
  ['gemini-4-carbon', 2, 10, 0.1],
  ['gemini-4-argon', 4, 20, 0.2, day(2027, 1, 12), GEMINI_4_WRITES],
  ['gemini-4-argon', 4, 20, 0.2, day(2026, 12, 1)],
  ['gemini-4-argon', 2, 10, 0.1],
  ['gemini-4-neon', 3, 15, 0.15, day(2027, 1, 12), GEMINI_4_WRITES],
  ['gemini-4-neon', 3, 15, 0.15],
  ['gemini-4-hydrogen', 1.5, 7.5, 0.075, day(2027, 1, 12), GEMINI_4_WRITES],
  ['gemini-4-hydrogen', 1.5, 7.5, 0.075],
  ['gemini-helium', 1.5, 7.5, 0.075, day(2027, 1, 12), GEMINI_4_WRITES],
  ['gemini-helium', 1.5, 7.5, 0.075],
  ['gemini-3.8-flash', 1.5, 7.5, 0.15, day(2027, 1, 1)],
  ['gemini-3.8-flash', 0.75, 3.75, 0.075],
  ['gemini-3.7-flash', 0.75, 3.75, 0.075],
  ['gemini-3.6-flash', 1.5, 7.5, 0.15, day(2027, 1, 1)],
  ['gemini-3.6-flash', 0.75, 3.75, 0.075],
  ['gemini-3.5-flash-lite', 0.3, 2.5, 0.03],
  ['gemini-3.1-flash-lite', 0.25, 1.5, 0.025],
  ['gemini-3.1-pro', 2, 12, 0.2, 0, { long: [200_000, 2, 1.5] }],
  ['gemini-3-flash', 0.5, 3, 0.05],
  ['gemini-2.5-pro', 1.5, 7.5, 0.15, day(2027, 1, 1)],
  ['gemini-2.5-pro', 0.75, 3.75, 0.075, day(2026, 12, 1)],
  ['gemini-2.5-flash-lite', 0.1, 0.4, 0.01],
  ['gemini-2.5-flash', 0.3, 2.5, 0.03, day(2026, 12, 1)],
];

const SAME_MODEL = '^([-@](20\\d{6}|20\\d\\d-\\d\\d-\\d\\d|0|\\d{3}|latest|(chat|search|customtools|law|healthcare)(-(latest|preview|api))?|preview(-\\d\\d-(20)?\\d\\d)?|none|minimal|low|medium|high|xhigh|max)(?=[-@]|$))*$';
const WEB_SEARCH = { each: 0.01, source: 'https://platform.claude.com/docs/en/about-claude/pricing#web-search-tool' };
const NOW = { same: SAME_MODEL, prices: PRICES, search: WEB_SEARCH };
export const PRICES_NOTE = JSON.stringify(NOW);

const LOOSE = '^([-@].+)?$', LOOSER = '^([-@](?!\\d{1,3}(\\D|$))(?!(pro|mini|nano|lite|cyber|codex)\\b).+)?$';
const LONG_THEN = { over: 272_000, input: 2, output: 1.5 };
const RELEASED = { same: LOOSE, long: { 'claude-haiku-5-5': { over: 100_000, input: 5, output: 5 }, 'gemini-3.1-pro': { over: 200_000, input: 2, output: 1.5 },
  ...Object.fromEntries(['gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-6.1-sol', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.5-pro', 'gpt-5.4', 'gpt-5.4-pro'].map((m) => [m, LONG_THEN])) }, prices: [
  ...['claude-fable-5-1', 'claude-fable-5', 'claude-mythos-5'].map((m) => [m, 10, 50, 0.25]),
  ['claude-opus-5-5', 4, 20, 0.2],
  ...['claude-opus-5', 'claude-opus-4-8', 'claude-opus-4-7', 'claude-opus-4-6'].map((m) => [m, 5, 25, 0.5]),
  ...['claude-sonnet-5-5', 'claude-sonnet-5'].map((m) => [m, 2, 10, 0.2]),
  ['claude-sonnet-4-6', 3, 15, 0.3], ['claude-haiku-5-5', 0.1, 0.5, 0.01], ['claude-haiku-4-5', 1, 5, 0.1],
  ['gpt-6.1-sol', 2, 10, 0.1], ['gpt-6-astra', 10, 50, 1], ['gpt-6-sol', 2, 10, 0.2], ['gpt-6-luna', 0.1, 0.5, 0.01],
  ['gpt-5.6-cyber', 12.5, 75, 1.25], ['gpt-5.6-sol', 4, 20, 0.4], ['gpt-5.6-terra', 2, 12, 0.2], ['gpt-5.6-luna', 0.2, 1.2, 0.02],
  ['gpt-5.5-cyber', 12.5, 75, 1.25], ['gpt-5.5-pro', 30, 180, 30], ['gpt-5.5', 5, 30, 0.5],
  ['gpt-5.4-pro', 30, 180, 30], ['gpt-5.4-mini', 0.75, 4.5, 0.075], ['gpt-5.4-nano', 0.2, 1.25, 0.02], ['gpt-5.4', 2.5, 15, 0.25],
  ['gpt-5.3-codex', 1.75, 14, 0.175], ['gpt-5-mini', 0.25, 2, 0.025], ['gpt-5', 1.25, 10, 0.125], ['o4-mini', 1.1, 4.4, 0.275], ['o3', 2, 8, 0.5],
  ...['gemini-4-carbon', 'gemini-4-argon'].map((m) => [m, 4, 20, 0.2]), ['gemini-4-neon', 3, 15, 0.15], ['gemini-4-hydrogen', 1.5, 7.5, 0.075],
  ...['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash'].map((m) => [m, 0.75, 3.75, 0.075]), ['gemini-3.1-pro', 2, 12, 0.2],
] };
const withRules = ({ long, prices, same = LOOSER }) => ({ same, prices: prices.map(([m, input, output, read, from = 0]) => {
  const { write, tier, geo } = PRICES.find(([p]) => p === m)?.[5] || {}, l = long[m];
  return [m, input, output, read, from, { write: [1.25, /^claude/.test(m) ? 2 : write?.[1] ?? 2], ...(l ? { long: [l.over, l.input, l.output] } : {}), tier: tier?.fast && /^claude/.test(m) ? { ...tier, fast: 2 } : tier, geo }];
}) });
const UNNOTED = withRules(RELEASED);
export const pricesWere = (note) => { try { const t = JSON.parse(note); return !t ? UNNOTED : t.long ? withRules(t) : t; } catch { return UNNOTED; } };

const idOf = (model) => String(model || '').toLowerCase().replace(/\[.*\]$/, '');
const patterns = new Map(), pattern = (same) => patterns.get(same) || patterns.set(same, new RegExp(same)).get(same);
const isModel = (id, p, same) => id.startsWith(p) && pattern(same).test(id.slice(p.length));
export function priceFor(model, at = Date.now(), { prices, same } = NOW) {
  const id = idOf(model);
  return prices.find(([p, , , , from = 0]) => at >= from && isModel(id, p, same)) || null;
}

export function changedSince(was) {
  const seen = new Map();
  const spans = (model) => {
    const id = idOf(model), cuts = [...new Set([0, ...[NOW, was].flatMap((t) => t.prices.filter(([p]) => isModel(id, p, t.same)).map((p) => p[4] || 0))])].sort((a, b) => a - b);
    const rule = (at, t) => { const [, input, output, read, , { write = [1, 1], long, tier, geo } = {}] = priceFor(id, at, t) || []; return JSON.stringify([/^claude/.test(id) && was.search ? t.search.each : 0, input, output, read, write, long, Object.entries(tier || {}).sort(), Object.entries(geo || {}).sort()]); };
    return cuts.flatMap((from, i) => (rule(from, NOW) === rule(from, was) ? [] : [[from, cuts[i + 1] ?? Infinity]]));
  };
  return (model, from, to = from + 1) => (seen.get(model) || seen.set(model, spans(model)).get(model)).some(([a, b]) => from < b && to > a);
}

const times = (rule, word) => (rule && word && Object.hasOwn(rule, word) ? rule[word] : 1);
export function estimateCost(model, usage, at = Date.now(), table = NOW) {
  const p = priceFor(model, at, table);
  if (!p || !usage) return null;
  let [, input, output, read, , { write: [five, hour] = [1, 1], long, tier, geo } = {}] = p;
  const cw = usage.cache_creation || {};
  const w1h = cw.ephemeral_1h_input_tokens ?? 0;
  const w5m = cw.ephemeral_5m_input_tokens ?? Math.max(0, (usage.cache_creation_input_tokens || 0) - w1h);
  const fresh = usage.agent === 'codex' && !usage.input_fresh ? Math.max(0, (usage.input_tokens || 0) - w5m - w1h) : usage.input_tokens || 0;
  const promptTokens = fresh + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
  if (long && usage.query_source !== SIDE && promptTokens > long[0]) { input *= long[1]; read *= long[1]; output *= long[2]; }
  const factor = times(tier, usage.speed === 'fast' ? 'fast' : usage.service_tier) * times(geo, usage.inference_geo);
  const cost =
    fresh * input +
    (usage.output_tokens || 0) * output +
    (usage.cache_read_input_tokens || 0) * read +
    w5m * input * five +
    w1h * input * hour;
  return (cost * factor) / 1e6 + (Number(usage.web_searches) || 0) * (table.search?.each ?? 0);
}

export const PRICE_ATTRS = ['cache_1h', 'input_fresh', 'speed', 'service_tier', 'inference_geo', 'query_source', 'web_searches'];
export const priceAttrs = (usage) => ({ cache_1h: usage.cache_creation_input_tokens ? usage.cache_creation?.ephemeral_1h_input_tokens ?? null : null,
  service_tier: usage.service_tier === 'standard' ? null : usage.service_tier ?? null, inference_geo: ['global', 'not_available'].includes(usage.inference_geo) ? null : usage.inference_geo ?? null });

const n = (v) => Number(v) || 0;
export const sameCost = (a, b) => (a == null || b == null ? a == b : Math.abs(a - b) < 1e-10);
const costHad = (r) => (r.cost_usd == null ? null : Number(r.cost_usd));
const rowCost = (r, hour, table) => estimateCost(r.model, { agent: r.agent, input_fresh: r.input_fresh, input_tokens: n(r.input_tokens), output_tokens: n(r.output_tokens), cache_read_input_tokens: n(r.cache_read),
  cache_creation_input_tokens: n(r.cache_creation), cache_creation: { ephemeral_1h_input_tokens: hour }, speed: r.speed, service_tier: r.service_tier, inference_geo: r.inference_geo, query_source: r.query_source, web_searches: r.web_searches }, Number(r.ts), table);
const hourOf = (r, t) => { const written = n(r.cache_creation), none = rowCost(r, 0, t); return Math.min(written, Math.max(0, Math.round(((costHad(r) - none) / (rowCost(r, written, t) - none)) * written) || 0)); };

export function costOfRow(r, was = UNNOTED) {
  const written = n(r.cache_creation), had = costHad(r), cost = (hour, table = NOW) => rowCost(r, hour, table);
  if (r.cache_1h != null) return cost(Math.min(written, n(r.cache_1h)));
  if (!written || had == null || cost(0) == null || !/^claude/i.test(r.model)) return cost(0);
  const tables = [NOW, was].filter((t) => cost(0, t) != null);
  for (const t of tables) for (const hour of [written, 0]) if (sameCost(cost(hour, t), had)) return cost(hour);
  for (const t of tables) if (sameCost(cost(hourOf(r, t), t), had)) return cost(hourOf(r, t));
  return cost(hourOf(r, tables.at(-1)));
}

export function hasOldPrice(r, was = UNNOTED) {
  const written = n(r.cache_creation), had = costHad(r);
  if (had == null) return false;
  const at = (t, hours) => rowCost(r, 0, t) != null && hours.some((hour) => sameCost(rowCost(r, hour ?? hourOf(r, t), t), had));
  for (const hours of r.cache_1h != null ? [[Math.min(written, n(r.cache_1h))]] : written ? [[written, 0], [null]] : [[0]]) { if (at(NOW, hours)) return false; if (at(was, hours)) return true; }
  return false;
}

export function contextWindow(model) {
  const id = String(model || '').toLowerCase();
  if (/haiku-4-5|sonnet-4-5|opus-4-5|opus-4-1|opus-4-0|sonnet-4-0|3-/.test(id) && !id.includes('[1m]')) return 200_000;
  if (/^(gpt|o\d|codex)/.test(id)) return 258_400;
  return 1_000_000;
}
