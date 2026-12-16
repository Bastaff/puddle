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
const onRange = (r) => { range = r; try { sessionStorage.setItem('pv-range', r); } catch {} remember(); paintRange(); };
for (const b of headRange?.querySelectorAll('button') || []) b.onclick = () => { if (b.dataset.r === range) return; onRange(b.dataset.r); tree?.setRange(range); };
let again = null;
addEventListener('puddle-day', () => { if (range === '1d' && again) { tree?.destroy(); again(); } });
paintRange();
const onBack = () => {
  const b = q.get('back');
  let same = false; try { same = Boolean(document.referrer) && new URL(document.referrer).origin === location.origin; } catch {}
  if (same && history.length > 1) history.back();
  else location.href = b && b.startsWith('/') && !b.startsWith('//') && !b.startsWith('/\\') ? b : '/';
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
const named = (name) => { globalThis.PuddleBar?.title(name || 'Work'); document.title = `${name || 'Work'} · Puddle`; };
function showPerson(key, name) {
  again = () => showPerson(key, name);
  el.replaceChildren();
  const box = document.createElement('div'); el.append(box);
  named(name);
  tree = W.person(box, { provider, get gap() { return beatMs; }, range, person: key, onName: named, pick: project != null ? { project, session: session ?? undefined, sub: sub ?? undefined } : null, onBack: globalThis.PuddleBar ? null : onBack, onRange });
  el.setAttribute('aria-busy', 'false');
}
function showCard(open) {
  again = () => showCard(open);
  el.replaceChildren();
  const sec = document.createElement('section'); sec.className = 'card cr'; el.append(sec);
  globalThis.PuddleBar?.title(project != null ? leaf(project) : 'Work'); document.title = 'Work · Puddle';
  tree = W.card(sec, { provider, get gap() { return beatMs; }, range, open, onRange, onPerson: (k, pick) => { location.href = S.href({ person: k, range, project: pick?.project, session: pick?.session }); } });
  el.setAttribute('aria-busy', 'false');
}

const shared = new Map(), ask = provider.tree.bind(provider);
provider.tree = (q) => { const k = q.person == null && q.project == null && q.session == null && !q.all && !q.open && !q.beat ? q.range : null, p = k != null && shared.get(k); if (p) { shared.delete(k); return p; } return ask(q); };
async function find() {
  for (const r of RANGES.slice(RANGES.indexOf(range))) {
    const asked = ask({ range: r }); shared.set(r, asked);
    const ppl = (await asked.catch(() => null))?.rows || [];
    if (person != null && project == null) return { r, keys: [person], name: ppl.find((p) => p.key === person)?.name };
    if (project == null) { if (ppl.length === 1) return { r, keys: [ppl[0].key], name: ppl[0].name }; if (ppl.length) return { r, keys: [] }; continue; }
    const pool = person != null ? ppl.filter((p) => p.key === person) : ppl;
    const has = (await Promise.all(pool.map(async (p) => ((await provider.tree({ range: r, person: p.key, all: true }).catch(() => null))?.rows || []).some((x) => x.name === project) ? p : null))).filter(Boolean);
    if (!has.length) continue;
    if (session == null) return { r, keys: has.map((p) => p.key), name: has[0].name };
    for (const p of has) if (((await provider.tree({ range: r, person: p.key, project, all: true }).catch(() => null))?.rows || []).some((c) => c.session === session)) return { r, keys: [p.key], name: p.name };
  }
  return null;
}

(async () => {
  if (person != null && q.get('range')) {
    remember({ person, project, session, sub });
    showPerson(person);
    return globalThis.PuddleHeal?.drawn();
  }
  const hit = await find();
  if (hit && hit.r !== range) { range = hit.r; paintRange(); }
  remember({ person: hit?.keys.length === 1 ? hit.keys[0] : person, project, session, sub });
  if (hit?.keys.length === 1) showPerson(hit.keys[0], hit.name);
  else if (person != null) showPerson(person);
  else showCard(hit?.keys || []);
  setTimeout(() => shared.clear(), 0);
  globalThis.PuddleHeal?.drawn();
})();
