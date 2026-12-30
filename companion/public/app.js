const $ = (s, el = document) => el.querySelector(s);
const { esc } = globalThis.PuddleFmt;
const TOOL = new Proxy({}, { get: (_, id) => globalThis.PuddleAgents.agent(id).short });
const LOOSE = new Set(['scratch', 'home', 'chats']);

const params = new URLSearchParams(location.search);
const MODE = params.has('app') ? 'app' : 'web';
const logo = (size) => `<img class="mark" src="/brand/icon.svg" width="${size}" height="${size}" alt="">`;
const LOGO = logo(12);
const signing = (body, cls = '') => { $('#app').innerHTML = `<section class="screen sign"><div class="sign-logo"><img class="on-light" src="/brand/logo-light.svg" alt="Puddle"><img class="on-dark" src="/brand/logo-dark.svg" alt="Puddle"></div><div class="sign-card${cls}">${body}</div></section>`; };
const DONE = '<svg class="ok" viewBox="0 0 52 52" aria-hidden="true"><path d="M14 27l8 8 16-18"/></svg>';
const native = (cmd) => { if (MODE !== 'web') location.href = '/__joule/' + cmd; };
document.body.classList.add('mode-' + MODE);
if (MODE !== 'web') document.addEventListener('contextmenu', (e) => e.preventDefault());

const state = { scan: null, invite: null, track: {}, team: {}, step: 'scan', teamRows: null, nudged: new Set() };

