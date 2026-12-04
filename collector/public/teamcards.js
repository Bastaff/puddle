import { K } from '/craft.js';
import { esc } from '/you.js';

const { perH, shell, none, plotBox, box, paint, bar, stub, tip, buckets, hrs, nf, sz, anim, keep, sum, G } = K;
export const PROJ = ['var(--s1)', 'var(--s3)', 'var(--s4)', 'var(--s7)', 'var(--s5)', 'var(--s6)', 'var(--s8)'];
export const projColor = (i) => PROJ[i] ?? 'var(--k-other)';
const fit = (card) => {
  const box = card.querySelector('.tw-rows'); if (!box) return;
  const rows = [...box.querySelectorAll('.tw-row')];
  for (const r of rows) r.hidden = false;
  const over = () => box.scrollHeight > box.clientHeight + 1 || rows[0].getBoundingClientRect().top < box.getBoundingClientRect().top - 1;
  for (let i = rows.length - 1; i > 0 && over(); i--) rows[i].hidden = true;
};
const pc = (v, t) => Math.round((v / Math.max(1e-9, t)) * 100);
const face = (ctx, u) => `<i class="pgt-f" style="background:${ctx.colorOf(u)}">${esc((ctx.nameOf(u) || '?')[0])}</i>`;
const ptt = (h, big$, line, rows = [], extra = '') => `<div class="tt pwt"><div class="pwt-hd"><p class="tt-h">${h}</p>${big$ ? `<p class="tt-big">${big$}</p>` : ''}${line ? `<p class="tt-l">${line}</p>` : ''}</div>${rows.length ? `<div class="pwt-ps">${rows.map((x) => `<div style="--c:${x.c};--w:${Math.max(0, Math.min(1, x.w)) * 100}%"${x.on ? ' class="on"' : ''}><span>${x.n}</span><b>${x.v}</b></div>`).join('')}</div>` : ''}${extra}</div>`;
const who = (ctx, list, f, n = 6) => { const l = [...list].sort((a, b) => b[1] - a[1]).slice(0, n), m = Math.max(1e-9, ...l.map(([, v]) => v)); return l.map(([u, v]) => ({ c: ctx.colorOf(u), w: v / m, n: `${face(ctx, u)}${esc(ctx.nameOf(u))}`, v: f(v) })); };
const perOf = (ctx) => esc(String(ctx.period || '').toLowerCase());
const kbar = (list) => `<div class="cr-kbar">${list.map(([l, v, c, t]) => `<i class="cr-wide" style="flex:${v};background:${c}" data-tl="${esc(l)}">${pc(v, t) >= 18 ? `<span>${pc(v, t)}%</span>` : ''}</i>`).join('')}</div>`;


const when = {
  html({ team, period, size }) {
    if (!team.people.some((p) => p.work?.days?.length)) return none('when', 'When', period, '—', '', size);
    return shell('when', '', '', `When${size === 's' ? '' : `<span class="cr-per">${perH(period)}</span>`}`, '', '<div class="wj-box"></div>', '', size).replace('<section class="card cr ', '<section class="card cr wn-lab wj-card ');
  },
  draw(card, ctx, { hover }) {
    const el = card.querySelector('.wj-box'); if (!el) return;
    const s = sz(card) === 's', D = fold(wnData(ctx), s ? 7 : 10);
    el.innerHTML = WNV[0].html(D, s, ctx);
    if (hover) for (const g of el.querySelectorAll('[data-i]')) hover(g, () => wnTip(ctx, D, +g.dataset.i));
    anim(card, 'when');
  },
};

const pScope = (() => { const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search); return q.get('demo') === '1' ? 'demo=1&' : q.get('team') ? `team=${encodeURIComponent(q.get('team'))}&` : ''; })();
const pHref = (x) => `/project?${pScope}p=${encodeURIComponent(x.name)}`;
const pShort = (x) => esc(x.name.split('/').pop());
const agoS = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; };
const CLOCK = '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 3.5V6l1.7 1.1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const WORK_MS = 90_000, ONLINE_MS = 10 * 60_000, AWAY_MS = 30 * 60_000;
const presence = (p, now = Date.now()) => { const t = p?.now?.lastTs, since = t ? now - t : Infinity; return { since, kind: since < WORK_MS ? 'work' : since < ONLINE_MS ? 'online' : since < AWAY_MS ? 'away' : 'off' }; };
const liveOf = (team) => { const m = new Map(); for (const p of team.people || []) for (const r of p.recent || []) if (r.last && Date.now() - r.last < ONLINE_MS) (m.get(r.name) || m.set(r.name, []).get(r.name)).push(p.user_key); return m; };
const spark = (x, win) => { const d = new Map(x.days || []); return buckets(win).map((b) => sum(b.days.map((k) => d.get(k) || 0))); };
const DOT = '<s class="pw-live"></s>';
const hmS = (m) => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h ? `${h}h${r ? ` ${r}m` : ''}` : `${r}m`; };
const when$ago = (x, live) => (live ? `${DOT}now` : `${CLOCK}${agoS(x.last)}`);
const what = {
  html({ team, period, size, colorOf, nameOf }) {
    const list = (team.projectTime || []).slice(0, 10);
    if (!list.length) return none('what', 'Work', period, '—', '', size);
    const mx = Math.max(1, ...list.map((x) => x.minutes)), live = liveOf(team);
    const body = list.map((x, i) => { const on = live.get(x.name); return `<a class="pw-lb${on ? ' on' : ''}" href="${pHref(x)}" data-p="${i}" style="--c:${projColor(i)};--w:${(x.minutes / mx) * 100}%"><b>${pShort(x)}</b><small>${when$ago(x, on)}</small><span class="pw-ppl">${on ? on.slice(0, on.length > 3 ? 2 : 3).map((u) => `<i style="background:${colorOf(u)}">${esc((nameOf(u) || '?')[0])}</i>`).join('') + (on.length > 3 ? `<i class="pw-more">+${on.length - 2}</i>` : '') : ''}</span><em>${hrs(x.minutes)}</em></a>`; }).join('');
    const slots = '<span class="pw-lb pw-slot" aria-hidden="true"></span>'.repeat(Math.max(0, 10 - list.length));
    return shell('what', '', '', `Work<span class="cr-per" data-per="${esc(period)}">${perH(period)}</span>`, '', `<div class="pw pw8">${body}${slots}</div>`, '', size);
  },
  draw(card, ctx, { hover }) {
    const per = (card.querySelector('[data-per]')?.dataset.per || '').toLowerCase(), list = (ctx.team.projectTime || []).slice(0, 10), live = liveOf(ctx.team), bs = buckets(ctx.win), mid = Math.floor((bs.length - 1) / 2);
    const dl = bs.map((b, j) => (bs.length <= 7 ? new Date(b.start).toLocaleDateString(undefined, { weekday: 'short' }) : j === 0 || j === mid || j === bs.length - 1 ? b.label : ''));
    anim(card, 'what');
    const box = card.querySelector('.pw8'), more = () => { if (!box) return; box.classList.toggle('can', box.scrollHeight > box.clientHeight + 1); box.classList.toggle('more', box.scrollTop + box.clientHeight < box.scrollHeight - 2); };
    if (box) { box.addEventListener('scroll', more, { passive: true }); more(); keep(box, more); }
    if (!hover) return;
    const info = (x, i) => {
      const ps = (x.byPerson || []).slice(0, 6), pm = Math.max(1, ...ps.map(([, m]) => m)), sp = spark(x, ctx.win), smx = Math.max(1e-9, ...sp), on = live.get(x.name) || [];
      return `<div class="tt pwt"><div class="pwt-hd"><p class="tt-h">${pShort(x)}</p><p class="tt-big">${hmS(x.minutes)}</p><p class="tt-l">on this project · ${esc(per)}</p></div>
        <div class="pwt-ps">${ps.map(([u, m]) => `<div style="--c:${ctx.colorOf(u)};--w:${(m / pm) * 100}%"><span>${on.includes(u) ? DOT : ''}${esc(ctx.nameOf(u))}</span><b>${hrs(m)}</b></div>`).join('')}</div>
        <div class="pwt-sp" style="--c:${projColor(i)}">${sp.map((s) => `<i style="height:${s > 0 ? Math.max(6, (s / smx) * 100) : 0}%"></i>`).join('')}</div><div class="pwt-dl">${dl.map((l) => `<span>${l}</span>`).join('')}</div></div>`;
    };
    for (const el of card.querySelectorAll('[data-p]')) { const i = +el.dataset.p; hover(el, () => info(list[i], i)); }
  },
};

const big = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : nf(n));
const proj = (n) => String(n || '').split('/').pop();
const when$ = (b) => (b.days.length > 1 ? `Week of ${b.label}` : b.label);
const row = (attrs, name, sw, bar$, val) => `<div class="tw-row" ${attrs}><span class="tw-nm">${sw ? `<i style="background:${sw}"></i>` : ''}${esc(name)}</span>${bar$}<b>${val}</b></div>`;
const track = (v, mx, c) => `<em class="tw-bar tw-track"><span style="width:${Math.max(2, (v / Math.max(1e-9, mx)) * 100)}%"><i style="flex:1;background:${c}"></i></span></em>`;
const hovRows = (card, hover, info) => { for (const r of card.querySelectorAll('.tw-row')) hover(r, () => info(r.dataset)); };
const fitDraw = (card, id) => { anim(card, id); fit(card); requestAnimationFrame(() => fit(card)); };


