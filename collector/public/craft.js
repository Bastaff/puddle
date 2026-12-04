import { esc } from '/you.js';
const MIN = 6e4, HOUR = 36e5, DAY = 864e5;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const KIND = { ios: ['iOS app', 'var(--s7)'], web: ['Web', 'var(--s1)'], code: ['Code', 'var(--s3)'], chat: ['Chat', 'var(--axis)'] };
const LANG = { js: ['JavaScript', 'var(--s4)'], mjs: ['JavaScript', 'var(--s4)'], cjs: ['JavaScript', 'var(--s4)'], jsx: ['JavaScript', 'var(--s4)'], ts: ['TypeScript', 'var(--s1)'], tsx: ['TypeScript', 'var(--s1)'],
  md: ['Markdown', 'var(--axis)'], mdx: ['Markdown', 'var(--axis)'], html: ['HTML', 'var(--s2)'], css: ['CSS', 'var(--s5)'], scss: ['CSS', 'var(--s5)'], swift: ['Swift', 'var(--s7)'], kt: ['Kotlin', 'var(--s6)'],
  rs: ['Rust', 'var(--s8)'], go: ['Go', 'var(--s6)'], py: ['Python', 'var(--s3)'], rb: ['Ruby', 'var(--s8)'], sh: ['Shell', 'var(--k-think)'], sql: ['SQL', 'var(--s6)'], json: ['Data', 'var(--k-other)'],
  yaml: ['Data', 'var(--k-other)'], yml: ['Data', 'var(--k-other)'], toml: ['Data', 'var(--k-other)'], vue: ['Vue', 'var(--s3)'], svelte: ['Svelte', 'var(--s2)'], java: ['Java', 'var(--s8)'], dart: ['Dart', 'var(--s1)'] };
const G = 2;

