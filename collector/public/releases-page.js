import '/tips.js';
const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search), S = globalThis.PuddleWorkSite, scope = S.scope(), el = document.getElementById('releases');
const { esc, initial } = globalThis.PuddleFmt, R = globalThis.PuddleReleases, F = globalThis.PuddleFaces, Ask = globalThis.PuddleAsk;
globalThis.PuddleBar?.title('Releases');
function connect() {
  let es; try { es = new EventSource(globalThis.PuddleFirst.site.stream); } catch { return; }
  es.onopen = () => globalThis.PuddleBar?.stream(true);
  es.addEventListener('version', (ev) => globalThis.PuddleHeal?.saw(ev.data));
  es.onerror = () => { globalThis.PuddleBar?.stream(false); if (es.readyState === EventSource.CLOSED) setTimeout(connect, 5000 + Math.random() * 10_000); };
}
connect();

const ico = (d) => `<svg class="rl-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const KIND = { new: ['New', ico('<path d="M8 3.5v9M3.5 8h9"/>')], better: ['Better', ico('<path d="M8 13V3.5M4 7.2 8 3.2l4 4"/>')], fixed: ['Fixed', ico('<path d="m3.2 8.4 3 3 6.6-6.8"/>')] };
const nf = (v) => Number(v).toLocaleString('en');
const unit = (n, one) => `<span class="pl-u">${n === 1 ? one : `${one}s`}</span>`;
const noon = (d) => new Date(`${String(d).slice(0, 10)}T12:00`), key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (d, n) => { const t = noon(d); t.setDate(t.getDate() + n); return key(t); }, monday = (d) => plus(d, -((noon(d).getDay() + 6) % 7));
const DAYS = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' }), MONTHS = new Intl.DateTimeFormat('en', { month: 'short' }), day = (d) => DAYS.format(noon(d)), month = (d) => MONTHS.format(noon(d));
const actOf = (x) => F.ACTS.find((a) => a[0] === x.move) || F.ACTS[1], feelOf = (x) => x.mood && F.FEEL.find((f) => f[0] === x.mood);
const SPAN = 36, HIGH = 14, sum = (l) => l.reduce((a, b) => a + b, 0), KEYS = Object.keys(KIND), DAY = /^\d{4}-\d\d-\d\d/;
const named = (counts, of) => { const m = new Map(); for (const [k, n] of Object.entries(counts)) { const a = of(k)?.[0]; if (a) m.set(a, (m.get(a) || 0) + n); } return m; };
const totals = (d) => ({ d, rel: sum(d.projects.map((p) => p.rel)), notes: sum(d.projects.flatMap((p) => p.n)), rips: sum(d.projects.map((p) => p.r)), weeks: new Map(d.weeks.map(([w, rips, rels]) => [w, { rips, rels }])), most: Math.max(1, ...d.weeks.map((w) => w[1])), acts: named(d.acts, (k) => actOf({ move: k })), moods: named(d.moods, (k) => feelOf({ mood: k })) });

const load = async (url) => {
  for (let n = 0; ; n++) {
    const r = await Ask.get(url, { cache: 'no-store', tries: n }).catch(() => null);
    if (r?.ok) return r.data;
    if (r && r.status < 500 && r.status !== 429) return null;
    await new Promise((done) => Ask.later(done, Ask.wait(n)));
  }
};

function span(range, d) {
  const days = [range?.from, range?.to, ...d.weeks.map(([w]) => w), ...d.projects.flatMap((p) => [p.last, p.first, p.latest?.[1]])].filter((x) => DAY.test(x || '')).map((x) => x.slice(0, 10)).sort(), today = key(new Date());
  const from = days[0], to = days.at(-1) < today ? days.at(-1) : today, weeks = [], first = [range?.from, ...d.projects.map((p) => p.first)].filter(Boolean).sort()[0];
  if (from) for (let w = monday(from); w <= to; w = plus(w, 7)) weeks.push(w);
  return { weeks, to, days: range?.to && first ? Math.round((noon(range.to) - noon(first)) / 864e5) + 1 : 0 };
}

let live = null;
function draw(src, was = null) {
  const data = src.base, all = data ? R.merge(data) : [], whole = totals(data || NONE), team = Boolean(scope.demo || scope.team), { weeks, to, days } = span(data?.range, data || NONE);
  const page = document.createElement('div'); page.className = 'rl-page'; live?.stop(); live = null; el.replaceChildren(page);
  if (!all.length) { page.innerHTML = '<p class="cr-nodata">No data yet</p>'; return; }
  const cols = new Map(R.summary(all, false).map((x) => [x.pj.name, x.col])), hash = new URLSearchParams(location.hash.slice(1)).get('p');
  const css = (pj) => { const [c, on] = cols.get(pj.name); return `--c:${c};--on:${on}`; };
  const order = (list, m) => list.filter((a) => m.has(a[0])).sort((a, b) => m.get(b[0]) - m.get(a[0]));
  const KINDS = new Set(KEYS.filter((_, i) => data.projects.some((p) => p.n[i]))), ACTS = order(F.ACTS, whole.acts), FEEL = order(F.FEEL, whole.moods), tall = Math.max(1, ...[...whole.weeks.values()].map((w) => w.rels)), dense = Boolean(data.recent.marks), high = dense ? HIGH - 0.125 : Math.min(1.625, HIGH / tall - 0.125), roomy = () => Math.floor(page.clientWidth / (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)) - 9;
  const open = was?.open || new Set(), closed = was?.closed || new Set(), asOpened = (k) => hash != null && (k === `p|${hash}` || k.startsWith(`r|${hash}|`));
  const shut = { has: (k) => !(open.has(k) || (asOpened(k) && !closed.has(k))), add(k) { open.delete(k); closed.add(k); }, delete(k) { open.add(k); closed.delete(k); } }, st = { only: was ? was.only : data.people?.length ? q.get('person') : null, turn: 0 };
  let tips = [];
  const told = (h, big = '', line = '', rows = []) => `<div class="tt pwt"><div class="pwt-hd"><p class="tt-h">${h}</p>${big ? `<p class="tt-big">${big}</p>` : ''}${line ? `<p class="tt-l">${line}</p>` : ''}</div>${rows.length ? `<div class="pwt-ps">${rows.map(([n, v, c]) => `<div style="--c:${c};--w:${v / rows[0][1] * 100}%"><span>${esc(n)}</span><b>${nf(v)}</b></div>`).join('')}</div>` : ''}</div>`;
  const tip = (say) => ` data-tip="${tips.push(() => told(...say())) - 1}"`;
  const fill = (part, html) => { tips = []; part.innerHTML = html(); for (const x of part.querySelectorAll('[data-tip]')) globalThis.PuddleTips.hover(x, tips[x.dataset.tip]); };

  const months = weeks.map(month), starts = weeks.map((w, i) => i).filter((i) => !i || months[i] !== months[i - 1]), begins = new Map(starts.map((i, j) => [i, (starts[j + 1] ?? weeks.length) - i]));
  const axis = (near) => [...starts.filter((i) => i < near[0]).slice(-1), ...near].map((i) => { const wide = begins.get(i), mo = wide && (i || wide > 1); return `<em class="${mo ? `mo${wide === 1 ? ' end' : ''}` : 'dy'}" style="--i:${i + 1};--n:${mo ? wide : 1}">${mo ? months[i] : noon(weeks[i]).getDate()}</em>`; }).join('');
  const until = (w) => { const end = plus(w, 6); return `${day(w)} – ${day(end < to ? end : to)}`; };
  const stack = (f, w) => {
    const all = f.weeks.get(w)?.rels || 0, got = f.got.has(w);
    if (dense) {
      if (!all) return '';
      const l = got ? f.marks.get(w) || [] : [[null, all, 0]], deep = all / tall * HIGH;
      return `<div class="rlp-pile" style="--h:${all / tall}">${l.map(([name, n, more]) => {
        const label = n / all * deep >= 1.25 && got ? `${name ? `<b>${esc(initial(name))}</b>` : ''}<span>${nf(n)}</span>` : '';
        return name ? `<button type="button" class="rlp-block" style="${css({ name })};--n:${n}" data-pj="${esc(name)}" data-w="${w}" aria-label="${esc(`${name} ${n}`)}"${tip(() => [esc(name), `${nf(n)}${unit(n, 'release')}`, until(w)])}>${label}</button>` : `<i class="rlp-block${got ? ' rlp-rest' : ' rlp-wait'}" style="--n:${n}"${got ? tip(() => [`${nf(more)}${unit(more, 'project')}`, `${nf(n)}${unit(n, 'release')}`, until(w)]) : ' aria-hidden="true"'}>${label}</i>`;
      }).reverse().join('')}</div>`;
    }
    const l = (f.news.get(w) || []).map(([name, tag, date]) => `<button type="button" class="rlp-block" style="${css({ name })}" data-pj="${esc(name)}" data-tag="${esc(tag)}" aria-label="${esc(`${name} ${tag}`)}"${tip(() => [esc(name), esc(tag), day(date)])}>${high < 1.125 ? '' : `<b>${esc(initial(name))}</b><span>${esc(tag)}</span>`}</button>`);
    return got ? l.reverse().join('') : '<i class="rlp-block rlp-wait" aria-hidden="true"></i>'.repeat(all);
  };
  const stacks = (f, near) => near.map((i) => `<div class="rlp-stack" style="--i:${i + 1}">${stack(f, weeks[i])}</div>`).join('');
  const bars = (f, near) => near.map((i) => { const w = weeks[i], n = f.weeks.get(w)?.rips || 0; return `<div class="rlp-bar" data-week="${w}" style="--i:${i + 1}"${tip(() => [until(w), n ? `${nf(n)}${unit(n, 'ripple')}` : '', n ? '' : 'No data'])}><i style="--h:${n / f.most}"></i><b data-d="${nf(n).length}">${n ? nf(n) : ''}</b></div>`; }).join('');
  const notes = (f) => {
    const wide = roomy(), m = KEYS.map((_, i) => sum(f.d.projects.map((p) => p.n[i]))), most = Math.max(1, ...m), people = new Map((data.people || []).map((p) => [p.key, p.name]));
    const row = (k) => {
      const i = KEYS.indexOf(k), by = f.d.projects.filter((p) => p.n[i]).sort((a, b) => b.n[i] - a.n[i]), n = m[i], fits = Math.max(2, Math.floor(wide * n / most / 0.875)), rest = by.length > fits ? by.splice(fits - 1) : [], more = sum(rest.map((p) => p.n[i]));
      const by1 = (pj) => { const who = team ? pj.people.filter((x) => x[i + 1] && people.has(x[0])).map((x) => [people.get(x[0]), x[i + 1], 'var(--c)']).sort((a, b) => b[1] - a[1]) : []; return who.length > 1 ? who : []; };
      const seg = (pj) => { const { name } = pj, v = pj.n[i]; return `<i style="${css(pj)};--n:${v}"${tip(() => [esc(name), `${nf(v)}${unit(v, 'note')}`, KIND[k][0], by1(pj)])}><em>${nf(v)}</em><small>${esc(name)}</small></i>`; };
      return `<div class="rlp-seg rl-k-${k}${n ? '' : ' off'}" data-kind="${k}" role="img" aria-label="${n} ${KIND[k][0]}">${KIND[k][1]}<span>${KIND[k][0]}</span><div class="rlp-pjs"><div style="--w:${n / most * 100}%">${by.map(seg).join('')}${more ? `<i class="rlp-rest" style="--n:${more}"${tip(() => [`${nf(rest.length)}${unit(rest.length, 'project')}`, `${nf(more)}${unit(more, 'note')}`, KIND[k][0]])}><em>${nf(more)}</em></i>` : ''}</div></div><b>${nf(n)}</b></div>`;
    };
    return `<section class="rlp-notes"><p class="rlp-mid" data-n="notes">${nf(f.notes)}${unit(f.notes, 'note')}</p><div class="rlp-split" style="--nd:${nf(Math.max(...m)).length}">${KEYS.filter((k) => KINDS.has(k)).map(row).join('')}</div></section>`;
  };
  const faces = (cls, list, m, pic, col = () => '') => { const most = Math.max(1, ...m.values()); return list.length ? `<ul class="rlp-faces ${cls}">${list.map((a) => `<li data-k="${a[0]}"${m.has(a[0]) ? '' : ' class="off"'} style="--w:${(m.get(a[0]) || 0) / most * 100}%${col(a)}"><span>${pic(a)}</span><small>${esc(a[1])}</small><b>${nf(m.get(a[0]) || 0)}</b></li>`).join('')}</ul>` : ''; };

  page.innerHTML = `<section class="rlp-hero"><p class="rlp-big" data-n="releases"></p>${days ? `<b class="rlp-per">${days}D</b>` : ''}<div class="rlp-scroll"><div class="rlp-strip" style="--weeks:${weeks.length};--tall:${dense ? 1 : tall};--bh:${high}rem"></div></div></section>${R.filterRow(all, st, data.people || [])}<div class="rlp-mix"></div><section class="wtree"><div class="rl-work"><div></div></div></section>`;
  const [big, scroll, strip, mix, work] = ['.rlp-big', '.rlp-scroll', '.rlp-strip', '.rlp-mix', '.rl-work'].map((s) => page.querySelector(s)), row = page.querySelector(':scope > .rl-ppl');
  let view = null, list = [], host = null;
  const shown = () => { const a = scroll.scrollLeft, w = scroll.clientWidth || innerWidth, per = scroll.scrollWidth / Math.max(1, weeks.length); return weeks.map((_, i) => i).filter((i) => i * per > a - 3 * per && i * per < a + w + 2 * per); };
  let drawn = '';
  const strips = () => {
    const f = st.f; if (!f || !weeks.length) return;
    const near = shown(), sig = `${near[0]}|${near.at(-1)}|${f.v}`, parts = [['.rlp-blocks', () => stacks(f, near)], ['.rlp-axis', () => axis(near)], ['.rlp-bars', () => bars(f, near)]];
    if (sig !== drawn) { drawn = sig; for (const [s, html] of parts) { const box = strip.querySelector(s); if (box) fill(box, html); } }
    const missing = whole.rel && !f.busy ? near.map((i) => weeks[i]).filter((w) => !f.got.has(w) && f.weeks.get(w)?.rels) : [];
    if (missing.length) { const end = missing.at(-1), first = plus(end, 7 * (1 - SPAN)); f.busy = Promise.resolve(src.strip(st.only, first, end)).then((x) => { f.busy = null; put(f, x || {}, first, end); if (st.f === f && page.isConnected) strips(); }); }
  };
  const put = (f, x, first, end) => {
    for (const w of weeks) if (w >= first && w <= end) f.got.add(w);
    for (const [w, l] of x.marks || []) f.marks.set(w, l);
    for (const r of x.rels || []) { const w = monday(r[2]); if (!f.news.has(w)) f.news.set(w, []); f.news.get(w).push(r); }
    f.v = ++made;
  };
  let made = 0, set = false, room = null;
  const mixed = (f) => { room = roomy(); fill(mix, () => `${whole.notes ? notes(f) : ''}${faces('acts', ACTS, f.acts, (a) => F.face(a[4], { prop: a[5] }))}${faces('feels', FEEL, f.moods, (a) => F.face(a[3], { c: a[4] }), (a) => `;--c:${a[4]}`)}`); };
  const show = () => {
    const turn = ++st.turn, got = st.only == null ? data : src.person(st.only);
    if (got?.then) st.ready = got.then((d) => { if (turn === st.turn && page.isConnected) paint(d || NONE); }); else paint(got || NONE);
  };
  const paint = (d) => {
    const pjs = R.merge({ ...d, people: data.people }), f = Object.assign(totals(d), { news: new Map(), marks: new Map(), got: new Set(), busy: null }), tree = document.createElement(pjs.length ? 'div' : 'p');
    put(f, d.recent, d.recent.from || '', '~'); st.f = f; drawn = '';
    list = R.summary(pjs, false); for (const x of list) x.col = cols.get(x.pj.name);
    page.classList.toggle('none', !pjs.length);
    big.innerHTML = `${nf(f.rel)}${unit(f.rel, 'release')}`;
    strip.innerHTML = `${whole.rel ? '<div class="rlp-weeks rlp-blocks"></div>' : ''}<div class="rlp-weeks rlp-axis" aria-hidden="true"></div>${whole.rips ? `<p class="rlp-mid" data-n="ripples">${nf(f.rips)}${unit(f.rips, 'ripple')}</p><div class="rlp-weeks rlp-bars"></div>` : ''}`;
    if (!set) { set = true; scroll.scrollLeft = was?.left ?? scroll.scrollWidth; }
    strips();
    mixed(f);
    view?.stop(); work.replaceChildren(tree); host = tree;
    if (!pjs.length) { tree.className = 'cr-nodata'; tree.textContent = 'No data yet'; }
    view = pjs.length ? R.expand(tree, list, { team, shut }) : null;
  };
  scroll.addEventListener('scroll', strips, { passive: true }); const sized = new ResizeObserver(() => { strips(); if (st.f && room !== roomy()) mixed(st.f); }); sized.observe(scroll);
  strip.onclick = async (e) => {
    const b = e.target.closest('button.rlp-block'); if (!b) return;
    const p = `p|${b.dataset.pj}`, end = b.dataset.w && plus(b.dataset.w, 6), at = (k) => host.querySelector(`[data-shut="${CSS.escape(k)}"]`);
    globalThis.PuddleTips.hideTip();
    const now = view, rel = await R.reach(list.find((x) => x.pj.name === b.dataset.pj)?.pj, end ? (x) => x.tag && x.date && x.date.slice(0, 10) <= end : b.dataset.tag); if (!rel || view !== now) return;
    const r = `r|${b.dataset.pj}|${rel.tag}`;
    shut.delete(p); shut.delete(r); view.redraw(); view.to(r);
    const pin = parseFloat(work.style.getPropertyValue('--rl-pin')) || 0, line = pin + (at(p)?.getBoundingClientRect().height || 0), y = at(r)?.getBoundingClientRect().top ?? pin;
    if (y < line) { scrollBy({ top: y - line, behavior: 'instant' }); view.draw(); }
    at(r)?.focus({ preventScroll: true });
  };
  if (row) row.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    st.only = st.only === b.dataset.k ? null : b.dataset.k;
    for (const x of row.children) x.setAttribute('aria-pressed', String(x.dataset.k === st.only));
    show();
    const u = new URL(location.href); u.hash = ''; if (st.only == null) u.searchParams.delete('person'); else u.searchParams.set('person', st.only);
    history.replaceState(null, '', u);
  };
  show();
  const on = row?.querySelector('[aria-pressed="true"]'); if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  if (!was && hash && all.some((p) => p.name === hash)) view?.to(`p|${hash}`);
  live = {
    stop() { view?.stop(); sized.disconnect(); },
    state: () => ({ open: [...open], closed: [...closed], only: st.only, left: scroll.scrollLeft, y: scrollY, at: view?.where() || null }),
    async back(at) {
      await st.ready;
      const x = at && list.find((y) => y.pj.name === at.pj), now = view;
      if (x && at.tag != null && !await R.reach(x.pj, at.tag)) return;
      if (now && view === now && at) { view.redraw(); view.at(at); } else if (!at) scrollTo({ top: was.y, behavior: 'instant' });
    },
  };
}
const NONE = { projects: [], weeks: [], acts: {}, moods: {}, recent: { rels: [] } };

const [url, mine] = S.reportsOf(q.get('person')), asked = q.get('person'), paged = /\/index(\?|$)/.test(url || '');
const forPerson = (person) => `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ person })}`;
const done = () => { el.setAttribute('aria-busy', 'false'); globalThis.PuddleHeal?.drawn(); };
function sourceOf(base, first = null) {
  const people = new Map(first ? [[asked, first]] : []);
  const person = (k) => people.get(k) || load(forPerson(k)).then((d) => { if (d) { d.url = forPerson(k); people.set(k, d); } return d; });
  base.url = url; if (first) first.url = forPerson(asked);
  return { base, first, person, strip: (k, from, to) => load(R.part(k == null ? url : forPerson(k), 'strip', [['from', from], ['to', to]])) };
}
async function wholeOf(data) {
  const { makeReportIndex } = await import('/report-index.js'), about = data.about || {}, reports = data.reports || [{ key: null, report: data }];
  const x = makeReportIndex({ range: data.range, people: data.people || [], reports: reports.map(({ key: k, report }) => ({ key: k, report: { projects: (report?.projects || []).map((p) => ({ ...p, about: p.about || about[p.name] })) } })) });
  return { base: { ...x.index({ whole: true }), people: data.people ? x.index().people : null }, person: (k) => x.index({ person: k, whole: true }), strip: () => null };
}
const KEEP = 512 * 1024, place = () => S.keep({ ...scope, releases: 1 }, asked), spot = `puddle-releases-at:${location.pathname}${location.search}`;
const recall = () => { try { const held = place(), v = JSON.parse(held.store.getItem(held.key)); return v && Date.now() - v.t < held.ttl ? v : null; } catch { return null; } };
let answer = null;
const remember = () => { try { const held = answer && place(), text = held && JSON.stringify(answer); if (!text) return; if (text.length < KEEP) held.store.setItem(held.key, text); else held.store.removeItem(held.key); } catch {} };
const forget = () => { try { const held = place(); held.store.removeItem(held.key); } catch {} };
const back = performance.getEntriesByType('navigation')[0]?.type === 'back_forward' ? (() => { try { return JSON.parse(sessionStorage.getItem(spot)); } catch { return null; } })() : null;
const placed = back && { ...back, open: new Set(back.open), closed: new Set(back.closed) };
if (placed) history.scrollRestoration = 'manual';
addEventListener('pagehide', () => { remember(); const s = live?.state(); if (s) try { sessionStorage.setItem(spot, JSON.stringify(s)); } catch {} });
const plain = (d) => (d ? JSON.stringify({ ...d, url: undefined }) : ''), bare = (d) => d && { ...d, url: undefined };

if (paged) {
  const kept = recall();
  if (kept) { draw(sourceOf(kept.base, kept.person), placed); if (placed) live?.back(placed.at); done(); }
  Promise.all([load(url), mine ? load(mine) : null]).then(([base, person]) => {
    if (!base) { forget(); draw({ base: null }); return done(); }
    answer = { t: Date.now(), base: bare(base), person: bare(person) }; remember();
    if (kept && plain(base) === plain(kept.base) && plain(person) === plain(kept.person)) return done();
    const s = live?.state(), now = s ? { ...s, open: new Set(s.open), closed: new Set(s.closed) } : placed;
    draw(sourceOf(base, person), now); if (now) live?.back(now.at);
    done();
  });
} else Promise.resolve(url ? load(url) : null).then((d) => (d ? wholeOf(d) : { base: null })).then((src) => { draw(src, placed); if (placed) live?.back(placed.at); }).then(done);