const clock = (min) => { min = Math.round(min); return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`; };
const n = (x) => (x >= 1e4 ? Math.round(x / 1e3) + 'k' : x.toLocaleString());
const sum = (list, k) => list.reduce((a, s) => a + s[k], 0);
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const onDay = (list, key) => list.reduce((a, s) => a + (s.byDay[key] || 0), 0);
const short2 = (p) => (p.type === 'owner' ? p.label.split('/').slice(1).join('/') : p.label.split('/').pop());

async function load(fresh) {
  state.scan = await (await fetch('/api/scan' + (fresh ? '?fresh' : ''))).json();
  const saved = await (await fetch('/api/choices')).json();
  for (const a of state.scan.accounts) state.track[a.key] = true;
  if (saved.savedAt) Object.assign(state, { team: saved.team || {}, solo: !!saved.solo });
  await loadInvite();
  return !!saved.savedAt;
}
async function loadInvite() {
  state.invite = await (await fetch('/api/invite')).json().catch(() => null);
  state.teamRows = null;
}
const save = () => fetch('/api/choices', { method: 'POST', headers: { 'content-type': 'application/json', 'x-puddle': '1' }, body: JSON.stringify({ track: state.track, team: state.invite ? state.team : {}, solo: !!state.solo, team_name: state.invite?.team || null }) });

const tracked = () => state.scan.sessions.filter((s) => state.track[s.account]);
const coveredBy = (placeKey, accounts) => { const own = state.scan.sessions.filter((s) => s.place === placeKey); return own.length > 0 && own.every((s) => accounts[s.account]); };

const icon = (tool) => { const a = globalThis.PuddleAgents.agent(tool); return `<span class="ico ${a.ico}">${a.letter}</span>`; };
const folderIcon = `<span class="ico place"><svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M3 7.2C3 6 4 5 5.2 5h3.6c.6 0 1.1.2 1.5.6L11.6 7h7.2C20 7 21 8 21 9.2v8.6c0 1.2-1 2.2-2.2 2.2H5.2C4 20 3 19 3 17.8z" opacity=".4"/><path d="M3 10.2C3 9 4 8 5.2 8h13.6C20 8 21 9 21 10.2v7.6c0 1.2-1 2.2-2.2 2.2H5.2C4 20 3 19 3 17.8z"/></svg></span>`;

const pick = ({ key, on, ico, title, sub, multi = true }) => `
  <button type="button" class="pick${on ? ' on' : ''}${multi ? '' : ' radio'}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="${on}" data-key="${esc(key)}">
    ${ico}<span class="txt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="tick" aria-hidden="true"></span>
  </button>`;

const tile = ({ lbl = '', num = null, unit = '', per = '', line = '', pic = '', ico = '', cls = '', t = 0 }) => `<div class="tile land ${cls}" style="--t:${t}s">${ico}${per ? `<b class="per">${esc(per)}</b>` : ''}${lbl ? `<div class="lbl">${esc(lbl)}</div>` : ''}${num == null ? '' : `<div class="big">${esc(num)}${unit ? `<span class="unit">${esc(unit)}</span>` : ''}</div>`}<div class="line">${esc(line)}</div>${pic}</div>`;
const ghosts = (k) => '<div class="tile blank" aria-hidden="true"></div>'.repeat(k);

function screen({ lbl = '', q, hint = '', body, next = 'Continue', back = true, nextDisabled = false }) {
  $('#app').innerHTML = `<section class="screen tiles">
    ${lbl ? `<div class="lbl">${lbl}</div>` : ''}<h1>${q}</h1>${hint ? `<p class="hint">${hint}</p>` : ''}
    <div class="hl">${body}</div>
    <div class="go">${back ? '<button class="ghost" id="back" type="button" aria-label="Back">‹</button>' : ''}${next ? `<button class="next" id="next" type="button" ${nextDisabled ? 'disabled' : ''}>${next}</button>` : ''}</div>
  </section>`;
  $('#back')?.addEventListener('click', () => go(prev(state.step)));
}

const FLOW = () => ['scan', ...(state.invite ? ['team'] : []), 'done'];
const prev = (s) => FLOW()[Math.max(0, FLOW().indexOf(s) - 1)];
const after = (s) => FLOW()[FLOW().indexOf(s) + 1];

function go(step) {
  if (!state.scan && step !== 'scan') return;
  state.step = step;
  document.querySelector('.cheer')?.remove(); document.body.classList.remove('celebrate');
  const f = FLOW(), i = f.indexOf(step);
  $('#steps').hidden = step === 'menubar';
  $('#steps').innerHTML = f.map((_, j) => `<li class="${j <= i ? 'done' : ''}"></li>`).join('');
  ({ scan: scanning, team, done, menubar })[step]();
  window.scrollTo({ top: 0 });
}

function wayOn(failed) {
  $('#app .screen').insertAdjacentHTML('beforeend', `<div class="go">${failed ? '<button class="next" id="retry" type="button">Try again</button>' : '<button class="next" id="to-me" type="button">Open Me</button>'}</div>
    ${failed ? '<button class="linkish" id="to-me" type="button">Open Me</button>' : ''}`);
  $('#retry')?.addEventListener('click', () => scanning(true));
  $('#to-me').onclick = async () => { await save().catch(() => {}); if (MODE === 'app') native('onboarding_done'); else location.href = `http://127.0.0.1:${Number(location.port) + 1}/`; };
}

async function scanning(fresh = false) {
  $('#steps').innerHTML = '<li class="done"></li>';
  $('#app').innerHTML = `<section class="screen tiles">
    <div class="lbl">Step 1</div>
    <h1 id="scan-title">Looking for agents</h1>
    <p class="hint" id="scan-hint">Looking at your agents' settings.</p>
    <div class="hl" id="found">${ghosts(4)}</div>
  </section>`;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));
  let saved;
  try { [saved] = await Promise.all([state.scan && !fresh ? null : load(fresh), wait(1400)]); }
  catch (e) { $('#scan-title').textContent = "Couldn't look around"; $('#scan-hint').textContent = e.message; wayOn(true); return; }
  if (saved) return state.invite?.real ? go('team') : MODE === 'app' ? settingsScreen() : go('menubar');
  const found = [...new Set(state.scan.accounts.map((a) => a.tool))];
  const box = $('#found'), spots = [...box.children];
  for (const [i, t] of found.entries()) {
    if (spots[i]) spots[i].outerHTML = agentTile(t); else box.insertAdjacentHTML('beforeend', agentTile(t));
    await wait(320);
  }
  for (const g of spots.slice(found.length)) { g.classList.add('gone'); setTimeout(() => g.remove(), reduced ? 0 : 450); }
  $('#scan-title').textContent = found.length ? `Found ${found.length}` : 'No agents yet';
  if (!found.length) { $('#scan-hint').textContent = 'Install Claude Code or Codex. Puddle will notice.'; return wayOn(false); }
  const places = state.scan.places.filter((p) => !LOOSE.has(p.type) && p.sessions > 0).sort((a, b) => b.sessions - a.sessions);
  const nameOf = (p) => (p.type === 'owner' ? p.label.split('/').pop() : p.label.split('/').filter(Boolean).pop() || p.label);
  if (places.length) box.insertAdjacentHTML('afterend', `<section class="card found-list"><header><h2>${places.length} project${places.length === 1 ? '' : 's'}</h2></header><div class="rows">${places.map((p) =>
    `<div class="row"><span class="nm">${esc(nameOf(p))}</span><span class="tl">${(p.tools || []).map((t) => globalThis.PuddleAgents.mark(t, 14) || '').join('')}</span><span class="n">${p.sessions.toLocaleString()}</span></div>`).join('')}</div></section>`);
  $('#app .screen').insertAdjacentHTML('beforeend', '<div class="go"><button class="next" id="next" type="button">Continue</button></div>');
  $('#next').onclick = async () => { if (state.step !== 'scan') return; await save(); go(after('scan')); };
}

function agentTile(t) {
  const mine = state.scan.sessions.filter((s) => s.tool === t), kind = new Map(state.scan.places.map((p) => [p.key, p.type]));
  const proj = new Set(mine.filter((s) => !LOOSE.has(kind.get(s.place))).map((s) => s.place)).size;
  const n = mine.length;
  return tile({ cls: 'agent', ico: `<span class="mk">${globalThis.PuddleAgents.mark(t, 28) || icon(t)}</span>`, lbl: globalThis.PuddleAgents.agent(t).name, num: n.toLocaleString(), unit: n === 1 ? 'conversation' : 'conversations',
    line: proj ? `in ${proj} project${proj === 1 ? '' : 's'}` : '' });
}