const nf = (n) => Math.round(n || 0).toLocaleString();
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = (m) => { m = Math.round(m || 0); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const short = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const sum = (a) => a.reduce((x, y) => x + y, 0);
const sw = (c) => (c ? `<i style="background:${c}"></i>` : '');
const tip = (title, pairs) => {
  const [lead, ...rest] = pairs.filter(Boolean);
  const top = !lead ? '' : lead[1] === '' ? `<p class="tt-n">${esc(lead[0])}</p>` : `<p class="tt-big">${lead[1]}</p><p class="tt-l">${sw(lead[2])}${esc(lead[0])}</p>`;
  return `<div class="tt">${title ? `<p class="tt-h">${esc(title)}</p>` : ''}${top}${rest.length ? `<div class="tt-rs">${rest.map(([k, v, c]) => `<div class="tt-r"><span>${sw(c)}${esc(k)}</span><b>${v}</b></div>`).join('')}</div>` : ''}</div>`;
};

const drawn = new WeakMap();
const resized = 'ResizeObserver' in globalThis ? new ResizeObserver((es) => requestAnimationFrame(() => {
  for (const e of es) { const d = drawn.get(e.target); if (!e.target.isConnected) { drawn.delete(e.target); resized.unobserve(e.target); continue; } if (d && (Math.abs(e.target.clientWidth - d.w) > 8 || Math.abs(e.target.clientHeight - d.h) > 8)) { d.w = e.target.clientWidth; d.h = e.target.clientHeight; d.again(); } }
})) : null;
const keep = (el, again) => { drawn.set(el, { w: el.clientWidth, h: el.clientHeight, again }); resized?.observe(el); };
const grown = new Set();
const anim = (card, id) => { if (grown.has(id)) return; grown.add(id); card.classList.add('cr-grow'); setTimeout(() => card.classList.remove('cr-grow'), 1400); };

const bar = (x, y, w, h, fill, extra = '') => {
  if (h <= 0 || w <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `<path d="M${x},${y + h}V${y + r}q0,${-r} ${r},${-r}H${x + w - r}q${r},0 ${r},${r}V${y + h}Z" fill="${fill}"${extra}/>`;
};
const stub = (x, y, w) => `<rect x="${x}" y="${y - 3}" width="${Math.max(1, w)}" height="3" rx="1.5" class="cr-none"/>`;

function dayList(win) {
  const out = [], d = new Date(win.from); d.setHours(0, 0, 0, 0);
  while (d.getTime() < win.to) { out.push(d.getTime()); d.setDate(d.getDate() + 1); }
  return out;
}
function buckets(win) {
  const days = dayList(win);
  if (days.length <= 31) return days.map((t) => ({ start: t, days: [key(new Date(t))], label: short(t) }));
  const out = [];
  for (const t of days) {
    const d = new Date(t), monday = (d.getDay() + 6) % 7 === 0;
    if (!out.length || monday) out.push({ start: t, days: [], label: short(t) });
    out.at(-1).days.push(key(d));
  }
  return out;
}
const ticks = (bs, X, w, y, W) => [0, Math.floor((bs.length - 1) / 2), bs.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i, n, a) => {
  const end = n === a.length - 1 && a.length > 1, start = n === 0;
  return `<text x="${start ? Math.max(14, X(i)) : end ? Math.min(W - 14, X(i) + w) : X(i) + w / 2}" y="${y}" class="cr-lab" text-anchor="${start ? 'start' : end ? 'end' : 'middle'}">${bs[i].label.toUpperCase()}</text>`;
}).join('');
const keys = (list) => `<div class="cr-keys">${list.map(([l, c, v]) => `<span><i style="background:${c}"></i>${esc(l)}${v != null ? ` <b>${esc(v)}</b>` : ''}</span>`).join('')}</div>`;
const perH = (p) => { const m = /(\d+) days/i.exec(p || ''); return m ? `<b class="cr-pd" title="${esc(p)}">${m[1]}D</b>` : esc(p); };
const shell = (id, title, period, big, line, body = '', foot = '', size = 'l') => `<section class="card cr cr-${id} cr-${size}" data-sz="${size}" data-learn="cr:${id}"><header><h2>${title}</h2>${size === 's' ? '' : `<span class="cr-per">${perH(period)}</span>`}</header>
  <p class="cr-big">${big}</p>${line ? `<p class="cr-line">${line}</p>` : ''}${body}${size === 'l' ? foot : ''}</section>`;
const none = (id, title, period, big, line, size) => shell(id, title, period, big, line, '<p class="cr-nodata">No data yet</p>', '', size).replace('<section class="card cr ', '<section data-none="1" class="card cr ');
const plotBox = (h, cls = '') => `<div class="cr-plot${cls ? ` ${cls}` : ''}" style="--ph:${h / 16}rem"></div>`;
const box = (card) => { const el = card?.querySelector('.cr-plot'); if (!el) return null; return { el, W: Math.max(60, el.clientWidth || 360), H: Math.max(40, el.clientHeight || 120) }; };
const paint = (b, h, svg, label) => { b.el.innerHTML = `<svg viewBox="0 0 ${b.W} ${h}" width="${b.W}" height="${h}" role="img" aria-label="${esc(label)}">${svg}</svg>`; };
const sz = (card) => card?.dataset.sz || 'l';
const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : nf(n));
const hrs = (m) => (m >= 60 ? `${(m / 60).toFixed(m >= 600 ? 0 : 1).replace(/\.0$/, '')} h` : `${Math.round(m)} min`);
function ring(b, parts, label) {
  const s = Math.min(b.W - 24, b.H - 4, 132), sw = Math.max(12, s * 0.2), R = (s - sw) / 2, C = 2 * Math.PI * R, cx = b.W - 16 - s / 2, cy = b.H - s / 2 - 4, tot = Math.max(1e-9, sum(parts.map((p) => p[0])));
  const shown = parts.filter(([v, c]) => v > 0 && c !== 'transparent'), gap = shown.length > 1 ? 3 : 0, least = 12;
  const lens = parts.map(([v]) => (v > 0 ? Math.max(least, (v / tot) * C) : 0)), over = sum(lens) - C, big = lens.indexOf(Math.max(...lens));
  if (over > 0) lens[big] -= over;
  let at = 0, out = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="var(--cal0)" stroke-width="${sw}"/>`;
  parts.forEach(([, c], i) => { const len = lens[i]; if (len > 0 && c !== 'transparent') out += `<circle class="cr-arc" cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-dasharray="${Math.max(0.5, len - gap)} ${C}" stroke-dashoffset="${-at - gap / 2}" transform="rotate(-90 ${cx} ${cy})"/>`; at += len; });
  paint(b, b.H, out, label);
}

const workDays = (data) => new Map((data.work?.days || []).map((d) => [d.day, d]));
const kindTotals = (data) => { const t = {}; for (const d of data.work?.days || []) for (const [k, v] of Object.entries(d.kinds || {})) t[k] = (t[k] || 0) + v; return t; };

const today = {
  html({ r, size }) {
    if (!r?.today) return none('today', 'Today', 'Since midnight', '0 min', 'no work yet today', size);
    const d = r.today.minutes - (r.today.usual || 0);
    if (size === 's') return shell('today', 'Today', '', hrs(r.today.minutes), !r.today.usual ? 'worked today' : Math.abs(d) < 5 ? 'about a usual day' : `${d > 0 ? '▲' : '▼'} ${hm(Math.abs(d))} on usual`, plotBox(40, 'bleed'), '', size);
    const pill = !r.today.usual ? '' : Math.abs(d) < 5 ? '<span class="cr-pill">≈ usual</span>' : d > 0 ? `<span class="cr-pill up">▲ ${hm(d)}</span>` : `<span class="cr-pill">▼ ${hm(-d)}</span>`;
    const line = !r.today.usual ? 'worked today' : Math.abs(d) < 5 ? 'about a usual day' : d > 0 ? 'more than a usual day' : 'less than a usual day';
    return shell('today', 'Today', 'Since midnight', `${hm(r.today.minutes)}${pill}`, line, plotBox(size === 'l' ? 130 : 40, size === 'm' ? 'bleed' : ''), keys([['Today', 'var(--s2)'], ['Usual day', 'var(--ghost)']]), size);
  },
  draw(card, ctx, opt) {
    const { r } = ctx, { hover } = opt, b = box(card); if (!b) return;
    const small = sz(card) === 's', TOP = small ? 4 : 20, BOT = small ? 0 : 22;
    const byHour = r.today.byHour || [], typ = r.typicalDay || [], H = b.H - TOP - BOT, slot = b.W / 24, w = slot - G;
    const mx = Math.max(1, ...byHour, ...typ), y = (m) => TOP + H - (m / mx) * H;
    const now = new Date(r.now || Date.now()), nowH = now.getHours() + now.getMinutes() / 60;
    let out = '';
    for (let h = 0; h < 24; h++) {
      const u = typ[h] || 0, t = byHour[h] || 0, x = h * slot + G / 2;
      out += `<g data-h="${h}" class="cr-col"><rect x="${h * slot}" y="${TOP}" width="${slot}" height="${H}" fill="transparent"/>`;
      if (u > 0) out += bar(x, y(u), w, TOP + H - y(u), 'var(--ghost)');
      if (t > 0) out += bar(x, y(t), w, TOP + H - y(t), 'var(--s2)', ` class="cr-bar" style="--d:${h}"`);
      out += '</g>';
    }
    const nx = Math.min(b.W - 1, (nowH / 24) * b.W);
    out += `<line x1="${nx}" x2="${nx}" y1="${TOP - (small ? 0 : 4)}" y2="${TOP + H}" class="cr-nowline"/>`;
    if (!small) out += `<text x="${Math.min(b.W - 16, Math.max(16, nx))}" y="${TOP - 8}" text-anchor="middle" class="cr-lab b">NOW</text>` + [0, 6, 12, 18].map((h) => `<text x="${h ? h * slot : 14}" y="${TOP + H + 18}" class="cr-lab"${h ? ' text-anchor="middle"' : ''}>${hh(h)}</text>`).join('');
    paint(b, b.H, out, 'Today hour by hour, over a usual day');
    anim(card, 'today');
    if (hover) for (const g of b.el.querySelectorAll('[data-h]')) hover(g, () => { const h = +g.dataset.h; return tip(`${hh(h)}–${hh((h + 1) % 24)}`, [['Today', hm(byHour[h] || 0), 'var(--s2)'], ['Usual day', hm(typ[h] || 0), 'var(--ghost)']]); });
    keep(b.el, () => today.draw(card, ctx, opt));
  },
};

const agent = {
  html({ data, period, size }) {
    const ds = data.work?.days || [];
    const work = sum(ds.map((d) => d.agent || 0)), you = sum(ds.map((d) => d.you || 0)), all = sum(ds.map((d) => d.agentHours || 0)), peak = Math.max(0, ...ds.map((d) => d.peak || 0));
    if (!work && !you) return none('agent', 'Hours', period, '0 min', 'no agent time yet', size);
    const line = size === 's' ? `you put in ${hrs(you)}` : `agent time · you put in ${hm(you)}`;
    const foot = keys([['Agent time', 'var(--s1)', hm(work)], ['Your time', 'var(--s2)', hm(you)], ...(all > work + 1 ? [['All agents combined', 'var(--ghost)', hrs(all)]] : [])])
      + (peak > 1 ? `<p class="cr-note">Peak: <b>${peak}</b> agents at once</p>` : '');
    return shell('agent', 'Hours', period, hrs(work), line, plotBox(size === 'l' ? 140 : 40, size === 'm' ? 'bleed' : ''), foot, size);
  },
  draw(card, ctx, opt) {
    const { data, win } = ctx, { hover } = opt, b = box(card); if (!b) return;
    if (sz(card) === 's') {
      const ds = data.work?.days || [], work = sum(ds.map((d) => d.agent || 0)), you = sum(ds.map((d) => d.you || 0));
      ring(b, [[work, 'var(--s1)'], [you, 'var(--s2)']], 'The agent\'s time and yours');
      anim(card, 'agent');
      if (hover) hover(b.el, () => tip(ctx.period, [['Agent time', hm(work), 'var(--s1)'], ['Your time', hm(you), 'var(--s2)']]));
      keep(b.el, () => agent.draw(card, ctx, opt));
      return;
    }
    const by = workDays(data), bs = buckets(win);
    const cols = bs.map((x) => x.days.reduce((a, k) => { const d = by.get(k); return d ? { a: a.a + (d.agent || 0), y: a.y + (d.you || 0), all: a.all + (d.agentHours || 0), peak: Math.max(a.peak, d.peak || 0) } : a; }, { a: 0, y: 0, all: 0, peak: 0 }));
    const H = b.H - 24, TOPPAD = 10, bw = b.W / bs.length, X = (i) => i * bw + G / 2, w = bw - G, half = Math.max(1, (w - G) / 2);
    const mx = Math.max(60, ...cols.map((c) => Math.max(c.all, c.a, c.y))) * (H / (H - TOPPAD)), h = (m) => (m / mx) * H;
    let out = cols.map((c, i) => {
      if (!c.a && !c.y) return `<g data-i="${i}"><rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent"/>${stub(X(i), H, w)}</g>`;
      const ax = X(i), yx = X(i) + half + G;
      return `<g data-i="${i}" class="cr-bar" style="--d:${i}"><rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent"/>`
        + (c.all > c.a + 1 ? bar(ax, H - h(c.all), half, h(c.all), 'var(--ghost)') : '')
        + bar(ax, H - h(c.a), half, h(c.a), 'var(--s1)') + bar(yx, H - h(c.y), half, h(c.y), 'var(--s2)') + '</g>';
    }).join('');
    out += ticks(bs, X, w, H + 18, b.W);
    paint(b, b.H, out, 'The agent\'s time and yours, per day');
    anim(card, 'agent');
    if (hover) for (const g of b.el.querySelectorAll('[data-i]')) hover(g, () => {
      const i = +g.dataset.i, c = cols[i];
      return tip(bs[i].days.length > 1 ? `Week of ${bs[i].label}` : bs[i].label, !c.a && !c.y ? [['No agent time', '']] : [['Agent time', hm(c.a), 'var(--s1)'], ['Your time', hm(c.y), 'var(--s2)'],
        c.all > c.a + 1 && ['All agents combined', hm(c.all), 'var(--ghost)'], c.peak > 1 && ['Peak', `${c.peak} agents at once`]]);
    });
    keep(b.el, () => agent.draw(card, ctx, opt));
  },
};

