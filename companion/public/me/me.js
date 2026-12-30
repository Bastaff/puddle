import { mountPerson } from '/person.js';
import { SHARE_PARTS, WORK_PARTS } from '/share-parts.js';
import '/fmt.js';
import '/workpub.js';

const $ = (s) => document.querySelector(s);
function sure(btn, text) {
  if (btn.dataset.armed) { delete btn.dataset.armed; clearTimeout(btn._t); return true; }
  const was = btn.textContent; btn.dataset.armed = '1'; btn.textContent = text; btn.classList.add('armed');
  btn._t = setTimeout(() => { delete btn.dataset.armed; btn.textContent = was; btn.classList.remove('armed'); }, 4000);
  return false;
}
const { esc } = globalThis.PuddleFmt;

let signIn = null;
PuddleAsk.get('/api/site-nav').then(({ data: d }) => {
  signIn = d.signedOut ? d.signIn || null : null;
  if (d.signedOut && !d.signIn) { const b = $('#share-live'); b?.setAttribute('aria-disabled', 'true'); b?.setAttribute('title', 'Share live needs Puddle\u2019s website, which this copy is built without'); }
  globalThis.PuddleBar?.nav(d);
}).catch(() => {});
mountPerson($('#pv'), {
  api: globalThis.PuddleFirst.site.api,
  card: globalThis.PuddleFirst.site.card,
  stream: '/api/stream',
  you: true,
  work: globalThis.PuddleWorkSite,
  releases: '/api/reports/index',
  links: {
    work: (range) => PuddleWorkSite.href({ range, from: 'Me' }),
  },
});