function teamRows() {
  if (state.teamRows) return state.teamRows;
  const inv = state.invite, s = state.scan;
  for (const k of [...inv.accounts, ...inv.places]) if (state.team[k] === undefined) state.team[k] = true;
  const pre = Object.fromEntries(inv.accounts.map((k) => [k, true]));
  const accounts = s.accounts.filter((a) => a.kind === 'work' || inv.accounts.includes(a.key));
  const places = s.places.filter((p) => !LOOSE.has(p.type) && !coveredBy(p.key, pre));
  return (state.teamRows = { accounts, places });
}

function team() {
  const inv = state.invite;
  for (const a of state.scan.accounts) state.team[a.key] = true;
  const rows = realAccounts().map((a, i) => tile({ cls: 'small', ico: icon(a.tool), lbl: globalThis.PuddleAgents.agent(a.tool).name, line: a.org || a.plan || 'account', t: 0.1 + i * 0.12 }));
  screen({ lbl: 'Invite', q:`Join ${esc(inv.team)}?`, hint: `${esc(inv.team)} sees your time, tokens, tools and projects, your earlier work included.`,
    body: rows.join('') || '<p class="foot">Nothing yet. Your work shows up as soon as you use Claude Code or Codex.</p>',
    next: inv.real ? `Join ${esc(inv.team)}` : 'Continue', back: false });
  $('#app .screen').insertAdjacentHTML('beforeend', '<button class="linkish" id="decline" type="button">Not now</button>');
  $('#decline').onclick = async () => { if (inv.real) await inTime(post('/api/invite/decline')); state.invite = null; state.team = {}; await save().catch(() => {}); go('done'); };
  $('#next').onclick = async (e) => {
    if (state.invite?.real) {
      const no = $('#decline'); no.disabled = true;
      const r = await press(e.target, 'Joining…', () => post('/api/team/join', { code: state.invite.code, team: state.team }));
      if (!r) return;
      no.disabled = false;
      if (!r.ok) { e.target.textContent = 'Try again'; $('.hint').textContent = r.d.error || 'Could not join right now.'; $('.hint').style.color = 'var(--s2)'; return; }
      state.joined = r.d;
      await save().catch(() => {});
    }
    go(after('team'));
  };
}

const PARTS = [['Night', 0, 6], ['Morning', 6, 12], ['Afternoon', 12, 18], ['Evening', 18, 24]];
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const dayOf = (s) => new Date(`${s}T12:00:00`);
const dmy = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const hh = (h) => String(h).padStart(2, '0');
const meTile = (title, big, line, pic) => `<div class="me-t"><h2>${title}</h2><div class="big">${big}</div><div class="line">${line}</div><div class="pic">${pic}</div></div>`;

function streakTile(days) {
  const on = new Set(days.filter((d) => d[1] > 0).map((d) => d[0]));
  if (!on.size) return null;
  const first = dayOf([...on].sort()[0]), today = new Date(); today.setHours(12, 0, 0, 0);
  const start = new Date(Math.min(first, today - 27 * 864e5)), list = [];
  for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) list.push(dayKey(d));
  let run = 0; for (let i = list.length - 1; i >= 0 && on.has(list[i]); i--) run++;
  if (!run && on.has(list.at(-2))) for (let i = list.length - 2; i >= 0 && on.has(list[i]); i--) run++;
  const lead = (start.getDay() + 6) % 7;
  const cells = '<i class="none"></i>'.repeat(lead) + list.map((s, i) => `<i class="${i === list.length - 1 && on.has(s) ? 'now' : run >= 3 && on.has(s) && i >= list.length - 1 - run ? 'run' : on.has(s) ? 'on' : ''}"></i>`).join('');
  const [title, big, line] = run >= 3 ? ['Streak', `${run}<small>days in a row</small>`, `${on.size} days since ${dmy(first)}`]
    : on.size >= 2 ? ['Your days', `${on.size}<small>days</small>`, `since ${dmy(first)}`]
    : ['Your days', 'Day 1', dayKey(first) === dayKey(today) ? 'your first day with agents' : `with your agents, ${dmy(first)}`];
  return meTile(title, big, line, `<div class="days">${cells}</div>`);
}

function hoursTile(heat, minutes) {
  if (!heat || minutes < 120) return null;
  const total = heat.flat().reduce((a, v) => a + v, 0);
  if (!total) return null;
  const by = Array.from({ length: 12 }, (_, i) => heat.reduce((a, r) => a + r[i * 2] + r[i * 2 + 1], 0)), max = Math.max(...by);
  const [who, from, to, v] = PARTS.map(([nm, x, y]) => [nm, x, y, heat.reduce((a, r) => a + r.slice(x, y).reduce((c, d) => c + d, 0), 0)]).sort((x, y) => y[3] - x[3])[0];
  const bars = by.map((x, i) => `<i class="${i * 2 >= from && i * 2 < to ? 'hi' : ''}" style="height:${x ? Math.max(8, (x / max) * 100) : 0}%"></i>`).join('');
  return meTile('Your hours', who, `${Math.round((v / total) * 100)}% of your work, ${hh(from)}–${hh(to)}`,
    `<div class="hours">${bars}</div><div class="axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>`);
}