const dur = (ms) => (ms == null ? '—' : ms < 60_000 ? `${Math.round(ms / 1000)}s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)}m` : `${(ms / 3_600_000).toFixed(1)}h`);
const per1 = (v) => (v == null ? '—' : v >= 10 ? Math.round(v) : v.toFixed(1));
const per2 = (v) => (v == null ? '—' : v < 1 ? v.toFixed(2) : per1(v));
const fmtLen = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '')}k` : `${n}`);
const pct = (v) => `${Math.round(v * 100)}%`;
const money = (v) => (v == null ? '—' : v < 10 ? `$${v.toFixed(2)}` : `$${nf(v)}`);
const rt = (t, k) => (t && t.known ? t[k] / t.known : null);
const pr$ = (p) => Math.max(1, p.prompts || 0), rn$ = (p) => Math.max(1, p.runs?.prompts || 0);
const PV = [
  { g: 'Prompts', k: 'chat', l: 'Prompts per chat', w: 'prompts per chat', f: per1, one: (p) => (p.sessions ? p.prompts / p.sessions : null) },
  { g: 'Prompts', k: 'len', l: 'Typical prompt length', w: 'characters, the middle prompt', f: (v) => `${fmtLen(Math.round(v))} chars`, one: (p, t) => t?.median },
  { g: 'Prompts', k: 'long', l: 'A paragraph or longer', w: 'of prompts are 300+ characters', s: 1, one: (p, t) => (Array.isArray(t?.len) && sum(t.len) ? ((t.len[2] || 0) + (t.len[3] || 0) + (t.len[4] || 0)) / sum(t.len) : null) },
  { g: 'Prompts', k: 'prompts', l: 'Prompts sent', w: 'prompts sent', f: nf, fix: 0.5, one: (p) => p.prompts },
  { g: 'Prompts', k: 'chats', l: 'Chats started', w: 'chats started', f: nf, fix: 0.5, one: (p) => p.sessions },
  { g: 'Agent runs', k: 'steps', l: 'Steps per prompt', w: 'agent steps per prompt', f: per1, one: (p) => p.toolsPerPrompt },
  { g: 'Agent runs', k: 'run', l: 'Time per prompt', w: 'the agent works per prompt', f: dur, one: (p) => p.medianWait },
  { g: 'Agent runs', k: 'big', l: 'Runs of 20+ steps', w: 'of runs take 20 or more steps', s: 1, one: (p) => (p.runs?.prompts ? p.runs.long / rn$(p) : null) },
  { g: 'Agent runs', k: 'notools', l: 'Answered without tools', w: 'of runs used no tools', s: 1, one: (p) => (p.runs?.prompts ? p.runs.chat / rn$(p) : null) },
  { g: 'Agent runs', k: 'failrun', l: 'Runs with a failed step', w: 'of runs hit a failed step', s: 1, one: (p) => (p.runs?.prompts ? 1 - p.runs.smooth / rn$(p) : null) },
  { g: 'Agent runs', k: 'calls', l: 'Model calls per prompt', w: 'model calls per prompt', f: per1, one: (p) => p.autonomy },
  { g: 'Agent runs', k: 'longest', l: 'Longest run in steps', w: 'steps in the longest run', f: nf, fix: 0.5, one: (p) => p.runs?.longest },
  { g: 'Timing', k: 'gap', l: 'Time between prompts', w: 'between prompts', f: dur, one: (p, t) => t?.gap },
  { g: 'Timing', k: 'ahead', l: 'Typed while agent worked', w: 'of prompts typed while the agent worked', s: 1, k1: 1, one: (p, t) => rt(t, 'queued') },
  { g: 'Timing', k: 'stops', l: 'Stopped the agent', w: 'of prompts stopped mid-run', s: 1, k1: 1, one: (p, t) => rt(t, 'interrupt') },
  { g: 'Timing', k: 'days', l: 'Active days per person', w: 'days with prompts, per person', f: nf, one: (p) => p.activeDays },
  { g: 'Approvals', k: 'ok', l: 'Agent asked for OK', w: 'OK requests per prompt', f: per2, one: (p) => p.asks / pr$(p) },
  { g: 'Approvals', k: 'no', l: 'Said no', w: 'of OK requests refused', s: 1, one: (p) => (p.asks ? p.rejects / p.asks : null) },
  { g: 'Approvals', k: 'auto', l: 'Steps approved automatically', w: 'of tool steps ran without asking', s: 1, one: (p) => (p.decisions ? Math.max(0, 1 - p.asks / p.decisions) : null) },
  { g: 'Approvals', k: 'plan', l: 'Started in plan mode', w: 'of prompts started in plan mode', s: 1, k1: 1, one: (p, t) => rt(t, 'plan') },
  { g: 'Features', k: 'at', l: '@ files attached', w: '@ files per prompt', f: per2, one: (p) => (p.features?.mentions || 0) / pr$(p) },
  { g: 'Features', k: 'slash', l: 'Slash commands', w: 'of prompts are a slash command', s: 1, k1: 1, one: (p, t) => rt(t, 'command') },
  { g: 'Features', k: 'image', l: 'Images attached', w: 'of prompts include an image', s: 1, k1: 1, one: (p, t) => rt(t, 'image') },
  { g: 'Features', k: 'sub', l: 'Subagents per prompt', w: 'subagents per prompt', f: per2, one: (p) => (p.features?.subagents || 0) / pr$(p) },
  { g: 'Features', k: 'mcp', l: 'MCP tool calls per prompt', w: 'MCP tool calls per prompt', f: per2, one: (p) => (p.features?.mcp || 0) / pr$(p) },
  { g: 'Features', k: 'web', l: 'Web searches per prompt', w: 'web searches and fetches per prompt', f: per2, one: (p) => (p.features?.web || 0) / pr$(p) },
  { g: 'Features', k: 'edits', l: 'File edits per prompt', w: 'file edits per prompt', f: per2, one: (p) => (p.features?.edits || 0) / pr$(p) },
  { g: 'Features', k: 'skills', l: 'Skills per prompt', w: 'skills used per prompt', f: per2, one: (p) => (p.features?.skills || 0) / pr$(p) },
  { g: 'Features', k: 'sched', l: 'Scheduled prompts', w: 'of prompts ran on a schedule', s: 1, k1: 1, one: (p, t) => rt(t, 'scheduled') },
  { g: 'Cost & code', k: 'cost', l: 'Cost per prompt', w: 'per prompt at API prices', f: money, one: (p) => (p.cost || 0) / pr$(p) },
  { g: 'Cost & code', k: 'costPlan', l: 'Cost per plan-mode prompt', w: 'per prompt started in plan mode', f: money, k1: 1, one: (p, t) => (t?.cost?.plan[1] ? t.cost.plan[0] / t.cost.plan[1] : null) },
  { g: 'Cost & code', k: 'costOther', l: 'Cost per other prompt', w: 'per prompt not in plan mode', f: money, k1: 1, one: (p, t) => (t?.cost?.other[1] ? t.cost.other[0] / t.cost.other[1] : null) },
  { g: 'Cost & code', k: 'costChat', l: 'Cost per chat', w: 'per chat at API prices', f: money, one: (p) => (p.sessions ? (p.cost || 0) / p.sessions : null) },
  { g: 'Cost & code', k: 'cost100', l: 'Cost per 100 lines added', w: 'per 100 lines of code added', f: money, one: (p) => (p.output?.added ? ((p.cost || 0) / p.output.added) * 100 : null) },
  { g: 'Cost & code', k: 'lines', l: 'Lines added per prompt', w: 'lines added per prompt', f: nf, one: (p) => (p.output?.added || 0) / pr$(p) },
  { g: 'Cost & code', k: 'removed', l: 'Lines removed per prompt', w: 'lines removed per prompt', f: nf, one: (p) => (p.output?.removed || 0) / pr$(p) },
  { g: 'Cost & code', k: 'tokens', l: 'Tokens per prompt', w: 'tokens per prompt, cache reads included', f: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : fmtLen(Math.round(v))), one: (p) => (p.tokens || 0) / pr$(p) },
  { g: 'Cost & code', k: 'cache', l: 'Tokens read from cache', w: 'of input tokens came from cache', s: 1, one: (p) => p.cacheHit },
  { g: 'Cost & code', k: 'high', l: 'Run at high effort', w: 'of model calls at high effort or more', s: 1, one: (p) => { const e = p.effort || {}, t = sum(Object.values(e)); return t ? ((e.high || 0) + (e.xhigh || 0) + (e.max || 0)) / t : null; } },
];
const GI = (b) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">${b}</svg>`;
const GROUPS = [
  ['Prompts', 'var(--s1)', '#fff', GI('<path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" opacity=".35"/><rect x="6" y="8" width="12" height="2.2" rx="1.1"/><rect x="6" y="12" width="7" height="2.2" rx="1.1"/>')],
  ['Agent runs', 'var(--s7)', '#fff', GI('<rect x="2" y="15" width="6" height="6" rx="1.6" opacity=".45"/><rect x="9" y="9" width="6" height="12" rx="1.6" opacity=".7"/><rect x="16" y="3" width="6" height="18" rx="1.6"/>')],
  ['Timing', 'var(--s4)', 'var(--ink)', GI('<circle cx="12" cy="12" r="10" opacity=".35"/><path d="M12 6.5v6l4 2.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>')],
  ['Approvals', 'var(--s3)', '#fff', GI('<circle cx="12" cy="12" r="10" opacity=".35"/><path d="M7.5 12.4l3 3 6-6.4" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>')],
  ['Features', 'var(--s5)', '#fff', GI('<path d="M12 2l2.4 6.2L21 9.5l-5 4.4 1.5 6.6L12 17l-5.5 3.5L8 13.9 3 9.5l6.6-1.3z"/>')],
  ['Cost & code', 'var(--s8)', '#fff', GI('<circle cx="12" cy="12" r="10" opacity=".35"/><path d="M14.8 8.6c-.6-.8-1.6-1.2-2.8-1.2-1.6 0-2.8.8-2.8 2.1 0 3 5.8 1.6 5.8 4.6 0 1.3-1.3 2.2-3 2.2-1.3 0-2.4-.5-3-1.4M12 5.4v13.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>')],
];
const gOf = (name) => GROUPS.find((g) => g[0] === name) || GROUPS[0];
const fmt = (v, x = v.v) => (x == null ? '—' : v.s ? pct(x) : v.f(x));
const pModel = (team) => {
  const T = team.promptTraits || {}, P = (team.people || []).filter((p) => p.prompts > 0), S = (f) => sum(P.map((p) => f(p) || 0)), byT = new Map(T.byPerson || []);
  const pr = S((p) => p.prompts), tk = S((p) => p.tokens), eff = {};
  for (const p of P) for (const [k, n] of Object.entries(p.effort || {})) eff[k] = (eff[k] || 0) + n;
  const all = { prompts: pr, sessions: S((p) => p.sessions), toolsPerPrompt: pr ? S((p) => p.tools) / pr : null, medianWait: team.headline?.medianWait ?? null,
    autonomy: pr ? S((p) => (p.autonomy || 0) * p.prompts) / pr : null, activeDays: P.length ? S((p) => p.activeDays) / P.length : null, decisions: S((p) => p.decisions),
    runs: { longest: Math.max(0, ...P.map((p) => p.runs?.longest || 0)), prompts: S((p) => p.runs?.prompts), long: S((p) => p.runs?.long), chat: S((p) => p.runs?.chat), smooth: S((p) => p.runs?.smooth) },
    asks: S((p) => p.asks), rejects: S((p) => p.rejects), tokens: tk, cacheHit: tk ? S((p) => (p.cacheHit || 0) * (p.tokens || 0)) / tk : null, effort: eff,
    features: { mentions: S((p) => p.features?.mentions), subagents: S((p) => p.features?.subagents), mcp: S((p) => p.features?.mcp), web: S((p) => p.features?.web), edits: S((p) => p.features?.edits), skills: S((p) => p.features?.skills) },
    output: { added: S((p) => p.output?.added), removed: S((p) => p.output?.removed) }, cost: S((p) => p.cost) };
  const vals = PV.filter((d) => !d.k1 || T.known).map((d) => {
    const v = d.one(all, T), by = P.map((p) => [p.user_key, d.one(p, byT.get(p.user_key))]).filter(([, x]) => x != null && Number.isFinite(x));
    const top = Math.max(v || 0, ...by.map(([, x]) => x), 1e-9);
    return { ...d, v, by, bw: v == null ? 0 : d.s ? Math.min(1, v) : d.fix ?? v / top };
  });
  return { pr, by: Object.fromEntries(vals.map((x) => [x.k, x])), groups: GROUPS.map(([g]) => ({ g, vals: vals.filter((x) => x.g === g) })).filter((x) => x.vals.length) };
};
const P_DEF = 'Approvals';
let pPick = null;
const pTab = (g) => `${gOf(g)[3]}<span>${esc(g)}</span>`;
const pBar = (v) => `<div class="pw-lb pk pl-b" data-v="${v.k}" style="--c:${gOf(v.g)[1]};--w:${Math.max(2, v.bw * 100)}%"><b>${v.l}</b><em>${fmt(v)}</em></div>`;
const prompts = {
  html({ team, period, size }) {
    const M = pModel(team);
    if (!M.pr || !M.groups.length) return none('prompts', 'Prompting', period, '—', '', size);
    const d = Math.max(0, M.groups.findIndex((x) => x.g === (pPick || P_DEF))), [, c0, o0] = gOf(M.groups[d].g);
    const tabs = size === 's'
      ? `<button class="pl6-st" data-step="-1" aria-label="Previous">‹</button><span class="pl6-now" style="--c:${c0};--o:${o0}">${pTab(M.groups[d].g)}</span><button class="pl6-st" data-step="1" aria-label="Next">›</button>`
      : M.groups.map((x, i) => { const [, c, o] = gOf(x.g); return `<button data-gi="${i}" style="--c:${c};--o:${o}" title="${esc(x.g)}"${i === d ? ' class="on"' : ''}>${pTab(x.g)}</button>`; }).join('');
    const lists = M.groups.map((x, i) => `<div class="pl6-b pw8" data-gi="${i}"${i === d ? '' : ' hidden'}>${x.vals.map(pBar).join('')}</div>`).join('');
    return shell('prompts', '', '', `${big(M.pr)}<span class="pl-u">prompts</span>${size === 's' ? '' : `<span class="cr-per">${perH(period)}</span>`}`, '', `<div class="pl6-c">${tabs}</div>${lists}`, '', size);
  },
  draw(card, ctx, { hover } = {}) {
    anim(card, 'prompts');
    const M = pModel(ctx.team); if (!M.groups.length) return;
    if (hover) for (const el of card.querySelectorAll('[data-v]')) { const v = M.by[el.dataset.v]; if (v) hover(el, () => ptt(esc(v.l), fmt(v), `${esc(v.w)} · ${perOf(ctx)}`, who(ctx, v.by, (x) => fmt(v, x)))); }
    const more = (el) => { el.classList.toggle('can', el.scrollHeight > el.clientHeight + 1); el.classList.toggle('more', el.scrollTop + el.clientHeight < el.scrollHeight - 2); };
    const show = (gi) => {
      card.dataset.gi = gi; pPick = M.groups[gi].g;
      for (const el of card.querySelectorAll('.pl6-c [data-gi]')) el.classList.toggle('on', +el.dataset.gi === gi);
      for (const el of card.querySelectorAll('.pl6-b')) { el.hidden = +el.dataset.gi !== gi; more(el); }
      const now = card.querySelector('.pl6-now'); if (now) { const [g, c, o] = gOf(M.groups[gi].g); now.style.setProperty('--c', c); now.style.setProperty('--o', o); now.innerHTML = pTab(g); }
    };
    for (const el of card.querySelectorAll('.pl6-b')) el.addEventListener('scroll', () => more(el), { passive: true });
    for (const el of card.querySelectorAll('.pl6-c button')) el.addEventListener('click', () => show(el.dataset.gi != null ? +el.dataset.gi : (+card.dataset.gi + +el.dataset.step + M.groups.length) % M.groups.length));
    show(Math.max(0, M.groups.findIndex((x) => x.g === (pPick || P_DEF))));
  },
};