const built = {
  html({ data, period, size }) {
    const t = kindTotals(data), order = ['ios', 'web', 'code'].filter((k) => t[k]).sort((a, b) => t[b] - t[a]);
    if (!order.length) return none('built', 'What you built', period, '—', 'nothing built yet', size);
    const all = sum(order.map((k) => t[k])), pc = (k) => Math.round((t[k] / all) * 100), top = KIND[order[0]][0], line = `${pc(order[0])}% of your work`;
    const kbar = `<div class="cr-kbar">${order.map((k) => `<i class="cr-wide" style="flex:${t[k]};background:${KIND[k][1]}" title="${KIND[k][0]} ${pc(k)}%">${pc(k) >= 18 ? `<span>${pc(k)}%</span>` : ''}</i>`).join('')}</div>`;
    if (size === 's') return shell('built', 'What you built', period, top, line, kbar, '', size);
    if (size === 'm') return shell('built', 'What you built', period, top, line, kbar + keys(order.map((k) => [KIND[k][0], KIND[k][1], `${pc(k)}%`])), '', size);
    const a = data.work.actions || {};
    const what = { ios: [[a.ios?.checks, 'Simulator checks'], [a.ios?.builds, 'builds']], web: [[a.web?.checks, 'browser checks'], [a.web?.edits, 'edits']], code: [[a.code?.edits, 'edits'], [a.code?.commands, 'commands']] };
    const rowsHtml = order.map((k) => `<div class="cr-kr"><div class="cr-kh"><b>${KIND[k][0]}</b><span>${pc(k)}%</span></div><em><i style="width:${pc(k)}%;background:${KIND[k][1]}"></i></em><div class="cr-kf">${what[k].filter(([v]) => v).map(([v, l]) => `<span><b>${nf(v)}</b> ${l}</span>`).join('')}</div></div>`).join('');
    const lang = {};
    for (const d of data.work.days) for (const [e, v] of Object.entries(d.ext || {})) { const L = LANG[e]; if (L) lang[L[0]] = { c: L[1], v: (lang[L[0]]?.v || 0) + v }; }
    const lt = sum(Object.values(lang).map((x) => x.v)), ll = Object.entries(lang).sort((x, y) => y[1].v - x[1].v).filter(([, x]) => x.v / lt >= 0.04).slice(0, 5);
    const langs = ll.length ? `<p class="cr-sub">Languages</p><div class="cr-sbar">${ll.map(([n, x]) => `<i style="flex:${x.v};background:${x.c}" title="${esc(n)}">${x.v / lt >= 0.08 ? `<span>${Math.round((x.v / lt) * 100)}%</span>` : ''}</i>`).join('')}</div>${keys(ll.map(([n, x]) => [n, x.c]))}` : '';
    return shell('built', 'What you built', period, top, line, `<div class="cr-krs">${rowsHtml}</div>${langs}`, '', size);
  },
  draw(card) { anim(card, 'built'); },
};

