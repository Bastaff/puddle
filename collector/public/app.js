'use strict';

const $ = (s) => document.querySelector(s);
const SOLO = document.body.classList.contains('personal');
const HOUR = 3600_000, DAY = 24 * HOUR;
const state = { range: '7d' };
try { Object.assign(state, JSON.parse(localStorage.getItem('cu2') || '{}')); } catch {}
if (state.range === 'today') state.range = '7d';
delete state.user; delete state.tab; delete state.zoom; delete state.fit;
const save = () => { try { localStorage.setItem('cu2', JSON.stringify(state)); } catch {} };
let D = null;
const SKIP_PART = { plugins: 'features' };
const layout = Layout.mount('team', $('#grid'), { before: $('#learn-btn'), load: Layout.account.load, save: Layout.account.save,
  onShow: (id) => { if (SKIP_PART[id]) load(); else { render(); cards.refresh(); } },
  onResize: () => requestAnimationFrame(render) });
const shownCard = (id) => layout.visible(id);
const skipped = () => Object.keys(SKIP_PART).filter((id) => !shownCard(id)).map((id) => SKIP_PART[id]).sort().join(',');
const showCost = () => false;
const evTokens = (e) => (e.input_tokens || 0) + (e.output_tokens || 0) + (e.cache_read || 0) + (e.cache_creation || 0);

const Sound = globalThis.PuddleSound;