const code = {
  html(ctx) {
    const { team, period, size } = ctx;
    if (!team.codeLines) return shell('code', 'Code', period, '…', '', plotBox(40, 'bleed'), '', size);
    const C = cdData(ctx); if (!C.a && !C.r) return none('code', 'Code', period, '—', '', size);
    const head = size === 's' ? `<span class="cd-ad">${sgn(C.a, '+')}</span><span class="pl-u">lines</span>` : `<span class="cd-ad">${sgn(C.a, '+')}</span><span class="cd-rm">${sgn(C.r, '−')}</span><span class="pl-u">lines</span><span class="cr-per">${perH(period)}</span>`;
    return shell('code', 'Code', period, head, '', plotBox(40, 'bleed'), '', size).replace('class="card cr ', 'class="card cr tk-card ');
  },
  draw(card, ctx, opt) { const C = ctx.team.codeLines && cdData(ctx); if (C) cdPlot(card, ctx, opt?.hover, C); },
};

const FAM = [[/opus/i, 'Opus', 'var(--s1)'], [/sonnet/i, 'Sonnet', 'var(--s4)'], [/haiku/i, 'Haiku', 'var(--s3)'], [/gpt|codex|o\d/i, 'GPT', 'var(--s7)']];
const modelName = (m) => { const f = FAM.find(([r]) => r.test(m)); const v = (String(m).match(/(\d+)-(\d+)/) || []).slice(1).join('.'); return f ? [`${f[1]}${v ? ` ${v}` : ''}`, f[2]] : [String(m), 'var(--k-other)']; };
const mdMark = (m) => `<span class="md-ag">${globalThis.PuddleAgents?.mark(/gpt|codex|o\d/i.test(m) ? 'codex' : 'claude-code', 12) || ''}</span>`;
const EFF = { low: 'var(--seq2)', medium: 'var(--seq3)', high: 'var(--seq4)', xhigh: 'var(--seq5)', max: 'var(--seq6)' };
const APPC = ['var(--s1)', 'var(--s3)', 'var(--s4)', 'var(--s7)', 'var(--s5)'];
const APPN = { cli: 'Terminal', 'claude-desktop': 'Desktop app', 'claude-vscode': 'VS Code', 'sdk-ts': 'Scripts', 'sdk-py': 'Scripts', 'sdk-cli': 'Scripts' };
const appName = (c) => { if (APPN[c]) return APPN[c]; const k = c && globalThis.PuddleAgents?.client(c); if (!k || k.unknown || /^unknown$/i.test(c)) return 'Other'; return k.label[0].toUpperCase() + k.label.slice(1); };
const seg = (list) => { const t = sum(list.map((x) => x[1])); return `<em class="tw-seg">${list.map(([l, v, c]) => `<i style="flex:${v};background:${c}" data-tl="${esc(l)}">${pc(v, t) >= 22 ? `<span data-n="${l.split(' ')[0].length}">${esc(l.split(' ')[0])}</span>` : ''}</i>`).join('')}</em>`; };

