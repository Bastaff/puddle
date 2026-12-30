import '/fmt.js';
import '/colour.js';
import { CARDS, K } from '/craft.js';

const { esc } = globalThis.PuddleFmt;
const Colour = globalThis.PuddleColour;
import { hover, rows, hideTip, learn } from '/tips.js';
import '/teamcards.js';
import { SOLO, soloTeam } from '/solo.js';

export const CAT = {
  run: { label: 'Running commands', short: 'Run', c: 'var(--k-run)', ic: '<rect x="1" y="2" width="14" height="12" rx="3" opacity=".3"/><path d="M4.3 5.4 7 8l-2.7 2.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="8.3" y="9.7" width="4.2" height="2" rx="1"/>' },
  edit: { label: 'Editing code', short: 'Edit', c: 'var(--k-edit)', ic: '<path d="M3 9.8 1.9 13.6a.4.4 0 0 0 .5.5L6.2 13z" opacity=".45"/><path d="M10.9 1.9a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L6.6 12.6 3.4 9.4z"/>' },
  read: { label: 'Reading code', short: 'Read', c: 'var(--k-read)', ic: '<circle cx="6.8" cy="6.8" r="5.4" opacity=".35"/><circle cx="6.8" cy="6.8" r="2.6"/><rect x="9.4" y="10.7" width="6.2" height="3" rx="1.5" transform="rotate(45 12.5 12.2)"/>' },
  web: { label: 'Web research', short: 'Web', c: 'var(--k-web)', ic: '<circle cx="8" cy="8" r="6.8" opacity=".3"/><ellipse cx="8" cy="8" rx="2.7" ry="6.8"/><rect x="1.2" y="7" width="13.6" height="2" rx="1" opacity=".7"/>' },
  agent: { label: 'Sub-agents', short: 'Agents', c: 'var(--k-agent)', ic: '<path d="M4 8 12 4M4 8l8 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity=".45"/><circle cx="3.8" cy="8" r="2.7"/><circle cx="12.2" cy="3.9" r="2.4"/><circle cx="12.2" cy="12.1" r="2.4"/>' },
  mcp: { label: 'Connected tools', short: 'MCP', c: 'var(--k-mcp)', ic: '<rect x="5" y="1" width="2" height="4.2" rx="1"/><rect x="9" y="1" width="2" height="4.2" rx="1"/><path d="M3.4 4.6h9.2v2.6a4.6 4.6 0 0 1-9.2 0z"/><rect x="7" y="10.8" width="2" height="4.4" rx="1" opacity=".5"/>' },
  other: { label: 'Planning & other', short: 'Other', c: 'var(--k-other)', ic: '<rect x="2" y="2.8" width="12" height="2.6" rx="1.3"/><rect x="2" y="6.7" width="12" height="2.6" rx="1.3" opacity=".6"/><rect x="2" y="10.6" width="7.6" height="2.6" rx="1.3" opacity=".35"/>' },
};
const RANGES = { '1d': ['Today', 1], '7d': ['Last 7 days', 7], '30d': ['Last 30 days', 30], '90d': ['Last 90 days', 90] };