const clock = (min) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')}`;
const LIMIT = 20_000, UNKNOWN = 'Something went wrong.';
const askShare = (action, body = {}) => fetch('/api/share', { ...(action ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-puddle': '1' }, body: JSON.stringify({ action, ...body }) } : {}), signal: AbortSignal.timeout(LIMIT) })
  .then(async (r) => ({ ok: r.ok, status: r.headers.get('www-authenticate') === 'Puddle' ? 0 : r.status, j: await r.json().catch((e) => { if (r.ok) throw e; return {}; }) })).catch(() => ({ ok: false, status: 0, j: { error: "Couldn't reach Puddle" } }));
const findSignIn = async () => {
  const d = await fetch('/api/site-nav', { signal: AbortSignal.timeout(LIMIT) }).then((r) => r.json()).catch(() => ({}));
  signIn = d.signedOut && !d.signIn ? null : d.signIn || `http://127.0.0.1:${Number(location.port) - 1}/?app&team`;
};
const COPY_IC = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg>';
const R = (x, y, w, h, c, r = 2, o = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" style="fill:${c}"${o < 1 ? ` opacity="${o}"` : ''}/>`;
const MINI = {
  today: [10, 16, 12, 22, 8, 18, 26, 14, 20, 30, 12, 24].map((h, i) => R(4 + i * 8, 40 - h, 6, h, i === 9 ? 'var(--s2)' : 'var(--s1)', 2)).join(''),
  when: Array.from({ length: 30 }, (_, i) => R(5 + (i % 10) * 9.2, 6 + Math.floor(i / 10) * 11, 8, 8, [3, 4, 5, 13, 14, 15, 16, 24, 25].includes(i) ? 'var(--s1)' : 'var(--cal0)', 2.4)).join(''),
  prompts: R(30, 32, 16, 8, 'var(--axis)', 3) + R(54, 4, 16, 36, 'var(--s2)', 3),
  tokens: [[4, 52, 'var(--s1)'], [58, 22, 'var(--s4)'], [82, 14, 'var(--s3)']].map(([x, w, c]) => R(x, 14, w - 2, 16, c, 4)).join(''),
  code: '<path d="M4 36 C20 34 28 26 40 24 S70 12 96 8" fill="none" style="stroke:var(--s3)" stroke-width="3" stroke-linecap="round"/>',
  models: [[72, 'var(--s1)'], [44, 'var(--s4)'], [20, 'var(--s7)']].map(([w, c], i) => R(4, 6 + i * 12, w, 8, c, 3)).join(''),
  what: R(4, 6, 92, 8, 'var(--s2)', 3) + R(14, 18, 60, 8, 'var(--s2)', 3, 0.7) + R(24, 30, 40, 8, 'var(--s2)', 3, 0.45),
  plugins: [[18, 'var(--s1)'], [40, 'var(--s4)'], [62, 'var(--s3)'], [84, 'var(--s7)']].map(([x, c]) => `<circle cx="${x}" cy="22" r="8" style="fill:${c}"/>`).join(''),
};
for (const k in MINI) MINI[k] = `<svg viewBox="0 0 100 44" preserveAspectRatio="xMidYMid meet">${MINI[k]}</svg>`;
async function shareLive() {
  if ($('.share-sheet')) return;
  const d = document.createElement('dialog'); d.className = 'sheet share-sheet';
  let today = '–', week = '–';
  fetch(`/api/today?tz=${-new Date().getTimezoneOffset()}`).then((r) => r.json()).then((t) => {
    today = clock((t.activeSeconds || 0) / 60); week = clock(t.weekMinutes || 0);
    const p = d.querySelector('.sh-preview'); if (p) p.outerHTML = preview(url);
  }).catch(() => {});
  let show = null;
  let line = '', auto = '', cur = {};
  const on = () => SHARE_PARTS.filter((x) => show?.[x.id]);
  const preview = (url) => `<div class="sh-preview${url ? ' on' : ''}">
      <div class="sh-addr"><span class="sh-live" aria-hidden="true"></span><span>${url ? esc(url.replace(/^https?:\/\//, '')) : 'Your page, once you share'}</span></div>
      ${!show || show.today ? `<div class="sh-nums"><div><small>Today</small><b>${today}<small>h</small></b></div><div><small>7D</small><b>${week}<small>h</small></b></div></div>` : ''}
      <div class="sh-what">${show ? (on().length ? `${on().length} ${on().length === 1 ? 'card' : 'cards'} from Me, live` : 'Nothing yet: pick what it shows below') : 'Your time with agents, live'}</div>
    </div>`;
  const lineField = () => (show ? `<label class="sh-line"><h3>Under your name</h3>
      <input id="sh-line" maxlength="80" value="${esc(line)}" placeholder="${esc(auto || 'Building with AI coding agents.')}" autocomplete="off" spellcheck="true">
      <small>${line ? 'Your words, shown under your name.' : 'Empty: Puddle writes it from your numbers. Write your own, like where you build.'}</small></label>` : '');
  const picker = () => (show ? `<div class="sh-pick"><h3>What’s on your page</h3><div class="sh-parts">${SHARE_PARTS.map((x) =>
      `<div class="sh-part" role="button" tabindex="0" data-part="${x.id}" aria-pressed="${Boolean(show[x.id])}" aria-label="${esc(`${x.title}: ${x.line}`)}">
        <span class="sh-mini" aria-hidden="true">${MINI[x.id] || ''}</span>
        <span class="sh-row"><i class="sh-tick" aria-hidden="true"></i><span class="sh-name">${esc(x.title)}</span></span></div>`).join('')}</div>${show.what ? workPick() : ''}</div>` : '');
  const workPick = () => `<div class="sh-work"><div class="sh-ex card cr"></div>${WORK_PARTS.map((x) =>
      `<label class="sh-switch"><span><b>${esc(x.title)}</b></span><input type="checkbox" class="toggle" data-work="${x.id}"${show[x.id] ? ' checked' : ''}></label>`).join('')}</div>`;
  const example = () => { const el = d.querySelector('.sh-ex'); if (el && show) globalThis.PuddleWorkPub?.example(el, show); };
  const LINKS = [['github', 'GitHub', 'username'], ['x', 'X', 'username'], ['site', 'Website', 'yoursite.com']];
  const nameField = (r) => {
    const host = String(r.url || '').replace(/^https?:\/\//, '').replace(/\/@[^/]*$/, '');
    return `<div class="sh-line sh-handle"><h3>Your link</h3>
      <div class="sh-at"><span>${esc(host)}/@</span><input id="sh-handle" maxlength="30" value="${esc(r.handle || '')}" autocomplete="off" spellcheck="false" aria-label="Link name"></div>
      <small id="sh-handle-note">Change it any time: the old link keeps working.</small></div>
    <label class="sh-switch"><span><b>Show in search results</b><small>Search engines can list your page under your name</small></span><input type="checkbox" class="toggle" id="sh-index"${r.indexed ? ' checked' : ''}></label>
    <div class="sh-line sh-else"><h3>Elsewhere</h3>${LINKS.map(([k, t, ph]) => `<label class="sh-at"><span>${t}</span><input data-link="${k}" maxlength="200" value="${esc(r.links?.[k] || '')}" placeholder="${ph}" autocomplete="off" spellcheck="false"></label>`).join('')}
      <small>Shown on your page as links to you.</small></div>`;
  };
  const spot = (e) => (e.id ? `#${e.id}` : ['a', 'part', 'work', 'link'].filter((k) => k in e.dataset).map((k) => `[data-${k}="${e.dataset[k]}"]`)[0]);
  const paint = (r, err, note = '') => {
    const at = d.contains(document.activeElement) && spot(document.activeElement);
    d.innerHTML = `<header><h2>Share live</h2><button class="icon-btn" data-close aria-label="Close">✕</button></header>` + (err === 'signin'
      ? preview(null) + (signIn ? `<a class="sh-go" href="${esc(signIn)}">Sign in to share</a><p class="sh-small">Sharing needs a free account. We email you a code.</p>`
        : '<p class="sh-small">Sharing needs Puddle’s website, which this copy is built without.</p>')
      : preview(r.url) + lineField() + picker() + (r.url
        ? `<div class="sh-link"><code>${esc(r.url)}</code><button class="sh-copy" data-a="copy">${COPY_IC}<span>Copy</span></button></div>
           ${nameField(r)}
           <div class="sh-more"><a href="${esc(r.url)}" target="_blank" rel="noopener">Open</a><button data-a="off" class="sh-off">Turn off</button></div>`
        : `<button class="sh-go" data-a="on">Start sharing</button><p class="sh-small">You can turn it off any time; the link stops working at once.</p>`) + (note ? `<p class="sh-err" role="alert">${esc(note)}</p>` : ''));
    d.querySelector('[data-close]').onclick = () => d.close();
    if (at) d.querySelector(at)?.focus({ preventScroll: true });
    example();
  };
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); });
  document.body.append(d); d.showModal();
  d.addEventListener('close', () => { d.remove(); [$('#share-live'), $('#you-btn'), $('#more-btn')].find((b) => b?.offsetParent)?.focus(); });
  let url = null;
  const take = (j) => { cur = j; show = j.show && 'today' in j.show ? j.show : null; url = j.url || null; line = typeof j.line === 'string' ? j.line : ''; auto = j.auto || ''; };
  const call = async (action, body = {}) => {
    const { ok, status, j } = await askShare(action, body);
    if (!d.isConnected) return;
    if (ok) { take(j); if (action !== 'line') paint(j); return; }
    if (status === 401) { await findSignIn(); return paint(null, 'signin'); }
    take(cur);
    if (action !== 'line') return paint(cur, null, j.error || UNKNOWN);
    const s = d.querySelector('.sh-line small'); if (s) s.textContent = j.error || UNKNOWN;
  };
  const start = async () => {
    for (let wait = 1000; d.isConnected; wait = Math.min(wait * 2, 30_000)) {
      const { ok, status, j } = await askShare(null);
      if (!d.isConnected) return;
      if (ok) { take(j); return paint(j); }
      if (status === 401 || status === 404) { await findSignIn(); return paint(null, 'signin'); }
      const go = d.querySelector('.sh-go'); if (go) go.textContent = 'Reconnecting…';
      await new Promise((done) => setTimeout(done, wait));
    }
  };
  d.addEventListener('click', async (e) => {
    const part = e.target.closest('[data-part]'); if (!part || !show) return;
    show = { ...show, [part.dataset.part]: !show[part.dataset.part] };
    part.setAttribute('aria-pressed', String(show[part.dataset.part]));
    d.querySelector('.sh-preview').outerHTML = preview(url);
    await call('show', { show });
  });
  d.addEventListener('change', async (e) => {
    const w = e.target.closest('[data-work]'); if (!w || !show) return;
    show = { ...show, [w.dataset.work]: w.checked };
    example();
    await call('show', { show });
  });
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'copy') { await navigator.clipboard.writeText(d.querySelector('.sh-link code').textContent).catch(() => {}); b.classList.add('done'); b.querySelector('span').textContent = 'Copied'; return; }
    if (b.dataset.a === 'off' && !sure(b, 'Click again to turn off')) return;
    b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = b.dataset.a === 'on' ? 'Starting…' : 'Turning off…';
    await call(b.dataset.a);
  });
  let lineTimer = 0;
  const saveLine = () => { clearTimeout(lineTimer); const v = d.querySelector('#sh-line')?.value ?? ''; if (v.trim() === line) return; line = v.trim(); call('line', { line }); const s = d.querySelector('.sh-line small'); if (s) s.textContent = line ? 'Saved: shown under your name.' : 'Empty: Puddle writes it from your numbers.'; };
  d.addEventListener('input', (e) => { if (e.target.id === 'sh-line') { clearTimeout(lineTimer); lineTimer = setTimeout(saveLine, 900); } });
  d.addEventListener('change', (e) => { if (e.target.id === 'sh-line') saveLine(); });
  d.addEventListener('keydown', (e) => { if (e.target.id === 'sh-line' && e.key === 'Enter') { e.preventDefault(); saveLine(); } });
  d.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.sh-part')) { e.preventDefault(); e.target.click(); } });
  const post = async (action, body) => { const r = await fetch('/api/share', { method: 'POST', headers: { 'content-type': 'application/json', 'x-puddle': '1' }, body: JSON.stringify({ action, ...body }) }).catch(() => null);
    return { ok: Boolean(r?.ok), j: (await r?.json().catch(() => ({}))) || { error: "Couldn't reach Puddle" } }; };
  const setHandle = async (want) => {
    const note = d.querySelector('#sh-handle-note');
    if (!want || want === cur.handle) return;
    note.textContent = 'Saving…';
    const { ok, j } = await post('handle', { handle: want });
    if (ok) { const input = d.querySelector('#sh-handle'); cur = { ...cur, ...j }; url = j.url; d.querySelector('.sh-preview').outerHTML = preview(url); d.querySelector('.sh-link code').textContent = j.url; d.querySelector('.sh-more a').href = j.url; input.value = j.handle; note.textContent = 'Saved. Your old link points here.'; return; }
    note.innerHTML = j.suggest ? `${esc(j.error)}. <button type="button" class="sh-use" data-use="${esc(j.suggest)}">Use ${esc(j.suggest)}</button>` : esc(j.error || 'Something went wrong.');
  };
  d.addEventListener('change', async (e) => {
    if (e.target.id === 'sh-handle') return setHandle(e.target.value.trim());
    if (e.target.id === 'sh-index') { const { ok } = await post('index', { on: e.target.checked }); if (!ok) e.target.checked = !e.target.checked; return; }
    if (e.target.matches('[data-link]')) {
      const links = Object.fromEntries([...d.querySelectorAll('[data-link]')].map((x) => [x.dataset.link, x.value.trim()]));
      const { ok, j } = await post('links', { links });
      if (ok) for (const x of d.querySelectorAll('[data-link]')) if (x !== document.activeElement) x.value = j.links?.[x.dataset.link] || '';
    }
  });
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target.id === 'sh-handle' || e.target.matches('[data-link]'))) { e.preventDefault(); e.target.blur(); } });
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-use]'); if (!b) return; d.querySelector('#sh-handle').value = b.dataset.use; setHandle(b.dataset.use); });
  paint({ url: null });
  const go = d.querySelector('.sh-go'); go.disabled = true; go.setAttribute('aria-busy', 'true');
  await start();
}
document.getElementById('share-live')?.addEventListener('click', shareLive);
fetch('/api/share-next').then((r) => r.json()).then((d) => { if (d.open) shareLive(); }).catch(() => {});