const models = {
  mix(team) {
    const m = new Map(), e = {}, a = new Map();
    for (const p of team.people) {
      for (const x of p.models || []) { const [n, c] = modelName(x.model); const o = m.get(n) || m.set(n, { n, c, v: 0, who: new Map() }).get(n); o.v += x.tokens || 0; o.who.set(p.user_key, (o.who.get(p.user_key) || 0) + (x.tokens || 0)); }
      for (const [k, v] of Object.entries(p.effort || {})) e[k] = (e[k] || 0) + v;
      for (const x of p.clients || []) { const n = appName(x.client); a.set(n, (a.get(n) || 0) + (x.sessions || 0)); }
    }
    const ms = [...m.values()].sort((x, y) => y.v - x.v);
    const es = Object.keys(EFF).filter((k) => e[k]).map((k) => [k[0].toUpperCase() + k.slice(1), e[k], EFF[k]]);
    const as = [...a].sort((x, y) => (x[0] === 'Other') - (y[0] === 'Other') || y[1] - x[1]).map(([n, v], i) => [n, v, n === 'Other' ? 'var(--k-other)' : APPC[i] || 'var(--k-other)']);
    return { ms, es, as };
  },
  html({ team, period, size }) {
    const { ms, es, as } = models.mix(team), tot = sum(ms.map((x) => x.v));
    if (!tot) return none('models', 'Models', period, '—', '', size);
    const top = ms[0], line = `${pc(top.v, tot)}% of tokens`, mlist = ms.map((x) => [x.n, x.v, x.c]);
    if (size === 's') return shell('models', '', period, esc(top.n), line, kbar(ms.slice(0, 4).map((x) => [x.n, x.v, x.c, tot])), '', size);
    const rows = [['Model', mlist], ['Effort', es], ['App', as]].filter(([, l]) => l.length).map(([k, l]) => row(`data-k="${k}"`, k, null, seg(l), '')).join('');
    const ppl = size === 'l' ? team.people.filter((p) => p.models?.length).sort((x, y) => (y.tokens || 0) - (x.tokens || 0)).slice(0, 6).map((p) => row(`data-u="${esc(p.user_key)}"`, (p.name || '').split(' ')[0], null, seg(p.models.map((x) => { const [n, c] = modelName(x.model); return [n, x.tokens || 0, c]; })), '')).join('') : '';
    return shell('models', '', period, esc(top.n), line, `<div class="tw-rows tw-mix">${rows}${ppl ? `<p class="cr-sub">By person</p>${ppl}` : ''}</div>`, '', size);
  },
  draw(card, ctx, { hover }) {
    const { ms, es, as } = models.mix(ctx.team), all = [...ms.map((x) => [x.n, x.v, x.c, ms]), ...es.map((x) => [...x, es]), ...as.map((x) => [...x, as])];
    fitDraw(card, 'models');
    if (!hover) return;
    for (const i of card.querySelectorAll('[data-tl]')) {
      const u = i.closest('[data-u]')?.dataset.u, l = i.dataset.tl;
      hover(i, () => {
        if (u) {
          const p = ctx.team.people.find((x) => x.user_key === u), t = sum(p.models.map((x) => x.tokens || 0)), mx = Math.max(1, ...p.models.map((x) => x.tokens || 0));
          return ptt(`${face(ctx, u)}${esc(ctx.nameOf(u))}`, `${big(t)}<span class="pl-u">tokens</span>`, perOf(ctx), [...p.models].sort((a, b) => (b.tokens || 0) - (a.tokens || 0)).map((x) => { const [n, c] = modelName(x.model); return { c, w: (x.tokens || 0) / mx, n: `${mdMark(x.model)}${esc(n)}`, v: `${pc(x.tokens, t)}%` }; }));
        }
        const hit = all.find((x) => x[0] === l), t = sum(hit[3].map((x) => x.v ?? x[1])), v = hit[1], k = i.closest('[data-k]')?.dataset.k;
        const m = ms.find((x) => x.n === l), ppl = ctx.team.people;
        const [unit, by] = k === 'App' ? ['chats', ppl.map((p) => [p.user_key, sum((p.clients || []).filter((c) => appName(c.client) === l).map((c) => c.sessions || 0))])]
          : k === 'Effort' ? ['requests', ppl.map((p) => [p.user_key, p.effort?.[l.toLowerCase()] || 0])]
          : ['tokens', m ? [...m.who] : []];
        const mk = k === 'Model' && m ? mdMark(l) : '';
        return ptt(`${mk}${esc(l)}`, `${pc(v, t)}%`, `<span>${big(v)} of ${big(t)} ${unit}</span><span>${perOf(ctx)}</span>`, who(ctx, by.filter(([, x]) => x > 0), (x) => `${big(x)} ${unit}`));
      });
    }
  },
};

const BUILTIN = new Set(['general-purpose', 'Explore', 'Plan', 'statusline-setup', 'output-style-setup', 'claude-code-guide']);
const KIND = { skills: ['Skill', 'var(--s1)'], mcp: ['Connector', 'var(--s4)'], subagents: ['Subagent', 'var(--s7)'], plugins: ['Plugin', 'var(--s3)'] };
const plugins = {
  list(team) {
    const m = new Map(), n = team.people.length;
    for (const p of team.people) for (const [k, l] of Object.entries(p.featureNames || {})) if (KIND[k]) for (const x of l || []) if (!(k === 'subagents' && BUILTIN.has(x.label))) {
      const o = m.get(x.label) || m.set(x.label, { k, label: x.label, uses: 0, who: [], agents: [], by: {} }).get(x.label);
      if (k === 'plugins') o.k = k;
      if (x.agent && !o.agents.includes(x.agent)) o.agents.push(x.agent);
      o.uses += x.n || 0; o.by[p.user_key] = (o.by[p.user_key] || 0) + (x.n || 0); if (!o.who.includes(p.user_key)) o.who.push(p.user_key);
    }
    return { n, list: [...m.values()].sort((a, b) => b.who.length - a.who.length || b.uses - a.uses) };
  },
  html(ctx) {
    const { team, period, size } = ctx;
    if (!team.people.some((p) => p.featureNames)) return shell('plugins', 'Plugins', period, '…', '', '', '', size);
    const D = pgData(ctx);
    if (!D.all.length) return none('plugins', 'Plugins', period, '—', '', size);
    return shell('plugins', 'Plugins', period, pgHead(D, size, period), '', `<button class="pg-hide" type="button" title="Hide extensions" aria-label="Hide extensions">${PG_EYE}</button><div class="pg-box"></div>`, '', size).replace('class="card cr ', 'class="card cr tk-card ');
  },
  draw(card, ctx, opt) {
    const el = card.querySelector('.pg-box'); if (!el) return;
    const hover = opt?.hover, D = pgData(ctx), s = sz(card), edit = card.classList.contains('pg-edit');
    const big$ = card.querySelector('.cr-big'); if (big$) big$.innerHTML = pgHead(D, s, ctx.period);
    const W = el.clientWidth || 300, H = el.clientHeight || 200, strip = edit ? 30 : 0;
    const T = pgFit(D.used, W, H - strip);
    const marks = (x) => x.agents.map((a) => globalThis.PuddleAgents?.mark(a, 13, true) || '').join('');
    const chip = (x, act) => `<i class="pg-chip${act === 'show' ? ' pg-back' : ''}" data-l="${esc(x.label)}" data-act="${act}">${esc(x.label)}${act ? `<b>${act === 'show' ? '↺' : '×'}</b>` : ''}</i>`;
    el.innerHTML = `${T.map((t) => { const roomy = t.w > 58 && t.h > 38; return `<div class="pg-tt${roomy ? '' : ' pg-tiny'}${t.it.rest ? ' pg-more' : ''}" data-l="${esc(t.it.label)}" style="left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;--c:${t.it.c}">${roomy ? `<b>${esc(t.it.label)}</b><em>${big(t.it.uses)}</em><span class="pg-ag">${marks(t.it)}</span>${t.it.rest ? '' : `<button class="pg-x" type="button" data-l="${esc(t.it.label)}" aria-label="Hide ${esc(t.it.label)}">×</button>`}` : ''}</div>`; }).join('')}${strip ? `<div class="pg-idle" style="height:${strip}px">${edit ? `${D.hid.length ? `<span>Hidden</span>${D.hid.map((x) => chip(x, 'show')).join('')}` : '<span>Tap a tile to hide it</span>'}${D.idle.length ? `<span>Never used</span>${D.idle.map((x) => chip(x, 'hide')).join('')}` : ''}` : ''}</div>` : ''}`;
    const again = () => plugins.draw(card, ctx, opt);
    const btn = card.querySelector('.pg-hide');
    if (btn && !btn.dataset.on) { btn.dataset.on = 1; btn.addEventListener('click', () => { card.classList.toggle('pg-edit'); btn.classList.toggle('on', card.classList.contains('pg-edit')); again(); }); }
    for (const x of el.querySelectorAll('.pg-x')) x.addEventListener('click', (e) => { e.stopPropagation(); pgSetHidden(x.dataset.l, true); again(); });
    if (edit) for (const t of el.querySelectorAll('.pg-tt:not(.pg-more)')) t.addEventListener('click', () => { pgSetHidden(t.dataset.l, true); again(); });
    for (const c of el.querySelectorAll('.pg-chip[data-act="show"], .pg-chip[data-act="hide"]')) c.addEventListener('click', () => { pgSetHidden(c.dataset.l, c.dataset.act === 'hide'); again(); });
    if (hover) for (const t of el.querySelectorAll('[data-l]:not(button)')) {
      const x = D.all.find((y) => y.label === t.dataset.l), more = T.find((m) => m.it.rest && m.it.label === t.dataset.l)?.it;
      if (x) hover(t, () => pgTip(ctx, x));
      else if (more) hover(t, () => ptt(esc(more.label), `${big(more.uses)}<span class="pl-u">tool calls</span>`, '', more.rest.slice(0, 10).map((r) => ({ c: r.c, w: r.uses / Math.max(1, more.rest[0].uses), n: esc(r.label), v: nf(r.uses) }))));
    }
    anim(card, 'plugins');
    keep(el, again);
  },
};