function crewTile() {
  const count = new Map();
  for (const s of state.scan?.sessions || []) count.set(s.tool, (count.get(s.tool) || 0) + 1);
  const list = [...count].sort((a, b) => b[1] - a[1]), total = list.reduce((a, x) => a + x[1], 0);
  if (!total) return null;
  const A = globalThis.PuddleAgents;
  const rows = list.slice(0, 3).map(([id, k]) => `<div>${A.mark(id, 14)}<b style="--c:${A.color(id)};width:${(k / list[0][1]) * 70}%"></b><span>${k.toLocaleString()}</span></div>`).join('');
  return meTile('Your agents', `${total.toLocaleString()}<small>conversation${total === 1 ? '' : 's'}</small>`, `${list.length === 1 ? 'all in' : 'mostly'} ${esc(A.agent(list[0][0]).name)}`, `<div class="crew">${rows}</div>`);
}

function codeTile(lines) {
  const o = lines?.people?.[0]?.output;
  if (!o || o.added < 100) return null;
  const top = (lines.codeLines || []).filter((p) => p.name && p.name !== 'Other').sort((a, b) => b.added - a.added)[0];
  const t = o.added + o.removed;
  return meTile('Code', `${n(o.added)}<small>lines written</small>`, top ? `most in ${esc(top.name.split('/').pop())}` : 'with your agents',
    `<div class="split"><i class="a" style="flex:${o.added / t}"></i><i class="r" style="flex:${o.removed / t}"></i></div><div class="key"><span>+${n(o.added)}</span><span>−${n(o.removed)}</span></div>`);
}

