import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { openDb } from './db.js';
import { makeQueries } from './queries.js';
import { makeCardKeeper } from './cards/mac.js';
import { readCard } from './cards/index.js';
import { eventRow, identityOf, sessionOf } from './otlp.js';
import { estimateCost } from './pricing.js';

const DAY = 86400_000;
const OPUS = 'claude-opus-5-5', SONNET = 'claude-sonnet-5-5', HAIKU = 'claude-haiku-5-5';

export const DEMO_PEOPLE = [
  { name: 'Lena Fischer', projects: { 'checkout-web': 0.6, 'design-system': 0.4 }, plan: [34, 52], country: 'DE', tz: 'Europe/Berlin', hours: [9, 18], perDay: 26, holidays: [8, 9], steps: 5, len: 420, fail: 0.03, asks: 0.04, mention: 0.25, trend: 'steady',
    mix: { read: 30, edit: 40, run: 18, web: 3, agent: 5, mcp: 2, other: 2 }, models: { [OPUS]: 0.8, [SONNET]: 0.15, [HAIKU]: 0.05 }, effort: { high: 0.6, medium: 0.4 },
    client: { 'claude-desktop': 0.7, cli: 0.3 }, skills: ['frontend-design'], agents: ['Explore'], mcp: [], plugins: ['frontend-design'] },
  { name: 'Jonas Weber', projects: { 'billing-api': 0.7, infra: 0.3 }, plan: [61, 72], country: 'DE', tz: 'Europe/Berlin', hours: [10, 20], perDay: 34, steps: 7, len: 160, fail: 0.16, asks: 0.08, mention: 0.05, trend: 'steady', loops: 0.012,
    mix: { read: 22, edit: 18, run: 48, web: 4, agent: 3, mcp: 0, other: 5 }, models: { [OPUS]: 0.6, [SONNET]: 0.4 }, effort: { medium: 0.7, high: 0.3 },
    client: { cli: 0.85, 'claude-vscode': 0.15 }, skills: [], agents: ['general-purpose'], mcp: [], plugins: [] },
  { name: 'Amara Okafor', projects: { 'data-pipeline': 0.6, 'ml-models': 0.4 }, plan: [48, 66], country: 'GB', tz: 'Europe/London', hours: [8, 17], perDay: 14, steps: 14, len: 1400, fail: 0.04, asks: 0.02, mention: 0.4, trend: 'rising', bigContext: true,
    mix: { read: 20, edit: 20, run: 10, web: 5, agent: 40, mcp: 5, other: 0 }, models: { [OPUS]: 0.9, [HAIKU]: 0.1 }, effort: { high: 0.8, xhigh: 0.2 },
    client: { 'claude-desktop': 0.9, cli: 0.1 }, skills: ['claude-api', 'pdf'], agents: ['Explore', 'general-purpose', 'Plan'], mcp: ['linear'], plugins: ['agent-protocols'] },
  { name: 'Mateo García', projects: { 'docs-site': 0.7, 'marketing-site': 0.3 }, plan: [18, 40], country: 'ES', tz: 'Europe/Madrid', hours: [10, 19], perDay: 18, steps: 4, len: 300, fail: 0.05, asks: 0.06, mention: 0.1, trend: 'steady', version: '2.1.271',
    mix: { read: 25, edit: 15, run: 10, web: 35, agent: 10, mcp: 0, other: 5 }, models: { [SONNET]: 0.7, [OPUS]: 0.3 }, effort: { medium: 1 },
    client: { 'claude-desktop': 1 }, skills: ['research'], agents: ['Explore'], mcp: [], plugins: [] },
  { name: 'Priya Nair', projects: { 'billing-api': 0.5, 'checkout-web': 0.3, 'data-pipeline': 0.2 }, plan: [55, 38], country: 'IN', tz: 'Asia/Kolkata', hours: [10, 19], perDay: 30, steps: 6, len: 220, fail: 0.04, asks: 0.03, mention: 0.3, trend: 'steady', badHook: 'SessionStart:startup',
    mix: { read: 55, edit: 20, run: 15, web: 3, agent: 2, mcp: 5, other: 0 }, models: { [OPUS]: 0.5, [SONNET]: 0.5 }, effort: { medium: 0.5, high: 0.5 },
    client: { 'claude-vscode': 0.6, cli: 0.4 }, skills: [], agents: [], mcp: ['github'], plugins: [] },
  { name: 'Sofia Rossi', projects: { 'mobile-app': 1 }, plan: [0, 9], country: 'IT', tz: 'Europe/Rome', hours: [9, 17], perDay: 12, steps: 4, len: 250, fail: 0.06, asks: 0.1, mention: 0.1, trend: 'stopped',
    mix: { read: 35, edit: 30, run: 20, web: 10, agent: 0, mcp: 0, other: 5 }, models: { [SONNET]: 1 }, effort: { medium: 1 },
    client: { 'claude-desktop': 1 }, skills: [], agents: [], mcp: [], plugins: [] },
  { name: 'Tom Becker', projects: { 'mobile-app': 0.6, 'checkout-web': 0.4 }, plan: [12, 25], country: 'DE', tz: 'Europe/Berlin', hours: [9, 18], perDay: 14, steps: 4, len: 90, fail: 0.07, asks: 0.9, mention: 0, trend: 'new',
    mix: { read: 30, edit: 30, run: 30, web: 5, agent: 0, mcp: 0, other: 5 }, models: { [SONNET]: 0.6, [HAIKU]: 0.4 }, effort: { low: 0.5, medium: 0.5 },
    client: { 'claude-desktop': 1 }, skills: [], agents: [], mcp: [], plugins: [] },
  { name: 'Yuki Tanaka', projects: { 'support-bot': 0.6, infra: 0.4 }, plan: [70, 58], country: 'JP', tz: 'Asia/Tokyo', hours: [9, 19], perDay: 20, steps: 6, len: 380, fail: 0.05, asks: 0.03, mention: 0.15, trend: 'steady', brokenMcp: 'slack',
    mix: { read: 25, edit: 20, run: 10, web: 5, agent: 5, mcp: 35, other: 0 }, models: { [OPUS]: 0.7, [SONNET]: 0.3 }, effort: { high: 1 },
    client: { 'claude-desktop': 0.5, cli: 0.5 }, skills: ['xlsx'], agents: ['Explore'], mcp: ['linear', 'slack', 'github'], plugins: ['linear'] },
  { name: 'Noah Brooks', projects: { 'checkout-web': 0.5, 'billing-api': 0.5 }, plan: [96, 83], country: 'US', tz: 'America/New_York', hours: [9, 18], perDay: 22, steps: 5, len: 200, fail: 0.05, asks: 0.05, mention: 0.1, trend: 'spike', rateLimited: true,
    mix: { read: 30, edit: 30, run: 25, web: 5, agent: 5, mcp: 0, other: 5 }, models: { [HAIKU]: 0.5, [SONNET]: 0.5 }, effort: { low: 0.7, medium: 0.3 },
    client: { cli: 1 }, skills: [], agents: ['general-purpose'], mcp: [], plugins: [] },
  { name: 'Ava Martin', projects: { 'design-system': 1 }, plan: [6, 14], country: 'FR', tz: 'Europe/Paris', hours: [10, 17], perDay: 7, attendance: 0.3, steps: 4, len: 260, fail: 0.05, asks: 0.05, mention: 0.1, trend: 'steady',
    mix: { read: 35, edit: 30, run: 20, web: 10, agent: 0, mcp: 0, other: 5 }, models: { [SONNET]: 1 }, effort: { medium: 1 },
    client: { 'claude-desktop': 1 }, skills: [], agents: [], mcp: [], plugins: [] },
].map((p) => ({ ...p, key: 'demo-' + p.name.split(' ')[0].toLowerCase(), email: p.name.split(' ')[0].toLowerCase() + '@demo.team' }));

