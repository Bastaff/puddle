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

export function mountPerson(el, { api, cards = null, card = null, stream = null, you = false, back = null, links = {}, public: open = false, work = null }) {
  let range = '7d', data = null, win = null;
  if (!new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).has('embed')) try { range = sessionStorage.getItem('pv-range') || '7d'; } catch {}
  if (!RANGES[range]) range = '7d';
  const headRange = document.querySelector('header.bar #range'), headLearn = document.querySelector('header.bar #learn-btn');
  if (headLearn) headLearn.onclick = () => { learn.on = !learn.on; hideTip(); draw(); };
  const paintBar = () => {
    if (headRange) {
      for (const b of headRange.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.r === range));
      for (const b of headRange.querySelectorAll('button')) b.onclick = () => { if (b.dataset.r === range) return; range = b.dataset.r; try { sessionStorage.setItem('pv-range', range); } catch {} el.classList.add('switching'); paintBar(); load(); };
    }
    headLearn?.setAttribute('aria-pressed', String(learn.on));
  };
  paintBar();
  let held = false;
  const layout = Layout.mount('person', el, { load: Layout.account.load, save: Layout.account.save,
    onShow: (id) => { draw(); if (id === 'code' && cards && lastParams && data?.codeLines === undefined) fetchCard('lines', lastParams); },
    onDone: () => { if (held) { held = false; draw(); } }, onResize: () => requestAnimationFrame(() => draw(true)) });
  const days = () => RANGES[range][1];
  addEventListener('puddle-day', () => { if (range === '1d') { el.classList.add('switching'); load(); } });
  const first = (p) => String(p.name || (p.email || '').split('@')[0] || 'Someone').split(' ')[0];
  const rate = you && document.body.classList.contains('personal');
  const per = () => (range === '1d' ? PuddleWhen.dayLabel() : RANGES[range][0]);
  const ctxOf = (p, r) => ({ data, p, r, win, days: days(), period: per(), links, rate, reload: () => { lastLoad = 0; load(); } });
  const teamCtx = (p) => { const team = soloTeam(data); return { team, period: per(), win, days: days(), cat: { CATS: Object.keys(CAT), CAT }, colorOf: () => Colour.cssOf(p), nameOf: () => (you ? 'You' : first(p)), lines: team.codeLines }; };
  const TEAM = ['when', 'what', 'prompts', 'tokens', 'code', 'models', 'plugins'];
  const kindOf = (id) => (SOLO[id] ? 'solo' : TEAM.includes(id) ? 'team' : CARDS[id] ? 'me' : null);
  const defOf = (id) => ({ solo: SOLO, team: globalThis.TeamCards || {}, me: CARDS }[kindOf(id)]?.[id]);
  const ctxFor = (id, p, r) => (kindOf(id) === 'team' ? teamCtx(p) : ctxOf(p, r));
  const cardsHTML = (p, r) => {
    const sig = JSON.stringify([PuddleWhen.key(range), win?.from, data.codeLines ? data.codeLines.length : -1, r?.heat ? Math.floor(r.now / 36e5) : 0, Math.floor(Date.now() / 6e4)]);
    return Layout.PAGES.person.map((c) => c.id).filter((id) => layout.visible(id) && defOf(id)).map((id) => {
      if (id === 'what' && work) return { key: id, html: '<section data-card="what" class="card cr" aria-label="Work"></section>', sig: 'work' };
      let html;
      try { html = defOf(id).html({ ...ctxFor(id, p, r), size: layout.size(id) || 'm' }); } catch (e) { html = K.none(id, Layout.PAGES.person.find((c) => c.id === id)?.title || '', '', '—', '', layout.size(id) || 'm'); }
      html = html.replace(/^\s*<(\w+)/, `<$1 data-card="${id}"`);
      if (!you && id === 'week') html = html.replace('<h2>Your week</h2>', `<h2>${esc(first(p))}’s week</h2>`);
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
      else if (key !== 'head' && !seen.has(key)) { seen.add(key); node.classList.add('card-in'); setTimeout(() => node.classList.remove('card-in'), 600); }
      if (had?.node.parentNode === el) { const focused = had.node === document.activeElement; had.node.replaceWith(node); if (focused) queueMicrotask(() => node.focus({ preventScroll: true })); }
      else { const next = list.slice(list.findIndex((x) => x.key === key) + 1).map((x) => parts.get(x.key)?.node).find((n) => n?.parentNode === el); el.insertBefore(node, next || null); }
      parts.set(key, { node, sig }); fresh.add(key);
    }
    for (const [k, v] of parts) if (!keep.has(k)) { v.node.remove(); parts.delete(k); }
    return fresh;
  }
  const draw = (sized = false) => {
    if (!data || document.body.classList.contains('leaving')) return;
    if (layout.arranging() && sized !== true) { held = true; return; }
    const { person: p = {}, rhythm: r } = data;
    const name = you ? 'Me' : (p.name || (p.email || '').split('@')[0] || 'Someone');
    document.body.dataset.who = name;
    Colour.accent(Colour.of(p));
    if (!you) globalThis.PuddleBar?.title(name);
    if (!parts.size) el.innerHTML = '';
    const fresh = patch(cardsHTML(p, r));
    layout.apply();
    const opt = { hover, rows };
    for (const id of fresh) {
      const d = defOf(id), node = parts.get(id)?.node;
      if (!d?.draw || !node || node.dataset.none || node.dataset.wait || (id === 'what' && work)) continue;
      try { d.draw(node, ctxFor(id, p, r), opt); } catch {}
    }
    if (work) workCard(parts.get('what')?.node, p);
    el.removeAttribute('aria-busy');
    if (onScreen === range) el.classList.remove('switching');
    document.body.classList.toggle('learn', learn.on);
    paintBar();
  };
  let tree = null;
  const liveGap = () => (document.documentElement.classList.contains('embed') ? 10_000 : 60_000);
  function workCard(node, p) {
    const key = p?.user_key;
    if (tree && (tree.el !== node || tree.key !== key)) { tree.t.destroy(); tree = null; }
    if (!node || key == null) return;
    if (!tree) {
      const nm = you ? 'You' : first(p);
      const provider = work.provider({ only: key });
      tree = { el: node, key, data, provider, t: globalThis.PuddleWorkTree.card(node, { provider, gap: liveGap(), range, open: [key], colorOf: () => Colour.cssOf(data?.person || p), nameOf: () => nm,
        ...(open ? {} : { onPerson: (k, pick) => { location.href = work.href({ person: k, range, project: pick?.project, session: pick?.session, from: document.body.dataset.who || nm }); } }) }) };
      const fade = () => { const t = node.querySelector(':scope > .tree'); if (t) t.classList.toggle('more', t.scrollTop + t.clientHeight < t.scrollHeight - 2); };
      node.addEventListener('scroll', fade, { passive: true, capture: true });
      let raf = 0; new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; fade(); }); }).observe(node, { childList: true, subtree: true });
      return;
    }
    tree.t.setRange(range);
    if (tree.data !== data) { tree.data = data; tree.t.update(); }
  }
  let onScreen = null, busy = false, more = false, shown = null, staleTries = 0, staleTimer = null;
  const mounted = Date.now(), local = you && document.body.classList.contains('personal');
  const kept = () => { try { return local ? localStorage : sessionStorage; } catch { return null; } };
  async function load() {
    if (busy) { more = true; return; }
    busy = true;
    try { await loadOnce(); } finally { busy = false; if (more) { more = false; load(); } }
  }
  async function loadOnce() {
    const asked = range;
    const { from, to } = PuddleWhen.span(range);
    win = { from, to };
    const params = { from, to, tz: -new Date().getTimezoneOffset() };
    const key = `puddle-person:${location.pathname}${location.search}|${PuddleWhen.key(range)}|${layout.visible('convos') ? '' : 'skip'}`;
    if (shown !== key) {
      shown = key;
      let hit = false;
      try { const v = JSON.parse(kept()?.getItem(key) || 'null'); if (v && Date.now() - v.at < (local ? 7 * 864e5 : 30 * 60_000)) { hit = true; Object.assign(cardData, v.cards || {}); data = { ...v.data, ...cardData }; onScreen = asked; draw(); globalThis.PuddlePerf?.drawn(you ? 'me' : 'person'); if (local) globalThis.PuddleBar?.sync({ at: v.at }); } } catch {}
    }
    lastParams = params;
    if (cards && !(card && globalThis.PuddleCards)) layout.ready.then(() => { if (layout.visible('code')) fetchCard('lines', params); });
    const bar = globalThis.PuddleBar;
    let res;
    const retry = (why) => {
      if (data) return;
      if (local && Date.now() - mounted < 30_000) { clearTimeout(retryTimer); retryTimer = setTimeout(load, 2000); return; }
      parts.clear();
      el.innerHTML = `<section class="card pv-empty"><h2>${you ? 'Waiting for Puddle on this Mac' : 'This page can\'t be reached right now'}</h2><p class="muted">${esc(why)} Trying again by itself.</p></section>`;
      clearTimeout(retryTimer); retryTimer = setTimeout(load, 5000);
    };
    if (card && globalThis.PuddleCards) {
      const names = PuddleCards.PERSON, got = await Promise.allSettled(names.map((n) => askCard(n, params)));
      if (got.some((g) => g.reason?.gone)) return;
      const failed = names.filter((n, i) => got[i].status === 'rejected'), why = got.find((g) => g.status === 'rejected')?.reason;
      if (failed.length === names.length || failed.includes('people')) {
        if (why?.status) res = { ok: false, status: why.status, headers: new Headers(), json: async () => null };
        else { bar?.fetched('fail'); retry(you ? 'It isn\'t answering yet.' : 'No connection.'); return; }
      } else {
        const m = PuddleCards.person(PuddleCards.merge(got.filter((g) => g.status === 'fulfilled').map((g) => g.value), { single: true }));
        res = { ok: Boolean(m.person?.user_key), status: m.person?.user_key ? 200 : 404, headers: new Headers(), json: async () => m };
        if (failed.length) askAgain(failed, params, 1);
      }
    } else try { res = await fetch(api(params) + (cards ? '&parts=core' : '') + (layout.visible('convos') ? '' : '&skip=recent')); } catch { bar?.fetched('fail'); retry(you ? 'It isn\'t answering yet.' : 'No connection.'); return; }
    if (res.status === 401 && gone()) return;
    if (!res.ok && res.status !== 404 && data) { if (res.status !== 503) bar?.fetched('fail'); return; }
    bar?.fetched('ok');
    const stale = Number(res.headers.get('x-puddle-stale')) || 0;
    if (stale && staleTries < 4) { staleTries++; lastLoad = 0; clearTimeout(staleTimer); staleTimer = setTimeout(() => load(), 2500 * staleTries); } else if (!stale) staleTries = 0;
    if (!res.ok) {
      const empty = you ? '<h2>Nothing here yet</h2><p class="muted">This page fills in by itself once you work with Claude Code or Codex on this Mac.</p>'
        : '<p class="muted">Nothing to show for this person here: no shared work yet.</p>';
      if (res.status !== 404) { retry('It answered with an error.'); return; }
      parts.clear();
      lastLoad = 0;
      el.innerHTML = `<section class="card pv-empty">${empty}</section>`; return;
    }
    const fresh = await res.json();
    try { kept()?.setItem(key, JSON.stringify({ at: Date.now(), data: fresh, cards: cardData })); } catch {  }
    data = { ...fresh, ...cardData };
    onScreen = asked;
    if (!you && !open && data.person?.user_key) {
      const m = await fetch(api(params).replace(/\/api\/person\b/, '/api/macs')).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (m && data.person) data.person.mac = m[data.person.user_key] || data.person.mac;
    }
    draw();
    globalThis.PuddlePerf?.drawn(you ? 'me' : 'person'); globalThis.PuddleHeal?.drawn();
  }
  const cardData = {};
  let lastParams = null, retryTimer = null, leaving = false;
  const demo = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search).has('demo');
  const gone = () => {
    if (leaving || local || demo || open || document.body.classList.contains('personal')) return false;
    leaving = true;
    let app = null; try { app = sessionStorage.getItem('puddle-me'); } catch {}
    if (app && /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(app)) location.replace(`${app.replace(/\/$/, '')}/go?to=team`);
    else location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    return true;
  };
  const askCard = (n, params) => fetch(card(n, params)).then(async (x) => { if (x.status === 401 && gone()) throw { gone: true }; if (!x.ok) throw { status: x.status }; return x.json(); });
  function askAgain(names, params, n) {
    setTimeout(async () => {
      if (params !== lastParams) return;
      const got = await Promise.allSettled(names.map((x) => askCard(x, params)));
      if (params !== lastParams || got.some((g) => g.reason?.gone)) return;
      const ok = got.filter((g) => g.status === 'fulfilled').map((g) => g.value), still = names.filter((x, i) => got[i].status === 'rejected');
      if (ok.length && data) {
        const m = PuddleCards.merge(ok, { single: true });
        for (const [k, v] of Object.entries(m)) if (k !== 'people' && k !== 'headline') data[k] = v;
        if (m.people[0] && data.person) { for (const [k, v] of Object.entries(m.people[0])) if (k !== 'user_key') data.person[k] = v; data.rhythm = data.person.rhythm ?? data.rhythm; data.tools = data.person.toolList ?? data.tools; }
        draw();
      }
      if (still.length) askAgain(still, params, n + 1);
    }, Math.min(30_000, 1000 * 2 ** n));
  }
  const tries = {};
  async function fetchCard(name, params) {
    const r = await fetch(cards(name, params)).then((x) => (x.status === 401 && gone() ? null : x.ok ? x.json() : null)).catch(() => null);
    if (params !== lastParams) return;
    if (!r) {
      tries[name] = (tries[name] || 0) + 1;
      if (tries[name] <= 4) setTimeout(() => { if (params === lastParams) fetchCard(name, params); }, 1500 * 2 ** tries[name]);
      else if (name === 'lines' && data && data.codeLines === undefined) { cardData.codeLines = []; data.codeLines = []; draw(); }
      return;
    }
    tries[name] = 0;
    Object.assign(cardData, r);
    try { const v = JSON.parse(kept()?.getItem(shown) || 'null'); if (v) kept()?.setItem(shown, JSON.stringify({ ...v, cards: cardData })); } catch {}
    if (!data) return;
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
  addEventListener('puddle:online', () => load());
  addEventListener('puddle-colour', () => draw());
  setInterval(() => { if (!document.hidden) draw(); }, 30_000);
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