async function reveal() {
  const box = $('#hl');
  if (!box) return;
  const now = Date.now(), qs = `from=${now - 365 * 864e5}&to=${now + 60_000}&tz=${-new Date().getTimezoneOffset()}`;
  const get = (c) => fetch(`/api/card/${c}?${qs}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let last = '';
  for (let i = 0; i < 40 && state.step === 'done' && box.isConnected; i++) {
    const [time, rhythm, lines] = await Promise.all([get('time'), get('rhythm'), get('lines')]);
    const p = time?.people?.[0], days = p?.work?.days || [];
    const tiles = [streakTile(days), hoursTile(rhythm?.people?.[0]?.rhythm?.heat, p?.work?.you || 0), crewTile(), codeTile(lines)].filter(Boolean);
    const html = tiles.join('');
    if (html !== last && box.isConnected) {
      last = html;
      box.className = `hl n${tiles.length}`;
      box.innerHTML = html;
      box.closest('.allset')?.classList.toggle('bare', !tiles.length);
    }
    if (tiles.length === 4) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
}

function done() {
  const began = performance.now(), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tools = [...new Set(state.scan.accounts.map((a) => a.tool))], past = (state.scan.sessions || []).length > 0;
  const restartHtml = tools.length ? `<div class="restart"><div class="say"><b>Restart your agents once</b><small>${past ? 'Your past work is in. ' : ''}New work shows up live after that.</small></div>
      <div class="marks">${tools.slice(0, 4).map((t) => `<span>${globalThis.PuddleAgents.mark(t, 16)}</span>`).join('')}${tools.length > 4 ? `<span>+${tools.length - 4}</span>` : ''}</div></div>` : '';
  const sparks = Array.from({ length: 28 }, (_, i) => {
    const a = i * (360 / 28) + Math.random() * 10 - 5, d = 80 + Math.random() * 80, sz = 6 + Math.random() * 6;
    const col = ['#fff', '#ffd66b', '#ffe3d1'][i % 3];
    return `<i class="spark${i % 4 === 1 ? ' bar' : ''}" style="animation-delay:${(0.32 + Math.random() * 0.12).toFixed(2)}s;--a:${a.toFixed(0)}deg;--d:${d.toFixed(0)}px;--s:${sz.toFixed(1)}px;--c:${col};--r:${(Math.random() * 360).toFixed(0)}deg"></i>`;
  }).join('');
  document.body.insertAdjacentHTML('afterbegin', '<div class="cheer" aria-hidden="true"></div>');
  document.body.classList.add('celebrate');
  $('#app').innerHTML = `<section class="screen tiles allset">
    <div class="burst" aria-hidden="true"><i class="wave"></i><i class="wave"></i>${sparks}
      <div class="ring full"><svg viewBox="0 0 52 52" width="42" height="42"><path class="check" d="M14 27l8 8 16-18"/></svg></div></div>
    <h1${state.joined ? ' class="long"' : ''}>${state.joined ? `You joined ${esc(state.joined.team.name)}` : 'All set'}</h1>
    <p class="hint">${state.joined ? 'They see your time, tokens, tools and projects, your earlier work included. ' : ''}Puddle lives in your menu bar (✱).</p>
    ${restartHtml}
    ${past ? `<div class="hl n4" id="hl">${'<div class="me-t blank"></div>'.repeat(4)}</div>` : ''}
    <div class="go">${state.solo || !past ? '' : '<button class="next soft" id="share" type="button">Share</button>'}<button class="next" id="next" type="button">Open Me</button></div>
  </section>`;
  const r = $('.burst').getBoundingClientRect(), cheer = $('.cheer');
  cheer.style.setProperty('--cx', `${r.left + r.width / 2}px`); cheer.style.setProperty('--cy', `${r.top + r.height / 2}px`);
  reveal();
  const finish = (sharing = false) => { if (MODE === 'app') return handOff(sharing); go('menubar'); window.open(ME, '_blank'); };
  $('#next').onclick = () => finish();
  if ($('#share')) $('#share').onclick = async (e) => {
    tap(e.currentTarget);
    await fetch('/api/share-next', { method: 'POST', headers: { 'x-puddle': '1' } }).catch(() => {});
    finish(true);
  };
}

async function pairing() {
  $('#steps').hidden = true;
  const ask = { code: params.get('pair'), url: params.get('url'), nonce: params.get('nonce') || null };
  history.replaceState(null, '', MODE === 'app' ? '/?app' : '/');
  const say = (h1, email, btn, run) => {
    signing(`<h1>${h1}</h1>
    ${email ? `<p class="hint"><b id="account">${esc(email)}</b></p>` : ''}
    ${btn ? `<button class="next" id="next" type="button">${btn}</button>` : ''}
    <button class="linkish" id="notnow" type="button">${btn ? 'Not now' : 'Close'}</button>`, ' brief');
    $('#notnow').onclick = () => native('close_main');
    if (btn) $('#next').onclick = run;
  };
  const refused = (d) => (d.start ? (d.current ? say('Already connected', d.current) : say('Turn on Puddle?', '', 'Continue in browser', () => native('connect'))) : 'current' in d ? say('Sign out first', d.current, 'Settings', () => native('open_settings')) : say('Can’t connect'));
  const { ok, d } = await inTime(post('/api/pair/info', ask));
  if (!ok) return refused(d);
  say('Turn on Puddle?', d.email, 'Turn on', async (e) => {
    const r = await press(e.target, 'Connecting…', () => post('/api/pair', ask));
    if (!r) return;
    if (!r.ok) return refused(r.d);
    const { d } = r;
    signing(`${DONE}<h1>Connected</h1><p class="hint"><b>${esc(d.email)}</b></p>${d.invite ? `<p class="hint">Next: ${esc(d.invite.team.name)}</p>` : ''}`, ' done');
    setTimeout(() => { state.scan = null; go('scan'); }, 1100);
  });
}

const LIMIT = 20_000, WRONG = 'Something went wrong.', SILENT = { ok: false, status: 0, d: {} };
const answered = async (r) => ({ ok: r.ok, status: r.status, d: await r.json().catch((e) => { if (r.ok) throw e; return {}; }) });
const get = (u) => fetch(u, { signal: AbortSignal.timeout(LIMIT) }).then(answered);
const post = (u, body) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-puddle': '1' }, body: JSON.stringify(body), signal: AbortSignal.timeout(3 * LIMIT) }).then(answered);
const inTime = (asked) => new Promise((ok) => { const t = setTimeout(ok, LIMIT, SILENT); asked.catch(() => SILENT).then((r) => { clearTimeout(t); ok(r); }); });
async function press(el, text, ask) {
  if (el.disabled) return null;
  const back = working(el, text), r = await inTime(ask());
  if (!el.isConnected) return null;
  back();
  return r;
}
const holds = new WeakMap();
const working = (el, text) => {
  const label = el.textContent;
  el.textContent = text; el.disabled = true; el.setAttribute('aria-busy', 'true');
  return () => { el.textContent = label; el.disabled = false; el.removeAttribute('aria-busy'); };
};
const wrong = (input, text) => { $('#err').textContent = text; input?.setAttribute('aria-invalid', String(Boolean(text))); };
function hold(el, s) {
  clearInterval(holds.get(el)); if (!s) { if (holds.delete(el)) { delete el.dataset.wait; el.disabled = false; } return; }
  const end = Date.now() + s * 1000;
  const tick = () => {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (left <= 0) { clearInterval(holds.get(el)); holds.delete(el); delete el.dataset.wait; el.disabled = false; return; }
    el.dataset.wait = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; el.disabled = true;
  };
  holds.set(el, setInterval(tick, 250)); tick();
}
function connectFirst(prefill = '') {
  $('#steps').hidden = true;
  signing(`<h1>Sign in</h1>
    <p class="hint" id="hint">We'll email you a 6-digit code.</p>
    <form id="f"><input id="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" enterkeyhint="send" placeholder="Your email" aria-label="Your email" aria-describedby="err" value="${esc(prefill)}" required>
      <p class="err" id="err" role="alert"></p>
      <button class="next" id="next">Send code</button>
      <button class="linkish" id="solo" type="button">Use without an account</button></form>`);
  $('#email').focus();
  $('#email').oninput = () => wrong($('#email'), '');
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); if ($('#next').disabled) return;
    wrong($('#email'), '');
    const email = $('#email').value.trim(), r = await press($('#next'), 'Sending…', () => post('/api/signin/code', { email }));
    if (!r) return;
    const { ok, d } = r;
    if (!ok) { if (d.wait) hold($('#next'), d.retryIn); else wrong($('#email'), d.error || WRONG); $('#email').focus(); return; }
    codeScreen(d.email, d.devCode, d.retryIn);
  };
  $('#solo').onclick = () => { state.solo = true; go('scan'); };
}
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const signedInAs = (email) => inTime(get('/api/status')).then(({ ok, d }) => ok && d.connected && same(d.email, email));
async function already(email) {
  if (!(await signedInAs(email))) return null;
  const { d } = await inTime(get('/api/invite'));
  return { ok: true, status: 200, d: { email, invite: d?.real && d.team ? { team: { name: d.team } } : null } };
}
async function undoSignIn(email) {
  if (!(await signedInAs(email))) return;
  await post('/api/signout');
  if (state.link) await post('/api/invite/use', { link: state.link });
  if (state.solo && state.scan) await save();
}
const digits = (text) => text.replace(/\D/g, '').slice(0, 6);
function codeScreen(email, devCode, retryIn) {
  signing(`<h1>Enter your code</h1>
    <p class="hint" id="hint">Sent to <b>${esc(email)}</b></p>
    <form id="f"><label class="cells">${'<i></i>'.repeat(6)}<input id="code" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="go" aria-label="6-digit code" aria-describedby="hint err" value="${esc(devCode || '')}" required></label>
      <p class="err" id="err" role="alert"></p>
      <button class="next" id="next">Sign in</button>
      <div class="two"><button class="linkish" id="again" type="button">Send a new code</button><button class="linkish" id="other" type="button">Use another email</button></div></form>`);
  const input = $('#code'), cells = [...document.querySelectorAll('.cells i')];
  const tries = [];
  let shown = '', over = false;
  const paint = () => {
    const d = shown = digits(input.value);
    if (input.value !== d) input.value = d;
    cells.forEach((c, i) => { c.classList.toggle('on', i < d.length); c.classList.toggle('at', i === d.length); c.textContent = d[i] || ''; });
  };
  paint(); input.focus(); hold($('#again'), retryIn);
  const submit = async () => {
    const code = shown; if (code.length !== 6 || $('#next').disabled) return;
    wrong(input, '');
    const asked = Promise.resolve(state.leaving).then(() => post('/api/signin/verify', { email, code })).catch(() => SILENT).then(async (r) => (r.ok || r.d.wait ? r : (await already(email)) || r));
    tries.push(asked); asked.then((r) => { if (r.ok) signedIn(r.d); });
    const r = await press($('#next'), 'Signing in…', () => asked);
    if (!r || r.ok) return;
    if (!r.d.wait) wrong(input, r.d.error || WRONG);
    hold($('#next'), r.d.retryIn); input.focus(); input.select();
  };
  const signedIn = (d) => {
    if (over) return; over = true;
    signing(`${DONE}<h1>Signed in</h1><p class="hint"><b>${esc(d.email)}</b></p>${d.invite ? `<p class="hint">Next: ${esc(d.invite.team.name)}</p>` : state.after === 'team' ? '<p class="hint">Next: your team</p>' : ''}`, ' done');
    setTimeout(() => { if (state.after === 'team' && !d.invite) { location.href = meUrl('/go?to=' + encodeURIComponent('/team/new')); return; } state.scan = null; go('scan'); }, 1100);
  };
  const typed = (how) => { const was = shown; paint(); wrong(input, ''); if (shown.length === 6 && (shown !== was || how !== 'insertText')) submit(); };
  input.oninput = (e) => typed(e.inputType);
  input.onpaste = (e) => { const d = digits(e.clipboardData?.getData('text') || ''); if (d.length < 6) return; e.preventDefault(); input.value = d; typed('insertFromPaste'); };
  $('#f').onsubmit = (e) => { e.preventDefault(); submit(); };
  $('#again').onclick = async () => {
    wrong(input, '');
    const r = await press($('#again'), 'Sending…', () => post('/api/signin/code', { email }));
    if (!r) return;
    const { ok, d } = r;
    hold($('#again'), d.retryIn);
    if (ok) { $('#hint').innerHTML = `New code sent to <b>${esc(email)}</b>`; input.value = d.devCode || ''; paint(); } else if (!d.wait) wrong(null, d.error || WRONG);
    input.focus();
  };
  $('#other').onclick = () => {
    over = true;
    if (tries.length) state.leaving = Promise.all([state.leaving, ...tries]).then(([, ...all]) => (all.some((r) => r.ok) ? undoSignIn(email) : null)).catch(() => {});
    connectFirst(email);
  };
}

function moveFirst() {
  $('#steps').hidden = true;
  $('#app').innerHTML = `<section class="screen center">
    <div class="ring full"><div>${logo(36)}</div></div>
    <h1>Move Puddle to Applications</h1>
    <p class="hint" id="hint">Puddle keeps counting from Applications, even with this window closed.</p>
    <div class="go"><button class="next" id="next" type="button">Move to Applications</button></div>
  </section>`;
  $('#next').onclick = (e) => { e.target.disabled = true; e.target.textContent = 'Moving…'; native('move_to_applications'); };
  window.puddleNative = (r) => {
    if (r.native !== 'move' || r.ok) return;
    $('#hint').textContent = 'Puddle couldn’t move itself. Drag it into Applications, then open it from there.';
    const b = $('#next'); b.disabled = false; b.textContent = 'Quit Puddle'; b.onclick = () => native('quit');
  };
}

function handOff(sharing = false) {
  const orange = document.body.classList.contains('celebrate');
  $('#app').innerHTML = `<section class="screen center${orange ? ' allset handoff' : ''}">
    <div class="ring full"><div>${orange ? '<svg viewBox="0 0 52 52" width="42" height="42" aria-hidden="true"><path class="check done" d="M14 27l8 8 16-18"/></svg>' : logo(36)}</div></div>
    <h1>${sharing ? 'Opening Me' : 'Here’s you'}</h1>
    <p class="hint">${sharing ? 'Make your link there.' : 'Opening your dashboard. Puddle stays in the menu bar: click ✱ any time.'}</p>
    ${orange ? '<div class="wait-dots" aria-hidden="true"><i></i><i></i><i></i></div>' : ''}
  </section>`;
  if (orange) setTimeout(() => {
    const r = $('.handoff .ring')?.getBoundingClientRect(), cheer = $('.cheer');
    if (!r || !cheer) return;
    const at = `at ${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    cheer.classList.add('leave');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) cheer.animate([{ clipPath: `circle(150vmax ${at})` }, { clipPath: `circle(0px ${at})` }], { duration: 550, easing: 'cubic-bezier(.7, 0, .3, 1)', fill: 'forwards' });
  }, 950);
  setTimeout(() => { document.body.classList.add('leaving'); native('onboarding_done'); }, 1500);
}