export const DEMO_TEAM = [...DEMO_PEOPLE, ...[
  { name: 'Kofi Mensah', projects: { 'mobile-app': 0.8, 'design-system': 0.2 }, plan: [44, 61], country: 'GH', tz: 'Africa/Accra', hours: [20, 27], perDay: 24, steps: 6, len: 300, fail: 0.05, asks: 0.03, mention: 0.2, trend: 'steady', weekend: 0.7,
    mix: { read: 25, edit: 40, run: 20, web: 5, agent: 5, mcp: 0, other: 5 }, models: { [OPUS]: 0.7, [SONNET]: 0.3 }, effort: { high: 0.7, medium: 0.3 },
    client: { cli: 0.5, 'Codex Desktop': 0.5 }, skills: ['frontend-design'], agents: ['Explore'], mcp: [], plugins: ['frontend-design'] },
  { name: 'Elif Yılmaz', projects: { 'ml-models': 0.7, 'data-pipeline': 0.3 }, plan: [66, 79], country: 'TR', tz: 'Europe/Istanbul', hours: [7, 15], perDay: 16, steps: 16, len: 1800, fail: 0.04, asks: 0.01, mention: 0.5, trend: 'rising', bigContext: true,
    mix: { read: 20, edit: 15, run: 15, web: 5, agent: 45, mcp: 0, other: 0 }, models: { [OPUS]: 0.95, [HAIKU]: 0.05 }, effort: { xhigh: 0.6, high: 0.4 },
    client: { cli: 1 }, skills: ['claude-api'], agents: ['general-purpose', 'Plan', 'Explore'], mcp: [], plugins: ['agent-protocols'] },
  { name: 'Lucas Silva', projects: { infra: 0.8, 'billing-api': 0.2 }, plan: [30, 47], country: 'BR', tz: 'America/Sao_Paulo', hours: [11, 20], perDay: 28, steps: 5, len: 140, fail: 0.12, asks: 0.12, mention: 0.05, trend: 'steady',
    mix: { read: 20, edit: 12, run: 55, web: 5, agent: 3, mcp: 0, other: 5 }, models: { [SONNET]: 0.8, [OPUS]: 0.2 }, effort: { medium: 0.8, low: 0.2 },
    client: { codex_cli_rs: 1 }, skills: [], agents: ['general-purpose'], mcp: ['github'], plugins: [] },
  { name: 'Mei Chen', projects: { 'support-bot': 0.5, 'docs-site': 0.5 }, plan: [22, 35], country: 'US', tz: 'America/Los_Angeles', hours: [8, 16], perDay: 19, steps: 5, len: 520, fail: 0.04, asks: 0.05, mention: 0.2, trend: 'steady',
    mix: { read: 25, edit: 20, run: 5, web: 25, agent: 5, mcp: 20, other: 0 }, models: { [SONNET]: 0.6, [OPUS]: 0.4 }, effort: { medium: 0.6, high: 0.4 },
    client: { 'claude-desktop': 0.6, codex_cli_rs: 0.4 }, skills: ['research', 'docx'], agents: ['Explore'], mcp: ['linear', 'slack'], plugins: ['linear'] },
  { name: 'Oskar Lindqvist', projects: { 'marketing-site': 0.6, 'checkout-web': 0.4 }, plan: [81, 64], country: 'SE', tz: 'Europe/Stockholm', hours: [8, 15], perDay: 40, steps: 3, len: 110, fail: 0.05, asks: 0.2, mention: 0.05, trend: 'steady', weekend: 0,
    mix: { read: 20, edit: 55, run: 15, web: 5, agent: 0, mcp: 0, other: 5 }, models: { [HAIKU]: 0.6, [SONNET]: 0.4 }, effort: { low: 0.8, medium: 0.2 },
    client: { 'claude-vscode': 0.9, cli: 0.1 }, skills: [], agents: [], mcp: [], plugins: [] },
  { name: 'Hana Novak', projects: { 'design-system': 0.6, 'mobile-app': 0.4 }, plan: [15, 28], country: 'CZ', tz: 'Europe/Prague', hours: [12, 21], perDay: 15, steps: 7, len: 600, fail: 0.05, asks: 0.04, mention: 0.3, trend: 'new',
    mix: { read: 30, edit: 35, run: 10, web: 10, agent: 10, mcp: 0, other: 5 }, models: { [OPUS]: 0.5, [SONNET]: 0.5 }, effort: { high: 0.5, medium: 0.5 },
    client: { 'claude-desktop': 0.6, cli: 0.4 }, skills: ['frontend-design', 'pdf'], agents: ['Explore'], mcp: [], plugins: ['frontend-design'] },
  { name: 'Ingrid Haugen', projects: { infra: 0.7, 'data-pipeline': 0.3 }, plan: [52, 70], country: 'NO', tz: 'Europe/Oslo', hours: [22, 30], perDay: 34, vary: [0.3, 2.2], steps: 9, len: 240, fail: 0.06, asks: 0.02, mention: 0.1, trend: 'steady', weekend: 0.9,
    mix: { read: 30, edit: 20, run: 40, web: 2, agent: 5, mcp: 0, other: 3 }, models: { [OPUS]: 0.8, [SONNET]: 0.2 }, effort: { high: 1 },
    client: { cli: 1 }, skills: [], agents: ['general-purpose'], mcp: [], plugins: [] },
  { name: 'Rafael Costa', projects: { 'mobile-app': 0.5, 'marketing-site': 0.5 }, plan: [38, 55], country: 'PT', tz: 'Europe/Lisbon', hours: [9, 23], days: [0, 6], perDay: 60, vary: [0.6, 1.8], steps: 5, len: 180, fail: 0.05, asks: 0.05, mention: 0.1, trend: 'steady',
    mix: { read: 25, edit: 40, run: 25, web: 5, agent: 0, mcp: 0, other: 5 }, models: { [SONNET]: 1 }, effort: { medium: 1 },
    client: { 'claude-desktop': 1 }, skills: [], agents: [], mcp: [], plugins: [] },
  { name: 'Diego Herrera', projects: { 'checkout-web': 0.4, 'billing-api': 0.3, 'support-bot': 0.2, 'docs-site': 0.1 }, plan: [78, 66], country: 'MX', tz: 'America/Mexico_City', hours: [7, 23], perDay: 45, vary: [0.7, 1.4], burst: [0.2, 2], steps: 22, len: 900, fail: 0.05, asks: 0.01, mention: 0.4, trend: 'rising', rateLimited: true,
    mix: { read: 25, edit: 25, run: 20, web: 5, agent: 20, mcp: 5, other: 0 }, models: { [OPUS]: 1 }, effort: { xhigh: 0.7, high: 0.3 },
    client: { cli: 0.6, codex_cli_rs: 0.4 }, skills: ['claude-api'], agents: ['general-purpose', 'Explore', 'Plan'], mcp: ['github'], plugins: ['agent-protocols'] },
  { name: 'Aoife Byrne', projects: { 'docs-site': 1 }, plan: [9, 21], country: 'IE', tz: 'Europe/Dublin', hours: [13, 17], days: [2, 4], perDay: 20, steps: 4, len: 350, fail: 0.04, asks: 0.15, mention: 0.2, trend: 'steady',
    mix: { read: 40, edit: 35, run: 5, web: 15, agent: 0, mcp: 0, other: 5 }, models: { [SONNET]: 0.7, [HAIKU]: 0.3 }, effort: { low: 0.4, medium: 0.6 },
    client: { 'claude-desktop': 1 }, skills: ['docx'], agents: [], mcp: [], plugins: [] },
  { name: 'Wei Zhang', projects: { 'ml-models': 0.8, infra: 0.2 }, plan: [81, 92], country: 'CN', tz: 'Asia/Shanghai', hours: [9, 21], perDay: 12, vary: [0.05, 1.2], burst: [0.12, 7], steps: 12, len: 700, fail: 0.08, asks: 0.03, mention: 0.3, trend: 'steady',
    mix: { read: 20, edit: 20, run: 25, web: 5, agent: 30, mcp: 0, other: 0 }, models: { [OPUS]: 0.6, [SONNET]: 0.4 }, effort: { high: 0.6, xhigh: 0.4 },
    client: { 'Codex Desktop': 0.7, cli: 0.3 }, skills: [], agents: ['general-purpose'], mcp: [], plugins: [] },
  { name: 'Sam Carter', projects: { 'marketing-site': 1 }, plan: [3, 5], country: 'CA', tz: 'America/Toronto', hours: [10, 16], perDay: 4, steps: 2, len: 80, fail: 0.1, asks: 0.5, mention: 0, trend: 'fresh',
    mix: { read: 40, edit: 30, run: 10, web: 15, agent: 0, mcp: 0, other: 5 }, models: { [HAIKU]: 0.7, [SONNET]: 0.3 }, effort: { low: 1 },
    client: { 'claude-desktop': 1 }, skills: [], agents: [], mcp: [], plugins: [] },
  { name: 'Chidi Okeke', projects: { 'support-bot': 0.6, 'mobile-app': 0.4 }, plan: [47, 58], country: 'NG', tz: 'Africa/Lagos', blocks: [[5, 8], [13, 15], [21, 24]], hours: [5, 24], perDay: 27, vary: [0.4, 1.9], steps: 6, len: 260, fail: 0.05, asks: 0.04, mention: 0.15, trend: 'steady', weekend: 0.5,
    mix: { read: 30, edit: 30, run: 25, web: 5, agent: 5, mcp: 0, other: 5 }, models: { [SONNET]: 0.6, [OPUS]: 0.4 }, effort: { medium: 0.6, high: 0.4 },
    client: { 'Codex Desktop': 1 }, skills: [], agents: [], mcp: [], plugins: [] },
  { name: 'Anna Kowalska', projects: { 'design-system': 0.5, 'checkout-web': 0.5 }, plan: [99, 74], country: 'PL', tz: 'Europe/Warsaw', hours: [6, 23], perDay: 10, steps: 8, len: 500, fail: 0.04, asks: 0.03, mention: 0.2, trend: 'today',
    mix: { read: 30, edit: 35, run: 20, web: 5, agent: 5, mcp: 0, other: 5 }, models: { [OPUS]: 0.9, [SONNET]: 0.1 }, effort: { high: 1 },
    client: { 'claude-vscode': 1 }, skills: ['frontend-design'], agents: ['Explore'], mcp: [], plugins: ['frontend-design'] },
].map((p) => ({ ...p, key: 'demo-' + p.name.split(' ')[0].toLowerCase(), email: p.name.split(' ')[0].toLowerCase() + '@demo.team' }))];

