'use strict';

const $ = (s) => document.querySelector(s);
const SOLO = document.body.classList.contains('personal');
const HOUR = 3600_000, DAY = 24 * HOUR;
const state = { range: '7d' };
try { Object.assign(state, JSON.parse(localStorage.getItem('cu2') || '{}')); } catch {}
const EMBED = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).has('embed');
if (state.range === 'today' || EMBED) state.range = '7d';
delete state.user; delete state.tab; delete state.zoom; delete state.fit;
const save = () => { if (EMBED) return; try { localStorage.setItem('cu2', JSON.stringify(state)); } catch {} };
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
const dur = (ms) => (ms == null ? '—' : ms < 1000 ? `${Math.round(ms)}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s` : ms < HOUR ? `${Math.floor(ms / 60_000)}m${pad(Math.round((ms % 60_000) / 1000))}` : `${Math.floor(ms / HOUR)}h${pad(Math.floor((ms % HOUR) / 60_000))}`);
const { esc, pad, ago, initial } = globalThis.PuddleFmt;

let people = [];
const Colour = globalThis.PuddleColour;
const colorOf = (key) => Colour.cssOf(people.find((p) => p.user_key === key) || { user_key: key });
const shortName = (p) => {
  const full = displayName(p), first = full.split(' ')[0], others = people.filter((x) => x.user_key !== p?.user_key).map(displayName);
  if (!others.some((n) => n.split(' ')[0] === first) || !full.includes(' ')) return first;
  const ini = (n) => { const w = n.split(' '); return w.length > 1 ? `${w[0]} ${initial(w.at(-1))}.` : w[0]; };
  return others.some((n) => ini(n) === ini(full)) ? full : ini(full);
};
const initials = (p) => {
  const n = (p?.name || p?.email || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return (initial(n[0]) || '?') + initial(n[1]);
};
const flag = (cc) => (cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : '');
const regionName = (cc, lang) => { try { return new Intl.DisplayNames(lang ? [lang] : undefined, { type: 'region' }).of(cc); } catch { return cc; } };
const localTime = (tz) => { try { return new Date().toLocaleTimeString([], { timeZone: tz, hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const isLive = (p) => p.last_active && Date.now() - p.last_active < 3 * 60_000;
const displayName = (p) => p?.name || (p?.email || '').replace(/@.*/, '') || 'Unknown';

function bounds() {
  const w = PuddleWhen.span(state.range);
  return { from: w.from, to: w.to, len: w.to - w.from };
}
if (new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('demo') === '1') state.demo = true;
else if (!document.body.hasAttribute('data-demo')) state.demo = false;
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
  PuddleAsk.signIn(status);
  return true;
}
function qs(extra = {}) {
  const { from, to } = bounds();
  return new URLSearchParams({ from, to, ...extra }).toString();
}

const { hideTip, hover } = globalThis.PuddleTips;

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

const AG = () => globalThis.PuddleAgents;

const MACS = new Map();
async function macs() {
  if (state.demo || !TEAM || document.hidden) return;
  const m = await PuddleAsk.get(api('/api/macs?' + qs())).then((r) => r.data, () => null);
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

const stripSlots = () => {
  const { from, to } = D?.at || bounds(), days = [], d = new Date(from); d.setHours(0, 0, 0, 0);
  for (; d.getTime() < to; d.setDate(d.getDate() + 1)) days.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  if (days.length <= 31) return days.map((k) => [k]);
  const out = []; for (const k of days) { if (!out.length || new Date(`${k}T12:00:00`).getDay() === 1) out.push([]); out.at(-1).push(k); } return out;
};
const hmm = (m) => { const t = Math.round(m || 0); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

const personHref = (p) => { const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search), team = q.get('team'), slug = (location.pathname.match(/^\/team\/([a-z0-9-]+)\/?$/) || [])[1];
  if (state.demo && q.get('crew') === 'home' && /^demo-[a-z]+$/.test(p.user_key)) return `/demo/@${p.user_key.slice(5)}`;
  if (slug && p.handle) return `/team/${slug}/@${p.handle}`;
  return `/person?${state.demo ? 'demo=1&' : team ? `team=${encodeURIComponent(team)}&` : ''}user=${encodeURIComponent(p.user_key)}`; };

const agentsOf = (p) => { const by = new Map();
  for (const c of p.clients || []) { const a = AG()?.client(c.client)?.agent || 'claude-code'; by.set(a, (by.get(a) || 0) + c.sessions); }
  return [...by].sort((a, b) => b[1] - a[1]); };
const sevOf = globalThis.PuddleLook.sev;
const limRows = (p) => globalThis.PuddleLook.plans(p).flatMap((a) => [['5H', a.five_pct], ['7D', a.week_pct]].filter(([, v]) => v != null)
  .map(([w, v]) => { const id = AG()?.planTool(a.agent) || a.agent; return { c: v >= 80 ? sevOf(v) : AG()?.color(id) || sevOf(v), w: v / 100, n: `${AG()?.mark(id, 12) || ''}${w}`, v: `${Math.round(v)}%` }; }));
const flagOf = (p) => { const f = globalThis.PuddleFlag?.(p.country); return f ? `<span class="sq-flag">${f}</span>` : ''; };
function personTip(p) {
  const t = p.today || {};
  return globalThis.TeamCards.ptt(`<span>${esc(displayName(p))}</span><span class="tt-at">${esc(localTime(p.timezone))}</span>`, `${t.you ? hmm(t.you) : '—'}<span class="pl-u">${t.you ? 'h today' : 'today'}</span>`, t.usualYou ? `${hmm(t.usualYou)} h usual day` : '', limRows(p), '', '', `<div class="pwt-day" style="--you:${colorOf(p.user_key)}">${globalThis.TeamCards.todayParts(p, ['work', 'online'].includes(nowState(p).kind)).day.split('<div class="pv-keys"')[0]}</div>`);
}

const lastAct = new Map();
const sqNow = new Map();
function renderSquares(team) {
  const el = $('#ptable');
  if (!el.classList.contains('sqs')) el.className = 'sqs';
  el.setAttribute('role', 'list');
  const RANK = { work: 0, online: 1, away: 2, off: 3 };
  const list = [...team].sort((a, b) => RANK[nowState(a).kind] - RANK[nowState(b).kind] || displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' }));
  const slots = stripSlots();
  const sums = (p) => { const by = new Map((p.work?.days || []).map(([k, a]) => [k, a])); return slots.map((ks) => ks.reduce((a, k) => a + (by.get(k) || 0), 0)); };
  const maxS = Math.max(1, ...team.flatMap(sums));
  const items = list.map((p) => {
    const st = nowState(p), ag = agentsOf(p), pl = globalThis.PuddleLook.plans(p);
    const lims = ag.map(([id]) => { const x = pl.find((a) => (AG()?.planTool(a.agent) || a.agent) === id), v = x ? Math.max(x.five_pct ?? 0, x.week_pct ?? x.month_pct ?? 0) : null, d = v == null ? 0 : Math.max(v ? 8 : 0, Math.min(100, v)) * 3.6;
      return `<span class="sq-lr${v == null ? ' unknown' : ''}" style="--g:conic-gradient(${sevOf(v)} 0 ${d}deg, var(--grid) ${d}deg 360deg)">${AG()?.mark(id, 12) || ''}</span>`; }).join('');
    const days = sums(p), last = days.length - 1, act = st.kind === 'work' ? (CAT[st.ic]?.verb || 'Thinking') : '', fresh = act && lastAct.get(p.user_key) !== act;
    lastAct.set(p.user_key, act);
    sqNow.set(p.user_key, p);
    return { key: p.user_key, cls: `sq ${st.kind}`, href: personHref(p), label: [displayName(p), `${hv(p.activeMinutes)} h`, act].filter(Boolean).join(', '), html: `<span class="sq-nm">${flagOf(p)}<b>${esc(shortName(p))}</b><span class="sq-lims">${lims}</span></span>
      <span class="sq-mid"><span class="sq-h" style="--n:${hv(p.activeMinutes).length}"><b>${hv(p.activeMinutes)}</b><small>h</small></span></span>
      ${act ? `<span class="sq-act${fresh ? ' in' : ''}" style="--c:${st.color}">${icon(st.ic)}<b>${act}</b></span>` : ''}
      <span class="sq-bars">${days.map((v, i) => `<i class="${v ? '' : 'e'}${i === last && (st.kind === 'work' || st.kind === 'online') ? ' now' : ''}" style="--h:${v ? Math.max(8, (v / maxS) * 100) : 100}%"></i>`).join('')}</span>` };
  });
  const have = new Map([...el.querySelectorAll(':scope > .sq')].map((x) => [x.dataset.u, x]));
  el.querySelector(':scope > .empty')?.remove();
  for (const [k, x] of have) if (!items.some((i) => i.key === k)) { x.remove(); have.delete(k); }
  const nodes = items.map((i) => {
    let x = have.get(i.key);
    if (!x) { x = document.createElement('a'); x.setAttribute('role', 'listitem'); x.dataset.u = i.key; hover(x, () => personTip(sqNow.get(i.key))); }
    if (x.className !== i.cls) x.className = i.cls;
    if (x.getAttribute('href') !== i.href) x.setAttribute('href', i.href);
    if (x.getAttribute('aria-label') !== i.label) x.setAttribute('aria-label', i.label);
    if (x._h !== i.html) { if (x._h == null) x.innerHTML = i.html; else morphKids(x, i.html); x._h = i.html; }
    return x;
  });
  const order = () => { const n = el._next; if (!n || el.matches(':hover') || el.contains(document.activeElement)) return; el._next = null; if (n.some((x, j) => el.children[j] !== x)) slide(el, () => place(el, n, el._add?.parentNode === el ? el._add : null)); fitPeople(); };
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
const sqTpl = document.createElement('template');
function syncKids(a, b) {
  const ac = [...a.childNodes], bc = [...b.childNodes];
  bc.forEach((n, i) => {
    const o = ac[i];
    if (!o) a.append(n);
    else if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) a.replaceChild(n, o);
    else if (o.nodeType === 1) {
      for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
      for (const at of n.attributes) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
      syncKids(o, n);
    } else if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue;
  });
  for (const o of ac.slice(bc.length)) o.remove();
}
function morphKids(x, html) { sqTpl.innerHTML = html; syncKids(x, sqTpl.content); }
function place(el, want, tail) {
  const pos = new Map([...el.children].filter((c) => want.includes(c)).map((c, i) => [c, i])), tops = [], prev = new Array(want.length).fill(-1);
  want.forEach((c, j) => {
    const v = pos.get(c); if (v == null) return;
    let lo = 0, hi = tops.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pos.get(want[tops[m]]) < v) lo = m + 1; else hi = m; }
    if (lo) prev[j] = tops[lo - 1];
    tops[lo] = j;
  });
  const keep = new Set();
  for (let j = tops.length ? tops[tops.length - 1] : -1; j >= 0; j = prev[j]) keep.add(want[j]);
  let next = tail;
  for (let j = want.length - 1; j >= 0; j--) { if (!keep.has(want[j])) el.insertBefore(want[j], next); next = want[j]; }
}
function slide(el, move) {
  const was = new Map([...el.children].map((x) => [x, x.getBoundingClientRect()]));
  move();
  if (REDUCED.matches) return;
  for (const x of el.children) {
    const a = was.get(x); if (!a) continue;
    for (const m of x.getAnimations()) if (m.id === 'slide') m.cancel();
    if (x._slide) x.style.transform = x._slide = '';
    const b = x.getBoundingClientRect(); if (a.left === b.left && a.top === b.top) continue;
    const from = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
    x.style.transform = x._slide = from;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (x._slide !== from) return;
      x.style.transform = x._slide = '';
      x.animate([{ transform: from }, { transform: 'none' }], { id: 'slide', duration: EMBED ? 180 : 450, easing: 'cubic-bezier(.3, .7, .2, 1)' });
    }));
  }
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
  const size = globalThis.PuddleShape?.people() || 0;
  if (!D && !size && (state.demo || globalThis.PuddleShape?.had('people'))) return;
  if (!D) el.className = 'sqs';
  const sq = el.querySelector(':scope > .sq, :scope > .sq-add'), rowH = parseFloat(getComputedStyle($('#grid')).gridAutoRows);
  if ((!sq && D) || !rowH) return;
  const like = sq ? null : Object.assign(document.createElement('span'), { className: 'sq', innerHTML: '<span class="sq-nm"><b>M</b><span class="sq-lims"><span class="sq-lr"></span></span></span><span class="sq-mid"><span class="sq-h" style="--n:4"><b>0:00</b><small>h</small></span></span><span class="sq-bars"><i style="--h:100%"></i></span>' });
  if (like) el.append(like);
  const per = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || 1, gap = parseFloat(getComputedStyle(el).rowGap) || 0;
  const n = D ? el.querySelectorAll(':scope > .sq, :scope > .sq-add').length : (size || 1) + (inviter() ? 1 : 0), rows = Math.ceil(n / per);
  const top = el.getBoundingClientRect().top - card.getBoundingClientRect().top, below = -parseFloat(getComputedStyle(el).marginBottom) || 0;
  const need = top + rows * (sq || like).getBoundingClientRect().height + (rows - 1) * gap - below;
  like?.remove();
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

const { IC: FLAG_IC, LABEL: FLAG_LABEL } = globalThis.PuddleLook;
function renderAttention(team) {
  const items = globalThis.PuddleLook.order(team.flatMap((p) => p.flags.map((f) => ({ p, ...f }))));
  const open = items.filter((i) => !i.acknowledged), warn = open.filter((i) => i.level === 'warn').length;
  const hidden = team.reduce((a, p) => a + (p.hiddenFlags?.length || 0), 0);
  $('#att-count').innerHTML = globalThis.PuddleLook.head(open.length, warn, items.length);
  const firstName = (p) => esc(displayName(p).split(' ')[0]);
  $('#attention').innerHTML = items.length
    ? items.map((it) => `<li class="att ${it.level}${it.acknowledged ? ' ack' : ''}" data-u="${esc(it.p.user_key)}" data-k="${it.kind}" data-learn="flag:${it.kind}">
        <span class="att-ic" aria-hidden="true">${FLAG_IC[it.kind] || '•'}</span><b>${esc(FLAG_LABEL[it.kind] || it.kind)}</b><span class="att-who">${firstName(it.p)}${it.at ? `<time class="att-when" title="${esc(new Date(it.at).toLocaleString())}">${ago(Math.min(it.at, Date.now() - 60_000))}</time>` : ''}</span>
        <span class="att-fb">${globalThis.PuddleLook.rate(it.acknowledged)}</span></li>`).join('')
    : '';
  $('#attention').closest('.issues')?.classList.toggle('clear', !items.length);
  const fb = D?.team.feedback || [];
  const yes = fb.reduce((a, r) => a + r.yes, 0), no = fb.reduce((a, r) => a + r.no, 0);
  $('#att-acc').innerHTML = (yes + no ? `<b>${Math.round((yes / (yes + no)) * 100)}%</b> rated useful (${yes} of ${yes + no})` : 'Rate each flag ✓ useful or ✕ not an issue')
    + (hidden ? ` · ${hidden} hidden as not an issue` : '');
  hover($('#att-acc'), () => (yes + no ? globalThis.TeamCards.ptt('Rated useful', '', '', fb.map((r) => ({ c: 'var(--s3)', w: r.yes / Math.max(1, r.yes + r.no), n: esc(FLAG_LABEL[r.kind] || r.kind), v: `${r.yes}/${r.yes + r.no}` }))) : ''));
  for (const li of document.querySelectorAll('#attention .att')) {
    const it0 = items.find((x) => x.p.user_key === li.dataset.u && x.kind === li.dataset.k);
    if (it0) hover(li, () => globalThis.TeamCards.flagTip(it0));
    li.onclick = (e) => { const p = team.find((x) => x.user_key === li.dataset.u); if (p && !e.target.closest('button')) location.href = personHref(p); };
    for (const b of li.querySelectorAll('.att-fb button')) b.onclick = async (e) => {
      e.stopPropagation();
      const it = items.find((x) => x.p.user_key === li.dataset.u && x.kind === li.dataset.k);
      const r = await post('/api/flag-feedback', { user_key: li.dataset.u, kind: li.dataset.k, verdict: b.dataset.v, text: it?.text });
      if (!r.ok) { toast('Could not save'); return; }
      Sound.play(b.dataset.v === 'no' ? 'remove' : 'toggle');
      toast(b.dataset.v === 'yes' ? '✓ Rated useful' : b.dataset.v === 'no' ? 'Hidden for 14 days' : 'Rating removed');
      load();
    };
  }
}



const { ATLAS } = PuddleFirst;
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
const boxOf = (rings) => { let w = 180, e = -180, s = 90, n = -90; for (const [x, y] of rings[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; } return { rings, w, e, s, n }; };
const partsOf = (f) => (f.parts ||= (f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry?.coordinates || []).map(boxOf));
async function loadAtlas(res) {
  if (atlases[res] || !window.d3?.geoNaturalEarth1 || !window.topojson) return atlases[res] || null;
  atlasLoading[res] ||= PuddleAsk.get(ATLAS[res]).then((r) => r.data).then((topo) => {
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
  const key = JSON.stringify([el.clientWidth, el.clientHeight, document.documentElement.dataset.theme || '', list.map((p) => [p.user_key, p.timezone, p.country, Colour.photoOf(p)])]);
  if (el._key === key && el.firstChild) return updatePins(el, list);
  el._key = key;
  const base = await loadAtlas(110);
  await new Promise((ok) => setTimeout(ok));
  if (el._key !== key && list.length) return;
  if (el._key === key) list = el._list;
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
  const atlas = (!wide && atlases[50]) || base;
  if (list.length) try { localStorage.setItem('puddle-atlas', wide ? 110 : 50); } catch {}
  const box = { type: 'MultiPoint', coordinates: [[x0, y0], [x1, y1], [x0, y1], [x1, y0], [cx, y0], [cx, y1]] };
  const pad = R * 2 + 6;
  const proj = (wide ? d3.geoNaturalEarth1() : d3.geoMercator()).fitExtent([[pad, pad], [W - pad, H - pad]], box);
  const edge = 10;
  let near = null;
  if (!wide) { const [w, n] = proj.invert([-edge, -edge]), [e, s] = proj.invert([W + edge, H + edge]), round = W + 2 * edge >= 2 * Math.PI * proj.scale(); near = (b) => (round || (w <= e ? b.e >= w && b.w <= e : b.e >= w || b.w <= e)) && b.n >= s && b.s <= n; proj.clipExtent([[-edge, -edge], [W + edge, H + edge]]); }
  const path = d3.geoPath(proj), inView = (f) => { const parts = partsOf(f).filter(near); return parts.length ? { type: 'MultiPolygon', coordinates: parts.map((b) => b.rings) } : null; };
  const landOf = (a) => { const on = new Set(list.map((p) => featureIn(a, p.country)).filter(Boolean)); return a.fc.features.map((f) => { const d = path(near ? inView(f) : f); return d ? `<path class="land${on.has(f) ? ' on' : ''}" d="${d}"/>` : ''; }).join(''); };
  let s = `<svg viewBox="0 0 ${W} ${H}" class="${wide ? '' : 'local'}"><clipPath id="mclip"><rect width="${W}" height="${H}" rx="12"/></clipPath><g class="lands" clip-path="url(#mclip)">${landOf(atlas)}</g>`;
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
      ${st.kind === 'work' ? `<circle class="halo" r="${R + 1}"/>` : ''}<circle r="${R}" fill="${colorOf(n.p.user_key)}"/><circle class="ring-out" r="${R}"/><text text-anchor="middle" dy="3.2" style="fill:${Colour.inkFor(colorOf(n.p.user_key))}">${esc(initials(n.p))}</text>${Colour.photoOf(n.p) ? `<image class="pin-ph" data-face href="${Colour.photoOf(n.p)}" x="${-R}" y="${-R}" width="${R * 2}" height="${R * 2}" preserveAspectRatio="xMidYMid slice"/>` : ''}</g>`;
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
    prev.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${tx}px, ${ty}px) scale(${k})`, opacity: 0 }], { duration: EMBED ? 280 : 700, easing: ease, fill: 'forwards' }).onfinish = () => prev.remove();
    next.animate([{ opacity: 0, transform: `scale(${(1 / k).toFixed(3)})`, transformOrigin: '50% 50%' }, { opacity: 1, transform: 'none', transformOrigin: '50% 50%' }], { duration: EMBED ? 280 : 700, easing: ease });
  } else el.innerHTML = s + '</svg>';
  if (!wide && atlas === base) loadAtlas(50).then((a) => { const g = el._key === key && a && el.querySelector(':scope > svg:last-of-type .lands'); if (g) g.innerHTML = landOf(a); });
  for (const pin of el.querySelectorAll('.pin')) {
    const cur = () => el._list.find((x) => x.user_key === pin.dataset.u) || list.find((x) => x.user_key === pin.dataset.u);
    pin.onclick = () => { location.href = personHref(cur()); };
    hover(pin, () => personTip(cur()));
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
if (shownCard('map')) { reveal($('#map')?.closest('.card')); for (const n of PuddleFirst.atlas()) loadAtlas(n); renderMap([]); }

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

let loading = null, again = false, good = { id: null, got: new Map() };
const rangeBounds = (r) => { const w = PuddleWhen.span(r); return { from: w.from, to: w.to }; };
const inflight = new Map();
let viewCtl = null;
function fetchView(r, { prefetch = false, beat = null } = {}) {
  const k = PuddleWhen.id(r), hit = inflight.get(k);
  if (!prefetch && !beat && hit && Date.now() - hit.at < 5000) { inflight.delete(k); return hit.promise; }
  const v = PuddleFirst.view(r, { skip: skipped(), beat });
  let signal, merged;
  if (!prefetch) { if (viewCtl && viewCtl.range !== k) viewCtl.abort(); viewCtl = new AbortController(); viewCtl.range = k; signal = viewCtl.signal; }
  const opt = { signal, ...(prefetch ? { headers: { 'x-puddle-prefetch': '1' } } : {}) };
  const get = (u, tries = 0) => PuddleAsk.get(api(u), { ...opt, tries: Math.max(tries, failed) }).then((x) => { if (x.headers.get('x-puddle-stale')) both.stale = true; if (!prefetch && gone(x.status)) return new Promise(() => {}); return x.ok ? x.data : Promise.reject(new Error(`view ${x.status}`)); });
  if (!prefetch && good.id !== viewId()) good = { id: viewId(), got: new Map() };
  const b = get(v.board), t = PuddleCards.load(get, PuddleCards.TEAM, v.cards, prefetch ? null : { good: good.got, live: () => viewCtl?.signal === signal && PuddleWhen.id(state.range) === k, got: (rs) => lateCard(Object.assign(merged, PuddleCards.merge(rs))) }).then((rs) => (merged = PuddleCards.merge(rs))), both = Object.assign(Promise.all([b, t]), { team: t, boardIn: false, stale: false });
  b.then(() => { both.boardIn = true; }, () => {});
  return both;
}
function lateCard(team) {
  if (loading || !D || D.at.id !== viewId()) return;
  D = { at: D.at, board: D.board, team: { ...team, ...cards.data() } };
  people = team.people.map((u) => ({ ...u, last_active: u.lastActive }));
  applied.clear(); addCounts(liveBuf);
  if (D.board) remember(viewKey(), { from: D.at.from, board: D.board, team });
  render();
}
function prefetch(r) {
  const k = PuddleWhen.id(r), { from } = PuddleWhen.span(r);
  if (r === state.range || inflight.has(k)) return;
  const promise = fetchView(r, { prefetch: true }); promise.catch(() => inflight.delete(k));
  inflight.set(k, { at: Date.now(), promise });
  promise.then(([board, team]) => remember(viewKey(r), { from, board, team })).catch(() => {});
}
let shownId = null, staleTries = 0, staleTimer = null, failed = 0, failTimer = null;
const viewKey = (r = state.range) => `puddle-view:${state.demo ? 'demo' : TEAM || 'me'}|${PuddleWhen.key(r)}|${skipped()}`;
const viewId = () => `${viewKey()}|${PuddleWhen.span(state.range).from}`;
function remember(key, v) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), ...v }));
    const keys = Object.keys(sessionStorage).filter((k) => k.startsWith('puddle-view:'));
    if (keys.length > 48) for (const k of keys.sort((a, b) => (JSON.parse(sessionStorage.getItem(a)).at - JSON.parse(sessionStorage.getItem(b)).at)).slice(0, keys.length - 48)) sessionStorage.removeItem(k);
  } catch {  }
}
function recall(key) { try { const v = JSON.parse(sessionStorage.getItem(key) || 'null'); return v && Date.now() - v.at < 30 * 60_000 ? v : null; } catch { return null; } }
const BUDGET = 1, FEED_SHARE = 0.2, CHANGE_GAP = 60_000, PRESENCE_LAG = 5_000, MAX_BEAT = 300_000;
const loadReqs = () => 1 + (globalThis.PuddleCards?.TEAM.length || 1) + (state.demo || !TEAM ? 0 : 1) + (work ? 1 : 0);
const beatMs = () => Math.min(MAX_BEAT, Math.ceil(loadReqs() / (BUDGET * (1 - FEED_SHARE))) * 60_000);
let beatTimer = 0, nextBeat = null;
function schedule() {
  clearTimeout(beatTimer);
  const B = beatMs(), m = String(D?.beat || '').match(/^(\d+)\.s(\d+)$/), slot = m && Number(m[1]) === B ? Number(m[2]) : null;
  const at = slot != null ? (slot + 1) * B : Math.ceil((lastLoad + B) / B) * B;
  beatTimer = setTimeout(() => { if (document.hidden) { stale = true; return; } load(`${B}.s${Math.floor(Date.now() / B)}`); }, Math.max(0, at - Date.now()));
}
async function load(beat = null) {
  macs();
  const key = viewKey(), id = viewId();
  if (loading?.id === id) { again = true; nextBeat = beat || nextBeat; return loading.done; }
  again = false; nextBeat = null; failTimer?.();
  const flight = loading = { id }, asked = Date.now();
  flight.done = (async () => {
    try {
      const at = { id, range: state.range, label: state.range === '1d' ? PuddleWhen.dayLabel() : RANGE_LABEL[state.range] || 'Last 7 days', ...rangeBounds(state.range) };
      if (shownId !== id) {
        const v = recall(key);
        failed = 0;
        cards.restore(key);
        if (v && (state.range !== '1d' || v.from === at.from)) {
          D = { at, board: v.board, team: { ...v.team, ...cards.data() } };
          people = D.team.people.map((u) => ({ ...u, last_active: u.lastActive }));
          for (const b of document.querySelectorAll('#range button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.range));
          render(); globalThis.PuddlePerf?.drawn('team');
        } else if (D) $('#grid')?.classList.add('switching');
        shownId = id;
      }
      const view = fetchView(state.range, { beat });
      let whole = false;
      view.team?.then((team) => {
        if (whole || view.boardIn || loading !== flight) return;
        D = { at, board: D?.board || null, team: { ...team, ...cards.data() } };
        people = team.people.map((u) => ({ ...u, last_active: u.lastActive }));
        for (const b of document.querySelectorAll('#range button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.range));
        render(); globalThis.PuddlePerf?.drawn('team');
      }, () => {});
      const [board, team] = await view;
      if (loading !== flight) return;
      whole = true;
      D = { at, board, team: { ...team, ...cards.data() }, loaded: true, beat, asked };
      lastLoad = Date.now(); schedule();
      appliedUpTo = team.maxId || Math.max(0, ...(board.feed || []).map((r) => r.id || 0)); applied.clear(); addCounts(liveBuf);
      remember(key, { from: at.from, board, team });
      cards.seenFeed(board.feed);
      var flights = Fx.plan(board.feed);
      people = team.people.map((u) => ({ ...u, last_active: u.lastActive }));
      for (const b of document.querySelectorAll('#range button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.range));
      failed = 0;
      render(); globalThis.PuddleBar?.fetched('ok');
      if (said !== key) { said = key; announce(`${RANGE_LABEL[state.range] || 'Team'} loaded`); }
      globalThis.PuddlePerf?.drawn('team'); globalThis.PuddleHeal?.drawn();
      Fx.run(flights);
      cards.refresh();
      if (view.stale && staleTries < 4) { staleTries++; clearTimeout(staleTimer); staleTimer = setTimeout(() => load(), 2500 * staleTries); } else if (!view.stale) staleTries = 0;
    } catch (e) {
      if (e?.name === 'AbortError' || loading !== flight) return;
      console.error(e);
      if (!/ 503$/.test(e?.message || '')) globalThis.PuddleBar?.fetched('fail');
      failTimer?.(); failTimer = PuddleAsk.later(() => load(), PuddleAsk.wait(failed++));
    } finally {
      if (loading === flight) {
        loading = null;
        if (again) { const b = nextBeat; again = false; nextBeat = null; load(b); }
      }
    }
  })();
  return flight.done;
}
const turn = () => { if (work) { work.D = null; work.t.setRange(state.range); } return load(); };

const RANGE_LABEL = { '1d': 'One day', '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days' };
function renderTeamCards() {
  const T = globalThis.TeamCards; if (!T || !D) return;
  const ppl = new Map(D.team.people.map((p) => [p.user_key, p])), { from, to, label } = D.at;
  const ctx = { team: D.team, period: label, win: { from, to }, days: Math.max(1, Math.round((to - from) / DAY)), cat: { CATS, CAT },
    colorOf, nameOf: (k) => shortName(ppl.get(k)), lines: D.team.codeLines || null, layout, redraw: renderTeamCards, hrefOf: (k) => (ppl.has(k) ? personHref(ppl.get(k)) : '') };
  for (const id of ['when', 'what', 'prompts', 'tokens', 'code', 'models', 'plugins']) {
    const sec = document.querySelector(`#grid > [data-card="${id}"]`);
    if (!sec || !shownCard(id)) continue;
    if (id === 'what') { workCard(sec); continue; }
    const size = layout.size(id) || 'm';
    let html; try { html = T[id].html({ ...ctx, size }); } catch (e) { console.error(e); html = T.none(id, size); }
    const reads = (D.reads ||= {})[id] ??= JSON.stringify(T[id].reads?.(D.team) ?? 0);
    const sig = `${D.at.id}|${reads}|${html}|${sec.clientWidth}|${sec.clientHeight}|${Boolean(D.team.daily)}|${Boolean(D.team.dailyByUser)}|${Boolean(D.team.codeLines)}`;
    if (sec._sig === sig) continue;
    sec._sig = sig;
    const t = document.createElement('template'); t.innerHTML = html.trim();
    const n = t.content.firstElementChild;
    for (const c of [...sec.classList]) if (/^(cr-|tk-)/.test(c)) sec.classList.remove(c);
    for (const c of n.classList) sec.classList.add(c);
    sec.dataset.sz = n.dataset.sz; sec.dataset.learn = `card:${id}`;
    if (n.dataset.none) { sec.dataset.none = '1'; if (layout.opened() === id) layout.open(null); } else delete sec.dataset.none;
    const ctl = [...sec.children].filter((c) => c.classList.contains('lay-ctl') || c.classList.contains('lay-h'));
    sec.replaceChildren(...n.childNodes, ...ctl);
    if (!n.dataset.none) try { T[id].draw(sec, ctx, { hover }); } catch (e) { console.error(e); }
    reveal(sec);
  }
}
document.addEventListener('teamcards', () => renderTeamCards());
$('#grid')?.addEventListener('layout-close', () => renderTeamCards(), true);
let work = null;
const workScope = () => { const crew = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('crew'); return state.demo ? { demo: '1', ...(crew ? { crew } : {}) } : TEAM ? { team: TEAM } : {}; };
function workCard(sec) {
  const W = globalThis.PuddleWorkTree, S = globalThis.PuddleWorkSite; if (!W || !S) return;
  const sk = JSON.stringify(workScope());
  if (work && (work.sk !== sk || work.el !== sec)) { work.t.destroy(); work = null; }
  if (!work) {
    const scope = workScope(), provider = S.provider({ scope }), name = (k) => { const p = (D?.team.people || []).find((x) => x.user_key === k); return p ? shortName(p) : ''; };
    for (const c of [...sec.classList]) if (/^(cr-|tk-)/.test(c)) sec.classList.remove(c);
    delete sec.dataset.none; sec.dataset.learn = 'card:what';
    work = { sk, el: sec, provider, D, t: W.card(sec, { provider, get gap() { return beatMs(); }, range: state.range, colorOf: (k, x) => (people.some((p) => p.user_key === k) ? colorOf(k) : Colour.cssOf(x || { user_key: k })), nameOf: name,
      onPerson: (k, pick) => { location.href = S.href({ person: k, range: state.range, project: pick?.project, session: pick?.session, from: 'Team', scope }); }, href: (r) => S.href({ range: r, from: 'Team', scope }) }) };
    const more = () => { const t = sec.querySelector(':scope > .tree'); if (t) t.classList.toggle('more', t.scrollTop + t.clientHeight < t.scrollHeight - 2); };
    sec.addEventListener('scroll', more, { passive: true, capture: true });
    new MutationObserver(() => { if (work?.el !== sec || work.raf) return; work.raf = requestAnimationFrame(() => { work.raf = 0; fitWork(); more(); }); }).observe(sec, { childList: true, subtree: true });
    reveal(sec);
  } else {
    work.t.setRange(state.range);
    if (!work.D) work.D = D;
    else if (work.D !== D) { if (D?.loaded) work.t.update({ beat: D.beat, since: D.asked }); work.D = D; }
  }
  fitWork();
}
function fitWork() {
  const sec = work?.el, tree = sec?.querySelector(':scope > .tree'), row = tree?.querySelector(':scope > .row:not(.skr), :scope > .row.no');
  if (!sec || layout.arranging()) return;
  if (!row) return;
  if (sec.hasAttribute('data-empty')) { layout.fit('what', 1); return; }
  const rowH = parseFloat(getComputedStyle($('#grid')).gridAutoRows); if (!rowH) return;
  const n = tree.querySelectorAll(':scope > .row.ppl').length || 1;
  const need = tree.getBoundingClientRect().top - sec.getBoundingClientRect().top + n * row.getBoundingClientRect().height;
  layout.fit('what', need <= rowH + 1 ? 1 : 2);
}

function render() {
  if (!D || document.body.classList.contains('leaving')) return;
  $('#grid')?.classList.toggle('switching', D.at.id !== viewId());
  $('#grid')?.setAttribute('aria-busy', 'false');
  for (const c of document.querySelectorAll('#grid > .card[data-wait]')) if (!cards.lazy(c.dataset.card) || cards.got(c.dataset.card)) reveal(c);
  renderPeople(D);
  renderTeamCards();
  if (shownCard('releases')) releasesCard();
  if (D.board) renderHealth(D.board.health);
}

const Fx = (() => {
  let seen = null;
  const row = (f) => { const p = people.find((x) => x.email === f.email); return p ? document.querySelector(`.sq[data-u="${CSS.escape(p.user_key)}"]`) : null; };
  const T = {
    prompt:  { ic: '✎', c: 'var(--s5)', to: row, sound: 'prompt', first: true },
    coin:    { ic: '⚡︎', c: 'var(--s1)', to: row, sound: 'request' },
    tool:    { ic: '⚙︎', c: 'var(--s3)', to: row, sound: 'tool' },
    fail:    { ic: '✕', c: 'var(--critical)', to: row, sound: 'fail', shake: true, first: true },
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
    for (const [email, es] of per((e) => e.asked)) out.push({ type: 'prompt', email, label: `+${es.length}` });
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
    flights.forEach((f, i) => setTimeout(() => fly(f, flights), i * 230));
  }

  function fly(f, flights) {
    const dst = T[f.type].to(f);
    if (dst && Motion.any()) bump(dst, 0.035);
    land(f, dst, flights);
  }

  function bump(el, strength = 0.03, axis = 'scale') {
    if (!Motion.any()) return;
    const k = Motion.impulse({ amplitude: strength, frequency: axis === 'scale' ? 3.2 : 7, decay: 11, duration: 420 });
    el.animate(k.map((v) => ({ transform: axis === 'scale' ? `scale(${1 + v})` : `translateX(${v * 40}px)` })), { duration: 420, easing: 'linear', composite: 'add' });
  }

  function land(f, dst, flights) {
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
    if (f.type !== 'recover' && f.type !== 'coin') floatText(dst, f.type === 'tool' ? '✓' : f.label, t.c, { who: f.email, flights, first: !!t.first });
  }

  const floating = new Map();
  function floatText(el, text, color, { who, flights, first }) {
    if (!Motion.any()) return;
    let on = floating.get(who);
    if (on && on.flights !== flights) {
      if (on.first || !first) return;
      for (const x of on.labels) x.remove();
      on = null;
    }
    if (!on) floating.set(who, on = { flights, first: false, labels: new Set() });
    on.first ||= first;
    const r = el.getBoundingClientRect();
    const n = document.createElement('div');
    n.className = 'fx-float'; n.textContent = text; n.style.color = color;
    document.body.appendChild(n); on.labels.add(n);
    const w = n.offsetWidth;
    n.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width - 28))}px`;
    n.style.top = `${Math.max(24, Math.min(innerHeight - 24, r.top + 10))}px`;
    n.animate([{ transform: 'translateY(4px)', opacity: 0 }, { transform: 'translateY(-3px)', opacity: 1, offset: 0.2 }, { transform: 'translateY(-16px)', opacity: 0 }],
      { duration: 1300, easing: 'cubic-bezier(.15,.7,.3,1)' }).onfinish = () => { n.remove(); on.labels.delete(n); if (!on.labels.size && floating.get(who) === on) floating.delete(who); };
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
  turn();
};
addEventListener('puddle-day', () => { if (state.range === '1d') turn(); });
addEventListener('puddle-colour', () => { if (D) render(); });
for (const b of document.querySelectorAll('#range button')) { b.addEventListener('pointerenter', () => prefetch(b.dataset.r)); b.addEventListener('pointerdown', () => prefetch(b.dataset.r)); }
const learnBtn = $('#learn-btn');
function applyLearn() { document.body.classList.toggle('learn', LEARN.on); learnBtn.setAttribute('aria-pressed', String(LEARN.on)); }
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
    toast(state.demo ? '◎ Demo team: made-up people' : 'Back to your real data');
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
    if (!r.id || r.id <= appliedUpTo || applied.has(r.id) || (r.name === 'user_prompt' && !r.asked)) continue;
    const p = D?.team.people.find((x) => x.user_key === r.user_key); if (!p) continue;
    applied.add(r.id); changed = true;
    if (r.asked) p.prompts = (p.prompts || 0) + 1;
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
    if (r.asked && !(n.promptTs >= r.ts)) { n.promptTs = r.ts; changed = true; }
    if (r.session_id && ['user_prompt', 'api_request', 'tool_result', 'tool_decision'].includes(r.name)) {
      const list = (n.sessions ||= []), x = list.find((y) => y.id === r.session_id);
      if (x) { if (!(x.ts >= r.ts)) { x.ts = r.ts; changed = true; } if (r.client && !x.client) x.client = AG()?.canonicalClient(r.client) || r.client; }
      else { list.push({ id: r.session_id, agent: r.agent || 'claude-code', client: AG()?.canonicalClient(r.client) || r.client || null, ts: r.ts }); changed = true; }
      n.sessions = list.filter((y) => Date.now() - y.ts < 10 * 60_000);
    }
    if (['user_prompt', 'api_request', 'tool_result'].includes(r.name) && !(n.everTs >= r.ts)) n.everTs = r.ts;
  }
  if (changed) { people = D.team.people.map((u) => ({ ...u, last_active: u.lastActive })); renderPeople(D); }
  work?.provider.feed(feed);
  Fx.run(Fx.plan(feed));
  cards.live(feed);
}
let es = null, stale = false, live = false, opened = false;
let lastLoad = 0, soonTimer = null, soonBeat = null, owed = false, lostAt = 0, heardAt = 0, topId = 0, ids = false;
const away = [], newcomers = new Set();
function soon(beat = null) {
  soonBeat = beat || soonBeat;
  if (soonTimer) return;
  const wait = Math.max(0, lastLoad + CHANGE_GAP - Date.now());
  soonTimer = setTimeout(() => { soonTimer = null; const b = soonBeat; soonBeat = null; if (document.hidden) { stale = true; owed = true; return; } load(b); cards.stale(); }, wait);
}
const changeBeat = (t) => `${beatMs()}.c${t}`;
function changed(feed, d) {
  if (d.catchup) { if (d.more || d.from > (lostAt || heardAt)) soon(); lostAt = 0; return; }
  if (d.more) soon();
  if (!feed.length || !D) return;
  const known = new Set((D?.team.people || []).map((p) => p.user_key));
  for (const r of feed) if (r.user_key != null && !known.has(r.user_key) && !newcomers.has(r.user_key)) { newcomers.add(r.user_key); soon(changeBeat(r.id)); }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !stale) return;
  stale = false;
  const rows = away.splice(0);
  if (rows.length && D) liveRows(rows);
  if (owed || !lastLoad || Date.now() - lastLoad >= beatMs()) { owed = false; load(); } else schedule();
});
function connect() {
  es?.close();
  es = new EventSource(api('/api/stream' + (ids && topId ? `?since=${topId}` : '')));
  globalThis.PuddleBar?.stream(false);
  es.onopen = () => { const back = opened && !live; live = true; opened = true; globalThis.PuddleBar?.stream(true); if (back && !ids) { load(); cards.stale(); } };
  es.onerror = () => {
    if (live) lostAt = Date.now();
    live = false; globalThis.PuddleBar?.stream(false);
    if (es.readyState !== EventSource.CLOSED || leaving) return;
    PuddleAsk.get(api('/api/macs?' + qs())).then((r) => { if (!gone(r.status)) setTimeout(connect, 5000 + Math.random() * 10_000); }, () => setTimeout(connect, 5000 + Math.random() * 10_000));
  };
  es.addEventListener('version', (ev) => globalThis.PuddleHeal?.saw(ev.data));
  es.addEventListener('update', (ev) => {
    let d = null; try { d = JSON.parse(ev.data); } catch {  }
    if (d?.version) globalThis.PuddleHeal?.saw(d.version);
    if (ev.lastEventId) { ids = true; topId = Math.max(topId, Number(ev.lastEventId) || 0); }
    if (!d?.catchup) heardAt = Date.now();
    const feed = Array.isArray(d?.feed) ? d.feed : null;
    if (document.hidden) {
      stale = true;
      if (feed) { away.push(...feed); away.splice(0, Math.max(0, away.length - 2000)); if (Sound.on) Fx.hear(feed); changed(feed, d); } else owed = true;
      return;
    }
    globalThis.PuddlePerf?.live('arrived');
    if (feed?.length && D) liveRows(feed);
    globalThis.PuddlePerf?.live('drawn');
    if (feed) changed(feed, d); else soon();
  });
}
function applyDemo() {
  document.body.classList.toggle('demo', !!state.demo);
  $('#demo-toggle')?.setAttribute('aria-checked', String(!!state.demo));
  $('#demo-btn')?.setAttribute('aria-pressed', String(!!state.demo));
  const h = document.querySelector('h2[data-learn="card:team"]');
  if (h) { h.dataset.name ??= h.textContent; h.textContent = state.demo ? 'Demo team' : h.dataset.name; }
  releasesCard();
}
function releasesCard() {
  const url = EMBED ? null : state.demo ? api('/api/demo/releases') : TEAM ? `/api/releases/index?team=${encodeURIComponent(TEAM)}` : null;
  let sec = $('#grid > [data-card="releases"]');
  layout.extra(url ? ['releases'] : []);
  if (!url) { sec?._rl?.stop(); sec?.remove(); return; }
  if (!sec) { sec = Object.assign(document.createElement('section'), { className: 'card cr' }); sec.dataset.card = 'releases'; sec.dataset.learn = 'card:releases'; sec.setAttribute('aria-label', 'Releases'); sec.hidden = !globalThis.PuddleShape?.had('releases'); const w = $('#grid > [data-card="what"]'); if (w) w.after(sec); else $('#grid').append(sec); }
  globalThis.PuddleReleases?.card(sec, url, { team: true, layout, whole: true, page: (to) => PuddleWorkSite.releases({ to, scope: workScope() }), href: (p) => personHref({ user_key: p.key, handle: p.handle }) });
}
applyDemo();
fitPeople();
layout.ready.then(() => { cards.watch(); const s = document.querySelector('#grid > [data-card="what"]'); if (s && shownCard('what') && !new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).get('lab')) workCard(s); });
connect();
addEventListener('puddle:online', () => { viewCtl?.abort(); loading = null; load(); });
setInterval(() => { if (!document.hidden && shownId && shownId !== viewId()) turn(); }, 30_000);
setInterval(() => { if (live) return; if (!document.hidden) load(); else { stale = true; owed = true; } }, 60_000);
let shown = '';
const nowSig = () => (D?.team?.people || []).map((p) => `${p.user_key}:${nowState(p).kind}:${(p.recent || []).some((r) => r.last && Date.now() - r.last < globalThis.TeamCards.ONLINE_MS)}`).join('|');
setInterval(() => { if (!D || document.hidden) return; const sig = nowSig(); if (sig !== shown) { shown = sig; render(); } }, PRESENCE_LAG);
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(render, 120); });
load();