const ME = `http://127.0.0.1:${Number(location.port) + 1}/`;

async function menubar() {
  if (state.step !== 'menubar') return;
  $('#app').innerHTML = `<div class="desk"><div class="menubar"><span class="jicon">${LOGO}</span><span>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
    <iframe class="desk-pop" src="${ME}popover" title="Puddle in the menu bar"></iframe></div>`;
}

function sure(btn, text) {
  if (btn.dataset.armed) { delete btn.dataset.armed; clearTimeout(btn._t); return true; }
  const was = btn.textContent; btn.dataset.armed = '1'; btn.textContent = text; btn.classList.add('armed');
  btn._t = setTimeout(() => { delete btn.dataset.armed; btn.textContent = was; btn.classList.remove('armed'); }, 4000);
  return false;
}

async function useInvite(link) {
  const r = await post('/api/invite/use', { link });
  if (!r.ok || r.status === 202) return r;
  if (!state.scan) await load(); else await loadInvite();
  return state.invite?.real ? r : { ...r, ok: false };
}
function joinTeam(link, r, fail) {
  if (!r.ok) return fail(r.d.error || (r.status ? 'That invite didn\'t work.' : WRONG));
  if (r.status === 202) { state.link = link; connectFirst(); $('h1').textContent = 'Sign in to join your team';
    const solo = $('#solo'); solo.textContent = 'Not now'; solo.onclick = () => { location.href = `http://127.0.0.1:${Number(location.port) + 1}/mac`; };
    return; }
  go('team');
}
async function openInvite(link) {
  $('#steps').hidden = true;
  signing('<h1>Joining…</h1>', ' brief');
  for (let wait = 1000; ; wait = Math.min(wait * 2, 30_000)) {
    const r = await inTime(useInvite(link));
    if (r.status) return joinTeam(link, r, (m) => { location.href = `http://127.0.0.1:${Number(location.port) + 1}/mac?err=${encodeURIComponent(m)}`; });
    await new Promise((ok) => setTimeout(ok, wait));
  }
}