export const DEMO_HOME = ['lena', 'amara', 'priya', 'yuki', 'noah', 'diego', 'lucas', 'chidi'].map((n) => 'demo-' + n);


const TOOLS = {
  read: ['Read', 'Read', 'Grep', 'Glob'], edit: ['Edit', 'Edit', 'Write'], run: ['Bash'],
  web: ['WebSearch', 'WebFetch'], agent: ['Agent'], other: ['TodoWrite', 'AskUserQuestion'],
};
const MCP_OPS = { linear: ['list_issues', 'get_issue', 'update_issue'], slack: ['search', 'post_message'], github: ['get_pull_request', 'list_commits'] };

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (rnd, w) => { const e = Object.entries(w); let r = rnd() * e.reduce((a, [, v]) => a + v, 0); for (const [k, v] of e) { if ((r -= v) <= 0) return k; } return e[0][0]; };
const one = (rnd, a) => a[Math.floor(rnd() * a.length)];
const between = (rnd, a, b) => a + rnd() * (b - a);
const logn = (rnd, mean, spread = 0.6) => mean * Math.exp((rnd() + rnd() + rnd() - 1.5) * spread * 1.4);

function tzOffsetMin(tz, t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(t / 60_000) * 60_000) / 60_000);
}
export const localHourOf = (tz, t) => (((t / 3600_000 + tzOffsetMin(tz, t) / 60) % 24) + 24) % 24;