const TT = [
  { k: 'read', l: 'Cache read tokens', s: 'Cache read', d: 'context read back from the prompt cache', c: 'var(--s3)' },
  { k: 'write', l: 'Cache creation tokens', s: 'Cache creation', d: 'context written to the prompt cache', c: 'var(--s4)' },
  { k: 'fresh', l: 'Input tokens', s: 'Input', d: 'input not read from or written to the cache', c: 'var(--s1)' },
  { k: 'reply', l: 'Output tokens', s: 'Output', d: 'what the model wrote, thinking not included', c: 'var(--s7)' },
  { k: 'thinking', l: 'Thinking tokens', s: 'Thinking', d: 'reasoning before the answer, billed as output', c: 'var(--s5)' },
];
const tkSplit = (m) => {
  const o = m.tok.output || 0, th = Math.min(o, m.tok.thinking || 0), oc = m.cost.output || 0;
  const tok = { read: m.tok.read || 0, write: m.tok.write || 0, fresh: m.tok.fresh || 0, reply: o - th, thinking: th };
  const cost = { read: m.cost.read || 0, write: m.cost.write || 0, fresh: m.cost.fresh || 0, reply: o ? (oc * (o - th)) / o : 0, thinking: o ? (oc * th) / o : 0 };
  const T = sum(Object.values(tok)), C = sum(Object.values(cost));
  return { tok, cost, T, C, calls: m.calls || 0 };
};
const tkPct = (v) => (v > 0 && v < 0.01 ? '<1%' : pct(v));
const tkSeg = (X, key) => TT.map((t) => { const v = X[key][t.k] / Math.max(1e-9, key === 'tok' ? X.T : X.C), amt = key === 'tok' ? big(X.tok[t.k]) : money(X.cost[t.k]); return v > 0 ? `<i data-t="${t.k}" data-s="${v}" style="flex:${v * 100} 1 0;--c:${t.c}"><span class="tk-r"><em>${amt}</em><b>${t.s} · ${tkPct(v)}</b></span><span class="tk-o"><em>${amt}</em><b>${t.s} · ${tkPct(v)}</b></span></i>` : ''; }).join('');