const realAccounts = () => state.scan.accounts.filter((a) => Object.keys(a.surfaces || {}).length);

function settingsScreen() { location.href = `http://127.0.0.1:${Number(location.port) + 1}/mac`; }

function tap(el) { el.classList.remove('pop-anim'); void el.offsetWidth; el.classList.add('pop-anim'); }
function toggle(e, map) {
  const b = e.target.closest('.pick'); if (!b) return;
  map[b.dataset.key] = !map[b.dataset.key];
  b.classList.toggle('on', map[b.dataset.key]); b.setAttribute('aria-checked', map[b.dataset.key]); tap(b);
}

document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go); });
const meUrl = (path) => `http://127.0.0.1:${Number(location.port) + 1}${path}`;
async function teamIntro() {
  $('#steps').hidden = true;
  const st = await fetch('/api/status').then((r) => r.json()).catch(() => ({}));
  if (st.connected) { location.href = meUrl('/go?to=' + encodeURIComponent('/team/new')); return; }
  signing(`<h1>Build with your team</h1>
    <p class="hint">See who's working right now, on which project, and who's close to a limit. Free during the beta.</p>
    <button class="next" id="start" type="button">Start a team</button>
    <form id="j" class="join"><input id="link" type="url" inputmode="url" enterkeyhint="go" placeholder="Invite link" aria-label="Invite link" aria-describedby="err" autocomplete="off" spellcheck="false">
      <button class="next soft" id="join" disabled>Join</button></form>
    <p class="err" id="err" role="alert"></p>
    <button class="linkish" id="back" type="button">Not now</button>`, ' brief');
  const link = $('#link');
  const join = $('#join'), ready = () => { if (!join.hasAttribute('aria-busy')) join.disabled = !link.value.trim(); };
  link.oninput = () => { ready(); wrong(link, ''); };
  $('#j').onsubmit = async (e) => {
    e.preventDefault();
    const v = link.value.trim(); if (!v || join.disabled) return;
    wrong(link, '');
    const r = await press(join, 'Joining…', () => useInvite(v));
    if (!r) return;
    ready(); joinTeam(v, r, (m) => wrong(link, m));
  };
  $('#start').onclick = () => {
    state.after = 'team'; connectFirst();
    $('h1').textContent = 'Sign in to start a team';
    const solo = $('#solo'); solo.textContent = 'Back'; solo.onclick = teamIntro;
  };
  $('#back').onclick = () => { location.href = meUrl('/'); };
}