function trendFactor(p, daysAgo, HISTORY_DAYS) {
  switch (p.trend) {
    case 'rising': return 0.35 + 1.05 * (1 - daysAgo / HISTORY_DAYS);
    case 'stopped': return daysAgo < 9 ? 0 : 1;
    case 'new': return daysAgo > 11 ? 0 : 0.7 + 0.08 * (11 - daysAgo);
    case 'spike': return daysAgo < 6 ? 3.4 : 0.9;
    case 'fresh': return daysAgo > 2 ? 0 : 1;
    case 'today': return daysAgo === 0 ? 9 : 0.5;
    default: return 1;
  }
}

const PROMPT_KINDS = { change: 4, question: 2.2, big: 1.2, tests: 1.2, plan: 1, docs: 0.6 };
const PROMPT_BIAS = ['change', 'question', 'plan', 'tests', 'big', 'docs', 'change'];
const PROMPT_LEN = { question: 0.5, plan: 2.6, big: 1.8, tests: 0.8, docs: 0.9 };
export function makeSim(seed = 7, { days: HISTORY_DAYS = 35, people: PEOPLE = DEMO_PEOPLE } = {}) {
  const rnd = mulberry32(seed);
  let n = 0;
  const uid = (pfx) => `${pfx}-${(++n).toString(36)}-${Math.floor(rnd() * 1e9).toString(36)}`;
  const base = (p, s) => ({
    'user.email': p.email, 'user.account_uuid': p.key, 'organization.id': 'demo-org', 'user.display_name': p.name,
    'user.country': p.country, 'user.timezone': p.tz, 'session.id': s.id, 'app.entrypoint': s.client, 'app.version': p.version || '2.1.295',
  });

  function newSession(p) {
    return { id: uid('s'), client: pick(rnd, p.client), seq: 0, ctx: between(rnd, 14000, 26000), started: false };
  }

  function prompt(p, s, t0) {
    const ev = [], pts = [];
    const pid = uid('p');
    const b = base(p, s);
    const push = (t, name, a = {}) => ev.push([Math.round(t), name, { ...b, 'event.name': name, 'event.sequence': s.seq++, 'prompt.id': pid, ...a }]);
    const point = (t, name, type, value) => { const a = { ...b, type }; pts.push({ name, cumulative: false, ts: Math.round(t), value, identity: identityOf(a), session: sessionOf(a), model: null, type, attrs: a }); };
    if (!s.started) {
      s.started = true;
      for (const pl of p.plugins) push(t0 - 2000, 'plugin_loaded', { 'plugin.name': pl });
      const bad = p.badHook === 'SessionStart:startup';
      push(t0 - 1500, 'hook_execution_complete', { hook_event: 'SessionStart', hook_name: 'SessionStart:startup', num_hooks: 1, num_success: bad ? 0 : 1, num_non_blocking_error: bad ? 1 : 0 });
    }
    if (rnd() < p.mention) push(t0 - 50, 'at_mention', {});
    const hr = new Date(t0 + tzOffsetMin(p.tz, t0) * 60_000).getUTCHours(), prev = s.kind;
    const kind = prev === 'plan' && rnd() < 0.6 ? pick(rnd, { big: 3, change: 2 }) : prev === 'change' && rnd() < 0.3 ? 'tests' : prev === 'big' && rnd() < 0.25 ? 'question'
      : hr < 11 && rnd() < 0.4 ? pick(rnd, { plan: 2, question: 3 }) : hr >= 16 && rnd() < 0.35 ? pick(rnd, { change: 2, tests: 1, docs: 1 })
      : rnd() < 0.3 ? PROMPT_BIAS[(p.name || '').length % PROMPT_BIAS.length] : pick(rnd, PROMPT_KINDS);
    s.kind = kind;
    const auto = rnd() < ((p.name || '').length % 3 === 0 ? 0.12 : 0.03), cmd = !auto && rnd() < ((p.name || '').length % 2 ? 0.18 : 0.07);
    push(t0, 'user_prompt', { prompt_length: Math.max(4, Math.round(logn(rnd, p.len * (PROMPT_LEN[kind] || 1)) * (cmd ? 0.15 : 1))), 'prompt.kind': kind,
      'prompt.mode': kind === 'plan' && !auto ? 'plan' : 'normal', 'prompt.images': !auto && rnd() < ((p.name || '').length % 4 === 1 ? 0.22 : 0.06) ? 1 + Math.floor(rnd() * 3) : 0,
      'prompt.command': cmd ? 1 : 0, 'prompt.source': auto ? 'scheduled' : 'typed',
      'prompt.interrupted': !auto && rnd() < [0.03, 0.08, 0.15][(p.name || '').length % 3] ? 1 : 0, 'prompt.queued': !auto && rnd() < [0.04, 0.2, 0.09, 0.3][(p.name || '').length % 4] ? 1 : 0 });
    let t = t0 + between(rnd, 120, 400);
    let mcpNext = null;
    const steps = Math.max(1, Math.round(p.steps * between(rnd, 0.4, 1.6)));
    const request = (model, extra = {}) => {
      const out = Math.round(logn(rnd, model === HAIKU ? 250 : 500)), created = Math.round(between(rnd, 800, 5000)), input = Math.round(between(rnd, 3, 40));
      const read = Math.round(s.ctx);
      s.ctx += created + out;
      const ttft = between(rnd, 600, model === OPUS ? 2600 : 1400), dur = ttft + out * between(rnd, 9, 18);
      const cost = estimateCost(model, { input_tokens: input, output_tokens: out, cache_read_input_tokens: read, cache_creation_input_tokens: created, cache_creation: { ephemeral_1h_input_tokens: created } }, t);
      t += dur;
      push(t, 'api_request', { request_id: uid('r'), model, input_tokens: input, output_tokens: out, cache_read_tokens: read, cache_creation_tokens: created,
        cost_usd: cost, duration_ms: Math.round(dur), ttft_ms: Math.round(ttft), effort: pick(rnd, p.effort), thinking_tokens: Math.round(out * between(rnd, 0.1, 0.5)), query_source: 'main', ...extra });
    };
    for (let i = 0; i < steps; i++) {
      request(pick(rnd, p.models), mcpNext ? { 'mcp_server.name': mcpNext } : {});
      mcpNext = null;
      if (s.ctx > (p.bigContext ? 260_000 : 420_000)) { push(t, 'compaction', { trigger: 'auto', pre_tokens: Math.round(s.ctx) }); s.ctx = between(rnd, 30000, 50000); }
      if (i === steps - 1) break;
      for (let k = rnd() < 0.25 ? 2 : 1; k > 0; k--) {
        let cat = pick(rnd, p.mix);
        if (cat === 'mcp' && !p.mcp.length) cat = 'read';
        let tool = cat === 'mcp' ? null : one(rnd, TOOLS[cat]);
        if (cat === 'mcp') { mcpNext = one(rnd, p.mcp); tool = `mcp__${mcpNext}__${one(rnd, MCP_OPS[mcpNext])}`; }
        if (cat === 'agent' && p.skills.length && rnd() < 0.35) tool = 'Skill';
        const tu = uid('tu');
        const byUser = cat !== 'read' && rnd() < p.asks;
        const decision = byUser && rnd() < 0.1 ? 'reject' : 'accept';
        t += byUser ? between(rnd, 1500, 9000) : 30;
        push(t, 'tool_decision', { tool_use_id: tu, tool_name: tool, decision, source: byUser ? (rnd() < 0.7 ? 'user_temporary' : 'user_permanent') : 'config' });
        if (decision === 'reject') continue;
        let ok = rnd() > p.fail * (cat === 'run' ? 1.6 : cat === 'read' ? 0.4 : 0.8);
        if (cat === 'mcp' && mcpNext && mcpNext === p.brokenMcp) ok = rnd() > 0.7;
        if (cat === 'run' && p.loops && rnd() < p.loops) {
          for (let r = Math.round(between(rnd, 4, 7)); r > 0; r--) {
            const id = uid('tu'); t += between(rnd, 1500, 6000);
            push(t, 'tool_decision', { tool_use_id: id, tool_name: tool, decision: 'accept', source: 'config' });
            push(t, 'tool_result', { tool_use_id: id, tool_name: tool, success: false, duration_ms: 2000, error_type: 'ShellError' });
          }
        }
        let dur = { read: between(rnd, 20, 300), edit: between(rnd, 40, 250), run: logn(rnd, 6000, 0.9), web: between(rnd, 1500, 7000), agent: between(rnd, 25000, 120000), mcp: between(rnd, 600, 3500), other: between(rnd, 10, 80) }[cat];
        if (cat === 'agent' && tool === 'Skill') { push(t, 'skill_activated', { 'skill.name': one(rnd, p.skills) }); dur = between(rnd, 50, 400); }
        else if (cat === 'agent') {
          const type = one(rnd, p.agents.length ? p.agents : ['general-purpose']);
          const t1 = t;
          const aid = `agent-${hashOf(`${s.id}:${s.seq}`).toString(16)}`, sub = { 'agent.name': type, 'agent.id': aid, 'agent.title': SUB_TITLES[hashOf(aid) % SUB_TITLES.length] };
          for (let j = Math.round(between(rnd, 2, 6)); j > 0; j--) request(rnd() < 0.5 ? HAIKU : pick(rnd, p.models), { ...sub, query_source: `agent:builtin:${type}` });
          dur = Math.max(dur, t - t1); t = t1;
          push(t1 + dur, 'subagent_completed', { agent_type: type });
        }
        t += dur;
        push(t, 'tool_result', { tool_use_id: tu, tool_name: tool, success: ok, duration_ms: Math.round(dur), ...(ok ? {} : { error_type: cat === 'run' ? 'exit_code' : 'tool_error' }) });
        if (cat === 'edit' && ok) { point(t, 'lines_of_code.count', 'added', Math.round(logn(rnd, 30))); if (rnd() < 0.6) point(t, 'lines_of_code.count', 'removed', Math.round(logn(rnd, 12))); }
        s.ctx += between(rnd, 300, cat === 'read' ? 6000 : 2000);
      }
    }
    if (rnd() < 0.006) push(t, 'api_error', { model: pick(rnd, p.models), error: 'overloaded', status_code: 529 });
    if (p.rateLimited && rnd() < 0.06) push(t, 'api_error', { model: pick(rnd, p.models), error: 'rate_limit_error', status_code: 429 });
    point(t, 'active_time.total', 'cli', (t - t0) / 1000);
    return { ev, pts, end: t };
  }

  function session(p, start, prompts, thinkMs, until) {
    const s = newSession(p), ev = [], pts = [];
    let t = start;
    for (let i = 0; i < prompts && t < until; i++) {
      const r = prompt(p, s, t);
      ev.push(...r.ev); pts.push(...r.pts);
      const think = logn(rnd, thinkMs, 0.8);
      pts.push({ ...r.pts[r.pts.length - 1], name: 'active_time.total', type: 'user', value: Math.min(think, 600_000) / 1000, ts: Math.round(r.end + think), attrs: { ...r.pts[0].attrs, type: 'user' } });
      t = r.end + think;
    }
    if (ev.some(([, n, a]) => n === 'tool_result' && /Edit|Write/.test(a.tool_name)) && rnd() < 0.5) {
      const a = { ...base(p, s), type: null };
      pts.push({ name: 'commit.count', cumulative: false, ts: Math.round(t), value: 1, identity: identityOf(a), session: sessionOf(a), model: null, type: null, attrs: a });
    }
    return { ev: ev.filter(([ts]) => ts <= until), pts: pts.filter((x) => x.ts <= until) };
  }

  function history(now) {
    const ev = [], pts = [];
    for (const p of PEOPLE) {
      for (let d = HISTORY_DAYS; d >= 0; d--) {
        const dayT = now - d * DAY;
        const off = tzOffsetMin(p.tz, dayT) * 60_000;
        const midnight = Math.floor((dayT + off) / DAY) * DAY - off;
        const dow = new Date(midnight + off + 12 * 3600_000).getUTCDay();
        if (p.holidays?.includes(d) || (p.attendance && rnd() > p.attendance) || (p.days && !p.days.includes(dow))) continue;
        const wk = p.days ? 1 : dow === 0 || dow === 6 ? (p.weekend != null ? p.weekend : rnd() < 0.25 ? 0.3 : 0) : 1;
        let target = p.perDay * trendFactor(p, d, HISTORY_DAYS) * between(rnd, ...(p.vary || [0.55, 1.45])) * wk * (p.burst && rnd() < p.burst[0] ? p.burst[1] : 1);
        while (target >= 2) {
          const size = Math.min(Math.round(target), Math.round(between(rnd, 3, 13)));
          target -= size;
          const bl = p.blocks ? one(rnd, p.blocks) : p.hours, start = midnight + between(rnd, bl[0], bl[1] - 1) * 3600_000;
          if (start > now) continue;
          const r = session(p, start, size, 70_000, now);
          ev.push(...r.ev); pts.push(...r.pts);
        }
      }
    }
    return { ev, pts };
  }

  const live = new Map();
  function livePeople(now) {
    const can = PEOPLE.filter((p) => p.trend !== 'stopped');
    const on = can.filter((p) => { const h = localHourOf(p.tz, now), dow = new Date(now + tzOffsetMin(p.tz, now) * 60_000).getUTCDay(); return (!p.days || p.days.includes(dow)) && (p.blocks || [p.hours]).some(([a, b]) => (h >= a && h < b) || (h + 24 >= a && h + 24 < b)); });
    for (const p of can) { if (on.length >= 4) break; if (!on.includes(p)) on.push(p); }
    return on;
  }
  function step(now) {
    const ev = [], pts = [];
    const on = livePeople(now);
    for (const p of on) {
      let st = live.get(p.key);
      if (!st) { st = { queue: [], pq: [], nextAt: now + between(rnd, 0, 20_000), s: null, left: 0 }; live.set(p.key, st); }
      if (!st.queue.length && now >= st.nextAt) {
        if (!st.s || st.left <= 0) { st.s = newSession(p); st.left = Math.round(between(rnd, 4, 12)); }
        const r = prompt(p, st.s, now);
        st.left--;
        st.queue.push(...r.ev); st.pq.push(...r.pts);
        st.nextAt = r.end + logn(rnd, 25_000, 0.7);
      }
      while (st.queue.length && st.queue[0][0] <= now) ev.push(st.queue.shift());
      while (st.pq.length && st.pq[0].ts <= now) pts.push(st.pq.shift());
    }
    for (const [k, st] of live) if (!on.some((p) => p.key === k) && !st.queue.length) live.delete(k);
    return { ev, pts };
  }
  return { history, step };
}