const tokens = {
  html({ team, period, size }) {
    const m = team.tokenMix, X = m && tkSplit(m);
    if (!X?.T) return none('tokens', 'Tokens', period, '—', '', size);
    const body = `<div class="tk1"><p data-row="tok">Tokens</p><div class="tk-bar">${tkSeg(X, 'tok')}</div><p data-row="cost">Cost</p><div class="tk-bar">${tkSeg(X, 'cost')}</div></div>`;
    return shell('tokens', '', '', `${big(X.T)}<span class="pl-u">tokens</span>${size === 's' ? '' : `<span class="cr-per">${perH(period)}</span>`}`, size === 'l' ? `${money(X.C)} at API prices` : '', body, '', size).replace('class="card cr ', 'class="card cr tk-card ');
  },
  draw(card) { dock(card); },
};
const dock = (card) => {
    const box = card.querySelector('.tk1'), bars = [...card.querySelectorAll('.tk-bar')], MIN = 24, GAP = 2;
    const restOf = (bar) => {
      const els = [...bar.querySelectorAll('i')], sh = els.map((el) => +el.dataset.s), avail = bar.clientWidth - GAP * (els.length - 1), w = sh.map(() => 0), fixed = new Set();
      for (let pass = 0; pass < els.length; pass++) {
        const free = sh.reduce((t, v, i) => t + (fixed.has(i) ? 0 : v), 0), room = avail - MIN * fixed.size; let again = false;
        sh.forEach((v, i) => { if (fixed.has(i)) { w[i] = MIN; return; } w[i] = (v / Math.max(1e-12, free)) * room; if (w[i] < MIN) { fixed.add(i); again = true; } });
        if (!again) break;
      }
      return { els, w };
    };
    const place = (els, w) => els.forEach((el, i) => { el.style.flex = `0 0 ${w[i]}px`; });
    const label = (bar) => { for (const el of bar.querySelectorAll('i')) { el.classList.remove('sm'); if (!el.classList.contains('on') && el.querySelector('.tk-r').offsetWidth > el.getBoundingClientRect().width - 16) el.classList.add('sm'); } };
    const settle = () => { for (const bar of bars) { const { els, w } = restOf(bar); place(els, w); label(bar); } };
    let act = null;
    const openIn = (bar, k, x) => {
      const { els, w } = restOf(bar), i = els.findIndex((el) => el.dataset.t === k);
      for (const el of els) el.classList.toggle('on', el.dataset.t === k);
      if (i < 0) { place(els, w); label(bar); return; }
      const el = els[i], br = bar.getBoundingClientRect(), need = el.querySelector('.tk-o').offsetWidth + 28;
      const slack = w.map((v, j) => (j === i ? 0 : Math.max(0, v - MIN))), sL = slack.slice(0, i).reduce((t, v) => t + v, 0), sR = slack.slice(i + 1).reduce((t, v) => t + v, 0);
      const W = Math.min(Math.max(w[i], need), w[i] + sL + sR), d = W - w[i];
      const L = w.slice(0, i).reduce((t, v) => t + v + GAP, 0), cur = el.getBoundingClientRect(), px = x == null ? L + w[i] / 2 : x - br.left;
      const p = x == null || cur.width <= 0 ? 0.5 : Math.min(1, Math.max(0, (x - cur.left) / cur.width));
      let tl = L + p * W - px; tl = Math.min(sL, Math.max(d - sR, tl)); tl = Math.min(d, Math.max(0, tl)); const tr = d - tl;
      const nw = w.map((v, j) => (j === i ? W : j < i ? v - (sL ? (slack[j] / sL) * tl : 0) : v - (sR ? (slack[j] / sR) * tr : 0)));
      place(els, nw); label(bar);
    };
    const open = (k, bar0, x) => {
      act = k; box?.classList.toggle('hov', Boolean(k));
      for (const bar of bars) openIn(bar, k, bar === bar0 ? x : null);
    };
    const pick = (e) => {
      const bar = bars.reduce((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.abs(e.clientY - (rb.top + rb.bottom) / 2) < Math.abs(e.clientY - (ra.top + ra.bottom) / 2) ? b : a; });
      let best = null, bd = Infinity;
      for (const el of bar.querySelectorAll('i')) { const r = el.getBoundingClientRect(), d = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0; if (d < bd) { bd = d; best = el.dataset.t; } }
      if (best !== act) open(best, bar, e.clientX);
    };
    if (box) { box.addEventListener('pointermove', pick); box.addEventListener('pointerdown', pick); box.addEventListener('pointerleave', () => { act = null; box.classList.remove('hov'); for (const el of box.querySelectorAll('i')) el.classList.remove('on'); settle(); }); }
    settle(); keep(box || card, () => { if (!act) settle(); });
};
const sgn = (v, m) => `${m}${big(v)}`;
const cdPair = (a, rm) => `<span class="cd-ad">${sgn(a, '+')}</span> <span class="cd-rm">${sgn(rm, '−')}</span>`;
const cdData = (ctx) => {
  const team = ctx.team, pl = team.codeLines; if (!pl) return null;
  const order = (team.projectTime || []).slice(0, 10).map((x) => x.name);
  const used = new Set(pl.map((x) => order.indexOf(x.name)).filter((j) => j >= 0 && j < PROJ.length));
  const projects = pl.map((x) => { let j = order.indexOf(x.name); if (x.name !== 'Other' && !(j >= 0 && j < PROJ.length)) { j = PROJ.findIndex((_, q) => !used.has(q)); used.add(j); } return { ...x, short: x.name.split('/').pop(), fresh: Boolean(x.first), c: x.name === 'Other' || j < 0 ? 'var(--k-other)' : projColor(j) }; });
  const days = buckets(ctx.win).map((b) => ({ b, ps: projects.map((x) => { const ds = x.days.filter((d) => b.days.includes(d.day)); return { x, a: sum(ds.map((d) => d.added)), r: sum(ds.map((d) => d.removed)) }; }) })).map((d) => ({ ...d, a: sum(d.ps.map((y) => y.a)), r: sum(d.ps.map((y) => y.r)) }));
  return { projects, days, a: sum(projects.map((x) => x.added)), r: sum(projects.map((x) => x.removed)) };
};
const cdRun = (vs) => { let r = 0; return [0, ...vs.map((v) => (r += v))]; };
const cdCtx = document.createElement('canvas').getContext('2d');
const cdPlot = (card, ctx, hover, C) => {
  const b = box(card); if (!b) return;
  const s = sz(card), ends = s !== 's', n = C.days.length;
  const S = C.projects.map((x, i) => ({ l: x.short, c: x.c, p: i, fresh: x.fresh, r: x.removed, v: cdRun(C.days.map((d) => d.ps[i].a)), rv: cdRun(C.days.map((d) => d.ps[i].r)) }));
  const H = b.H, top = 10, bot = ends ? 6 : 2, mx = Math.max(1, ...S.flatMap((x) => x.v));
  const rs = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16, ff = getComputedStyle(card).fontFamily, mw = (t, f) => { cdCtx.font = `${f.replace(/(\d+)px/, (m, v) => `${v * rs}px`)} ${ff}`; return cdCtx.measureText(t).width; };
  const lab = ends ? S.map((x) => { const a = sgn(x.v.at(-1), '+'), rm = sgn(x.r, '−'), w1 = mw(a, '900 12px') + 5 + mw(rm, '700 12px'); let nm = x.l; while (nm.length > 4 && mw(nm, '700 11px') > Math.max(w1, b.W * 0.22)) nm = nm.slice(0, -1); const nm2 = nm === x.l ? nm : `${nm.slice(0, -1)}…`; return { a, rm, nm: nm2, w: Math.max(w1, mw(nm2, '700 11px') + (x.fresh ? 34 : 0)) }; }) : [];
  const PW = b.W - (ends ? 30 + Math.max(...lab.map((o) => o.w)) : 0);
  const X = (i) => (i / n) * PW, Y = (v) => top + ((mx - v) / mx) * (H - top - bot);
  const curve = (vs, from = 0) => { const pts = vs.map((v, i) => [X(i), Y(v)]).slice(from); return pts.reduce((d, [x, y], i) => { if (!i) return `M${x},${y}`; const [xa, ya] = pts[i - 1], cx = (xa + x) / 2; return `${d} C${cx},${ya} ${cx},${y} ${x},${y}`; }, ''); };
  let out = '';
  S.forEach((x, k) => {
    const j0 = x.fresh ? Math.max(0, x.v.findIndex((v) => v > 0) - 1) : 0;
    if (x.fresh && ends) out += `<rect class="cd-l" data-k="${k}" x="${Math.max(5.25, X(j0)) - 4.5}" y="${Y(0) - 4.5}" width="9" height="9" rx="1.5" fill="${x.c}" stroke="var(--surface)" stroke-width="1.5"/>`;
    out += `<path class="cd-l" data-k="${k}" d="${curve(x.v, j0)}" fill="none" stroke="${x.c}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  });
  if (ends) {
    const gap = 35 * rs, room = Math.max(1, Math.floor((H - 10) / gap)), keep = new Set(S.map((x, k) => [x.l === 'Other' ? -1 : x.v.at(-1), k]).sort((a, z) => z[0] - a[0]).slice(0, room).map(([, k]) => k));
    const ys = S.map((x, k) => ({ k, y: Y(x.v.at(-1)) })).filter((o) => keep.has(o.k)).sort((a, z) => a.y - z.y);
    const pd = [...card.querySelectorAll('.cr-pd')].find((x) => x.offsetParent), clear = pd ? Math.min(H - 26, Math.max(12, pd.getBoundingClientRect().bottom - b.el.getBoundingClientRect().top + 14 * rs)) : 12;
    const fit = Math.max(1, Math.floor((H - 26 - clear) / gap) + 1); while (ys.length > fit) ys.splice(ys.findIndex((o) => o.k === [...ys].sort((a, z) => S[a.k].v.at(-1) - S[z.k].v.at(-1))[0].k), 1);
    ys.forEach((o, j) => { o.y = Math.max(o.y, j ? ys[j - 1].y + gap : clear); });
    const over = ys.at(-1).y - (H - 26); if (over > 0) for (const o of ys) o.y = Math.max(clear, o.y - over);
    S.forEach((x, k) => { const ly = Y(x.v.at(-1)), o = ys.find((q) => q.k === k), L = lab[k]; out += `<g class="cd-l cd-end" data-k="${k}"><circle cx="${PW}" cy="${ly}" r="4.5" fill="${x.c}"/>${o ? `<path d="M${PW + 6},${ly} L${PW + 10},${o.y - 4}" stroke="${x.c}" stroke-width="2" fill="none"/><text x="${PW + 14}" y="${o.y}"><tspan class="cd-en">${L.a}</tspan><tspan class="cd-er" dx="5">${L.rm}</tspan></text><text class="cd-nm" x="${PW + 14}" y="${o.y + 14}" data-y="${o.y}">${esc(L.nm)}</text>${x.fresh ? `<rect class="cd-new" x="${PW + 17 + mw(L.nm, '700 11px')}" y="${o.y + 4}" width="28" height="13" rx="3" fill="color-mix(in srgb, ${x.c} 65%, var(--ink))"/><text class="cd-newt" x="${PW + 31 + mw(L.nm, '700 11px')}" y="${o.y + 14}">NEW</text>` : ''}` : ''}</g>`; });
  }
  out += `<line class="cr-cross" x1="0" x2="0" y1="0" y2="${H}" visibility="hidden"/>${S.map((x, k) => `<circle class="cd-dot cd-l" data-k="${k}" r="${ends ? 5.5 : 4}" fill="var(--surface)" stroke="${x.c}" stroke-width="${ends ? 4 : 3}" visibility="hidden"/>`).join('')}`;
  paint(b, b.H, out, 'Lines of code added per project over the period');
  anim(card, `code-${s}`);
  const svg = b.el.querySelector('svg'), cross = svg.querySelector('.cr-cross'), dots = [...svg.querySelectorAll('.cd-dot')];
  const marks = [...svg.querySelectorAll('.cd-l')], focus = (k) => { svg.classList.toggle('cd-focus', k != null); for (const el of marks) el.classList.toggle('on', +el.dataset.k === k); };
  if (hover) hover(svg, (e) => {
    const r0 = svg.getBoundingClientRect(), sc = r0.width / b.W, f = Math.min(1, (e.clientX - r0.left) / (PW * sc)), py = (e.clientY - r0.top) / sc;
    const i = Math.max(1, Math.min(n, Math.round(f * n))), d = C.days[i - 1];
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
    dots.forEach((el, k) => { el.setAttribute('cx', Math.max(6, Math.min(b.W - 6, X(i)))); el.setAttribute('cy', Y(S[k].v[i])); el.setAttribute('visibility', 'visible'); });
    const tag = ends && f >= 1 ? marks.find((el) => el.querySelector?.('.cd-nm') && Math.abs(+el.querySelector('.cd-nm').dataset.y + 3 - py) < 15) : null;
    const k = tag ? +tag.dataset.k : S.map((x, j) => [Math.abs(Y(x.v[i]) - py), j]).sort((a, z) => a[0] - z[0])[0][1], x = S[k], y = d.ps[x.p];
    focus(k);
    const per = d.b.days.length > 1 ? 'that week' : 'that day', st = x.fresh ? ` · started ${new Date(C.projects[x.p].first).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : '';
    const mxv = Math.max(1, ...S.map((q) => q.v[i]));
    const rs = [...S].sort((a, z) => z.v[i] - a.v[i]).map((q) => ({ c: q.c, w: q.v[i] / mxv, on: q === x, n: esc(q.l), v: cdPair(q.v[i], q.rv[i]) }));
    return ptt(`${esc(x.l)}${st}`, `${cdPair(x.v[i], x.rv[i])}<span class="pl-u">lines</span>`, `<span>so far, by ${esc(when$(d.b))}</span><span>${per}&nbsp;${cdPair(y.a, y.r)}</span>`, rs);
  });
  svg.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); for (const el of dots) el.setAttribute('visibility', 'hidden'); focus(null); });
  keep(b.el, () => cdPlot(card, ctx, hover, C));
};
const PG_DEMO = {
  'frontend-design': 'Builds polished, distinctive front-end pages and components instead of generic-looking ones, with guidance on type, colour and layout.',
  'claude-api': 'Reference for building on the Claude API: models, prompt caching, tool use, streaming and the Agent SDK.',
  pdf: 'Reads, fills, merges, splits and creates PDF files, including forms and scanned pages.',
  research: 'Runs a multi-step web research pass and writes up the findings with sources.',
  xlsx: 'Opens, edits and builds spreadsheets: formulas, formatting, charts and cleaning messy tables.',
  docx: 'Creates and edits Word documents with tracked changes, comments and templates.',
  linear: 'Reads and updates Linear issues, projects and cycles from the agent.',
  slack: 'Searches Slack and posts messages to channels the team has connected.',
  github: 'Works with GitHub issues, pull requests and reviews without leaving the agent.',
  'agent-protocols': 'A team playbook of engineering skills: specs, planning, test-first building, review and shipping checklists.',
};
const PG_EYE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 12s3.4-6 9-6 9 6 9 6-3.4 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/><path d="M4 20 20 4"/></svg>';
const PG_KEY = 'puddle-hidden-ext', pgTeam = () => new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('team') || 'demo';
const pgHidden = () => { try { return new Set(JSON.parse(localStorage.getItem(PG_KEY) || '{}')[pgTeam()] || []); } catch { return new Set(); } };
const pgSetHidden = (label, on) => { try { const all = JSON.parse(localStorage.getItem(PG_KEY) || '{}'), set = new Set(all[pgTeam()] || []); if (on) set.add(label); else set.delete(label); all[pgTeam()] = [...set]; localStorage.setItem(PG_KEY, JSON.stringify(all)); } catch {} };
const pgData = (ctx) => {
  const { n, list } = plugins.list(ctx.team), hidden = pgHidden();
  const all = list.map((x) => ({ ...x, c: KIND[x.k][1], kind: KIND[x.k][0], desc: x.desc || PG_DEMO[x.label] || '', idle: !x.uses })).sort((a, b) => b.uses - a.uses || b.who.length - a.who.length);
  const vis = all.filter((x) => !hidden.has(x.label));
  return { n, all, used: vis.filter((x) => !x.idle), idle: vis.filter((x) => x.idle), hid: all.filter((x) => hidden.has(x.label)), total: sum(vis.map((x) => x.uses)) };
};
const pgHead = (D, size, period) => (size === 's' ? `${big(D.total)}<span class="pl-u">tool calls</span>` : `${big(D.total)}<span class="pl-u">tool calls</span><span class="cr-per">${perH(period)}</span>`);
const pgTip = (ctx, x) => {
  const ag = x.agents.map((a) => `<span>${globalThis.PuddleAgents?.mark(a, 12) || ''}${a === 'codex' ? 'Codex' : 'Claude Code'}</span>`).join('');
  const ps = [...x.who].sort((a, b) => (x.by[b] || 0) - (x.by[a] || 0)), pm = Math.max(1, ...ps.map((u) => x.by[u] || 0));
  return `<div class="tt pwt pgt"><div class="pwt-hd"><p class="tt-h">${esc(x.label)}</p><p class="pgt-k"><i style="background:${x.c}"></i>${x.kind}</p>${ag ? `<p class="pgt-a">${ag}</p>` : ''}${x.desc ? `<p class="pgt-d">${esc(x.desc)}</p>` : ''}</div>
    <div class="pwt-ps">${ps.map((u) => `<div style="--c:${ctx.colorOf(u)};--w:${((x.by[u] || 0) / pm) * 100}%"><span><i class="pgt-f" style="background:${ctx.colorOf(u)}">${esc((ctx.nameOf(u) || '?')[0])}</i>${esc(ctx.nameOf(u))}</span><b>${x.idle ? 'loaded' : `${nf(x.by[u] || 0)} tool calls`}</b></div>`).join('')}</div></div>`;
};
const pgFit = (used, W, H, min = 24) => {
  for (let keep = used.length; ; keep--) {
    const rest = used.slice(keep), more = rest.length ? [{ label: `${rest.length} more`, c: 'var(--muted)', uses: sum(rest.map((x) => x.uses)), agents: [], rest }] : [];
    const list = [...used.slice(0, keep), ...more], floor = (sum(list.map((x) => x.uses)) * min) / Math.max(1, Math.min(W, H));
    const T = pgSplit(list.map((it) => ({ it, v: it.rest ? Math.max(it.uses, floor) : it.uses })), 0, 0, W, H);
    if (keep <= 1 || T.every((t) => t.w >= min && t.h >= min)) return T;
  }
};
const pgSplit = (items, x, y, w, h, out = []) => {
  if (!items.length) return out;
  if (items.length === 1) { out.push({ ...items[0], x, y, w, h }); return out; }
  const tot = sum(items.map((i) => i.v)); let acc = 0, k = 0;
  while (k < items.length - 1 && acc + items[k].v <= tot / 2) acc += items[k++].v;
  if (!k) { acc = items[0].v; k = 1; }
  const f = acc / tot;
  if (w >= h) { pgSplit(items.slice(0, k), x, y, w * f, h, out); pgSplit(items.slice(k), x + w * f, y, w * (1 - f), h, out); }
  else { pgSplit(items.slice(0, k), x, y, w, h * f, out); pgSplit(items.slice(k), x, y + h * f, w, h * (1 - f), out); }
  return out;
};