const nf = new Intl.NumberFormat();
const compact = (n) => {
  if (n == null) return '—';
  const a = Math.abs(n), one = (v, u) => `${new Intl.NumberFormat(undefined, { maximumFractionDigits: v < 100 ? 1 : 0 }).format(v)}${u}`;
  if (a >= 1e9) return one(n / 1e9, 'b');
  if (a >= 1e6) return one(n / 1e6, 'm');
  if (a >= 1e3) return one(n / 1e3, 'k');
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: a < 10 ? 1 : 0 }).format(n);
};
const clock = (ms) => {
  if (ms == null) return '—';
  const t = Math.round(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
};
const usd = (n) => (n == null ? '—' : n > 0 && n < 0.01 ? '<$0.01' : '$' + (n >= 1000 ? compact(n) : n.toFixed(n >= 100 ? 0 : 2)));
const dur = (ms) => (ms == null ? '—' : ms < 1000 ? `${Math.round(ms)}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s` : ms < HOUR ? `${Math.floor(ms / 60_000)}m${pad(Math.round((ms % 60_000) / 1000))}` : `${Math.floor(ms / HOUR)}h${pad(Math.floor((ms % HOUR) / 60_000))}`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ago = (t) => { if (!t) return 'never'; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; };
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const SLOTS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
const WAIT = [{ key: 'claude', label: 'Claude', color: 'var(--s1)' }, { key: 'tools', label: 'Tools', color: 'var(--s2)' }];

let people = [];
const colorOf = (key) => SLOTS[Math.max(0, people.findIndex((p) => p.user_key === key))] || 'var(--k-other)';
const shortName = (p) => {
  const full = displayName(p), first = full.split(' ')[0], others = people.filter((x) => x.user_key !== p?.user_key).map(displayName);
  if (!others.some((n) => n.split(' ')[0] === first) || !full.includes(' ')) return first;
  const ini = (n) => { const w = n.split(' '); return w.length > 1 ? `${w[0]} ${w.at(-1)[0]}.` : w[0]; };
  return others.some((n) => ini(n) === ini(full)) ? full : ini(full);
};
const initials = (p) => {
  const n = (p?.name || p?.email || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((n[0]?.[0] || '?') + (n[1]?.[0] || '')).toUpperCase();
};
const flag = (cc) => (cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : '');
const regionName = (cc, lang) => { try { return new Intl.DisplayNames(lang ? [lang] : undefined, { type: 'region' }).of(cc); } catch { return cc; } };
const localTime = (tz) => { try { return new Date().toLocaleTimeString([], { timeZone: tz, hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const localHour = (tz) => { try { return +new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()); } catch { return 12; } };
const isLive = (p) => p.last_active && Date.now() - p.last_active < 3 * 60_000;
const displayName = (p) => p?.name || (p?.email || '').replace(/@.*/, '') || 'Unknown';
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="background:${colorOf(p.user_key)}">${esc(initials(p))}<span class="presence${isLive(p) ? ' on' : ''}"></span></span>`;

function bounds() {
  const w = PuddleWhen.span(state.range);
  return { from: w.from, to: w.to, len: w.to - w.from };
}
if (new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('demo') === '1') state.demo = true;
const TEAM = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('team');
const api = (u) => {
  const add = (k, v) => { u += (u.includes('?') ? '&' : '?') + k + '=' + encodeURIComponent(v); };
  if (state.demo) { add('demo', '1'); const crew = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('crew'); if (crew) add('crew', crew); } else if (TEAM) add('team', TEAM);
  return u;
};
let leaving = false, said = null;
function announce(text) {
  let el = document.getElementById('sr-status');
  if (!el) { el = Object.assign(document.createElement('div'), { id: 'sr-status', className: 'sr-only' }); el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.append(el); }
  el.textContent = text;
}
function gone(status) {
  if (leaving || state.demo || SOLO || !TEAM || (status !== 401 && status !== 404)) return false;
  leaving = true; es?.close();
  let app = null; try { app = sessionStorage.getItem('puddle-me'); } catch {}
  if (app && /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(app)) location.replace(`${app.replace(/\/$/, '')}/go?to=team`);
  else location.replace(status === 401 ? `/login?next=${encodeURIComponent(location.pathname + location.search)}` : '/?home=1');
  return true;
}
function qs(extra = {}) {
  const { from, to } = bounds();
  return new URLSearchParams({ from, to, ...extra }).toString();
}

const tip = $('#tip');
function showTip(e, html) {
  if (LEARN.on) {
    const x = LEARN.explain(e.target?.closest?.('[data-learn]')?.dataset.learn);
    if (x) html = (html || '') + `<div class="learn-x">${x}</div>`;
  }
  if (!html) return hideTip();
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px';
}
const hideTip = () => { tip.hidden = true; };
const rows = (pairs) => pairs.map(([k, v, c]) => `<div class="row"><span>${c ? `<i style="background:${c}"></i>` : ''}${esc(k)}</span><span>${v}</span></div>`).join('');
function hover(el, html) { el.onmousemove = (e) => showTip(e, typeof html === 'function' ? html(e) : html); el.onmouseleave = hideTip; el.ontouchstart = (e) => showTip(e.touches[0], typeof html === 'function' ? html(e.touches[0]) : html); }
addEventListener('scroll', hideTip, { passive: true });
let learnTip = false;
const ownTip = (n) => { for (; n && n !== document.body; n = n.parentElement) { if (n.onmousemove) return true; if (n.dataset?.learn) return false; } return false; };
document.addEventListener('mousemove', (e) => {
  if (!LEARN.on || ownTip(e.target)) return;
  if (e.target.closest?.('[data-learn]')) { showTip(e, ''); learnTip = true; } else if (learnTip) { hideTip(); learnTip = false; }
});

function niceMax(v) {
  if (!v) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
  return 10 * e;
}

function bars(el, keys, rowsByKey, series, o = {}) {
  const W = el.clientWidth || 400, H = el.clientHeight || 160;
  const m = { l: o.noY ? 2 : 36, r: 2, t: 6, b: o.noX ? 4 : 18 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const tot = keys.map((k) => series.reduce((s, sr) => s + (rowsByKey[k]?.[sr.key] || 0), 0));
  const max = niceMax(Math.max(0, ...tot));
  const y = (v) => m.t + ih - (v / max) * ih;
  const step = iw / Math.max(1, keys.length);
  const bw = Math.max(2, Math.min(o.maxBar || 22, step * 0.72));
  const fmt = o.fmt || compact;
  const empty = !tot.some(Boolean);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria || 'chart')}">`;
  const clean = (v) => { const e = Math.pow(10, Math.floor(Math.log10(v))); return [1, 2, 2.5, 5, 10].some((m) => Math.abs(v / e - m) < 1e-9); };
  const nt = [4, 3, 2, 5].find((n) => clean(max / n)) || 3;
  for (let i = 0; i <= (empty || o.noY ? 0 : nt); i++) {
    const v = (max / nt) * i, yy = y(v);
    s += `<line class="${i ? 'gl' : 'bl'}" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/>`;
    if (!o.noY && i) s += `<text x="${m.l - 6}" y="${yy + 3}" text-anchor="end">${fmt(v, true)}</text>`;
  }
  if (empty || o.noY) s += `<line class="bl" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>`;
  const every = o.every || Math.max(1, Math.ceil(keys.length / Math.max(1, Math.floor(iw / 56))));
  keys.forEach((k, i) => {
    const cx = m.l + step * i + step / 2;
    if (!o.noX && i % every === 0) s += `<text x="${cx}" y="${H - 4}" text-anchor="middle">${esc(o.label ? o.label(k) : k)}</text>`;
    let base = 0;
    const segs = series.map((sr) => ({ sr, v: rowsByKey[k]?.[sr.key] || 0 })).filter((x) => x.v > 0);
    const now = o.highlightLast && i === keys.length - 1;
    if (now) s += '<g class="now">';
    segs.forEach((g, j) => {
      const y0 = y(base), y1 = y(base + g.v), top = j === segs.length - 1;
      const h = Math.max(1, y0 - y1 - (top ? 0 : 2));
      const r = top ? Math.min(3, h, bw / 2) : 0, x0 = cx - bw / 2, yt = y0 - h;
      s += r ? `<path fill="${g.sr.color}" d="M${x0},${y0}V${yt + r}Q${x0},${yt} ${x0 + r},${yt}H${x0 + bw - r}Q${x0 + bw},${yt} ${x0 + bw},${yt + r}V${y0}Z"/>`
             : `<rect fill="${g.sr.color}" x="${x0}" y="${yt}" width="${bw}" height="${h}"/>`;
      base += g.v;
    });
    if (now) s += '</g>';
    s += `<rect class="hit" data-i="${i}" x="${m.l + step * i}" y="${m.t}" width="${step}" height="${ih}" rx="3"/>`;
  });
  if (empty) s += `<text class="nodata" x="${m.l + iw / 2}" y="${m.t + ih / 2}" text-anchor="middle">—</text>`;
  el.innerHTML = s + '</svg>';
  for (const h of el.querySelectorAll('.hit')) {
    const i = +h.dataset.i, k = keys[i];
    hover(h, () => `<b>${esc(o.title ? o.title(k) : k)}</b>` + rows(series.map((sr) => [sr.label, fmt(rowsByKey[k]?.[sr.key] || 0), sr.color])) + (series.length > 1 ? rows([['Total', fmt(tot[i])]]) : ''));
  }
}

function ring(segments, value, unit, label, sev = '') {
  const R = 38, C = 2 * Math.PI * R;
  let off = 0, arcs = '';
  for (const g of segments) {
    const len = Math.max(0, Math.min(1, g.v)) * C;
    if (len > 0.5) arcs += `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${g.color}" stroke-width="10" stroke-dasharray="${Math.max(0.1, len - (segments.length > 1 ? 1.5 : 0))} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)" stroke-linecap="${segments.length > 1 ? 'butt' : 'round'}"/>`;
    off += len;
  }
  return `<svg viewBox="0 0 100 100" role="img" aria-label="${esc(label + ' ' + value)}">
    <circle class="track" cx="50" cy="50" r="${R}" fill="none" stroke-width="10"/>${arcs}
    <text class="rv" x="50" y="${unit ? 53 : 57}" text-anchor="middle">${esc(value)}</text>
    ${unit ? `<text class="ru" x="50" y="67" text-anchor="middle">${esc(unit)}</text>` : ''}</svg>`;
}
const REDUCED = { get matches() { return !Motion.any(); } };
const CAT = {
  read:  { label: 'Read',   verb: 'Reading',     c: 'var(--k-read)',  ic: '<circle cx="6.8" cy="6.8" r="5.4" opacity=".35"/><circle cx="6.8" cy="6.8" r="2.6"/><rect x="9.4" y="10.7" width="6.2" height="3" rx="1.5" transform="rotate(45 12.5 12.2)"/>' },
  edit:  { label: 'Edit',   verb: 'Editing',    c: 'var(--k-edit)',  ic: '<path d="M3 9.8 1.9 13.6a.4.4 0 0 0 .5.5L6.2 13z" opacity=".45"/><path d="M10.9 1.9a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L6.6 12.6 3.4 9.4z"/>' },
  run:   { label: 'Run',    verb: 'Running', c: 'var(--k-run)',   ic: '<rect x="1" y="2" width="14" height="12" rx="3" opacity=".3"/><path d="M4.3 5.4 7 8l-2.7 2.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="8.3" y="9.7" width="4.2" height="2" rx="1"/>' },
  web:   { label: 'Web',    verb: 'Browsing',       c: 'var(--k-web)',   ic: '<circle cx="8" cy="8" r="6.8" opacity=".3"/><ellipse cx="8" cy="8" rx="2.7" ry="6.8"/><rect x="1.2" y="7" width="13.6" height="2" rx="1" opacity=".7"/>' },
  agent: { label: 'Agents', verb: 'Delegating',       c: 'var(--k-agent)', ic: '<path d="M4 8 12 4M4 8l8 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity=".45"/><circle cx="3.8" cy="8" r="2.7"/><circle cx="12.2" cy="3.9" r="2.4"/><circle cx="12.2" cy="12.1" r="2.4"/>' },
  mcp:   { label: 'MCP',    verb: 'Using MCP', c: 'var(--k-mcp)',   ic: '<rect x="5" y="1" width="2" height="4.2" rx="1"/><rect x="9" y="1" width="2" height="4.2" rx="1"/><path d="M3.4 4.6h9.2v2.6a4.6 4.6 0 0 1-9.2 0z"/><rect x="7" y="10.8" width="2" height="4.4" rx="1" opacity=".5"/>' },
  other: { label: 'Other',  verb: 'Planning',         c: 'var(--k-other)', ic: '<rect x="2" y="2.8" width="12" height="2.6" rx="1.3"/><rect x="2" y="6.7" width="12" height="2.6" rx="1.3" opacity=".6"/><rect x="2" y="10.6" width="7.6" height="2.6" rx="1.3" opacity=".35"/>' },
};
const CATS = Object.keys(CAT);
const STATE_IC = {
  think: '<path d="M7.5 1.5c.5 3.3 2.2 5 5.5 5.5-3.3.5-5 2.2-5.5 5.5C7 9.2 5.3 7.5 2 7c3.3-.5 5-2.2 5.5-5.5z"/><circle cx="13" cy="13" r="1.7" opacity=".5"/>',
  idle: '<rect x="3.4" y="3" width="3.4" height="10" rx="1.7"/><rect x="9.2" y="3" width="3.4" height="10" rx="1.7"/>',
  away: '<path d="M13.4 10.4A6.1 6.1 0 0 1 5.6 2.6a6.2 6.2 0 1 0 7.8 7.8z"/><circle cx="12.6" cy="3.6" r="1.3" opacity=".5"/>',
};
const icon = (k, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 16 16" aria-hidden="true">${CAT[k]?.ic || STATE_IC[k] || ''}</svg>`;
const catOf = (tool) => {
  const t = String(tool || '');
  if (/^(Read|Grep|Glob|LS|NotebookRead)$/.test(t)) return 'read';
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t)) return 'edit';
  if (/^(Bash|BashOutput|KillShell|KillBash|Monitor)$/.test(t)) return 'run';
  if (/^(WebFetch|WebSearch)$/.test(t)) return 'web';
  if (/^(Agent|Task|Skill|Workflow)$/.test(t)) return 'agent';
  if (t.startsWith('mcp__') || t === 'mcp_tool') return 'mcp';
  return 'other';
};
const dominant = (mix) => { let best = null; for (const k of CATS) if ((mix[k] || 0) > (mix[best] || 0)) best = k; return best; };

const AG = () => globalThis.PuddleAgents;
const agentMark = (a) => AG().mark(a);
const liveSessions = (p, within = 3 * 60_000) => (p.now?.sessions || []).filter((x) => Date.now() - x.ts < within);
function agentsNow(p) {
  const by = new Map();
  for (const x of liveSessions(p)) { const a = x.agent || 'claude-code'; (by.get(a) || by.set(a, []).get(a)).push(x); }
  if (!by.size) return '';
  return `<span class="agents-now">${[...by].map(([a, list]) => {
    const apps = new Map(); for (const x of list) { const l = AG()?.client(x.client)?.label; if (l) apps.set(l, (apps.get(l) || 0) + 1); }
    const tip = `${AG()?.agent(a).name || a}${list.length > 1 ? ` ×${list.length}` : ''}${apps.size ? ` · ${[...apps].map(([l, n]) => (n > 1 ? `${l} ×${n}` : l)).join(', ')}` : ''}`;
    return `<span class="an" title="${esc(tip)}" aria-label="${esc(tip)}">${agentMark(a)}${list.length > 1 ? `<b>×${list.length}</b>` : ''}</span>`;
  }).join('')}</span>`;
}

const MACS = new Map();
async function macs() {
  if (state.demo || !TEAM) return;
  const m = await fetch(api('/api/macs?' + qs())).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (m) { MACS.clear(); for (const [k, v] of Object.entries(m)) MACS.set(k, v); }
}
function macLine(p) {
  const m = MACS.get(p.user_key) || p.mac; if (!m?.alive) return '';
  const off = (m.gone && m.gone >= m.alive) || Date.now() - m.alive > 5 * 60_000;
  return off ? `Puddle offline ${ago(m.gone && m.gone >= m.alive ? m.gone : m.alive)}` : 'Puddle online';
}
function nowState(p) {
  const n = p.now || {}, now = Date.now(), { kind } = globalThis.TeamCards.presence(p, now);
  if (kind === 'work') {
    const doing = n.toolTs && now - n.toolTs < 120_000 ? n.doing : null;
    const newest = [...(n.sessions || [])].sort((a, b) => b.ts - a.ts)[0], who = AG()?.agent(newest?.agent || 'claude-code').short || 'Claude';
    return { kind, ic: doing || 'think', color: doing ? CAT[doing].c : 'var(--k-think)', label: doing ? CAT[doing].verb : `${who} is thinking`,
      sub: n.promptTs ? ago(n.promptTs) : '' };
  }
  if (kind !== 'off') return { kind, ic: 'idle', color: 'var(--muted)', label: `Idle ${ago(n.lastTs)}`, sub: macLine(p) };
  const seen = p.now?.everTs || p.lastActive;
  return { kind, ic: 'away', color: 'var(--axis)', label: seen ? `Away ${ago(seen)}` : 'No data yet', sub: macLine(p) };
}

const projIndex = () => new Map((D?.team?.projectTime || []).map((x, i) => [x.name, i]));
const PCOL = ['var(--s1)', 'var(--s3)', 'var(--s4)', 'var(--s7)', 'var(--s5)', 'var(--s6)', 'var(--s8)'];
const pcol = (i) => PCOL[i] ?? 'var(--k-other)';
const pname = (n) => String(n).split('/').pop();
const stripSlots = () => {
  const { from, to } = bounds(), days = [], d = new Date(from); d.setHours(0, 0, 0, 0);
  for (; d.getTime() < to; d.setDate(d.getDate() + 1)) days.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  if (days.length <= 31) return days.map((k) => [k]);
  const out = []; for (const k of days) { if (!out.length || new Date(`${k}T12:00:00`).getDay() === 1) out.push([]); out.at(-1).push(k); } return out;
};
const hmm = (m) => `${Math.floor((m || 0) / 60)}:${String(Math.round((m || 0) % 60)).padStart(2, '0')}`;

const personHref = (p) => { const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search), team = q.get('team'), slug = (location.pathname.match(/^\/team\/([a-z0-9-]+)\/?$/) || [])[1];
  if (state.demo && q.get('crew') === 'home' && /^demo-[a-z]+$/.test(p.user_key)) return `/demo/@${p.user_key.slice(5)}`;
  if (slug && p.handle) return `/team/${slug}/@${p.handle}`;
  return `/person?${state.demo ? 'demo=1&' : team ? `team=${encodeURIComponent(team)}&` : ''}user=${encodeURIComponent(p.user_key)}`; };

const agentsOf = (p) => { const by = new Map();
  for (const c of p.clients || []) { const a = AG()?.client(c.client)?.agent || 'claude-code'; by.set(a, (by.get(a) || 0) + c.sessions); }
  return [...by].sort((a, b) => b[1] - a[1]); };
const sansLabel = (text, label) => { const t = String(text || ''), l = String(label || ''); return l && t.toLowerCase().startsWith(l.toLowerCase()) ? t.slice(l.length).replace(/^\s*[:·—-]\s*/, '') || t : t; };
const sevOf = (v) => (v >= 95 ? 'var(--critical)' : v >= 80 ? 'var(--warn)' : 'var(--s1)');
const limRows = (p, row) => { const pl = p.plan; if (!pl || pl.stale) return '';
  return (pl.agents?.length ? pl.agents : [pl]).flatMap((a) => [['5H', a.five_pct], ['7D', a.week_pct]].filter(([, v]) => v != null)
    .map(([w, v]) => { const id = AG()?.planTool(a.agent) || a.agent; return row(`<span class="pv-lim${w === '5H' ? ' short' : ''}">${AG()?.mark(id, 12) || ''}${w}</span>`, `<b${v >= 95 ? ' class="bad"' : ''}>${Math.round(v)}%</b>`, v / 100, AG()?.color(id) || sevOf(v)); })).join(''); };
const STOPWATCH = '<svg viewBox="0 0 12 12"><circle cx="6" cy="6.5" r="4.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 4v2.6l1.6 1M4.5 1h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const pjSide = (x) => {
  const live = x.last && Date.now() - x.last < globalThis.TeamCards.ONLINE_MS, m = x.today || 0;
  return `<b>${m ? hmm(Math.max(1, Math.round(m))) : '0:00'}</b><i>${live ? '<s class="live"></s>now' : x.last ? `${STOPWATCH}${ago(x.last)}` : ''}</i>`;
};
const flagOf = (p) => { const f = globalThis.PuddleFlag?.(p.country); return f ? `<span class="sq-flag">${f}</span>` : ''; };
function personPreview(p, ix, maxM) {
  const T = globalThis.TeamCards?.todayParts(p, ['work', 'online'].includes(nowState(p).kind)) || { big: '', day: '' };
  const row = (label, side, v, c) => `<div class="pv-row" style="--w:${Math.max(v > 0 ? 3 : 0, Math.min(100, v * 100))}%;--c:${c}"><span>${label}</span><small>${side}</small></div>`;
  const pj = p.recent || [], pmax = Math.max(1, ...pj.map((x) => x.today || 0));
  return `<div class="ppv">
    <div class="pv-pad">
      <div class="pv-top"><b>${esc(displayName(p))}</b><small>${esc(localTime(p.timezone))}</small>${flagOf(p)}</div>
      ${T.big}
    </div>
    ${T.day}
    ${pj.length ? `<div class="pv-rows pv-pj">${pj.map((x) => row(esc(pname(x.name)), pjSide(x), (x.today || 0) / pmax, pcol(ix.get(x.name)))).join('')}</div>` : ''}
    <div class="pv-rows">${row('You', '', (p.work?.you || 0) / maxM, 'var(--s2)')}${limRows(p, row) || row('Limits', 'unknown', 0, 'var(--grid)')}</div>
  </div>`;
}

const lastAct = new Map();
const sqNow = { p: new Map(), ix: null, maxM: 1 };
function renderSquares(team) {
  const el = $('#ptable');
  if (!el.classList.contains('sqs')) el.className = 'sqs';
  el.setAttribute('role', 'list');
  const RANK = { work: 0, online: 1, away: 2, off: 3 };
  const list = [...team].sort((a, b) => RANK[nowState(a).kind] - RANK[nowState(b).kind] || displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' }));
  const ix = projIndex();
  const slots = stripSlots();
  const sums = (p) => { const by = new Map((p.work?.days || []).map(([k, a]) => [k, a])); return slots.map((ks) => ks.reduce((a, k) => a + (by.get(k) || 0), 0)); };
  const maxS = Math.max(1, ...team.flatMap(sums));
  const maxM = Math.max(1, ...team.flatMap((p) => [p.activeMinutes || 0, p.work?.you || 0]));
  sqNow.ix = ix; sqNow.maxM = maxM;
  const items = list.map((p) => {
    const st = nowState(p), ag = agentsOf(p), pl = p.plan && !p.plan.stale ? p.plan.agents || [] : [];
    const lims = ag.map(([id]) => { const x = pl.find((a) => (AG()?.planTool(a.agent) || a.agent) === id), v = x ? Math.max(x.five_pct ?? 0, x.week_pct ?? x.month_pct ?? 0) : null, d = v == null ? 0 : Math.max(v ? 8 : 0, Math.min(100, v)) * 3.6;
      return `<span class="sq-lr${v == null ? ' unknown' : ''}" style="--g:conic-gradient(${sevOf(v)} 0 ${d}deg, var(--grid) ${d}deg 360deg)">${AG()?.mark(id, 12) || ''}</span>`; }).join('');
    const days = sums(p), last = days.length - 1, act = st.kind === 'work' ? (CAT[st.ic]?.verb || 'Thinking') : '', fresh = act && lastAct.get(p.user_key) !== act;
    lastAct.set(p.user_key, act);
    sqNow.p.set(p.user_key, p);
    return { key: p.user_key, cls: `sq ${st.kind}`, href: personHref(p), html: `<span class="sq-nm">${flagOf(p)}<b>${esc(shortName(p))}</b><span class="sq-lims">${lims}</span></span>
      <span class="sq-mid"><span class="sq-h" style="--n:${hv(p.activeMinutes).length}"><b>${hv(p.activeMinutes)}</b><small>h</small></span></span>
      ${act ? `<span class="sq-act${fresh ? ' in' : ''}" style="--c:${st.color}">${icon(st.ic)}<b>${act}</b></span>` : ''}
      <span class="sq-bars">${days.map((v, i) => `<i class="${v ? '' : 'e'}${i === last && (st.kind === 'work' || st.kind === 'online') ? ' now' : ''}" style="--h:${v ? Math.max(8, (v / maxS) * 100) : 100}%"></i>`).join('')}</span>` };
  });
  const have = new Map([...el.querySelectorAll(':scope > .sq')].map((x) => [x.dataset.u, x]));
  el.querySelector(':scope > .empty')?.remove();
  for (const [k, x] of have) if (!items.some((i) => i.key === k)) { x.remove(); have.delete(k); }
  const nodes = items.map((i) => {
    let x = have.get(i.key);
    if (!x) { x = document.createElement('a'); x.setAttribute('role', 'listitem'); x.dataset.u = i.key; hover(x, () => personPreview(sqNow.p.get(i.key), sqNow.ix, sqNow.maxM)); }
    if (x.className !== i.cls) x.className = i.cls;
    if (x.getAttribute('href') !== i.href) x.setAttribute('href', i.href);
    if (x._h !== i.html) { x._h = i.html; x.innerHTML = i.html; }
    return x;
  });
  const order = () => { const n = el._next; if (!n || el.matches(':hover') || el.contains(document.activeElement)) return; el._next = null; if (n.some((x, j) => el.children[j] !== x)) el.replaceChildren(...n, ...(el._add ? [el._add] : [])); fitPeople(); };
  if (!el._held) { el._held = true; el.addEventListener('mouseleave', () => setTimeout(order, 50)); el.addEventListener('focusout', () => setTimeout(order, 50)); }
  if (nodes.some((x, j) => el.children[j] !== x)) {
    const held = el.querySelector(':scope > .sq') && (el.matches(':hover') || el.contains(document.activeElement));
    for (const x of nodes) if (!x.parentNode) el.insertBefore(x, el._add?.parentNode === el ? el._add : null);
    el._next = nodes;
    if (!held) order();
  } else el._next = null;
  if (!nodes.length && !inviter()) el.innerHTML = '<div class="empty">Nobody has reported yet</div>';
  addSquare(el);
  fitPeople();
}
function inviter() {
  const id = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('team');
  if (!id || state.demo) return null;
  try { return JSON.parse(localStorage.getItem('puddle-nav') || 'null')?.teams?.find((x) => x.id === id && x.owner) ? id : null; } catch { return null; }
}
function addSquare(el) {
  const id = inviter();
  if (!id) { el._add?.remove(); el._add = null; return; }
  if (!el._add) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sq-add', title: 'Invite people' });
    b.setAttribute('aria-label', 'Invite people');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
    b.onclick = () => inviteSheet(id);
    el._add = b;
  }
  if (el.lastElementChild !== el._add) el.append(el._add);
}
async function inviteSheet(id) {
  const d = Object.assign(document.createElement('dialog'), { className: 'sheet invite-sheet' });
  d.innerHTML = '<header><h2>Invite people</h2><button class="icon-btn" data-close aria-label="Close">✕</button></header><div class="inv-link"><code>…</code><button class="pill inv-copy" type="button" disabled>Copy</button></div><p class="muted">Anyone with the link can join this team.</p><a class="inv-more" href="/settings/team/' + encodeURIComponent(id) + '">Team settings</a>';
  document.body.append(d); d.showModal();
  d.addEventListener('close', () => d.remove());
  d.querySelector('[data-close]').onclick = () => d.close();
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  const r = await fetch(`/api/teams/${encodeURIComponent(id)}/invite`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const code = d.querySelector('code'), copy = d.querySelector('.inv-copy');
  if (!r?.url) { code.textContent = "Couldn't get the link. Try again in a moment."; return; }
  code.textContent = r.url; copy.disabled = false;
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(r.url); copy.textContent = 'Copied'; }
    catch { const g = document.createRange(); g.selectNodeContents(code); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(g); }
  };
}
function fitPeople() {
  const card = document.querySelector('#grid > [data-card="people"]'), el = $('#ptable');
  if (!card || !el || layout.arranging()) return;
  const sq = el.querySelector(':scope > .sq, :scope > .sq-add'), rowH = parseFloat(getComputedStyle($('#grid')).gridAutoRows);
  if (!sq || !rowH) return;
  const per = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || 1, gap = parseFloat(getComputedStyle(el).rowGap) || 0;
  const n = el.querySelectorAll(':scope > .sq, :scope > .sq-add').length, rows = Math.ceil(n / per);
  const top = el.getBoundingClientRect().top - card.getBoundingClientRect().top, below = -parseFloat(getComputedStyle(el).marginBottom) || 0;
  const need = top + rows * sq.getBoundingClientRect().height + (rows - 1) * gap - below;
  layout.fit('people', need <= rowH + 1 ? 1 : 2);
  if (!fitPeople.watch) { fitPeople.watch = new ResizeObserver(() => requestAnimationFrame(fitPeople)); fitPeople.watch.observe(el); }
}
const hv = (m) => ((m || 0) >= 6000 ? String(Math.round(m / 60)) : hmm(m));

function renderPeople(d) {
  const team = d.team.people.map((p) => ({ ...p, last_active: p.lastActive }));
  if (shownCard('issues')) renderAttention(team);
  if (shownCard('map')) renderMap(team.filter((p) => p.prompts > 0 || p.activeMinutes > 0 || isLive(p)));
  if (!shownCard('people')) return;
  return renderSquares(team);
}

const FLAG_PATHS = { quiet: '<path d="M13.4 10.4A6.1 6.1 0 0 1 5.6 2.6a6.2 6.2 0 1 0 7.8 7.8z"/>', failures: '<rect x="2.4" y="6.6" width="11.2" height="2.8" rx="1.4" transform="rotate(45 8 8)"/><rect x="2.4" y="6.6" width="11.2" height="2.8" rx="1.4" transform="rotate(-45 8 8)"/>', broken: '<path d="M6.6 2.3a1.6 1.6 0 0 1 2.8 0l5.4 9.6a1.6 1.6 0 0 1-1.4 2.4H2.6a1.6 1.6 0 0 1-1.4-2.4z" opacity=".45"/><rect x="7" y="5" width="2" height="5" rx="1"/><circle cx="8" cy="12" r="1.1"/>', stuck: '<path d="M12.6 6.2A5 5 0 0 0 3.4 6M3.4 9.8a5 5 0 0 0 9.2.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M14 2.6v4.4H9.6z"/><path d="M2 13.4V9h4.4z"/>', hook: '<path d="M10 3.6v5.6a3.6 3.6 0 0 1-7.2 0V8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="10" cy="3" r="2.2"/>', ratelimit: '<path d="M3.5 1.5h9v2.2c0 1.6-1.4 3-3 4.3 1.6 1.3 3 2.7 3 4.3v2.2h-9v-2.2c0-1.6 1.4-3 3-4.3-1.6-1.3-3-2.7-3-4.3z" opacity=".45"/><path d="M5.4 12.8c0-1.1 1.2-2 2.6-2.8 1.4.8 2.6 1.7 2.6 2.8z"/>', auth: '<circle cx="5" cy="8" r="3.6"/><rect x="7.4" y="6.9" width="7.2" height="2.2" rx="1.1"/><rect x="11.6" y="8" width="2.2" height="3.4" rx="1.1"/>', limit: '<path d="M1.5 11.4a6.5 6.5 0 0 1 13 0z" opacity=".45"/><path d="M8 11.2 11.8 5.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="8" cy="11.2" r="1.9"/>', friction: '<path d="M5.6 1.6c1 0 1.7.8 1.7 1.7v3.4l4.3.8c1 .2 1.7 1.2 1.5 2.2l-.6 3.3c-.2.9-.9 1.5-1.8 1.5H6.6c-.6 0-1.1-.3-1.4-.7l-2.9-3.9a1.2 1.2 0 0 1 1.8-1.6l.5.5V3.3c0-.9.7-1.7 1.6-1.7z"/>', rejects: '<circle cx="8" cy="8" r="6.6" opacity=".45"/><rect x="3.6" y="6.8" width="8.8" height="2.4" rx="1.2"/>', context: '<rect x="2" y="6.8" width="12" height="2.4" rx="1.2"/><path d="M8 1.6v3.2M5.9 3 8 5.1 10.1 3M8 14.4v-3.2M5.9 13 8 10.9l2.1 2.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".6"/>', heavy: '<path d="M8 1.6 13.6 7.4H10V14H6V7.4H2.4z"/>', version: '<rect x="2" y="2" width="12" height="12" rx="3" opacity=".45"/><path d="M8 4 11.4 7.6H9.2v4H6.8v-4H4.6z"/>' , oldkey: '<circle cx="5" cy="8" r="3.4"/><rect x="7.5" y="6.9" width="7" height="2.2" rx="1.1"/><rect x="11.6" y="8" width="2" height="3.4" rx="1"/>', offline: '<path d="M8 3a7 7 0 0 1 6.6 4.6l-1.9.7A5 5 0 0 0 3.3 8.3l-1.9-.7A7 7 0 0 1 8 3z"/><path d="M8 7a3.4 3.4 0 0 1 3.2 2.3l-1.9.7a1.4 1.4 0 0 0-2.6 0l-1.9-.7A3.4 3.4 0 0 1 8 7z"/><rect x="1.2" y="7" width="13.6" height="1.8" rx=".9" transform="rotate(45 8 8)"/>', app: '<rect x="7" y="1.5" width="2" height="8" rx="1"/><path d="M4.2 6.6l1.4-1.4L8 7.6l2.4-2.4 1.4 1.4L8 10.4z"/><rect x="2" y="12" width="12" height="2.4" rx="1.2"/>', statusline: '<rect x="1.5" y="10.5" width="13" height="3.5" rx="1.75"/><rect x="1.5" y="2" width="13" height="6.5" rx="1.6" opacity=".45"/>', limits: '<path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zm0 2.4a4.1 4.1 0 1 1 0 8.2 4.1 4.1 0 0 1 0-8.2z" opacity=".45"/><path d="M8 1.5A6.5 6.5 0 0 1 14.5 8h-2.4A4.1 4.1 0 0 0 8 3.9z"/>', titles: '<rect x="2" y="3" width="12" height="2.2" rx="1.1"/><rect x="2" y="7" width="8" height="2.2" rx="1.1" opacity=".45"/><rect x="2" y="11" width="10" height="2.2" rx="1.1" opacity=".45"/>', macerrors: '<path d="M8 1.6l7 12.4H1z"/><rect x="7.1" y="5.6" width="1.8" height="4.6" rx=".9" fill="var(--surface, #fff)"/><circle cx="8" cy="12" r="1" fill="var(--surface, #fff)"/>' , subagents: '<circle cx="8" cy="3.6" r="2.4"/><circle cx="3.4" cy="12" r="2.2" opacity=".55"/><circle cx="12.6" cy="12" r="2.2" opacity=".55"/><rect x="7.1" y="5" width="1.8" height="4" rx=".9"/><path d="M8 8.4 4 10.6M8 8.4l4 2.2" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>', longconvos: '<rect x="2" y="2" width="12" height="2.2" rx="1.1"/><rect x="2" y="5.6" width="12" height="2.2" rx="1.1" opacity=".55"/><rect x="2" y="9.2" width="12" height="2.2" rx="1.1" opacity=".55"/><rect x="2" y="12.8" width="7" height="2.2" rx="1.1" opacity=".35"/>' };
const FLAG_IC = Object.fromEntries(Object.entries(FLAG_PATHS).map(([k, v]) => [k, `<svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">${v}</svg>`]));
const FLAG_LABEL = { quiet: 'Gone quiet', failures: 'Actions failing', broken: 'Tool broken', stuck: 'Going in circles', hook: 'Hook erroring', ratelimit: 'Rate limited', auth: 'Login refused', limit: 'Plan almost used up', friction: 'Approves by hand a lot', rejects: 'Says no often', context: 'Memory fills up', heavy: 'Token use spiked', version: 'Old Claude Code', subagents: 'Costly sub-agents', longconvos: 'Long conversations', oldkey: 'Activity delayed', offline: 'Puddle offline', app: 'Old Puddle', statusline: 'Status line missing', limits: 'No limit reading', titles: 'Missing titles', macerrors: 'Puddle errors' };
function renderAttention(team) {
  const rank = { warn: 0, info: 1 };
  const items = team.flatMap((p) => p.flags.map((f) => ({ p, ...f })))
    .sort((a, b) => (a.acknowledged - b.acknowledged) || rank[a.level] - rank[b.level]);
  const open = items.filter((i) => !i.acknowledged), warn = open.filter((i) => i.level === 'warn').length;
  const hidden = team.reduce((a, p) => a + (p.hiddenFlags?.length || 0), 0);
  const big = warn || open.length;
  $('#att-count').innerHTML = big ? `${big}<span class="cr-per">${warn ? `urgent${open.length > warn ? ` · ${open.length} open` : ''}` : 'to look at'}</span>` : `✓<span class="cr-per">all clear</span>`;
  const firstName = (p) => esc(displayName(p).split(' ')[0]);
  $('#attention').innerHTML = items.length
    ? items.map((it) => `<li class="att ${it.level}${it.acknowledged ? ' ack' : ''}" data-u="${esc(it.p.user_key)}" data-k="${it.kind}" data-learn="flag:${it.kind}">
        <span class="att-ic" aria-hidden="true">${FLAG_IC[it.kind] || '•'}</span><b>${esc(FLAG_LABEL[it.kind] || it.kind)}</b><span class="att-who">${firstName(it.p)}${it.at ? `<time class="att-when" title="${esc(new Date(it.at).toLocaleString())}">${ago(Math.min(it.at, Date.now() - 60_000))}</time>` : ''}</span>
        <span class="att-fb">${it.acknowledged ? '<button data-v="undo" title="Undo">✓ noted</button>'
          : '<button data-v="yes" title="Useful — keep it">✓</button><button data-v="no" title="Not an issue — hide for 14 days">✕</button>'}</span></li>`).join('')
    : '';
  $('#attention').closest('.issues')?.classList.toggle('clear', !items.length);
  const fb = D?.team.feedback || [];
  const yes = fb.reduce((a, r) => a + r.yes, 0), no = fb.reduce((a, r) => a + r.no, 0);
  $('#att-acc').innerHTML = (yes + no ? `<b>${Math.round((yes / (yes + no)) * 100)}%</b> rated useful (${yes} of ${yes + no})` : 'Rate each flag ✓ useful or ✕ not an issue to measure how often they are right')
    + (hidden ? ` · ${hidden} hidden as not an issue` : '');
  hover($('#att-acc'), () => `<b>Flag accuracy by kind</b>` + (fb.length ? rows(fb.map((r) => [r.kind, `${r.yes} ✓ · ${r.no} ✕`])) : '<div class="muted">No ratings yet</div>'));
  for (const li of document.querySelectorAll('#attention .att')) {
    const it0 = items.find((x) => x.p.user_key === li.dataset.u && x.kind === li.dataset.k);
    if (it0) hover(li, () => `<div class="tt pwt att-tt ${it0.level}"><div class="pwt-hd"><p class="tt-h">${esc(displayName(it0.p))}</p><p class="tt-n"><span class="att-ic" aria-hidden="true">${FLAG_IC[it0.kind] || '•'}</span>${esc(FLAG_LABEL[it0.kind] || it0.kind)}</p><p class="tt-l att-tx">${esc(sansLabel(it0.text, FLAG_LABEL[it0.kind] || it0.kind))}</p></div></div>`);
    li.onclick = (e) => { const p = team.find((x) => x.user_key === li.dataset.u); if (p && !e.target.closest('button')) location.href = personHref(p); };
    for (const b of li.querySelectorAll('.att-fb button')) b.onclick = async (e) => {
      e.stopPropagation();
      const it = items.find((x) => x.p.user_key === li.dataset.u && x.kind === li.dataset.k);
      const r = await post('/api/flag-feedback', { user_key: li.dataset.u, kind: li.dataset.k, verdict: b.dataset.v, text: it?.text });
      if (!r.ok) { toast('Could not save'); return; }
      Sound.play(b.dataset.v === 'no' ? 'remove' : 'toggle');
      toast(b.dataset.v === 'yes' ? '✓ Kept — thanks, that counts as a correct flag' : b.dataset.v === 'no' ? 'Hidden for 14 days — counted as a false alarm' : 'Rating removed');
      load();
    };
  }
}



const ATLAS = { 110: '/vendor/countries-110m.json', 50: '/vendor/countries-50m.json' };
const ALIAS = { US: 'United States of America', CD: 'Dem. Rep. Congo', CG: 'Congo', BA: 'Bosnia and Herz.', DO: 'Dominican Rep.', CF: 'Central African Rep.', SS: 'S. Sudan', GQ: 'Eq. Guinea', CI: "Côte d'Ivoire", SZ: 'eSwatini', PS: 'Palestine', EH: 'W. Sahara', SB: 'Solomon Is.', FK: 'Falkland Is.', TT: 'Trinidad and Tobago', MM: 'Myanmar', TR: 'Turkey', CZ: 'Czechia', MK: 'Macedonia', TL: 'Timor-Leste', CY: 'Cyprus' };
const SMALL = { SG: [103.82, 1.35], HK: [114.17, 22.32], MT: [14.4, 35.9], BH: [50.56, 26.07], MU: [57.55, -20.3], MV: [73.5, 4.2], LI: [9.55, 47.16], MC: [7.42, 43.74], AD: [1.52, 42.51], SM: [12.46, 43.94], BB: [-59.55, 13.19], MO: [113.55, 22.2], GI: [-5.35, 36.14] };
const TZ_LL = {
  'Europe/Berlin': [13.40, 52.52], 'Europe/London': [-0.13, 51.51], 'Europe/Paris': [2.35, 48.86], 'Europe/Madrid': [-3.70, 40.42], 'Europe/Lisbon': [-9.14, 38.72],
  'Europe/Amsterdam': [4.90, 52.37], 'Europe/Brussels': [4.35, 50.85], 'Europe/Zurich': [8.54, 47.37], 'Europe/Vienna': [16.37, 48.21], 'Europe/Rome': [12.50, 41.90],
  'Europe/Stockholm': [18.07, 59.33], 'Europe/Oslo': [10.75, 59.91], 'Europe/Copenhagen': [12.57, 55.68], 'Europe/Helsinki': [24.94, 60.17], 'Europe/Warsaw': [21.01, 52.23],
  'Europe/Prague': [14.42, 50.09], 'Europe/Budapest': [19.04, 47.50], 'Europe/Bucharest': [26.10, 44.43], 'Europe/Athens': [23.73, 37.98], 'Europe/Istanbul': [28.98, 41.01],
  'Europe/Kyiv': [30.52, 50.45], 'Europe/Kiev': [30.52, 50.45], 'Europe/Moscow': [37.62, 55.76], 'Europe/Dublin': [-6.26, 53.35], 'Europe/Belgrade': [20.46, 44.79],
  'Europe/Sofia': [23.32, 42.70], 'Europe/Riga': [24.11, 56.95], 'Europe/Vilnius': [25.28, 54.69], 'Europe/Tallinn': [24.75, 59.44], 'Europe/Zagreb': [15.98, 45.81],
  'Africa/Cairo': [31.24, 30.04], 'Africa/Lagos': [3.38, 6.52], 'Africa/Nairobi': [36.82, -1.29], 'Africa/Johannesburg': [28.05, -26.20], 'Africa/Casablanca': [-7.59, 33.57],
  'Asia/Dubai': [55.27, 25.20], 'Asia/Kolkata': [88.36, 22.57], 'Asia/Calcutta': [88.36, 22.57], 'Asia/Karachi': [67.01, 24.86], 'Asia/Dhaka': [90.41, 23.81],
  'Asia/Bangkok': [100.50, 13.76], 'Asia/Singapore': [103.82, 1.35], 'Asia/Hong_Kong': [114.17, 22.32], 'Asia/Shanghai': [121.47, 31.23], 'Asia/Taipei': [121.56, 25.03],
  'Asia/Tokyo': [139.69, 35.69], 'Asia/Seoul': [126.98, 37.57], 'Asia/Manila': [120.98, 14.60], 'Asia/Jakarta': [106.85, -6.21], 'Asia/Jerusalem': [35.22, 31.77],
  'Asia/Tel_Aviv': [34.78, 32.09], 'Asia/Ho_Chi_Minh': [106.66, 10.76], 'Asia/Kuala_Lumpur': [101.69, 3.14], 'Asia/Riyadh': [46.68, 24.71], 'Asia/Tehran': [51.39, 35.69],
  'Australia/Sydney': [151.21, -33.87], 'Australia/Melbourne': [144.96, -37.81], 'Australia/Brisbane': [153.03, -27.47], 'Australia/Perth': [115.86, -31.95], 'Pacific/Auckland': [174.76, -36.85],
  'America/New_York': [-74.01, 40.71], 'America/Chicago': [-87.63, 41.88], 'America/Denver': [-104.99, 39.74], 'America/Los_Angeles': [-118.24, 34.05], 'America/Phoenix': [-112.07, 33.45],
  'America/Toronto': [-79.38, 43.65], 'America/Vancouver': [-123.12, 49.28], 'America/Halifax': [-63.57, 44.65], 'America/Mexico_City': [-99.13, 19.43], 'America/Sao_Paulo': [-46.63, -23.55],
  'America/Argentina/Buenos_Aires': [-58.38, -34.60], 'America/Buenos_Aires': [-58.38, -34.60], 'America/Bogota': [-74.07, 4.71], 'America/Lima': [-77.04, -12.05], 'America/Santiago': [-70.67, -33.45],
};
const tzCity = (tz) => (tz ? tz.split('/').pop().replace(/_/g, ' ') : '');
const atlases = {}, atlasLoading = {};
async function loadAtlas(res) {
  if (atlases[res] || !window.d3?.geoNaturalEarth1 || !window.topojson) return atlases[res] || null;
  atlasLoading[res] ||= fetch(ATLAS[res]).then((r) => r.json()).then((topo) => {
    const fc = topojson.feature(topo, topo.objects.countries);
    fc.features = fc.features.filter((f) => f.id !== '010');
    return (atlases[res] = { fc, byName: new Map(fc.features.map((f) => [f.properties.name.toLowerCase(), f])) });
  }).catch(() => null);
  return atlasLoading[res];
}
const featureIn = (atlas, cc) => {
  if (!atlas || !cc) return null;
  return atlas.byName.get((ALIAS[cc] || regionName(cc, 'en') || '').toLowerCase().replace(/&/g, 'and').replace(/[’]/g, "'")) || null;
};
const pointFor = (atlas, p) => TZ_LL[p.timezone] || (featureIn(atlas, p.country) ? d3.geoCentroid(featureIn(atlas, p.country)) : SMALL[p.country]) || null;

if ('ResizeObserver' in globalThis && $('#map')) new ResizeObserver(() => { const m = $('#map'); if (m._list && m._key) renderMap(m._list); }).observe($('#map'));
async function renderMap(list) {
  const el = $('#map');
  el._list = list;
  const key = JSON.stringify([el.clientWidth, el.clientHeight, document.documentElement.dataset.theme || '', list.map((p) => [p.user_key, p.timezone, p.country])]);
  if (el._key === key && el.firstChild) return updatePins(el, list);
  el._key = key;
  const base = await loadAtlas(110);
  if (!base) { el.innerHTML = `<div class="map-off">${list.map((p) => flag(p.country)).join(' ') || '🌍'}</div>`; return; }
  const W = el.clientWidth || 400, H = el.clientHeight || 220, R = W < 340 ? 9 : 11;
  const pts = list.map((p) => [p, pointFor(base, p)]).filter(([, ll]) => ll);
  el.toggleAttribute('data-none', !pts.length);
  let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
  for (const [, [lo, la]] of pts) { x0 = Math.min(x0, lo); x1 = Math.max(x1, lo); y0 = Math.min(y0, la); y1 = Math.max(y1, la); }
  if (!pts.length) { x0 = -170; x1 = 170; y0 = -50; y1 = 70; }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, minLon = 14, minLat = 8;
  if (x1 - x0 < minLon) { x0 = cx - minLon / 2; x1 = cx + minLon / 2; }
  if (y1 - y0 < minLat) { y0 = cy - minLat / 2; y1 = cy + minLat / 2; }
  const wide = x1 - x0 > 70;
  const atlas = wide ? base : (await loadAtlas(50)) || base;
  const box = { type: 'MultiPoint', coordinates: [[x0, y0], [x1, y1], [x0, y1], [x1, y0], [cx, y0], [cx, y1]] };
  const pad = R * 2 + 6;
  const proj = (wide ? d3.geoNaturalEarth1() : d3.geoMercator()).fitExtent([[pad, pad], [W - pad, H - pad]], box);
  const path = d3.geoPath(proj);
  const on = new Set(list.map((p) => featureIn(atlas, p.country)).filter(Boolean));
  let s = `<svg viewBox="0 0 ${W} ${H}" class="${wide ? '' : 'local'}"><clipPath id="mclip"><rect width="${W}" height="${H}" rx="12"/></clipPath><g clip-path="url(#mclip)">`;
  for (const f of atlas.fc.features) {
    const d = path(f);
    if (d) s += `<path class="land${on.has(f) ? ' on' : ''}" d="${d}"/>`;
  }
  s += '</g>';
  const nodes = pts.map(([p, ll], i) => { const [ax, ay] = proj(ll); return { p, ax, ay, x: ax + Math.cos(i * 2.4) * 0.5, y: ay + Math.sin(i * 2.4) * 0.5 }; });
  const gap = R * 2 + 3;
  for (let it = 0; it < 120; it++) {
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
      if (d < gap) { const k = (gap - d) / d / 2; a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k; }
    }
    for (const n of nodes) { n.x += (n.ax - n.x) * 0.02; n.y += (n.ay - n.y) * 0.02; n.x = Math.max(R + 2, Math.min(W - R - 2, n.x)); n.y = Math.max(R + 2, Math.min(H - R - 2, n.y)); }
  }
  const cities = new Map();
  for (const n of nodes) { const k = `${Math.round(n.ax)},${Math.round(n.ay)}`; if (!cities.has(k)) cities.set(k, n); }
  for (const n of cities.values()) s += `<circle class="anchor" cx="${n.ax.toFixed(1)}" cy="${n.ay.toFixed(1)}" r="2.5"/>`;
  if (!wide || cities.size <= 6) for (const n of cities.values()) s += `<text class="city" x="${(n.ax).toFixed(1)}" y="${(n.ay + R + 14).toFixed(1)}" text-anchor="middle">${esc(tzCity(n.p.timezone))}</text>`;
  for (const n of nodes) {
    const st = nowState(n.p), moved = Math.hypot(n.x - n.ax, n.y - n.ay) > 3;
    if (moved) s += `<line class="leader" x1="${n.ax.toFixed(1)}" y1="${n.ay.toFixed(1)}" x2="${n.x.toFixed(1)}" y2="${n.y.toFixed(1)}"/>`;
    s += `<g class="pin ${st.kind}" data-u="${esc(n.p.user_key)}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})" style="--c:${st.color}">
      ${st.kind === 'work' ? `<circle class="halo" r="${R + 1}"/>` : ''}<circle r="${R}" fill="${colorOf(n.p.user_key)}"/><circle class="ring-out" r="${R}"/><text text-anchor="middle" dy="3.2">${esc(initials(n.p))}</text></g>`;
  }
  const prev = el._world && list.length ? el.querySelector('svg') : null, from = el._world;
  el._world = list.length ? null : proj;
  if (prev && !REDUCED.matches) {
    const [a, b] = from([x0, y1]), [c, d] = from([x1, y0]), k = Math.max(1, Math.min(8, Math.min(W / Math.max(1, c - a), H / Math.max(1, d - b))));
    const tx = W / 2 - ((a + c) / 2) * k, ty = H / 2 - ((b + d) / 2) * k;
    el.style.position = 'relative';
    Object.assign(prev.style, { position: 'absolute', inset: '0', transformOrigin: '0 0' });
    el.insertAdjacentHTML('beforeend', s + '</svg>');
    const next = el.lastElementChild, ease = 'cubic-bezier(.3, .7, .2, 1)';
    prev.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${tx}px, ${ty}px) scale(${k})`, opacity: 0 }], { duration: 700, easing: ease, fill: 'forwards' }).onfinish = () => prev.remove();
    next.animate([{ opacity: 0, transform: `scale(${(1 / k).toFixed(3)})`, transformOrigin: '50% 50%' }, { opacity: 1, transform: 'none', transformOrigin: '50% 50%' }], { duration: 700, easing: ease });
  } else el.innerHTML = s + '</svg>';
  for (const pin of el.querySelectorAll('.pin')) {
    const cur = () => el._list.find((x) => x.user_key === pin.dataset.u) || list.find((x) => x.user_key === pin.dataset.u);
    pin.onclick = () => { location.href = personHref(cur()); };
    hover(pin, () => { const all = el._list || list, maxM = Math.max(1, ...all.flatMap((x) => [x.activeMinutes || 0, x.work?.you || 0])); return personPreview(cur(), projIndex(), maxM); });
  }
}

function updatePins(el, list) {
  for (const pin of el.querySelectorAll('.pin')) {
    const p = list.find((x) => x.user_key === pin.dataset.u);
    if (!p) continue;
    const st = nowState(p);
    const cls = `pin ${st.kind}`;
    if (pin.getAttribute('class') !== cls) pin.setAttribute('class', cls);
    pin.style.setProperty('--c', st.color);
    const halo = pin.querySelector('.halo');
    if (st.kind === 'work' && !halo) pin.insertAdjacentHTML('afterbegin', `<circle class="halo" r="${+pin.querySelector('circle:not(.halo)').getAttribute('r') + 1}"/>`);
    else if (st.kind !== 'work' && halo) halo.remove();
  }
}

const tzMin = () => -new Date().getTimezoneOffset();
const resetText = (t) => { if (!t) return ''; const d = new Date(t), now = new Date(); const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === now.toDateString() ? `resets ${hm}` : t - now < 7 * 864e5 ? `resets ${d.toLocaleDateString([], { weekday: 'short' })} ${hm}` : `resets ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`; };
const asOf = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? `as of ${pad(d.getHours())}:${pad(d.getMinutes())}` : `as of ${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}`; };
const usedLeft = (v, reset, ts) => (v == null ? '–' : `${Math.round(v)}% used · ${Math.max(0, 100 - Math.round(v))}% left · ${reset ? resetText(reset) : asOf(ts)}`);


function renderHealth(h) {
  const r = h.recovery || {}, c = r.check;
  const mism = c ? c.tokenMismatch + c.costMismatch + c.promptMismatch : 0;
  const bad = !!r.error, warn = mism > 0;
  globalThis.PuddleBar?.check(bad ? { level: 'bad', text: 'Error', title: 'Recovering missed data failed: click for the details' }
    : warn ? { level: 'warn', text: `${mism} differ`, title: `${mism} numbers differ from the session logs: click for the details` } : null);
  $('#hs-grid').innerHTML = [
    ['Up', r.startedAt ? dur(Date.now() - r.startedAt) : '—'], ['Last event', h.lastEvent ? ago(h.lastEvent) + ' ago' : '—'],
    ['Events', `${compact(h.events)} <span class="muted">↻${compact(h.bySource?.transcript || 0)}</span>`], ['Last scan', r.lastRun ? ago(r.lastRun) + ' ago' : '—'],
  ].map(([k, v]) => `<div class="hs-cell"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
  $('#hs-check').innerHTML = c && (c.requests || c.prompts)
    ? banner(!mism, mism ? `${mism} value(s) differ from session logs` : `${nf.format(c.requests)} requests · ${nf.format(c.prompts)} prompts match session logs`, mism ? c.examples.map((x) => `${x.kind}: ${JSON.stringify(x.log)} ≠ ${JSON.stringify(x.telemetry)}`).join(' · ') : '')
    : '';
  $('#hs-incidents').innerHTML = (r.incidents || []).map((i) => `<div class="inc"><span>${new Date(i.down_from).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><span class="bar-t" title="${esc(i.reason)}"></span><b>${dur(i.down_to - i.down_from)}</b><span>↻ ${nf.format(i.recovered)}</span></div>`).join('');
}
function banner(ok, title, detail) {
  return `<div class="banner ${ok ? 'ok' : 'warn'}" role="status"><span aria-hidden="true">${ok ? '✓' : '⚠'}</span><div><b>${esc(title)}</b>${detail ? esc(detail) : ''}</div></div>`;
}