export function mountPerson(el, { api, cards = null, card = null, stream = null, you = false, back = null, links = {}, public: open = false, work = null, releases = null, page = 'person', saved, save = null, projects = null }) {
  let range = '7d', data = null, win = null, on = null;
  if (!new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).has('embed')) range = PuddleWhen.kept();
  const headRange = document.querySelector('header.bar #range'), headLearn = document.querySelector('header.bar #learn-btn');
  if (headLearn) headLearn.onclick = () => { learn.on = !learn.on; hideTip(); draw(); };
  const paintBar = () => {
    if (headRange) {
      for (const b of headRange.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.r === range));
      for (const b of headRange.querySelectorAll('button')) b.onclick = () => { if (b.dataset.r === range) return; range = b.dataset.r; try { sessionStorage.setItem('pv-range', range); } catch {} paintBar(); turn(); };
    }
    headLearn?.setAttribute('aria-pressed', String(learn.on));
  };
  paintBar();
  let held = false;
  const own = saved !== undefined, shared = page === 'share' && projects && !(globalThis.PUDDLE_OFF || []).includes('projects') ? projects : null;
  const R = globalThis.PuddleReleases, recalled = shared ? R?.recall(shared, () => { R.again(...['projects', 'ripples', 'releases'].map((id) => parts.get(id)?.node)); sort(); draw(); }) : null;
  if (releases && you && !shared) R?.recall(releases, () => { R.again(parts.get('releases')?.node); draw(); });
  let extras = releases ? ['releases'] : shared ? recalled || ['ripples', 'releases'] : [];
  const layout = Layout.mount(page, el, { load: own ? null : Layout.account.load, save: own ? save : Layout.account.save, saved,
    onShow: (id) => { draw(); if (id === 'code' && cards && last && data?.codeLines === undefined) fetchCard('lines', last); },
    onChange: () => hero(), onDone: () => { if (held) { held = false; draw(); } }, onResize: () => requestAnimationFrame(() => draw(true)), extra: extras });
  const sort = () => R?.kinds(shared).then((have) => { if (have.join() === extras.join()) return; extras = have; layout.extra(have); draw(); });
  if (shared && !recalled) sort();
  const days = () => RANGES[on?.range || range][1];
  el.addEventListener('layout-close', () => draw(), true);
  addEventListener('puddle-day', () => { if (range === '1d') turn(); });
  const first = (p) => String(p.name || (p.email || '').split('@')[0] || 'Someone').split(' ')[0];
  const rate = you && document.body.classList.contains('personal');
  const labelOf = (r) => (r === '1d' ? PuddleWhen.dayLabel() : RANGES[r][0]);
  const per = () => on?.label || labelOf(range);
  const ctxOf = (p, r) => ({ data, p, r, win, days: days(), period: per(), links, rate, layout, redraw: () => draw(), reload: () => { lastLoad = 0; load(); } });
  const teamCtx = (p) => { const team = soloTeam(data); return { team, period: per(), win, days: days(), cat: { CATS: Object.keys(CAT), CAT }, colorOf: () => Colour.cssOf(p), nameOf: () => (you ? 'You' : first(p)), lines: team.codeLines, layout, redraw: () => draw() }; };
  const TEAM = ['when', 'what', 'prompts', 'tokens', 'code', 'models', 'plugins'];
  const kindOf = (id) => (SOLO[id] ? 'solo' : TEAM.includes(id) ? 'team' : CARDS[id] ? 'me' : null);
  const defOf = (id) => ({ solo: SOLO, team: globalThis.TeamCards || {}, me: CARDS }[kindOf(id)]?.[id]);
  const ctxFor = (id, p, r) => (kindOf(id) === 'team' ? teamCtx(p) : ctxOf(p, r));
  const shownIds = () => Layout.cards(page, extras).map((c) => c.id).filter((id) => layout.visible(id) && (defOf(id) || extras.includes(id) || (projects && id === 'projects')));
  const cardsHTML = (p, r) => {
    const sig = JSON.stringify([on?.id, win?.from, data.codeLines ? data.codeLines.length : -1, r?.heat ? Math.floor(r.now / 36e5) : 0, Math.floor(Date.now() / 6e4)]);
    return shownIds().map((id) => {
      if (later.has(id)) return { key: id, html: `<section data-card="${id}" class="card" data-later></section>`, sig: 'later' };
      if (id === 'ripples') return { key: id, html: `<section data-card="ripples" class="card cr" aria-label="Ripples"${open ? '' : ' data-learn="cr:ripples"'}></section>`, sig: 'ripples' };
      if (id === 'releases') return { key: id, html: `<section data-card="releases" class="card cr" aria-label="Releases"${open ? '' : ' data-learn="cr:releases"'}></section>`, sig: 'releases' };
      if (id === 'projects') return { key: id, html: '<section data-card="projects" class="card rl-scs" aria-label="Projects"></section>', sig: 'projects' };
      if (id === 'what' && work) return { key: id, html: '<section data-card="what" class="card cr" aria-label="Work"></section>', sig: 'work' };
      let html;
      try { html = defOf(id).html({ ...ctxFor(id, p, r), size: layout.size(id) || 'm' }); } catch (e) { html = K.none(id, Layout.PAGES[page].find((c) => c.id === id)?.title || '', '', '—', '', layout.size(id) || 'm'); }
      html = html.replace(/^\s*<(\w+)/, `<$1 data-card="${id}"`);
      return { key: id, html, sig: html + (defOf(id).draw ? sig : '') };
    });
  };
  const parts = new Map(), seen = new Set();
  const waiting = { code: () => data.codeLines === undefined };
  function patch(list) {
    const keep = new Set(), fresh = new Set();
    for (const { key, html, sig } of list) {
      if (!html.trim()) continue;
      keep.add(key);
      const had = parts.get(key);
      if (had?.node.parentNode === el && had.sig === sig) continue;
      const t = document.createElement('template'); t.innerHTML = html.trim();
      const node = t.content.firstElementChild; if (!node) continue;
      const col = had?.node.parentNode === el ? had.node.style.gridColumn : globalThis.PuddleShape?.row(key);
      if (col && col !== 'auto') node.style.gridColumn = col;
      if (had?.node.parentNode === el && had.node.style.gridRow) node.style.gridRow = had.node.style.gridRow;
      if (cards && waiting[key]?.()) globalThis.PuddleShape ? PuddleShape.hold(node, key) : (node.dataset.wait = '1');
      else if (key !== 'head' && sig !== 'later' && !seen.has(key)) { seen.add(key); node.classList.add('card-in'); setTimeout(() => node.classList.remove('card-in'), 600); }
      if (had?.node.parentNode === el) { const focused = had.node === document.activeElement; had.node.replaceWith(node); if (focused) queueMicrotask(() => node.focus({ preventScroll: true })); }
      else { const next = list.slice(list.findIndex((x) => x.key === key) + 1).map((x) => parts.get(x.key)?.node).find((n) => n?.parentNode === el); el.insertBefore(node, next || null); }
      parts.set(key, { node, sig }); fresh.add(key);
    }
    for (const [k, v] of parts) if (!keep.has(k)) { v.node.remove(); parts.delete(k); }
    return fresh;
  }
  const hero = () => {
    if (!open || !data || on?.id !== PuddleWhen.id(range)) return;
    try { globalThis.PuddleShareHero?.draw({ data, team: teamCtx(data.person || {}).team, win, days: days(), visible: layout.visible, hover, K }); } catch {}
  };
  const started = performance.getEntriesByType('navigation')[0]?.type;
  const below = () => (location.hash || scrollY || started === 'reload' || started === 'back_forward' ? [] : layout.past(shownIds(), innerHeight));
  let later = new Set(), opened = false;
  const begin = () => {
    opened = true; later = new Set(below());
    if (later.size) PuddleAsk.rest(() => { later = new Set(); draw(); });
  };
  const draw = (sized = false) => {
    if (!data || document.body.classList.contains('leaving')) return;
    if (!opened) begin();
    hero();
    if (layout.arranging() && sized !== true) { held = true; return; }
    const { person: p = {}, rhythm: r } = data;
    const name = you ? 'Me' : (p.name || (p.email || '').split('@')[0] || 'Someone');
    document.body.dataset.who = name;
    Colour.accent(Colour.of(p));
    if (!you) globalThis.PuddleBar?.title(name);
    if (!parts.size) el.innerHTML = '';
    const fresh = patch(cardsHTML(p, r));
    if (parts.get(layout.opened())?.node.dataset.none) layout.open(null);
    layout.apply();
    const opt = { hover, rows };
    const nodeOf = (id) => (later.has(id) ? null : parts.get(id)?.node);
    for (const id of fresh) {
      if (later.has(id)) continue;
      const d = defOf(id), node = parts.get(id)?.node;
      if (!d?.draw || !node || node.dataset.none || node.dataset.wait || (id === 'what' && work)) continue;
      try { d.draw(node, ctxFor(id, p, r), opt); } catch {}
    }
    if (work) workCard(nodeOf('what'), p);
    if (releases) globalThis.PuddleReleases?.card(nodeOf('releases'), releases, { layout, whole: true, own: you && !open, page: work && !open ? (to) => work.releases({ to, ...(you ? {} : { person: data?.person?.user_key, from: document.body.dataset.who }) }) : null });
    if (shared) { globalThis.PuddleReleases?.card(nodeOf('releases'), shared, { layout, whole: true }); globalThis.PuddleReleases?.moves(nodeOf('ripples'), shared, { layout, days: days(), period: per() }); }
    if (projects) globalThis.PuddleReleases?.tiles(nodeOf('projects'), projects);
    el.removeAttribute('aria-busy');
    el.classList.toggle('switching', on?.id !== PuddleWhen.id(range));
    document.body.classList.toggle('learn', learn.on);
    paintBar();
  };
  let tree = null, asking = null;
  const liveGap = () => (document.documentElement.classList.contains('embed') ? 10_000 : 60_000);
  function workCard(node, p) {
    const key = p?.user_key;
    if (tree && (tree.el !== node || tree.key !== key)) { tree.t.destroy(); tree = null; }
    if (!node || key == null) return;
    if (!tree) {
      const nm = you ? 'You' : first(p);
      const provider = work.provider({ only: key });
      tree = { el: node, key, data, provider, by: asking, t: globalThis.PuddleWorkTree.card(node, { provider, gap: liveGap(), range, open: [key], colorOf: () => Colour.cssOf(data?.person || p), nameOf: () => nm,
        ...(open ? {} : { href: (r) => work.href({ person: key, range: r, from: document.body.dataset.who || nm }), onPerson: (k, pick) => { location.href = work.href({ person: k, range, project: pick?.project, session: pick?.session, from: document.body.dataset.who || nm }); } }) }) };
      const fade = () => { const t = node.querySelector(':scope > .tree'); if (t) t.classList.toggle('more', t.scrollTop + t.clientHeight < t.scrollHeight - 2); };
      node.addEventListener('scroll', fade, { passive: true, capture: true });
      let raf = 0; new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; fade(); }); }).observe(node, { childList: true, subtree: true });
      return;
    }
    tree.t.setRange(range);
    if (!tree.data) tree.data = data;
    else if (tree.data !== data) { const same = tree.by === asking; Object.assign(tree, { data, by: asking }); if (!same) tree.t.update(); }
  }
  let flight = null, last = null, shown = null, staleTries = 0, staleTimer = null, failed = 0, retryTimer = null, partsOf = { id: null, got: new Map() };
  const mounted = Date.now(), local = you && document.body.classList.contains('personal');
  const kept = () => { try { return local ? localStorage : sessionStorage; } catch { return null; } };
  const turn = () => { el.classList.add('switching'); if (tree) { tree.data = null; tree.t.setRange(range); } load(); };
  function load() {
    const id = PuddleWhen.id(range);
    if (flight?.id === id) { flight.more = true; return flight.done; }
    flight?.ctl.abort();
    const f = flight = { id, ctl: new AbortController(), more: false };
    f.done = loadOnce(f).finally(() => { if (flight !== f) return; flight = null; if (f.more) load(); });
    return f.done;
  }
  async function loadOnce(f) {
    asking = f;
    const asked = range, { from, to } = PuddleWhen.span(range), view = { id: f.id, range, win: { from, to }, label: labelOf(range) };
    const show = (d) => { data = { ...d, ...cardData }; on = view; win = view.win; if (you && !demo && !open) globalThis.PuddleWorkSite?.me?.(data.person?.user_key); draw(); };
    const params = { from, to, tz: -new Date().getTimezoneOffset() };
    const key = `puddle-person:${location.pathname}${location.search}|${PuddleWhen.key(range)}|${layout.visible('convos') ? '' : 'skip'}`;
    const first = card && globalThis.PuddleCards ? null : api(params) + (cards ? '&parts=core' : '') + (layout.visible('convos') ? '' : '&skip=recent');
    retryTimer?.();
    if (last?.id !== f.id || shown !== key) {
      shown = key; failed = 0;
      for (const k of [...Object.keys(cardData), ...Object.keys(tries)]) { delete cardData[k]; delete tries[k]; }
      if (!first || cards || !PuddleAsk.ready(first)) try { const v = JSON.parse(kept()?.getItem(key) || 'null'); if (v && Date.now() - v.at < (local ? 7 * 864e5 : 30 * 60_000) && (asked !== '1d' || v.from === from)) { Object.assign(cardData, v.cards || {}); show(v.data); globalThis.PuddlePerf?.drawn(you ? 'me' : 'person'); if (local) globalThis.PuddleBar?.sync({ at: v.at }); } } catch {}
      if (data && on?.id !== f.id) el.classList.add('switching');
    }
    last = { id: f.id, params };
    const mine = last;
    if (cards && !(card && globalThis.PuddleCards)) layout.ready.then(() => { if (layout.visible('code')) fetchCard('lines', mine); });
    const bar = globalThis.PuddleBar;
    let res;
    const retry = (why, status) => {
      if (status !== 503) bar?.fetched('fail');
      const early = local && Date.now() - mounted < 30_000, rest = PuddleAsk.wait(failed++);
      if (!data && !early) {
        parts.clear();
        el.innerHTML = `<section class="card pv-empty"><h2>${you ? 'Waiting for Puddle on this Mac' : 'This page can\'t be reached right now'}</h2><p class="muted">${esc(why)} Trying again by itself.</p></section>`;
      }
      retryTimer?.(); retryTimer = PuddleAsk.later(load, data ? rest : Math.min(rest, early ? 2000 : 5000));
    };
    const silent = you ? 'It isn\'t answering yet.' : 'No connection.';
    if (card && globalThis.PuddleCards) {
      const names = PuddleCards.PERSON, got = await Promise.allSettled(names.map((n) => askCard(n, params, { signal: f.ctl.signal, tries: failed })));
      if (flight !== f || got.some((g) => g.reason?.gone)) return;
      const lost = names.filter((n, i) => got[i].status === 'rejected'), why = got.find((g) => g.status === 'rejected')?.reason;
      if (lost.length === names.length || lost.includes('people')) {
        if (!why?.status) { retry(silent); return; }
        res = { ok: false, status: why.status, headers: new Headers() };
      } else {
        if (partsOf.id !== f.id) partsOf = { id: f.id, got: new Map() };
        names.forEach((n, i) => { if (got[i].status === 'fulfilled') partsOf.got.set(n, got[i].value); });
        const m = PuddleCards.person(PuddleCards.merge(names.filter((n) => partsOf.got.has(n)).map((n) => partsOf.got.get(n)), { single: true }));
        res = { ok: Boolean(m.person?.user_key), status: m.person?.user_key ? 200 : 404, headers: new Headers(), data: m };
        if (lost.length) askAgain(lost, mine, 1);
      }
    } else try { res = await PuddleAsk.get(first, { signal: f.ctl.signal, tries: failed }); } catch { if (flight === f) retry(silent); return; }
    if (flight !== f || (res.status === 401 && gone())) return;
    if (!res.ok && res.status !== 404) { retry('It answered with an error.', res.status); return; }
    failed = 0;
    bar?.fetched('ok');
    const stale = Number(res.headers.get('x-puddle-stale')) || 0;
    if (stale && staleTries < 4) { staleTries++; lastLoad = 0; clearTimeout(staleTimer); staleTimer = setTimeout(() => load(), 2500 * staleTries); } else if (!stale) staleTries = 0;
    if (!res.ok) {
      const empty = you ? '<h2>Nothing here yet</h2><p class="muted">This page fills in by itself once you work with Claude Code or Codex on this Mac.</p>'
        : '<p class="muted">Nothing to show for this person here: no shared work yet.</p>';
      tree?.t.destroy(); tree = null;
      parts.clear(); data = null; on = null; lastLoad = 0;
      el.classList.remove('switching');
      el.innerHTML = `<section class="card pv-empty">${empty}</section>`; return;
    }
    try { kept()?.setItem(key, JSON.stringify({ at: Date.now(), from, data: res.data, cards: cardData })); } catch {  }
    show(res.data);
    globalThis.PuddlePerf?.drawn(you ? 'me' : 'person'); globalThis.PuddleHeal?.drawn();
    const now = data, who = data.person?.user_key;
    if (!you && !open && who) PuddleAsk.get(api(params).replace(/\/api\/person\b/, '/api/macs')).then((x) => { if (x.ok && data === now && x.data?.[who]) { data.person.mac = x.data[who]; draw(); } }, () => {});
  }
  const cardData = {};
  const demo = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).has('demo');
  const gone = () => {
    if (local || demo || open || document.body.classList.contains('personal')) return false;
    PuddleAsk.signIn();
    return true;
  };
  const askCard = (n, params, opt) => PuddleAsk.get(card(n, params), opt).then((x) => { if (x.status === 401 && gone()) throw { gone: true }; if (!x.ok) throw { status: x.status }; return x.data; });
  function askAgain(names, ask, n) {
    PuddleAsk.later(async () => {
      if (ask !== last) return;
      const got = await Promise.allSettled(names.map((x) => askCard(x, ask.params, { tries: n })));
      if (ask !== last || got.some((g) => g.reason?.gone)) return;
      names.forEach((x, i) => { if (got[i].status === 'fulfilled' && partsOf.id === ask.id) partsOf.got.set(x, got[i].value); });
      const ok = got.filter((g) => g.status === 'fulfilled').map((g) => g.value), still = names.filter((x, i) => got[i].status === 'rejected');
      if (ok.length && data) {
        const m = PuddleCards.merge(ok, { single: true });
        for (const [k, v] of Object.entries(m)) if (k !== 'people' && k !== 'headline') data[k] = v;
        if (m.people[0] && data.person) { for (const [k, v] of Object.entries(m.people[0])) if (k !== 'user_key') data.person[k] = v; data.rhythm = data.person.rhythm ?? data.rhythm; data.tools = data.person.toolList ?? data.tools; }
        draw();
      }
      if (still.length) askAgain(still, ask, n + 1);
    }, PuddleAsk.wait(n));
  }
  const tries = {};
  async function fetchCard(name, ask) {
    const r = await PuddleAsk.get(cards(name, ask.params), { tries: tries[name] }).then((x) => (x.status === 401 && gone() ? null : x.data), () => null);
    if (ask.id !== last.id) return;
    if (!r) {
      if (ask !== last) return;
      tries[name] = (tries[name] || 0) + 1;
      if (tries[name] > 4 && name === 'lines' && data && on?.id === ask.id && data.codeLines === undefined) { data.codeLines = []; draw(); }
      PuddleAsk.later(() => { if (ask === last) fetchCard(name, ask); }, PuddleAsk.wait(tries[name]));
      return;
    }
    tries[name] = 0;
    Object.assign(cardData, r);
    try { const v = JSON.parse(kept()?.getItem(shown) || 'null'); if (v) kept()?.setItem(shown, JSON.stringify({ ...v, cards: cardData })); } catch {}
    if (!data || on?.id !== ask.id) return;
    Object.assign(data, r); draw(); globalThis.PuddlePerf?.card(name);
  }
  load();
  let lastLoad = Date.now(), liveTimer = null, owed = false;
  const soon = () => { if (liveTimer) return; liveTimer = setTimeout(() => { liveTimer = null; if (document.hidden) { owed = true; return; } lastLoad = Date.now(); load().then(() => globalThis.PuddlePerf?.live('drawn')); }, Math.max(0, lastLoad + liveGap() - Date.now())); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && owed) { owed = false; soon(); } });
  if (stream) {
    const connect = () => { try {
      const es = new EventSource(stream);
      globalThis.PuddleBar?.stream(false);
      es.onopen = () => globalThis.PuddleBar?.stream(true);
      es.addEventListener('version', (ev) => globalThis.PuddleHeal?.saw(ev.data));
      es.addEventListener('update', (ev) => { let d = null; try { d = JSON.parse(ev.data); if (d?.version) globalThis.PuddleHeal?.saw(d.version); } catch {}
        const feed = !open && Array.isArray(d?.feed) ? d.feed : null, me = data?.person?.user_key;
        if (feed) tree?.provider.feed?.(feed);
        globalThis.PuddlePerf?.live('arrived');
        if (you && !open) Colour.refresh?.();
        if (!feed || me == null || feed.some((r) => r.user_key === me)) soon(); });
      es.onerror = () => { globalThis.PuddleBar?.stream(false); if (es.readyState === EventSource.CLOSED) setTimeout(() => { connect(); soon(); }, 5000 + Math.random() * 10_000); };
    } catch {} };
    connect();
  }
  addEventListener('puddle:online', () => { flight?.ctl.abort(); flight = null; load(); });
  addEventListener('puddle-colour', () => draw());
  const roll = () => { if (document.hidden) return; if (last && last.id !== PuddleWhen.id(range)) load(); draw(); };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => { if (last && last.id !== PuddleWhen.id(range)) roll(); });
  if (local) {
    const catchUp = async () => {
      const d = await fetch('/api/catchup').then((x) => (x.ok ? x.json() : null)).catch(() => null);
      const of = (x) => (x.done / Math.max(1, x.total)) * 100;
      const show = d?.reading ? { text: 'Getting your last 90 days ready', p: of(d.reading) } : d?.sending ? { text: 'Sharing your last 90 days with your team', p: of(d.sending) } : null;
      globalThis.PuddleBar?.progress(show);
      setTimeout(catchUp, show ? 2000 : 10_000);
    };
    catchUp();
  }
  return { reload: load };
}