const wnData = (ctx) => {
  const bs = buckets(ctx.win), tk = new Date(), today = `${tk.getFullYear()}-${String(tk.getMonth() + 1).padStart(2, '0')}-${String(tk.getDate()).padStart(2, '0')}`;
  const cols = bs.map(() => ({ a: 0, y: 0, who: new Map() })), ix = new Map(bs.flatMap((x, i) => x.days.map((k) => [k, i])));
  for (const p of ctx.team.people) for (const [k, a, y] of p.work?.days || []) { const i = ix.get(k); if (i == null || (!a && !y)) continue; const c = cols[i], w = c.who.get(p.user_key) || { a: 0, y: 0 }; c.a += a || 0; c.y += y || 0; w.a += a || 0; w.y += y || 0; c.who.set(p.user_key, w); }
  const ti = bs.findIndex((x) => x.days.includes(today)), wd = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short' });
  const lab = (i, s) => (i === ti ? (bs[i].days.length > 1 ? 'Now' : 'Today') : bs.length <= 7 ? (s ? wd(bs[i].start)[0] : wd(bs[i].start)) : bs[i].label);
  return { bs, cols, ti, lab, mx: Math.max(60, ...cols.map((c) => Math.max(c.a, c.y))) };
};
const wnTip = (ctx, D, i) => {
  const c = D.cols[i], x = D.bs[i], tl = i === D.ti ? (x.days.length > 1 ? 'This week' : 'Today') : x.days.length > 1 ? `Week of ${x.label}` : new Date(x.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  if (!c.a && !c.y) return ptt(esc(tl), '', 'No agent time');
  const ps = [...c.who].sort((p, q) => q[1].a - p[1].a), pm = Math.max(1, ...ps.map(([, v]) => Math.max(v.a, v.y)));
  return ptt(esc(tl), `${hrs(c.a)}<span class="pl-u">${IC_AG}agent time</span>`, `<span>${IC_TM}${hrs(c.y)} team time</span><span>${ps.length} ${ps.length === 1 ? 'person' : 'people'}</span>`,
    ps.slice(0, 10).map(([u, v]) => ({ c: ctx.colorOf(u), w: v.a / pm, n: `${face(ctx, u)}${esc(ctx.nameOf(u))}`, v: `<span class="wn-v">${IC_AG}${hrs(v.a)}</span><span class="wn-v">${IC_TM}${hrs(v.y)}</span>` })));
};
const cap = (x, y, w, h, fill, extra = '') => (h <= 0 || w <= 0 ? '' : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w / 2, h / 2)}" fill="${fill}"${extra}/>`);
const wnHit = (D, b, slot, horiz) => D.cols.map((_, i) => (horiz ? `<rect data-i="${i}" x="0" y="${i * slot}" width="${b.W}" height="${slot}" fill="transparent"/>` : `<rect data-i="${i}" x="${i * slot}" y="0" width="${slot}" height="${b.H}" fill="transparent"/>`)).join('');
const rr = (x, y, w, h, r, fill, extra = '') => (h <= 0 || w <= 0 ? '' : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(r, w / 2, h / 2)}" fill="${fill}"${extra}/>`);
const tin = (x, y, t, cls, a = 'middle') => `<text x="${x}" y="${y}" text-anchor="${a}" class="${cls}">${t}</text>`;
const wdl = (D, i, s, n) => (i === D.ti ? (D.bs[i].days.length > 1 ? 'NOW' : 'TODAY') : D.bs.length <= 7 ? new Date(D.bs[i].start).toLocaleDateString('en-GB', { weekday: s ? 'narrow' : 'short' }).toUpperCase() : D.bs[i].label.split(' ')[0]);
const fold = (D, max) => { const n = D.cols.length; if (n <= max) return D; const k = Math.ceil(n / max), cols = [], bs = []; let ti = -1;
  for (let i = 0; i < n; i += k) { const c = { a: 0, y: 0, who: new Map() }; D.cols.slice(i, i + k).forEach((x, j) => { c.a += x.a; c.y += x.y; for (const [u, v] of x.who) { const w = c.who.get(u) || { a: 0, y: 0 }; w.a += v.a; w.y += v.y; c.who.set(u, w); } if (i + j === D.ti) ti = cols.length; }); cols.push(c); bs.push({ ...D.bs[i], days: D.bs.slice(i, i + k).flatMap((x) => x.days) }); }
  return { ...D, cols, bs, ti, mx: Math.max(60, ...cols.map((c) => Math.max(c.a, c.y))) }; };