const reveal = (c) => globalThis.PuddleShape?.ready(c);
if (shownCard('map')) { reveal($('#map')?.closest('.card')); renderMap([]); }

const cards = (() => {
  const LIST = [
  ];
  const els = (c) => [...document.querySelectorAll(c.near)].filter((el) => shownCard(el.dataset.card));
  const shown = (c) => els(c).some((el) => el.getClientRects().length > 0);
  const got = {}, gotFor = {}, seen = new Set(), asked = {}, tries = {}, retry = {};
  const paramsKey = () => `${PuddleWhen.key(state.range)}|${new Date().toDateString()}`;
  let newest = 0;
  const fetchCard = async (c) => {
    const want = asked[c.key] = paramsKey();
    const q = new URLSearchParams({ from: bounds().from, to: bounds().to, tz: tzMin() });
    const r = await fetch(api(`${c.url}?${q}`)).then((x) => (x.ok ? x.json() : (gone(x.status), null))).catch(() => null);
    if (asked[c.key] !== want) return;
    if (!r) { if (!leaving) { const n = (tries[c.key] = (tries[c.key] || 0) + 1); clearTimeout(retry[c.key]); retry[c.key] = setTimeout(() => { if (asked[c.key] === want) fetchCard(c); }, Math.min(60_000, 2000 * 2 ** n)); } return; }
    tries[c.key] = 0;
    got[c.key] = r; gotFor[c.key] = want;
    try { sessionStorage.setItem(`${viewKey()}|${c.key}`, JSON.stringify({ at: Date.now(), r })); } catch {}
    if (D) { Object.assign(D.team, r); c.draw(); for (const el of els(c)) reveal(el); globalThis.PuddlePerf?.card(c.key); }
  };
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) for (const c of LIST) if (!seen.has(c.key) && e.target.matches(c.near) && shown(c)) { seen.add(c.key); fetchCard(c); }
  }, { rootMargin: '800px 0px' }) : null;
  let watching = false;
  const near = () => { if (!watching) return; for (const c of LIST) if (!seen.has(c.key) && shown(c) && els(c).some((el) => el.getBoundingClientRect().top < (innerHeight || 800) + 800)) { seen.add(c.key); fetchCard(c); } };
  const watch = () => {
    watching = true; near();
    for (const sel of new Set(LIST.map((c) => c.near))) for (const el of document.querySelectorAll(sel)) io?.observe(el);
    addEventListener('scroll', near, { passive: true }); addEventListener('resize', near, { passive: true });
  };
  return {
    data: () => Object.assign({}, ...Object.keys(got).filter((k) => gotFor[k] === paramsKey()).map((k) => got[k])),
    lazy: (k) => LIST.some((c) => c.key === k),
    restore(key) { for (const c of LIST) { const v = recall(`${key}|${c.key}`); if (v?.r) { got[c.key] = v.r; gotFor[c.key] = paramsKey(); } } },
    got: (k) => k in got,
    refresh: () => { near(); for (const c of LIST) if (seen.has(c.key) && shown(c) && asked[c.key] !== paramsKey()) fetchCard(c); },
    live(feed) {
      for (const r of feed) newest = Math.max(newest, r.id || 0);
    },
    stale() { for (const c of LIST) if (seen.has(c.key) && shown(c)) fetchCard(c); },
    seenFeed(feed) { for (const r of feed || []) newest = Math.max(newest, r.id || 0); },
    watch,
  };
})();