const CODEX = new Set(['Codex Desktop', 'codex_cli_rs']);
const toRows = (ev) => ev.map(([ts, name, a]) => { const r = eventRow(name, ts, a); if (CODEX.has(a['app.entrypoint'])) r.agent = 'codex'; return r; });

const REPOS = ['checkout-web', 'mobile-app', 'billing-api', 'design-system', 'data-pipeline', 'docs-site'].map((r) => `github.com/demo-team/${r}`);
const TITLES = ['Fix flaky checkout test', 'Add dark mode to settings', 'Speed up invoice export', 'Tidy up the auth middleware', 'Move charts to the new colours', 'Write the release notes',
  'Find the push notification crash', 'Retry failed webhooks', 'Shorter onboarding copy', 'Upgrade the build tools', 'Cache the pricing page', 'Add a CSV download', 'Make the search box faster', 'Clean up old feature flags'];
const BRANCHES = [null, null, 'main', 'main', 'dev', 'feature/dark-mode', 'fix/flaky-checkout', 'feature/csv-export'];
const SUB_TITLES = ['Find the failing test', 'Read the API docs', 'Check the migration', 'Review the diff', 'Search for callers', 'Run the benchmarks', 'Draft the schema', 'Compare two approaches', 'Audit error handling', 'Trace the slow query'];
const hashOf = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

