(async () => {
  const $ = (s) => document.querySelector(s);
  const { esc } = globalThis.PuddleFmt;
  const site = (to) => `/go?to=${encodeURIComponent(to)}`;
  const app = `http://127.0.0.1:${Number(location.port) - 1}/?app`;
  const srow = (title, sub, acts = '') => `<div class="srow"><div class="txt"><b>${title}</b>${sub ? `<span class="muted">${sub}</span>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
  const shares = () => fetch('/api/reports/share', { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const picks = globalThis.PuddlePicks.make({ box: '#share-picks', count: '#share-n', all: true });
  const [mac, nav, presence, listed] = await Promise.all([fetch('/api/mac').then((r) => r.json()).catch(() => ({ accounts: [] })),
    fetch('/api/site-nav').then((r) => r.json()).catch(() => ({ teams: [] })), fetch('/api/presence').then((r) => r.json()).catch(() => null), shares()]);
  const teams = mac.connected ? nav.teams || [] : [];

  globalThis.PuddleBar?.nav(mac.connected ? nav : { teams: [], signedOut: true });
  $('#rail').innerHTML = `<h3>Settings</h3>${mac.connected ? `<a href="${site('/settings')}">Account</a><a href="${site('/settings/sharing')}">Sharing</a>` : ''}<a class="on" aria-current="page">This Mac</a>
    ${mac.connected ? `<small>Teams</small>${teams.map((t) => `<a href="${site(`/settings/team/${t.id}`)}">${esc(t.name)}<span class="role">${t.owner ? 'owner' : 'member'}</span></a>`).join('')}
    <a href="${site('/team/new')}" class="new">+ New team</a>` : ''}`;

  function presenceSay(p) {
    const what = 'Your time counts the minutes you were at the keyboard between an answer and your next prompt';
    return p.team && !p.set ? `${what}. On for teams` : what;
  }
  const who = (a) => (a.kind === 'unknown' ? 'Other account' : `${esc(a.org || a.plan || '')} · ${a.kind === 'work' ? 'work' : a.kind === 'personal' ? 'personal' : 'API'}`);
  const ico = (tool) => { const a = globalThis.PuddleAgents?.agent(tool); return a ? `<span class="ico ${a.ico}">${a.letter}</span>` : ''; };
  const listing = (s) => {
    picks.set(s);
    return s?.projects?.length ? `<h2 class="pm-h2" id="share"><span>Work listed on your Share page</span><span id="share-n">${picks.label()}</span></h2>
    <section class="card"><div class="pm-all" role="group" aria-labelledby="share"><div class="pm-cols" aria-hidden="true"><span>Releases</span><span>Notes</span><span>Ripples</span></div><div id="share-picks">${picks.rows()}</div></div></section>` : '';
  };
  $('#mac').innerHTML = `<div class="head"><h1>This Mac</h1></div>
    <section class="card">${mac.connected
      ? srow('Puddle on this Mac', `Signed in as ${esc(mac.email || 'you')}. Your work reaches your teams from here. Sign out in <a href="${site('/settings')}">Account</a>.`)
      : mac.website === false ? srow('Puddle on this Mac', 'Built without a website: Puddle counts on this Mac only')
      : srow('Puddle on this Mac', 'Not signed in: Puddle counts on this Mac only', `<a class="btn2" href="${app}">Sign in</a>`)}</section>
    <h2>What Puddle counts</h2>
    <section class="card">${(mac.accounts || []).map((a) => `<div class="srow"><div class="txt mac-acct">${ico(a.tool)}<span><b>${esc(globalThis.PuddleAgents?.agent(a.tool)?.short || a.tool)}</b><span class="muted">${who(a)}</span></span></div></div>`).join('')
      || srow('Nothing yet', 'No Claude Code or Codex use found on this Mac yet')}</section>
    <p class="muted small">Claude Code and Codex on this Mac. Chats and Cowork in the Claude app aren't counted.</p>
    ${presence ? `<h2>Work time</h2>
    <section class="card"><label class="srow switch"><div class="txt"><b>Record work time more accurately</b><span class="muted" id="pres-say">${presenceSay(presence)}</span></div>
      <div class="acts"><input type="checkbox" class="toggle" id="pres" ${presence.on ? 'checked' : ''} aria-label="Record work time more accurately"></div></label></section>` : ''}
    <div class="pm-listing" id="listing">${listing(listed)}</div>
    ${mac.connected ? `<h2>Join a team</h2>
    <section class="card"><form class="srow" id="join"><div class="txt"><b>Invite link</b><span class="muted">Paste the link you were sent; the team then sees your time, tokens, tools and projects, your earlier work included</span></div>
      <div class="acts"><input type="text" id="link" placeholder="https://…/join/…" autocomplete="off" required><button class="btn2">Join</button></div></form></section>
    <p class="err" id="join-err">${esc(new URLSearchParams(location.search).get('err') || '')}</p>` : ''}
    <h2>Updates</h2>
    <section class="card"><div class="srow" id="upd-row"><div class="txt"><b>Puddle ${esc((mac.version || 'from source').replace(/-(\d+)$/, ' ($1)'))}</b><span class="muted" id="upd-say">Puddle checks for a new version every 15 minutes</span></div>
      <div class="acts"><button type="button" class="btn2 ghost" id="upd-check">Check for updates</button></div></div></section>
    <h2 id="report">Report a problem</h2>
    <section class="card rp"><form id="rp-form">
      <label class="rp-l">What happened?<textarea id="rp-msg" maxlength="2000" rows="3"></textarea></label>
      ${mac.connected ? '' : '<label class="rp-l">Your email, if you want an answer <span class="muted">(optional)</span><input type="email" id="rp-email" maxlength="200" autocomplete="email"></label>'}
      <div class="srow"><p class="muted txt" id="rp-say" role="status"></p><div class="acts"><button class="btn2" id="rp-send" disabled>Send</button></div></div>
    </form></section>`;
  $('#mac').setAttribute('aria-busy', 'false');
  picks.wire();
  if (location.hash === '#share') $('#share')?.scrollIntoView({ block: 'start' });
  addEventListener('focus', async () => {
    const s = await shares();
    if (!s || picks.saving()) return;
    if ($('#share-picks') && s.projects.length) { picks.set(s); picks.redraw(); } else { $('#listing').innerHTML = listing(s); picks.wire(); }
  });
  const LIMIT = 35_000;
  $('#pres')?.addEventListener('change', async (e) => {
    const box = e.currentTarget; box.disabled = true;
    const p = await fetch('/api/presence', { method: 'POST', headers: { 'x-puddle': '1', 'content-type': 'application/json' }, body: JSON.stringify({ on: box.checked }), signal: AbortSignal.timeout(LIMIT) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (p) { box.checked = p.on; $('#pres-say').textContent = presenceSay(p); } else box.checked = !box.checked;
    box.disabled = false;
  });
  const post = (u) => fetch(u, { method: 'POST', headers: { 'x-puddle': '1' }, signal: AbortSignal.timeout(LIMIT) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const showUpdate = (u, asked) => {
    const say = $('#upd-say'), acts = $('#upd-row .acts');
    if (!u) { say.textContent = 'Could not reach the update server. Try again in a moment.'; return; }
    if (u.status === 'installing' || u.status === 'restarting') { say.textContent = 'Installing. Puddle restarts in a moment.'; acts.innerHTML = ''; return; }
    if (u.available) {
      say.textContent = `Puddle ${u.latest} is ready. Installing takes a minute and Puddle restarts by itself.`;
      acts.innerHTML = '<button type="button" class="btn2" id="upd-install">Install</button>';
      $('#upd-install').onclick = async () => { showUpdate({ ...u, status: 'installing' }); await post('/api/update/install'); };
      return;
    }
    say.textContent = asked ? `You have the newest Puddle. Checked just now.` : u.checked ? `You have the newest Puddle. Checked ${new Date(u.checked).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'Puddle checks for a new version every 15 minutes';
  };
  fetch('/api/popover').then((r) => r.json()).then((p) => p?.update && showUpdate(p.update, false)).catch(() => {});
  $('#upd-check').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Checking…'; showUpdate(await post('/api/update/check'), true); b.disabled = false; b.textContent = 'Check for updates'; };
  const local = (u, b) => fetch(u, { method: 'POST', headers: { 'x-claude-usage': '1', 'content-type': 'application/json' }, body: JSON.stringify(b || {}), signal: AbortSignal.timeout(LIMIT) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const ready = () => { const b = $('#rp-send'); if (b.hasAttribute('aria-busy')) return; b.disabled = !$('#rp-msg').value.trim(); b.textContent = 'Send'; };
  $('#rp-msg').addEventListener('input', ready); ready();
  $('#rp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('#rp-send'), say = $('#rp-say'), message = $('#rp-msg').value.trim();
    if (!message || b.disabled) return;
    b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Sending…'; say.textContent = '';
    const r = await local('/api/report/send', { message, email: $('#rp-email')?.value || '' });
    b.removeAttribute('aria-busy');
    if (r?.status === 200) { say.textContent = `Thank you! Sent as ${r.id || 'a report'}.`; b.textContent = 'Sent'; }
    else { say.textContent = r?.status === 429 ? 'You sent a few already. Try again later.' : 'That didn\'t go through. Try again in a moment.'; b.disabled = false; b.textContent = 'Send'; }
  });
  if (location.hash === '#report') { $('#report').scrollIntoView(); $('#rp-msg').focus(); }
  $('#join')?.addEventListener('submit', (e) => { e.preventDefault(); location.href = `${app}&join=${encodeURIComponent($('#link').value.trim())}`; });
})();