let loading = null, again = false;
const rangeBounds = (r) => { const w = PuddleWhen.span(r); return { from: w.from, to: w.to }; };
const inflight = new Map();
let viewCtl = null;
function fetchView(r, { prefetch = false } = {}) {
  const k = PuddleWhen.key(r), hit = inflight.get(k);
  if (!prefetch && hit && Date.now() - hit.at < 5000) { inflight.delete(k); return hit.promise; }
  const { from, to } = rangeBounds(r);
  const bq = new URLSearchParams({ from, to });
  const tq = new URLSearchParams({ from, to, tz: tzMin(), parts: 'core', ...(skipped() ? { skip: skipped() } : {}) });
  let signal;
  if (!prefetch) { if (viewCtl && viewCtl.range !== k) viewCtl.abort(); viewCtl = new AbortController(); viewCtl.range = k; signal = viewCtl.signal; }
  const opt = { signal, ...(prefetch ? { headers: { 'x-puddle-prefetch': '1' } } : {}) };
  const get = (u) => fetch(api(u), opt).then((x) => { if (x.headers.get('x-puddle-stale')) both.stale = true; if (!prefetch && gone(x.status)) return new Promise(() => {}); return x.ok ? x.json() : Promise.reject(new Error(`view ${x.status}`)); });
  const b = get('/api/board?' + bq), t = state.demo ? Promise.all([get('/api/team?' + tq), get('/api/cards/lines?' + tq).catch(() => null)]).then(([x, l]) => (l?.codeLines ? { ...x, codeLines: l.codeLines } : x)) : PuddleCards.load(get, PuddleCards.TEAM, tq).then((rs) => PuddleCards.merge(rs)), both = Object.assign(Promise.all([b, t]), { team: t, boardIn: false, stale: false });
  b.then(() => { both.boardIn = true; }, () => {});
  return both;
}
function prefetch(r) {
  const k = PuddleWhen.key(r);
  if (r === state.range || inflight.has(k)) return;
  const promise = fetchView(r, { prefetch: true }); promise.catch(() => inflight.delete(k));
  inflight.set(k, { at: Date.now(), promise });
  promise.then(([board, team]) => remember(viewKey(r), { board, team })).catch(() => {});
}
let shownKey = null, staleTries = 0, staleTimer = null, failed = 0, failTimer = null;
const viewKey = (r = state.range) => `puddle-view:${state.demo ? 'demo' : TEAM || 'me'}|${PuddleWhen.key(r)}|${skipped()}`;
function remember(key, v) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), ...v }));
    const keys = Object.keys(sessionStorage).filter((k) => k.startsWith('puddle-view:'));
    if (keys.length > 48) for (const k of keys.sort((a, b) => (JSON.parse(sessionStorage.getItem(a)).at - JSON.parse(sessionStorage.getItem(b)).at)).slice(0, keys.length - 48)) sessionStorage.removeItem(k);
  } catch {  }
}
function recall(key) { try { const v = JSON.parse(sessionStorage.getItem(key) || 'null'); return v && Date.now() - v.at < 30 * 60_000 ? v : null; } catch { return null; } }
async function load() {
  macs();
  if (loading) { again = true; return loading; }
  loading = (async () => {
    try {
      const key = viewKey();
      if (shownKey !== key) {
        const v = recall(key);
        cards.restore(key);
        if (v) {
          D = { board: v.board, team: { ...v.team, ...cards.data() } };
          people = D.team.people.map((u) => ({ ...u, last_active: u.lastActive }));
          for (const b of document.querySelectorAll('#range button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.range));
          render(); globalThis.PuddlePerf?.drawn('team');
        } else if (D) $('#grid')?.classList.add('switching');
        shownKey = key;
      }
      const view = fetchView(state.range);
      let whole = false;
      view.team?.then((team) => {
        if (whole || view.boardIn || shownKey !== key) return;
        D = { board: D?.board || null, team: { ...team, ...cards.data() } };
        people = team.people.map((u) => ({ ...u, last_active: u.lastActive }));
        for (const b of document.querySelectorAll('#range button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.range));
        render(); globalThis.PuddlePerf?.drawn('team');
      }, () => {});
      const [board, team] = await view;
      whole = true;
      D = { board, team: { ...team, ...cards.data() } };
      lastLoad = Date.now();
      appliedUpTo = team.maxId || Math.max(0, ...(board.feed || []).map((r) => r.id || 0)); applied.clear(); addCounts(liveBuf);
      remember(key, { board, team });
      cards.seenFeed(board.feed);
      var flights = Fx.plan(board.feed);
      people = team.people.map((u) => ({ ...u, last_active: u.lastActive }));
      for (const b of document.querySelectorAll('#range button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.range));
      failed = 0; clearTimeout(failTimer);
      render(); globalThis.PuddleBar?.fetched('ok');
      if (said !== key) { said = key; announce(`${RANGE_LABEL[state.range] || 'Team'} loaded`); }
      globalThis.PuddlePerf?.drawn('team'); globalThis.PuddleHeal?.drawn();
      Fx.run(flights);
      cards.refresh();
      if (view.stale && staleTries < 4) { staleTries++; clearTimeout(staleTimer); staleTimer = setTimeout(() => load(), 2500 * staleTries); } else if (!view.stale) staleTries = 0;
    } catch (e) {
      if (e?.name === 'AbortError') return;
      console.error(e);
      if (!/ 503$/.test(e?.message || '')) globalThis.PuddleBar?.fetched('fail');
      failed++; clearTimeout(failTimer); failTimer = setTimeout(() => load(), Math.min(60_000, 2000 * 2 ** failed));
    } finally {
      loading = null;
      if (again) { again = false; load(); }
    }
  })();
  return loading;
}

const RANGE_LABEL = { '1d': 'One day', '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days' };
function renderTeamCards() {
  const T = globalThis.TeamCards; if (!T || !D) return;
  const ppl = new Map(D.team.people.map((p) => [p.user_key, p])), { from, to } = bounds();
  const ctx = { team: D.team, period: state.range === '1d' ? PuddleWhen.dayLabel() : RANGE_LABEL[state.range] || 'Last 7 days', win: { from, to }, days: Math.max(1, Math.round((to - from) / DAY)), cat: { CATS, CAT },
    colorOf, nameOf: (k) => shortName(ppl.get(k)), lines: D.team.codeLines || null };
  const labName = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('lab'), labT = labName && T[`${labName.replace(/s$/, '')}Lab`];
  if (labT) {
    const g = $('#grid'), sig = (labT.sig?.(ctx) ?? '') + state.range;
    if (g._lab === sig) return;
    g._lab = sig; g.classList.add('plab');
    for (const c of g.querySelectorAll(':scope > .lab-card')) c.remove();
    for (const h of labT.cards(ctx)) { const t = document.createElement('template'); t.innerHTML = h.trim(); const sec = t.content.firstElementChild; g.append(sec); labT.draw(sec, ctx, { hover }); }
    return;
  }
  for (const id of ['when', 'what', 'prompts', 'tokens', 'code', 'models', 'plugins']) {
    const sec = document.querySelector(`#grid > [data-card="${id}"]`);
    if (!sec || !shownCard(id)) continue;
    const size = layout.size(id) || 'm';
    let html; try { html = T[id].html({ ...ctx, size }); } catch (e) { console.error(e); html = T.none(id, size); }
    const sig = `${html}|${sec.clientWidth}|${sec.clientHeight}|${Boolean(D.team.daily)}|${Boolean(D.team.dailyByUser)}|${Boolean(D.team.codeLines)}`;
    if (sec._sig === sig) continue;
    sec._sig = sig;
    const t = document.createElement('template'); t.innerHTML = html.trim();
    const n = t.content.firstElementChild;
    for (const c of [...sec.classList]) if (/^(cr-|tk-)/.test(c)) sec.classList.remove(c);
    for (const c of n.classList) sec.classList.add(c);
    sec.dataset.sz = n.dataset.sz; sec.dataset.learn = `card:${id}`;
    if (n.dataset.none) sec.dataset.none = '1'; else delete sec.dataset.none;
    const ctl = [...sec.children].filter((c) => c.classList.contains('lay-ctl'));
    sec.replaceChildren(...n.childNodes, ...ctl);
    if (!n.dataset.none) try { T[id].draw(sec, ctx, { hover }); } catch (e) { console.error(e); }
    reveal(sec);
  }
}
document.addEventListener('teamcards', () => renderTeamCards());

function render() {
  if (!D || document.body.classList.contains('leaving')) return;
  $('#grid')?.classList.remove('switching');
  $('#grid')?.setAttribute('aria-busy', 'false');
  for (const c of document.querySelectorAll('#grid > .card[data-wait]')) if (!cards.lazy(c.dataset.card) || cards.got(c.dataset.card)) reveal(c);
  renderPeople(D);
  renderTeamCards();
  if (D.board) renderHealth(D.board.health);
}

const Fx = (() => {
  let seen = null;
  const row = (f) => { const p = people.find((x) => x.email === f.email); return p ? document.querySelector(`.sq[data-u="${CSS.escape(p.user_key)}"]`) : null; };
  const T = {
    prompt:  { ic: '✎', c: 'var(--s5)', to: row, sound: 'prompt' },
    coin:    { ic: '⚡︎', c: 'var(--s1)', to: row, sound: 'request' },
    tool:    { ic: '⚙︎', c: 'var(--s3)', to: row, sound: 'tool' },
    fail:    { ic: '✕', c: 'var(--critical)', to: row, sound: 'fail', shake: true },
    recover: { ic: '↻', c: 'var(--s1)', to: () => $('#status'), sound: 'recover' },
  };
  function plan(feed) {
    const top = feed[0]?.id ?? 0;
    if (seen == null) { seen = top; return []; }
    const fresh = feed.filter((e) => e.id > seen && Date.now() - e.ts < 20_000).sort((a, b) => a.id - b.id);
    seen = Math.max(seen, top);
    if (!fresh.length) return [];
    const out = [];
    for (const e of fresh.filter((e) => e.name === 'api_error' || e.success === 0).slice(0, 2)) out.push({ type: 'fail', email: e.email, label: e.tool_name || 'error' });
    const per = (pred) => { const m = new Map(); for (const e of fresh.filter(pred)) m.set(e.email, [...(m.get(e.email) || []), e]); return m; };
    for (const [email, es] of per((e) => e.name === 'user_prompt')) out.push({ type: 'prompt', email, label: `+${es.length}` });
    const tools = new Map();
    for (const e of fresh.filter((e) => e.name === 'tool_result' && e.success !== 0)) tools.set(e.tool_name + '|' + e.email, e);
    for (const e of [...tools.values()].slice(0, 3)) out.push({ type: 'tool', email: e.email, tool: e.tool_name, label: (e.tool_name || 'tool').replace(/^mcp__/, '') });
    for (const [email, es] of per((e) => e.name === 'api_request')) {
      const cost = es.reduce((x, e) => x + (e.cost_usd || 0), 0), tok = es.reduce((x, e) => x + evTokens(e), 0);
      out.push({ type: 'coin', email, label: showCost() ? `+${usd(cost)}` : `+${compact(tok)}` });
    }
    if (fresh.some((e) => e.source === 'transcript')) out.push({ type: 'recover', email: null, label: '↻' });
    return out.slice(0, 7);
  }

  function run(flights) {
    flights.forEach((f, i) => setTimeout(() => fly(f), i * 230));
  }

  function fly(f) {
    const dst = T[f.type].to(f);
    if (dst && Motion.any()) bump(dst, 0.035);
    land(f, dst);
  }

  function bump(el, strength = 0.03, axis = 'scale') {
    if (!Motion.any()) return;
    const k = Motion.impulse({ amplitude: strength, frequency: axis === 'scale' ? 3.2 : 7, decay: 11, duration: 420 });
    el.animate(k.map((v) => ({ transform: axis === 'scale' ? `scale(${1 + v})` : `translateX(${v * 40}px)` })), { duration: 420, easing: 'linear', composite: 'add' });
  }

  function land(f, dst) {
    const t = T[f.type];
    Sound.play(t.sound, 0, f.email ? people.findIndex((p) => p.email === f.email) : null);
    if (t.after) t.after();
    if (!dst) return;
    if (!Motion.any()) return;
    dst.style.setProperty('--hit', t.c);
    dst.classList.remove('fx-hit'); void dst.offsetWidth;
    dst.classList.add('fx-hit');
    setTimeout(() => dst.classList.remove('fx-hit'), 1100);
    if (t.shake) bump(dst, 0.04, 'x');
    if (f.type !== 'recover' && f.type !== 'coin') floatText(dst, f.type === 'tool' ? '✓' : f.label, t.c);
  }

  function floatText(el, text, color) {
    if (!Motion.any()) return;
    const r = el.getBoundingClientRect();
    const n = document.createElement('div');
    n.className = 'fx-float'; n.textContent = text; n.style.color = color;
    document.body.appendChild(n);
    const w = n.offsetWidth;
    n.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width - 28))}px`;
    n.style.top = `${Math.max(24, Math.min(innerHeight - 24, r.top + 10))}px`;
    n.animate([{ transform: 'translateY(4px)', opacity: 0 }, { transform: 'translateY(-3px)', opacity: 1, offset: 0.2 }, { transform: 'translateY(-16px)', opacity: 0 }],
      { duration: 1300, easing: 'cubic-bezier(.15,.7,.3,1)' }).onfinish = () => n.remove();
  }

  function hear(feed) {
    const flights = plan(feed);
    flights.forEach((f, i) => Sound.play(T[f.type].sound, i * 260, f.email ? people.findIndex((p) => p.email === f.email) : null));
  }

  return { plan, run, hear, reset() { seen = null; } };
})();

const soundBtn = $('#sound-btn');
soundBtn.setAttribute('aria-pressed', String(Sound.on));
const soundHint = () => { soundBtn.classList.toggle('blocked', Sound.on && Sound.blocked); soundBtn.title = !Sound.on ? 'Sounds off' : Sound.blocked ? 'Sounds are on: click anywhere on the page to hear them again' : 'Sounds on'; };
addEventListener('puddle:sound', soundHint); soundHint();
soundBtn.onclick = () => {
  Sound.on = !Sound.on;
  soundBtn.setAttribute('aria-pressed', String(Sound.on));
  soundHint();
  if (Sound.on) { Sound.play('toggle'); soundBtn.classList.remove('ping'); void soundBtn.offsetWidth; soundBtn.classList.add('ping'); }
};
for (const b of document.querySelectorAll('#range button')) b.onclick = () => {
  state.range = b.dataset.r; save();
  for (const x of document.querySelectorAll('#range button')) x.setAttribute('aria-pressed', String(x === b));
  load();
};
addEventListener('puddle-day', () => { if (state.range === '1d') load(); });
for (const b of document.querySelectorAll('#range button')) { b.addEventListener('pointerenter', () => prefetch(b.dataset.r)); b.addEventListener('pointerdown', () => prefetch(b.dataset.r)); }
const learnBtn = $('#learn-btn');
function applyLearn() { document.body.classList.toggle('learn', LEARN.on); learnBtn.setAttribute('aria-pressed', String(LEARN.on)); learnBtn.title = LEARN.on ? 'Learn mode on: hover anything for an explanation' : 'Learn mode: explain everything'; }
learnBtn.onclick = () => { LEARN.on = !LEARN.on; applyLearn(); hideTip(); Sound.play('toggle'); toast(LEARN.on ? '? Learn mode on — hover anything to see what it means' : 'Learn mode off'); };
applyLearn();

globalThis.PuddleTheme?.onChange((t, from) => {
  if (from === 'user') { Sound.play('toggle'); toast(t === 'auto' ? 'Theme follows your system' : `${t[0].toUpperCase()}${t.slice(1)} theme`); }
  if (D) render();
});
const menu = $('#menu'), menuBtn = $('#menu-btn');
if (menuBtn) menuBtn.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; menuBtn.setAttribute('aria-expanded', String(!menu.hidden)); };
document.addEventListener('click', () => { if (menu) { menu.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (menu) menu.hidden = true; hideTip(); } });
$('#status').onclick = () => { $('#hs-now').textContent = $('#status').title; $('#health-sheet').showModal(); };
for (const b of document.querySelectorAll('[data-act]')) b.onclick = () => act(b.dataset.act);

function fromHere() {
  const t = document.title.includes(' · ') ? document.title.split(' · ')[0] : null;
  return globalThis.PuddleBar?.from(state.demo ? 'the demo team' : globalThis.PuddleBar?.teamName(TEAM) || t || 'the team') || ''; }
const post = (url, body) => fetch(api(url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-claude-usage': '1' }, body: JSON.stringify(body || {}) })
  .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }));
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3200); }

async function act(a) {
  if (menu) menu.hidden = true;
  if (a === 'cost') {
    state.cost = !showCost(); save();
        toast(showCost() ? '$ Cost estimates on (API list prices)' : 'Cost hidden — behaviour only');
    Fx.reset(); render(); Fx.plan(D?.board?.feed || []);
    return;
  }
  if (a === 'demo') {
    state.demo = !state.demo; save(); applyDemo();
    const u = new URL(location.href); u.searchParams.delete('demo'); history.replaceState(null, '', u);
    Fx.reset(); D = null; connect();
    toast(state.demo ? '◎ Demo team — synthetic people, your data is untouched' : 'Back to your real data');
    load();
    return;
  }
  if (a === 'reset') { $('#reset-input').value = ''; $('#reset-go').disabled = true; $('#reset-dlg').showModal(); $('#reset-input').focus(); }
  if (a === 'recover') {
    toast('Scanning session logs…');
    const r = await post('/api/recover');
    const n = r.data.lastRecovered ? Object.values(r.data.lastRecovered).reduce((x, y) => x + y, 0) : 0;
    toast(r.ok ? (n ? `↻ Recovered ${n} events` : `✓ Nothing missing · ${r.data.filesScanned} logs`) : 'Recovery failed');
    Sound.play(!r.ok ? 'fail' : n ? 'recover' : 'toggle');
    load();
  }
}
$('#reset-input').oninput = (e) => { $('#reset-go').disabled = e.target.value.trim() !== 'RESET'; };
$('#reset-form').onsubmit = async (e) => {
  e.preventDefault();
  const r = await post('/api/reset', { confirm: 'RESET' });
  if (r.ok) { $('#reset-dlg').close(); Fx.reset(); toast('Data deleted'); Sound.play('remove'); load(); } else { toast('Reset failed'); Sound.play('fail'); }
};


const applied = new Set(); let appliedUpTo = 0;
const liveBuf = [];
function addCounts(rows) {
  let changed = false;
  for (const r of rows) {
    if (!r.id || r.id <= appliedUpTo || applied.has(r.id)) continue;
    const p = D?.team.people.find((x) => x.user_key === r.user_key); if (!p) continue;
    applied.add(r.id); changed = true;
    if (r.name === 'user_prompt') p.prompts = (p.prompts || 0) + 1;
    else if (r.name === 'api_request') { p.requests = (p.requests || 0) + 1; p.tokens = (p.tokens || 0) + evTokens(r); p.cost = (p.cost || 0) + (r.cost_usd || 0); }
    else if (r.name === 'tool_result') { p.tools = (p.tools || 0) + 1; const k = catOf(r.tool_name); if (p.mix && k in p.mix) p.mix[k]++; }
  }
  return changed;
}
function liveRows(feed) {
  for (const r of feed) { liveBuf.push(r); } while (liveBuf.length > 2000) liveBuf.shift();
  let changed = addCounts(feed);
  for (const r of [...feed].sort((a, b) => a.ts - b.ts)) {
    const p = D.team.people.find((x) => x.user_key === r.user_key);
    if (!p) continue;
    const n = (p.now ||= {});
    if (['user_prompt', 'api_request', 'tool_result', 'tool_decision'].includes(r.name) && !(n.lastTs >= r.ts)) { n.lastTs = r.ts; n.last = r.name; changed = true; }
    if (['tool_result', 'tool_decision'].includes(r.name) && !(n.toolTs >= r.ts)) { n.toolTs = r.ts; n.tool = r.tool_name; n.doing = catOf(r.tool_name); changed = true; }
    if (r.name === 'user_prompt' && !(n.promptTs >= r.ts)) { n.promptTs = r.ts; changed = true; }
    if (r.session_id && ['user_prompt', 'api_request', 'tool_result', 'tool_decision'].includes(r.name)) {
      const list = (n.sessions ||= []), x = list.find((y) => y.id === r.session_id);
      if (x) { if (!(x.ts >= r.ts)) { x.ts = r.ts; changed = true; } if (r.client && !x.client) x.client = AG()?.canonicalClient(r.client) || r.client; }
      else { list.push({ id: r.session_id, agent: r.agent || 'claude-code', client: AG()?.canonicalClient(r.client) || r.client || null, ts: r.ts }); changed = true; }
      n.sessions = list.filter((y) => Date.now() - y.ts < 10 * 60_000);
    }
    if (['user_prompt', 'api_request', 'tool_result'].includes(r.name) && !(n.everTs >= r.ts)) n.everTs = r.ts;
  }
  if (changed) { people = D.team.people.map((u) => ({ ...u, last_active: u.lastActive })); renderPeople(D); }
  Fx.run(Fx.plan(feed));
  cards.live(feed);
}
let es = null, stale = false, live = false, opened = false;
let lastLoad = 0, soonTimer = null;
function soon() {
  if (soonTimer) return;
  const wait = Math.max(0, lastLoad + 60_000 - Date.now());
  soonTimer = setTimeout(() => { soonTimer = null; load(); cards.stale(); }, wait);
}
async function listen() {
  stale = true;
  if (!Sound.on) return;
  const feed = await fetch(api('/api/events?limit=60&' + qs())).then((r) => r.json()).catch(() => null);
  if (Array.isArray(feed)) Fx.hear(feed);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && stale) { stale = false; load(); } });
function connect() {
  es?.close();
  es = new EventSource(api('/api/stream'));
  globalThis.PuddleBar?.stream(false);
  es.onopen = () => { const back = opened && !live; live = true; opened = true; globalThis.PuddleBar?.stream(true); if (back) { load(); cards.stale(); } };
  es.onerror = () => {
    live = false; globalThis.PuddleBar?.stream(false);
    if (es.readyState !== EventSource.CLOSED || leaving) return;
    fetch(api('/api/macs?' + qs())).then((r) => { if (!gone(r.status)) setTimeout(connect, 5000 + Math.random() * 10_000); }, () => setTimeout(connect, 5000 + Math.random() * 10_000));
  };
  es.addEventListener('version', (ev) => globalThis.PuddleHeal?.saw(ev.data));
  es.addEventListener('update', (ev) => {
    macs();
    let d = null; try { d = JSON.parse(ev.data); } catch {  }
    if (d?.version) globalThis.PuddleHeal?.saw(d.version);
    const feed = Array.isArray(d?.feed) ? d.feed : null;
    if (document.hidden) { stale = true; if (feed && Sound.on) Fx.hear(feed); else if (!feed) listen(); return; }
    globalThis.PuddlePerf?.live('arrived');
    if (feed?.length && D) liveRows(feed);
    globalThis.PuddlePerf?.live('drawn');
    soon();
  });
}
function applyDemo() {
  document.body.classList.toggle('demo', !!state.demo);
  $('#demo-toggle')?.setAttribute('aria-checked', String(!!state.demo));
  $('#demo-btn')?.setAttribute('aria-pressed', String(!!state.demo));
  const h = document.querySelector('h2[data-learn="card:team"]');
  if (h) { h.dataset.name ??= h.textContent; h.textContent = state.demo ? 'Demo team' : h.dataset.name; }
}
applyDemo();
layout.ready.then(() => cards.watch());
connect();
addEventListener('puddle:online', () => load());
setInterval(() => { if (live) return; if (!document.hidden) load(); else if (Sound.on) listen(); }, 60_000);
let shown = '';
const nowSig = () => (D?.team?.people || []).map((p) => `${p.user_key}:${nowState(p).kind}:${(p.recent || []).some((r) => r.last && Date.now() - r.last < globalThis.TeamCards.ONLINE_MS)}`).join('|');
setInterval(() => { if (!D || document.hidden) return; const sig = nowSig(); if (sig !== shown) { shown = sig; render(); } }, 30_000);
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(render, 120); });
load();