const REMOVE_STEPS = { agents: 'Put back Claude Code and Codex settings', key: 'Sign this Mac out', background: 'Turn off background counting',
  helper: 'Stop Puddle’s helper', login: 'Stop opening at login', history: 'Delete the history on this Mac' };

function removeScreen() {
  $('#steps').hidden = true;
  const forget = { history: false };
  $('#app').innerHTML = `<section class="screen center">
    <div class="ring full"><div>${logo(36)}</div></div>
    <h1>Remove Puddle from this Mac?</h1>
    <p class="hint">Claude Code and Codex go back to how they were, this Mac signs out, and Puddle moves to the Bin.</p>
    <p class="hint small">Your teams keep what was already shared.</p>
    <div class="list keep-or-forget" id="forget">${pick({ key: 'history', on: false, ico: '', title: 'Also delete my history on this Mac' })}</div>
    <div class="go"><button class="next" id="next" type="button">Remove Puddle</button></div>
    <button class="linkish" id="cancel" type="button">Cancel</button>
  </section>`;
  $('#forget').onclick = (e) => toggle(e, forget);
  $('#cancel').onclick = () => native('close_main');
  const failed = (steps, retry, anyway) => {
    $('#app').innerHTML = `<section class="screen center">
      <div class="ring full"><div>${logo(36)}</div></div>
      <h1>Puddle isn’t fully removed</h1>
      <ul class="hint failed-steps">${Object.entries(steps).filter(([, ok]) => !ok).map(([k]) => `<li>${esc(REMOVE_STEPS[k] || k)} didn’t finish</li>`).join('')}</ul>
      <div class="go"><button class="next" id="again" type="button">Try again</button></div>
      ${anyway ? '<button class="linkish" id="anyway" type="button">Remove anyway</button>' : ''}
    </section>`;
    $('#again').onclick = retry;
    if (anyway) $('#anyway').onclick = anyway;
  };
  const finish = () => {
    window.puddleNative = (r) => {
      if (r.native !== 'uninstall') return;
      if (!r.ok) return failed(r.steps || {}, finish);
      $('#app').innerHTML = `<section class="screen center">
        <div class="ring full"><div><span class="big-check" aria-hidden="true"></span></div></div>
        <h1>Puddle is removed</h1>
        <p class="hint">${forget.history ? 'Its history on this Mac is deleted too.' : 'Your history on this Mac stays.'}</p>
      </section>`;
      setTimeout(() => native('uninstall_finish'), 2400);
    };
    native(`uninstall${forget.history ? '?history=1' : ''}`);
  };
  const start = async () => {
    const b = $('#next'); if (b) { b.disabled = true; b.textContent = 'Removing…'; }
    const r = await fetch('/api/remove', { method: 'POST', headers: { 'x-puddle': '1' } }).catch(() => null);
    const d = r?.ok ? await r.json().catch(() => null) : null;
    if (!d) return failed({ agents: false }, start);
    if (!d.ok) return failed(d.steps, start, d.steps.agents ? finish : null);
    finish();
  };
  $('#next').onclick = start;
}

async function resetOnboarding() {
  await fetch('/api/choices', { method: 'DELETE', headers: { 'x-puddle': '1' } });
  Object.assign(state, { scan: null, team: {}, track: {}, teamRows: null, nudged: new Set() });
  go('scan');
}

if (params.has('join')) { const code = params.get('join'); history.replaceState(null, '', '/?app'); openInvite(code); }
else if (params.has('pair')) pairing();
else if (params.has('move')) { history.replaceState(null, '', '/?app'); moveFirst(); }
else if (params.has('remove')) { history.replaceState(null, '', MODE === 'app' ? '/?app' : '/'); removeScreen(); }
else if (params.has('reset')) { history.replaceState(null, '', MODE === 'app' ? '/?app' : '/'); resetOnboarding(); }
else if (params.has('settings')) { history.replaceState(null, '', '/?app'); load().then(settingsScreen); }
else if (params.has('team')) { history.replaceState(null, '', '/?app'); teamIntro(); }
else if (MODE === 'app') Promise.all([fetch('/api/status').then((r) => r.json()).catch(() => ({})), fetch('/api/choices').then((r) => r.json()).catch(() => ({}))])
  .then(([st, saved]) => { if (!st.connected && !st.service) state.solo = true;
    return st.translocated || st.place === 'temporary' ? moveFirst() : st.connected || state.solo || saved.solo ? go('scan') : connectFirst(); });
else go('scan');