const shipped = {
  total(data) { let n = 0; for (const p of data.codeLines || []) for (const d of p.days) n += d.added || 0; return n; },
  html({ data, period, size }) {
    const n = shipped.total(data); if (!n) return none('shipped', 'Shipped', period, '+0', 'lines added', size);
    const c = {}; for (const d of data.work?.days || []) for (const [k, v] of Object.entries(d.cmd || {})) c[k] = (c[k] || 0) + v;
    const nums = [[c.commit, 'commits'], [c.push, 'pushes'], [c.deploy, 'deploys']].filter(([v]) => v);
    return shell('shipped', 'Shipped', period, `+${size === 's' ? compact(n) : nf(n)}`, size === 's' ? 'lines added' : 'lines of code added', plotBox(size === 'l' ? 130 : 40, size === 'l' ? '' : 'bleed'),
      nums.length ? `<div class="cr-nums">${nums.slice(0, 3).map(([v, l]) => `<div><b>${nf(v)}</b><span>${l}</span></div>`).join('')}</div>` : '', size);
  },
  draw(card, ctx, opt) {
    const { data, win } = ctx, { hover } = opt, b = box(card); if (!b) return;
    const small = sz(card) === 's', bleed = sz(card) !== 'l';
    const per = new Map(); for (const p of data.codeLines || []) for (const d of p.days) per.set(d.day, (per.get(d.day) || 0) + (d.added || 0));
    const days = dayList(win), vals = [0]; let run = 0;
    for (const t of days) { run += per.get(key(new Date(t))) || 0; vals.push(run); }
    const H = b.H - (small ? 0 : 24), mx = Math.max(1, run), X = (i) => (i / days.length) * b.W, Y = (v) => H - (bleed ? 2 : 6) - (v / mx) * (H - 16);
    const pts = vals.map((v, i) => [X(i), Y(v)]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], cx = (x0 + x1) / 2; d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`; }
    const [ex] = pts.at(-1), bs = days.map((t) => ({ label: short(t) }));
    const out = `<defs><linearGradient id="cr-ship" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--s3)" stop-opacity=".42"/><stop offset="1" stop-color="var(--s3)" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L${ex},${b.H} L${pts[0][0]},${b.H} Z" fill="url(#cr-ship)"/><path d="${d}" class="cr-shipline" pathLength="1"/>
      ${small ? '' : ticks(bs, (i) => X(i + 1), 0, H + 18, b.W)}<line class="cr-cross" x1="0" x2="0" y1="0" y2="${H}" visibility="hidden"/><circle class="cr-shipdot" r="${small ? 5 : 6}" cx="0" cy="0" visibility="hidden"/>`;
    paint(b, b.H, out, 'Lines of code added, running total');
    anim(card, 'shipped');
    const svg = b.el.querySelector('svg'), cross = svg.querySelector('.cr-cross'), dot = svg.querySelector('.cr-shipdot');
    if (hover) hover(svg, (e) => {
      const r0 = svg.getBoundingClientRect(), i = Math.max(1, Math.min(days.length, Math.round(((e.clientX - r0.left) / r0.width) * days.length)));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', Math.min(b.W - 7, X(i))); dot.setAttribute('cy', Y(vals[i])); dot.setAttribute('visibility', 'visible');
      return tip(short(days[i - 1]), [['Lines added', `+${nf(per.get(key(new Date(days[i - 1]))) || 0)}`, 'var(--s3)'], ['Total so far', `+${nf(vals[i])}`]]);
    });
    svg.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
    keep(b.el, () => shipped.draw(card, ctx, opt));
  },
};

const squares = {
  html({ data, r, period, win, size }) {
    const by = workDays(data), daily = new Map((data.daily || []).map((x) => [x.day, x]));
    if (!by.size && !daily.size) return none('squares', 'Days', period, '0', 'days worked', size);
    const active = dayList(win).filter((t) => { const k = key(new Date(t)); return by.has(k) || (daily.get(k)?.prompts || daily.get(k)?.tools); }).length;
    const run = r?.streak?.current > 1 ? r.streak.current : 0;
    const line = size === 's' ? `${active === 1 ? 'day' : 'days'} worked${run ? ` · ${run} in a row` : ''}` : `days worked${run ? ` · ${run} in a row` : ''}`;
    return shell('squares', 'Days', period, nf(active), line, plotBox(40, 'cr-fit') + (size === 'm' && by.size ? keys(['ios', 'web', 'code'].map((k) => KIND[k])) : ''),
      by.size ? keys(['ios', 'web', 'code'].map((k) => KIND[k])) : '', size);
  },
  worked(data) {
    const by = workDays(data), daily = new Map((data.daily || []).map((x) => [x.day, x]));
    return { by, daily, size: (k) => { const w = by.get(k); return w ? sum(Object.values(w.kinds || {})) : (daily.get(k)?.tools || 0) + (daily.get(k)?.prompts || 0); } };
  },
  draw(card, ctx, opt) {
    return squares.drawFit(card, ctx, opt);
  },
  tip(k, by, daily) {
    const w = by.get(k), dd = daily.get(k), name = new Date(`${k}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    if (w) return tip(name, [['Agent time', hm(w.agent), 'var(--s1)'], ...['ios', 'web', 'code'].filter((x) => w.kinds[x]).map((x) => [KIND[x][0], `${Math.round((w.kinds[x] / sum(Object.values(w.kinds))) * 100)}%`, KIND[x][1]])]);
    return tip(name, dd ? [['Prompts', nf(dd.prompts)], ['Steps', nf(dd.tools)]] : [['Day off', '']]);
  },
  drawFit(card, ctx, opt) {
    const { data, win } = ctx, { hover } = opt, b = box(card); if (!b) return;
    const { by, daily, size } = squares.worked(data), days = dayList(win).map((t) => key(new Date(t))), n = days.length;
    const opts = [];
    for (let cols = 1; cols <= n; cols++) {
      const rws = Math.ceil(n / cols), gap = Math.max(3, Math.min(8, b.W / 40)), cell = Math.min(140, (b.W - (cols - 1) * gap) / cols, (b.H - (rws - 1) * gap) / rws);
      opts.push({ cell, cols, gap, rws });
    }
    const top = Math.max(...opts.map((o) => o.cell)), best = opts.filter((o) => o.cell >= top * 0.9).sort((a, b) => a.rws - b.rws || b.cell - a.cell)[0];
    const { cell, cols } = best, on = days.map((k) => size(k) > 0);
    const gx = cols > 1 ? Math.max(best.gap, Math.min(cell * 0.35, (b.W - cols * cell) / (cols - 1))) : 0, ox = Math.max(0, (b.W - cols * cell - (cols - 1) * gx) / 2), gap = best.gap;
    const rws = Math.ceil(n / cols), oy = b.H - rws * (cell + gap) + gap, max = Math.max(1, ...days.map(size));
    const out = days.map((k, i) => {
      const x = ox + (i % cols) * (cell + gx), y = oy + Math.floor(i / cols) * (cell + gap), rr = Math.round(cell * 0.28), w = by.get(k);
      if (!on[i]) return `<rect data-day="${k}" class="cr-sqc" style="--d:${i}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="${rr}" fill="var(--cal0)"/>`;
      const side = Math.max(cell * 0.5, Math.sqrt(size(k) / max) * cell), o = (cell - side) / 2;
      let g = `<g data-day="${k}" class="cr-sqc" style="--d:${i}"><rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="${rr}" fill="var(--cal0)"/>`;
      if (w) {
        g += `<clipPath id="crf${i}"><rect x="${x + o}" y="${y + o}" width="${side}" height="${side}" rx="${side * 0.28}"/></clipPath><g clip-path="url(#crf${i})">`;
        let yy = y + o + side; const tot = Math.max(1, sum(Object.values(w.kinds || {})));
        for (const kd of ['ios', 'web', 'code', 'chat']) { const v = w.kinds?.[kd] || 0; if (!v) continue; const h = (v / tot) * side; yy -= h; g += `<rect x="${x + o}" y="${yy}" width="${side}" height="${h + 0.5}" fill="${KIND[kd][1]}"/>`; }
        g += '</g>';
      } else g += `<rect x="${x + o}" y="${y + o}" width="${side}" height="${side}" rx="${side * 0.28}" fill="var(--s1)"/>`;
      return g + (i === n - 1 ? `<rect x="${x + 2}" y="${y + 2}" width="${cell - 4}" height="${cell - 4}" rx="${rr}" class="cr-now"/>` : '') + '</g>';
    }).join('');
    paint(b, b.H, out, 'Days worked');
    anim(card, 'squares');
    if (hover) for (const g of b.el.querySelectorAll('[data-day]')) hover(g, () => squares.tip(g.dataset.day, by, daily));
    keep(b.el, () => squares.drawFit(card, ctx, opt));
  },
};