const hh = (m) => (!m ? '0h' : m >= 60000 ? `${(m / 60000).toFixed(1).replace(/\.0$/, '')}kh` : hrs(m).replace(' ', '').replace('min', 'm'));
const pct$ = (v, D) => `${Math.max(0, Math.min(100, (v / D.mx) * 100))}%`;
const faces = (ctx, c, n = 3) => { const ps = [...c.who].sort((p, q) => q[1].a - p[1].a); return ps.length ? `<span class="wj-fs">${ps.slice(0, n).map(([u]) => `<i style="background:${ctx.colorOf(u)}">${esc((ctx.nameOf(u) || '?')[0])}</i>`).join('')}${ps.length > n ? `<em>+${ps.length - n}</em>` : ''}</span>` : ''; };
const wdS = (D, i, s) => (s && i === D.ti ? '•' : i !== D.ti && D.bs[i].days.length > 1 ? new Date(D.bs[i].start).toLocaleDateString('en-GB', s ? { day: 'numeric' } : { day: 'numeric', month: 'short' }).toUpperCase() : wdl(D, i, s));
const dayCls = (D, i) => `wj-d${i === D.ti ? ' on' : ''}`;
const ppH = (v, D, k = 0.8) => Math.max(v ? 2 : 0, Math.min(100, (v / D.mx) * 100 * k));
const pair = (D, s, o = {}) => {
  const n = D.cols.length;
  return `<div class="pp ${o.cls || ''}">${D.cols.map((c, i) => {
    const on = i === D.ti, ha = ppH(c.a, D, o.k), hy = ppH(c.y, D, o.k), lab = `<span class="pp-l">${esc(wdS(D, i, s))}</span>`;
    const num = (v, h) => (s && !(o.wide && on) ? '' : `<b class="${o.inside && h > 24 ? 'in' : ''}">${hh(v)}</b>`);
    if (o.rows) return `<div class="pp-r${on ? ' on' : ''}" data-i="${i}">${lab}<div class="pp-t"><div class="pp-b a" style="--w:${ha}%">${s ? '' : `<b>${hh(c.a)}</b>`}</div><div class="pp-b y" style="--w:${hy}%">${s ? '' : `<b>${hh(c.y)}</b>`}</div></div></div>`;
    return `<div class="pp-d${on ? ' on' : ''}" data-i="${i}" style="flex:${o.wide && on ? 2.2 : 1} 1 0">${o.lab === 'top' ? lab : ''}<div class="pp-t"><div class="pp-b a" style="--h:${ha}%">${num(c.a, ha)}${o.lab === 'bar' ? lab : ''}</div><div class="pp-b y" style="--h:${hy}%">${num(c.y, hy)}</div></div>${!o.lab ? lab : ''}</div>`;
  }).join('')}</div>`;
};
const IC_AG = '<svg class="wj-ic ag" viewBox="0 0 12 12" aria-label="Agents"><path fill-rule="evenodd" d="M6 .4a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM5.5 2.2h1v1.2h-1zM3.5 3.2h5a2 2 0 0 1 2 2v3.8a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V5.2a2 2 0 0 1 2-2zM4.4 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM7.6 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM.3 6h1v2.2h-1zM10.7 6h1v2.2h-1z"/></svg>';
const IC_TM = '<svg class="wj-ic tm" viewBox="0 0 12 12" aria-label="Team"><circle cx="6" cy="3.6" r="2.5"/><path d="M1.4 11.4a4.6 4.6 0 0 1 9.2 0z"/></svg>';
const WNV = [
  { name: 'Pairs', q: 'Agents in blue with a robot, the team in orange with a person: the same icon on the bar, the number and the hover.',
    html: (D, s) => `<div class="wj wj2">${D.cols.map((c, i) => `<div class="${dayCls(D, i)}" data-i="${i}">${s ? '' : `<p class="wj-nm"><b>${IC_AG}${hh(c.a)}</b><small>${IC_TM}${hh(c.y)}</small></p>`}<div class="wj-pr"><div><i class="a" style="--f:${c.a / D.mx}">${!s && c.a / D.mx > 0.18 ? IC_AG : ''}</i></div><div><i class="y" style="--f:${c.y / D.mx}">${!s && c.y / D.mx > 0.18 ? IC_TM : ''}</i></div></div><span class="wj-l">${esc(wdS(D, i, s))}</span></div>`).join('')}</div>` },
];
const whenLab = {
  cards(ctx) {
    const out = [];
    WNV.forEach((V, i) => {
      for (const [col, size] of [['1 / span 2', 'm'], ['3 / span 1', 's']]) out.push(shell('when', '', '', `When${size === 's' ? '' : `<span class="cr-per">${perH(ctx.period)}</span>`}`, '', '<div class="wj-box"></div>', '', size).replace('<section class="card cr ', `<section style="--gc:${col};--gr:${i + 1} / span 1" data-lab="${i}" class="card cr lab-card wn-lab wj-card `));
      out.push(`<section class="card lab-card lab-info" style="--gc:4 / span 1;--gr:${i + 1} / span 1"><p class="lab-n">${i + 1} of ${WNV.length}</p><h3>${V.name}</h3><p class="lab-sub">${V.q}</p></section>`);
    });
    return out;
  },
  draw(card, ctx, opt) {
    if (!card.classList.contains('cr')) return;
    const V = WNV[+card.dataset.lab], el = card.querySelector('.wj-box'); if (!el) return;
    const s = sz(card) === 's', D0 = wnData(ctx), D = fold(D0, V.rowsMax || (s ? 7 : 10));
    el.innerHTML = V.html(D, s, ctx);
    if (opt?.hover) for (const g of el.querySelectorAll('[data-i]')) opt.hover(g, () => wnTip(ctx, D, +g.dataset.i));
    anim(card, `wn-${card.dataset.lab}-${sz(card)}`);
  },
};

const hmT = (m) => `${Math.floor((m || 0) / 60)}:${String(Math.round((m || 0) % 60)).padStart(2, '0')}`;
const todayParts = (p, live) => {
  const t = p.today || {}, by = t.youByHour || [], typ = t.typicalYou || [], mine = t.you || 0;
  const mx = Math.max(1, ...by, ...typ), now = new Date(), nowH = now.getHours() + now.getMinutes() / 60, d = mine - (t.usualYou || 0), ad = Math.abs(d);
  const pill = t.usualYou && mine ? `<span class="pv-pill${d >= 5 ? ' up' : ''}">${ad < 5 ? '<em>=</em>usual' : `${d > 0 ? '<em class="up">▲</em>' : '<em>▼</em>'}${ad < 60 ? `${ad} min` : `${hmT(ad)} h`}`}</span>` : '';
  const bars = Array.from({ length: 24 }, (_, h) => `<i data-h="${h}" class="${h > nowH ? 'f' : ''}${h === Math.floor(nowH) ? ' n' : ''}">${typ[h] ? `<u style="--h:${(typ[h] / mx) * 100}%"></u>` : ''}${by[h] && h <= nowH ? `<b style="--h:${Math.max(6, (by[h] / mx) * 100)}%"></b>` : ''}</i>`).join('');
  return {
    big: `<p class="pv-big"><span>Today</span>${mine ? `<b>${hmT(mine)}</b><small>h</small>` : '<span class="pv-none">nothing yet</span>'}${pill}</p>`,
    day: `<div class="pv-day" style="--now:${(nowH / 24) * 100}%"><span class="pv-bars">${bars}</span><em class="${nowH < 2.5 ? 'l' : nowH > 21.5 ? 'r' : ''}${live ? ' live' : ''}"><span>Now</span></em></div>
      <div class="pv-ax" aria-hidden="true">${Array.from({ length: 24 }, (_, h) => `<s${h === Math.floor(nowH) ? ' class="n"' : ''}>${h}</s>`).join('')}</div>
      <div class="pv-keys"><span><i style="background:var(--s2)"></i>Today</span><span><i style="background:var(--ghost)"></i>Usual day</span></div>`,
  };
};
const TITLE = { when: 'When', what: 'Work', prompts: 'Prompting', tokens: 'Tokens', code: 'Code', models: 'Models', plugins: 'Plugins' };
globalThis.TeamCards = { presence, ONLINE_MS, todayParts, when, what, prompts, tokens, code, models, plugins, whenLab, none: (id, size) => none(id, TITLE[id] || '', '', '—', '', size) };
globalThis.PuddleTip = tip;
document.dispatchEvent(new Event('teamcards'));
