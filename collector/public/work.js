const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search);
const RANGES = ['1d', '7d', '30d', '90d'];
const W = globalThis.PuddleWorkTree, S = globalThis.PuddleWorkSite, leaf = globalThis.PuddleFmt.leaf;
let range = RANGES.includes(q.get('range')) ? q.get('range') : (() => { try { return RANGES.includes(sessionStorage.getItem('pv-range')) ? sessionStorage.getItem('pv-range') : '7d'; } catch { return '7d'; } })();
const person = q.get('person'), project = q.get('project') ?? q.get('p'), session = q.get('session') ?? q.get('c'), sub = q.get('sub');
const el = document.getElementById('work'), provider = S.provider();
const top = document.querySelector('.top') || document.querySelector('header.bar');
if (top) new ResizeObserver(() => el.style.setProperty('--wt-top', `${top.getBoundingClientRect().height}px`)).observe(top);

function remember(extra = {}) {
  const u = new URL(location.href);
  if (location.pathname !== '/work') u.pathname = '/work';
  for (const k of ['p', 'c']) u.searchParams.delete(k);
  for (const [k, v] of Object.entries({ range, ...extra })) if (v != null) u.searchParams.set(k, v); else u.searchParams.delete(k);
  history.replaceState(null, '', u);
}
const headRange = document.querySelector('header.bar #range');
const paintRange = () => { for (const b of headRange?.querySelectorAll('button') || []) b.setAttribute('aria-pressed', String(b.dataset.r === range)); };
let chose = false;
const onRange = (r) => { range = r; chose = true; try { sessionStorage.setItem('pv-range', r); } catch {} remember(); paintRange(); };
for (const b of headRange?.querySelectorAll('button') || []) b.onclick = () => { if (b.dataset.r === range) return; onRange(b.dataset.r); tree?.setRange(range); };
addEventListener('puddle-day', () => { if (range === '1d') tree?.setRange(range); });
paintRange();
const onBack = () => {
  const b = q.get('back');
  let same = false; try { same = Boolean(document.referrer) && new URL(document.referrer).origin === location.origin; } catch {}
  let ok = false; try { ok = Boolean(b) && b.startsWith('/') && !b.startsWith('//') && !/[\u0000-\u001f\u007f\\]/.test(b) && new URL(b, location.origin).origin === location.origin; } catch {}
  if (same && history.length > 1) history.back();
  else location.href = ok ? b : '/';
};

let tree = null;
const POLL = 60_000, BUDGET = 1, FEED_SHARE = 0.2;
let fed = false, live = false, beatMs = POLL, beatTimer = 0, lastBeat = Date.now(), lastSlot = null, owed = false;
const beatNow = async (beat, slot = null) => { lastBeat = Date.now(); lastSlot = slot; const n = await tree?.update(beat ? { beat } : undefined); if (fed && Number.isFinite(n)) beatMs = Math.max(POLL, Math.ceil(Math.max(1, n) / (BUDGET * (1 - FEED_SHARE))) * 60_000); plan(); };
function plan() {
  clearTimeout(beatTimer);
  const on = fed && live, B = on ? beatMs : POLL, at = !on ? lastBeat + B : lastSlot?.[0] === B ? (lastSlot[1] + 1) * B : Math.ceil((lastBeat + B) / B) * B;
  beatTimer = setTimeout(() => { if (document.hidden) { owed = true; return; } const n = Math.floor(Date.now() / B); beatNow(on ? `${B}.s${n}` : null, on ? [B, n] : null); }, Math.max(0, at - Date.now()));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && owed) { owed = false; beatNow(null); } });