const leverage = {
  html({ p, data, period, size }) {
    const n = p.prompts || 0;
    if (!n || (Array.isArray(data.daily) && !data.daily.length)) return none('leverage', 'Prompts', period, '0', 'prompts sent', size);
    const each = p.toolsPerPrompt != null ? ` · ${p.toolsPerPrompt.toFixed(1)} steps each` : '';
    return shell('leverage', 'Prompts', period, nf(n), size === 's' ? '' : each.slice(3), plotBox(size === 'l' ? 120 : 40, size === 'l' ? '' : 'bleed'), keys([['Prompts', 'var(--s1)', nf(n)], ['Agent steps', 'var(--ghost)', nf(p.tools || 0)]]), size);
  },
  draw(card, ctx, opt) {
    const { data, win } = ctx, { hover } = opt, b = box(card); if (!b) return;
    const small = sz(card) === 's';
    const daily = new Map((data.daily || []).map((x) => [x.day, x])), bs = buckets(win);
    const vals = bs.map((x) => { let t = 0, p = 0; for (const k of x.days) { const d = daily.get(k); if (d) { t += d.tools || 0; p += d.prompts || 0; } } return { v: p, t, p }; });
    const TOP = small ? 4 : 18, H = b.H - TOP - (small ? 0 : 24), bw = b.W / bs.length, w = bw - G, X = (i) => i * bw + G / 2, mx = Math.max(1, ...vals.map((x) => Math.max(x.p, x.t))), hh2 = (v) => (v / mx) * H;
    let out = vals.map((x, i) => `<g data-i="${i}"><rect x="${i * bw}" y="0" width="${bw}" height="${TOP + H}" fill="transparent"/>${x.t || x.p ? `<g class="cr-bar" style="--d:${i}">${bar(X(i), TOP + H - hh2(x.t), w, hh2(x.t), 'var(--ghost)')}${bar(X(i), TOP + H - hh2(x.p), w, hh2(x.p), 'var(--s1)')}</g>` : stub(X(i), TOP + H, w)}</g>`).join('');
    if (!small) out += ticks(bs, X, w, TOP + H + 18, b.W);
    paint(b, b.H, out, 'Prompts you sent per day, in front of the agent steps they started');
    anim(card, 'leverage');
    if (hover) for (const g of b.el.querySelectorAll('[data-i]')) hover(g, () => { const i = +g.dataset.i, x = vals[i]; return tip(bs[i].days.length > 1 ? `Week of ${bs[i].label}` : bs[i].label, x.p ? [['Prompts', nf(x.p), 'var(--s1)'], ['Agent steps', nf(x.t), 'var(--ghost)'], ['Steps per prompt', (x.t / x.p).toFixed(1)]] : [['No prompts', '']]); });
    keep(b.el, () => leverage.draw(card, ctx, opt));
  },
};