function tagSessions(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS session_contexts (session_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, agent TEXT, repo TEXT, folder TEXT, source TEXT, ts INTEGER NOT NULL, title TEXT, branch TEXT)`);
  if (!db.prepare(`PRAGMA table_info(session_contexts)`).all().some((c) => c.name === 'branch')) db.exec(`ALTER TABLE session_contexts ADD COLUMN branch TEXT`);
  const fresh = db.prepare(`SELECT s.session_id, s.user_key, s.first_seen FROM sessions s LEFT JOIN session_contexts sc ON sc.session_id = s.session_id WHERE sc.session_id IS NULL`).all();
  const ins = db.prepare(`INSERT OR IGNORE INTO session_contexts (session_id, account_id, agent, repo, folder, source, ts, title, branch) VALUES (?, ?, 'claude-code', ?, ?, 'demo', ?, ?, ?)`);
  for (const r of fresh) {
    const who = DEMO_TEAM.find((p) => p.key === r.user_key), h = hashOf(r.session_id);
    const w = Object.entries(who?.projects || { [REPOS[h % REPOS.length].split('/').pop()]: 1 }), tot = w.reduce((a, [, v]) => a + v, 0);
    let x = ((h >>> 8) % 1000) / 1000 * tot, name = w[0][0];
    for (const [k, v] of w) { if ((x -= v) < 0) { name = k; break; } }
    if (name === 'docs-site' && Number(r.first_seen) < Date.now() - 4 * 864e5) name = w.find(([k]) => k !== 'docs-site')?.[0] || 'checkout-web';
    const repo = `github.com/demo-team/${name}`;
    ins.run(r.session_id, r.user_key ?? 'demo', repo, repo.split('/').pop(), Number(r.first_seen) || Date.now(), TITLES[h % TITLES.length], BRANCHES[(h >>> 4) % BRANCHES.length]);
  }
}

function addLines(db, pts) {
  const ins = db.prepare(`INSERT OR IGNORE INTO events (dedupe, ts, name, user_key, session_id, attrs_json) VALUES (?, ?, 'code_lines', (SELECT user_key FROM sessions WHERE session_id = ?), ?, ?)`);
  for (const x of pts) {
    if (x.name !== 'lines_of_code.count' || !x.session?.session_id) continue;
    const sid = x.session.session_id;
    ins.run(`demo-cl-${sid}-${x.ts}-${x.type}`, x.ts, sid, sid, JSON.stringify({ [x.type === 'removed' ? 'removed' : 'added']: Math.round(x.value) }));
  }
}

export function demoHistory({ seed = 7, now = Date.now(), days } = {}) {
  const { ev, pts } = makeSim(seed, { days }).history(now);
  return { rows: toRows(ev), points: pts };
}

function seedPlans(db, people, t) {
  const ins = db.prepare(`INSERT OR REPLACE INTO plan_limits (user_key, agent, org_hash, five_pct, five_reset, week_pct, week_reset, ts) VALUES (?, 'claude-code', 'demo', ?, ?, ?, ?, ?)`);
  people.forEach((p, i) => { const [five, week] = p.plan; ins.run(p.key, five, t + (1 + (i % 4)) * 3600_000, week, t + (1 + (i % 6)) * 864e5, t - 5 * 60_000); });
  const cx = db.prepare(`INSERT OR REPLACE INTO plan_limits (user_key, agent, org_hash, five_pct, five_reset, week_pct, week_reset, ts) VALUES (?, 'codex', 'demo', ?, ?, ?, ?, ?)`);
  people.forEach((p, i) => { if (Object.keys(p.client).some((c) => CODEX.has(c))) cx.run(p.key, Math.round(p.plan[0] * 0.6), t + 2 * 3600_000, Math.round(p.plan[1] * 0.7), t + (2 + (i % 5)) * 864e5, t - 8 * 60_000); });
}

export async function buildDemoFile(file, { keys, days, seed = 7, at = Date.now() }) {
  const people = DEMO_TEAM.filter((p) => keys.includes(p.key));
  for (const f of [file, file + '-wal', file + '-shm']) fs.rmSync(f, { force: true });
  const store = openDb(file, { rollup: true });
  const { ev, pts } = makeSim(seed, { days, people }).history(at - 60_000);
  store.insertEvents(toRows(ev));
  store.insertPoints(pts);
  tagSessions(store.db);
  addLines(store.db, pts);
  seedPlans(store.db, people, at);
  await makeCardKeeper(store.db).catchUp();
  store.db.exec('ANALYZE');
  store.close();
  return ev.length;
}

export const demoSetup = (now = Date.now()) => ({ byUser: new Map([['demo-mei', { report: { reported: now - 6 * DAY } }]]) });

export function makeDemo(file, { notify = () => {}, log = () => {}, seed = 7, now = () => Date.now(), firstDays = 9, people = DEMO_TEAM, days = 95, label = 'demo team', background = false } = {}) {
  let store = null, q = null, sim = null, timer = null, stopAt = 0, seenAt = 0, made = 0, cutAt = 0, older = null, building = null, keeper = null, keeping = Promise.resolve();
  const keep = () => { const k = keeper; keeping = keeping.then(() => k?.drain()).catch((e) => log(`${label} cards: ${e.message}`)); return keeping; };

  function open() {
    if (store) return;
    store = openDb(file, { rollup: true });
    q = makeQueries(store.db, { now, rollup: () => true });
    if (background) { keeper = makeCardKeeper(store.db, { log }); keep(); }
  }
  function regenerate() {
    try { store?.close(); } catch {}
    store = null;
    for (const f of [file, file + '-wal', file + '-shm']) fs.rmSync(f, { force: true });
    open();
    const t0 = Date.now();
    sim = makeSim(seed, { days, people });
    const all = sim.history(now() - 60_000), cut = now() - firstDays * DAY, gen = ++made;
    const ev = all.ev.filter(([ts]) => ts >= cut), pts = all.pts.filter((x) => x.ts >= cut);
    const oldEv = all.ev.filter(([ts]) => ts < cut), oldPts = all.pts.filter((x) => x.ts < cut);
    store.insertEvents(toRows(ev));
    store.insertPoints(pts);
    tagSessions(store.db);
    addLines(store.db, pts);
    const more = (i) => {
      if (gen !== made || !store) return;
      if (i >= oldEv.length) { store.insertPoints(oldPts); tagSessions(store.db); addLines(store.db, oldPts); keep(); log(`${label}: ${oldEv.length} older events added`); notify(); return; }
      store.insertEvents(toRows(oldEv.slice(i, i + 5_000)));
      keep();
      setTimeout(() => more(i + 5_000), 120).unref?.();
    };
    cutAt = cut;
    older = () => { older = null; log(`${label}: adding older history`); setTimeout(() => more(0), 50).unref?.(); };
    seedPlans(store.db, people, now());
    store.db.exec('ANALYZE');
    log(`${label} generated: ${ev.length} events in ${Date.now() - t0}ms`);
  }
  function rebuild() {
    if (building) return;
    const next = `${file}.next`, t0 = Date.now(), gen = made;
    const w = building = new Worker(new URL('./demo-worker.js', import.meta.url), { workerData: { file: next, keys: people.map((p) => p.key), days, seed, at: now() } });
    w.once('message', (n) => {
      if (gen !== made) return;
      try { store?.close(); } catch {}
      store = null;
      for (const f of [file + '-wal', file + '-shm', next + '-wal', next + '-shm']) fs.rmSync(f, { force: true });
      fs.renameSync(next, file);
      open();
      sim = makeSim(seed, { days, people });
      log(`${label} generated: ${n} events in ${Date.now() - t0}ms`);
      notify('built');
    });
    w.once('error', (e) => log(`${label}: ${e.message}`));
    w.once('exit', () => { if (building === w) building = null; });
  }
  function ensure() {
    const stale = !sim || Date.now() - seenAt > 30 * 60_000;
    if (background) { open(); if (!sim) sim = makeSim(seed, { days, people }); if (stale) rebuild(); }
    else if (stale) regenerate();
    seenAt = Date.now();
  }
  async function tick() {
    if (Date.now() > stopAt) { clearInterval(timer); timer = null; log(`${label} simulator paused`); return; }
    seenAt = Date.now();
    const { ev, pts } = sim.step(Date.now());
    if (!ev.length && !pts.length) return;
    store.insertEvents(toRows(ev));
    if (pts.length) { store.insertPoints(pts); addLines(store.db, pts); }
    tagSessions(store.db);
    await keep();
    notify();
  }
  return {
    queries(from) { ensure(); if (older && from != null && from < cutAt) older(); return q; },
    async card(name, args) { ensure(); if (!keeper) return { building: true }; await keeping; return readCard(store.sql, name, { now: Date.now(), ...(name === 'flags' ? { setup: demoSetup() } : {}), ...args }); },
    keepAlive() {
      ensure();
      stopAt = Date.now() + 90_000;
      if (!timer) { timer = setInterval(() => { tick().catch((e) => log(`${label}: ${e.message}`)); }, 1000); timer.unref?.(); log(`${label} simulator running`); }
    },
    warm() { ensure(); },
    reset() { regenerate(); notify(); },
    feedback(b) { ensure(); const ok = store.addFeedback(b); if (ok) notify(); return ok; },
    close() { clearInterval(timer); made++; older = null; building?.terminate(); building = null; try { store?.close(); } catch {} store = null; },
  };
}