const scopeQ = new URLSearchParams(S.scope()).toString();
function connect() {
  let es; try { es = new EventSource(`/api/stream${scopeQ ? `?${scopeQ}` : ''}`); } catch { return; }
  es.onopen = () => { live = true; plan(); };
  es.addEventListener('update', (ev) => {
    let d = null; try { d = JSON.parse(ev.data); } catch {}
    if (Array.isArray(d?.feed)) { if (!fed) { fed = true; plan(); } provider.feed(d.feed); }
    else if (!document.hidden && Date.now() - lastBeat >= POLL) beatNow(null);
  });
  es.onerror = () => { live = false; plan(); if (es.readyState === EventSource.CLOSED) setTimeout(connect, 5000 + Math.random() * 10_000); };
}
connect();
plan();
const onAnswer = (why) => { if (!why) globalThis.PuddleBar?.fetched('ok'); else if (why.status !== 503) globalThis.PuddleBar?.fetched('fail'); };
const named = (name) => { globalThis.PuddleBar?.title(name || 'Work'); document.title = `${name || 'Work'} · Puddle`; };
function releasesUrl(key) {
  const own = S.scope(), u = new URLSearchParams({ ...own, user: key }), site = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !(!('PUDDLE_Q' in globalThis) && /^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin));
  return own.demo ? `/api/demo/releases?${u}` : own.team ? `/api/releases/index?${u}` : site ? `/api/dev/reports?${u}` : null;
}
function showPerson(key, name) {
  el.replaceChildren();
  const box = document.createElement('div'), shipped = document.createElement('div'); el.append(box, shipped);
  named(name);
  tree = W.person(box, { provider, get gap() { return beatMs; }, range, person: key, name, onName: named, onAnswer, pick: project != null ? { project, session: session ?? undefined, sub: sub ?? undefined } : null, onBack: globalThis.PuddleBar ? null : onBack, onRange });
  const u = releasesUrl(key); if (u) globalThis.PuddleReleases?.section(shipped, u);
  el.setAttribute('aria-busy', 'false');
}
function showCard(open) {
  el.replaceChildren();
  const sec = document.createElement('section'); sec.className = 'card cr'; el.append(sec);
  globalThis.PuddleBar?.title(project != null ? leaf(project) : 'Work'); document.title = 'Work · Puddle';
  tree = W.card(sec, { provider, get gap() { return beatMs; }, range, open, onRange, onAnswer, onPerson: (k, pick) => { location.href = S.href({ person: k, range, project: pick?.project, session: pick?.session }); } });
  el.setAttribute('aria-busy', 'false');
}

const given = new Map(), FIELDS = ['range', 'person', 'project', 'session', 'sub'];
const nameFor = (what, q) => JSON.stringify([what, ...FIELDS.map((k) => q[k] ?? null), Boolean(q.all), Boolean(q.open)]);
for (const what of ['tree', 'series', 'tools']) {
  const ask = provider[what];
  provider[what] = (q) => { const k = nameFor(what, q), d = q.beat || q.tries ? null : given.get(k); given.delete(k); return d || ask(q); };
}
const sure = async (fn) => {
  for (let n = 0; ; n++) {
    try { return await fn(n); } catch (why) {
      if (why?.status === 404) return null;
      onAnswer(why || true);
      await new Promise((done) => PuddleAsk.later(done, PuddleAsk.wait(n)));
    }
  }
};
async function find() {
  const d = await sure((tries) => provider.open({ range, person, project, session, sub, tries }));
  for (const [what, x, answer] of d?.answers || []) given.set(nameFor(what, { ...x, range: d.range }), answer);
  return d;
}

(async () => {
  if (person != null && q.get('range')) {
    remember({ person, project, session, sub });
    showPerson(person);
    return globalThis.PuddleHeal?.drawn();
  }
  const hit = await find();
  if (hit?.found && !chose && hit.range !== range) { range = hit.range; paintRange(); }
  remember({ person: hit?.keys.length === 1 ? hit.keys[0] : person, project, session, sub });
  if (hit?.keys.length === 1) showPerson(hit.keys[0], hit.name);
  else if (person != null) showPerson(person);
  else showCard(hit?.keys || []);
  setTimeout(() => given.clear(), 0);
  globalThis.PuddleHeal?.drawn();
})();