const week = {
  html({ p, r, size }) {
    if (!r?.heat) return none('week', 'Your week', 'Usual week', '—', 'no usual week yet', size);
    const style = (p.profile?.facts || []).find((f) => f.key === 'style')?.text;
    const word = style ? style.split(' ')[0] : null;
    const peak = (r.peakHours || []).slice(0, 2).map(hh);
    const big = word ? esc(word[0].toUpperCase() + word.slice(1)) : peak[0] || '—';
    const line = peak.length ? `busiest at ${size === 's' ? peak[0] : peak.join(' and ')}` : '';
    return shell('week', 'Your week', '', big, line, '<div class="cr-heat cr-fit"></div>', '', size);
  },
  draw(card, ctx, opt) {
    const { r } = ctx, { hover } = opt;
    const el = card?.querySelector('.cr-heat'); if (!el) return;
    const W = Math.max(60, el.clientWidth || 360), AH = Math.max(70, el.clientHeight || 220), LEFT = W < 200 ? 30 : W < 260 ? 40 : 52, PAD = W < 260 ? 6 : 14, gap = AH < 140 || W < 200 ? 2 : 5;
    const B = (W - LEFT - PAD) / 24 >= 14 ? 24 : (W - LEFT - PAD) / 12 >= 14 ? 12 : 8, step = 24 / B, blocks = r.heat.map((row) => Array.from({ length: B }, (_, b) => sum(row.slice(b * step, b * step + step))));
    const ch = Math.max(7, Math.min(44, (AH - 22 - 6 * gap) / 7)), cw = Math.max(1, (W - LEFT - PAD - (B - 1) * gap) / B);
    const mx = Math.max(1e-9, ...blocks.flat());
    const tone = (v) => (v <= 0.02 ? 'var(--cal0)' : v < 0.2 ? 'var(--seq1)' : v < 0.4 ? 'var(--seq2)' : v < 0.6 ? 'var(--seq3)' : v < 0.8 ? 'var(--seq4)' : 'var(--seq6)');
    const now = new Date(r.now || Date.now()), td = (now.getDay() + 6) % 7, tb = Math.floor(now.getHours() / step);
    let out = '';
    blocks.forEach((row, d) => {
      const y = d * (ch + gap);
      out += `<text x="${PAD}" y="${y + ch * 0.5 + 4}" class="cr-lab${d === td ? ' b' : ''}">${DAYS[d].toUpperCase()}</text>`;
      row.forEach((v, b) => { out += `<rect data-d="${d}" data-b="${b}" x="${LEFT + b * (cw + gap)}" y="${y}" width="${cw}" height="${ch}" rx="${Math.min(10, ch / 3.2)}" fill="${tone(v / mx)}" class="cr-sqc" style="--d:${d + b}"/>`; });
    });
    out += `<rect x="${LEFT + tb * (cw + gap) - 3}" y="${td * (ch + gap) - 3}" width="${cw + 6}" height="${ch + 6}" rx="${Math.min(12, ch / 3 + 2)}" class="cr-now"/>`;
    const H = 7 * (ch + gap) + 16;
    out += (W < 200 ? [0, 12] : [0, 6, 12, 18]).map((h) => `<text x="${LEFT + (h / step) * (cw + gap)}" y="${H - 2}" class="cr-lab">${hh(h)}</text>`).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="When you usually work, by day and hour">${out}</svg>`;
    anim(card, 'week');
    if (hover) for (const c of el.querySelectorAll('rect[data-d]')) hover(c, () => { const d = +c.dataset.d, b = +c.dataset.b; return tip(`${DAYS[d]} ${hh(b * step)}–${hh((b + 1) * step % 24)}`, blocks[d][b] >= 1 ? [['Usually', hm(blocks[d][b]), 'var(--seq4)']] : [['Usually quiet', '']]); });
    keep(el, () => week.draw(card, ctx, opt));
  }
};

const autopilot = (p) => (p.decisions ? 1 - (p.asks || 0) / p.decisions : null);
const pct1 = (v) => `${(Math.floor(v * 1000) / 10).toFixed(1)}%`;
const handsoff = {
  html({ p, period, size }) {
    const share = autopilot(p);
    if (share == null) return none('handsoff', 'Autopilot', period, '0%', 'no agent actions yet', size);
    const r = p.runs || {}, shortN = Math.max(0, (r.prompts || 0) - (r.long || 0) - (r.chat || 0)), tot = Math.max(1, r.prompts || 0);
    const big = pct1(share);
    if (size === 's') return shell('handsoff', 'Autopilot', period, big, 'needed no OK from you', plotBox(40), '', size);
    const segs = [['Quick questions', r.chat || 0, 'var(--ghost)', 'q'], ['Short tasks', shortN, 'var(--s1)', 's'], ['Long runs (20+ steps)', r.long || 0, 'var(--s2)', 'l']].filter(([, n]) => n);
    const bar0 = r.prompts ? `<p class="cr-sub">What you asked for</p><div class="cr-runs">${segs.map(([l, n, , c]) => { const pc = Math.round((n / tot) * 100); return `<i class="${c}" style="flex:${n}" data-label="${l}" data-n="${n}">${pc >= 12 ? `${pc}%` : ''}</i>`; }).join('')}</div>` : '';
    const note = [`It asked for your OK <b>${nf(p.asks || 0)}</b> times`, p.rejects ? `you said no <b>${nf(p.rejects)}</b>` : '', r.longest ? `longest run <b>${nf(r.longest)}</b> steps` : ''].filter(Boolean).join(' · ');
    return shell('handsoff', 'Autopilot', period, big, 'of agent actions needed no OK from you', bar0 + (size === 'm' && r.prompts ? keys(segs.map(([l, , c]) => [l, c])) : ''),
      (r.prompts ? keys(segs.map(([l, n, c]) => [l, c, nf(n)])) : '') + `<p class="cr-note">${note}</p>`, size);
  },
  draw(card, ctx, opt) {
    const { p } = ctx, { hover } = opt, share = autopilot(p);
    if (sz(card) === 's') {
      const b = box(card); if (!b) return;
      ring(b, [[share, 'var(--s3)'], [1 - share, 'var(--s2)']], 'Agent actions that needed no OK from you');
      anim(card, 'handsoff');
      if (hover) hover(b.el, () => tip(ctx.period, [['On autopilot', pct1(share), 'var(--s3)'], ['Asked for your OK', nf(p.asks || 0), 'var(--s2)'], ['You said no', nf(p.rejects || 0)], ['Agent actions', nf(p.decisions)]]));
      keep(b.el, () => handsoff.draw(card, ctx, opt));
      return;
    }
    anim(card, 'handsoff');
    if (!hover) return;
    for (const s of card.querySelectorAll('.cr-runs i')) hover(s, () => tip(s.dataset.label, [['Of your prompts', `${Math.round((s.dataset.n / Math.max(1, p.runs?.prompts)) * 100)}%`, getComputedStyle(s).backgroundColor], ['Prompts', nf(s.dataset.n)]]));
  },
};

export const CARDS = { today, agent, built, shipped, squares, leverage, week, handsoff };

export const planPill = (plan) => {
  const a = plan?.agents?.find((x) => x.week_pct != null || x.five_pct != null || x.month_pct != null);
  if (!a || plan.stale) return '';
  const v = Math.max(a.five_pct ?? 0, a.week_pct ?? 0, a.month_pct ?? 0), R = 7, C = 2 * Math.PI * R;
  return `<span class="cr-plan${v >= 95 ? ' hot' : v >= 80 ? ' warm' : ''}" data-plan><svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="${R}" class="t"/><circle cx="9" cy="9" r="${R}" class="v" stroke-dasharray="${(v / 100) * C} ${C}" transform="rotate(-90 9 9)"/></svg>${Math.round(v)}%</span>`;
};

export const K = { perH, shell, none, plotBox, box, paint, bar, stub, ring, tip, keys, buckets, ticks, dayList, hm, hrs, nf, sz, anim, keep, key, short, hh, sum, G };
