import '/fmt.js';
import '/person.js';
import '/me/picks.js';

const { clock: hm, esc } = globalThis.PuddleFmt;

const $ = (s) => document.querySelector(s);
const inApp = new URLSearchParams(location.search).has('app');
const act = (cmd, fallback) => { if (inApp) location.href = '/__joule/' + cmd; else if (fallback) window.open(fallback, '_blank'); };
const LIMIT = 20_000;
const j = (u) => fetch(u, { signal: AbortSignal.timeout(LIMIT) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const tz = () => -new Date().getTimezoneOffset();
const svg = (body, w = 16) => `<svg viewBox="0 0 20 20" width="${w}" height="${w}" fill="currentColor" aria-hidden="true">${body}</svg>`;
const I = {
  me: svg('<circle cx="10" cy="6.6" r="3.6"/><path d="M3 17.2c.6-3.7 3.4-5.6 7-5.6s6.4 1.9 7 5.6c.1.6-.3 1-.9 1H3.9c-.6 0-1-.4-.9-1Z" opacity=".55"/>'),
  team: svg('<rect x="2" y="2" width="7" height="7" rx="2.2"/><rect x="11" y="2" width="7" height="7" rx="2.2" opacity=".55"/><rect x="2" y="11" width="7" height="7" rx="2.2" opacity=".55"/><rect x="11" y="11" width="7" height="7" rx="2.2" opacity=".3"/>'),
  gear: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<rect x="9.9" y="1.4" width="4.2" height="5.2" rx="1.6" transform="rotate(${a} 12 12)"/>`).join('') + '<path fill-rule="evenodd" d="M12 4.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15Zm0 4.4a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2Z"/></svg>',
  report: svg('<path d="M3 4.5A2.5 2.5 0 0 1 5.5 2h9A2.5 2.5 0 0 1 17 4.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-4 3.5V14a2 2 0 0 1-2-2Z" opacity=".55"/><rect x="9" y="4.6" width="2" height="5" rx="1"/><circle cx="10" cy="11.6" r="1.1"/>'),
  update: svg('<circle cx="10" cy="10" r="8" opacity=".3"/><path d="M10 4.6v7.2M6.8 8.8 10 12l3.2-3.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="6" y="14" width="8" height="2" rx="1"/>'),
  quit: svg('<rect x="9" y="2" width="2.2" height="8" rx="1.1"/><path d="M6 5.2a6.4 6.4 0 1 0 8.2 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity=".55"/>'),
};

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') act('hide_popover');
  if (e.metaKey && e.key === ',') { e.preventDefault(); $('#settings')?.click(); }
  if (e.metaKey && e.key.toLowerCase() === 'q') { e.preventDefault(); act('quit'); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const rows = [...document.querySelectorAll('.pm-row:not([aria-disabled="true"]), .pm-pgb:not(:disabled)')], i = rows.indexOf(document.activeElement);
    rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1) + (i < 0 && e.key === 'ArrowUp' ? 1 : 0)) % rows.length]?.focus();
    e.preventDefault();
  }
  if (e.key === 'Enter' && document.activeElement?.matches('.pm-row, .pm-pgb')) { e.preventDefault(); document.activeElement.click(); }
});

let asked = 0;
const fit = () => {
  if (!inApp) return;
  const h = Math.ceil($('#pp').getBoundingClientRect().height + 28);
  if (Math.abs(h - asked) < 2) return;
  asked = h; location.href = `/__joule/popover_h_${h}`;
};
if (inApp) document.documentElement.classList.add('pp-fit');

const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const sevenFrom = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 6); return d.getTime(); };
const weekBars = (time) => {
  const got = new Map((time?.people?.[0]?.work?.days || []).map(([d, , you]) => [d, you])), start = sevenFrom();
  const days = Array.from({ length: 7 }, (_, i) => { const t = new Date(start); t.setDate(t.getDate() + i); const k = dayKey(t); return { k, m: got.get(k) || 0, today: i === 6, label: t.toLocaleDateString(undefined, { weekday: 'short' }) }; });
  return `<span class="pm-week" title="${days.map((d) => `${d.label} ${hm(d.m)}`).join(' · ')}">${days.map((d) => `<i class="${d.today ? 'today' : !d.m ? 'z' : ''}" style="height:${d.m ? Math.max(18, Math.min(100, (d.m / 480) * 100)) : 18}%"></i>`).join('')}</span><small class="pm-per">7D</small>`;
};
const picks = globalThis.PuddlePicks.make({ box: '#picks', count: '#pick-n', drawn: fit });
const picker = (s) => {
  if (!s?.projects?.length) return '';
  const t = s.totals, rows = picks.rows();
  return `<div class="pm-head" style="--n:3"><div><b>${t.releases}</b><span>Releases</span></div><div><b>${t.notes}</b><span>Notes</span></div><div><b>${t.ripples}</b><span>Ripples</span></div></div>
      ${rows ? `<div class="pm-lab"><span>Work listed on your Share page</span><span id="pick-n">${picks.label()}</span></div>
      <div id="picks">${rows}</div>` : ''}
      <div class="pm-sep"></div>`;
};
const row = (id, icon, label, val = '', extra = '') => `<button type="button" class="pm-row" id="${id}"${extra}>${icon}<span class="pm-l">${label}</span><span class="pm-v">${val}</span></button>`;

let busy = false, lastTime = null;
async function draw() {
  if (busy) return; busy = true;
  try {
    j('/api/me/colour').then((c) => { if (globalThis.PuddleColour?.isColour(c?.colour)) globalThis.PuddleColour.accent(c.colour); });
    j(`/api/card/time?tz=${tz()}&from=${sevenFrom()}`).then((x) => { if (x) { lastTime = x; const v = $('#me .pm-v'); if (v) v.innerHTML = weekBars(x); } });
    const [t, pop, lim, sh] = await Promise.all([j(`/api/today?tz=${tz()}`), j('/api/popover'), j('/api/card/limits'), j('/api/reports/share')]);
    picks.set(sh);
    if (!t) { if (!$('#pp').children.length) $('#pp').innerHTML = '<p class="pm-wait">Puddle is starting…</p>'; return; }
    const today = t.person?.today?.you ?? 0, week = t.weekMinutes ?? 0;
    const pct = lim?.people?.[0]?.week_pct;
    const stats = [[hm(today), 'Today'], [hm(week), '7D']].concat(pct == null ? [] : [[`${Math.round(pct)}%`, 'Limit 7D', pct >= 95 ? ' class="hot"' : '']]);
    const u = pop?.update, off = !navigator.onLine;
    const team = pop?.connected ? row('team', I.team, esc(pop.team || 'Team'), 'Team', off ? ' aria-disabled="true" title="Needs an internet connection"' : '')
      : pop?.website ? row('team', I.team, 'Sign in', 'Team') : '';
    $('#pp').innerHTML = `
      <div class="pm-head" style="--n:${stats.length}">${stats.map(([v, l, c = '']) => `<div${c}><b>${v}</b><span>${l}</span></div>`).join('')}</div>
      ${picker(sh)}
      ${row('me', I.me, 'Me', lastTime ? weekBars(lastTime) : '')}
      ${team}
      ${u?.available ? `<div class="pm-sep"></div>${u.status === 'installing' ? row('upd', I.update, 'Installing update…', '', ' aria-disabled="true"') : row('upd', I.update, 'Install update', esc(u.latest || ''))}` : ''}
      <div class="pm-sep"></div>
      ${row('settings', I.gear, 'Settings…', '<kbd>⌘,</kbd>')}
      ${row('report', I.report, 'Report a problem…')}
      ${row('quit', I.quit, 'Quit Puddle', '<kbd>⌘Q</kbd>')}`;
    fit();
    $('#me').onclick = () => act('open_me', '/');
    if ($('#team')) $('#team').onclick = (e) => { if (e.currentTarget.getAttribute('aria-disabled') === 'true') return; act(pop.connected ? 'open_dashboard' : 'open_settings', pop.connected ? '/go?to=team' : null); };
    $('#settings').onclick = () => act(pop?.connected ? 'open_account' : 'open_settings', '/mac');
    $('#report').onclick = () => act('open_report', '/mac#report');
    $('#quit').onclick = () => act('quit');
    picks.wire();
    if ($('#upd') && u.status !== 'installing') $('#upd').onclick = async () => { await fetch('/api/update/install', { method: 'POST', headers: { 'x-puddle': '1' } }).catch(() => {}); draw(); setTimeout(draw, 4000); };
  } finally { busy = false; }
}
draw();
setInterval(() => { if (document.visibilityState === 'visible') draw(); }, 30_000);

const ORANGE = '#eb6834', GREY = '#8e8e93';
const PULSE = [1, 0.35];
let sent = '';
function frame(text, byHour, kind, dark, nowI, glow, dot) {
  const S = 2, H = 18, font = `500 ${13 * S}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  x.font = font;
  const tw = Math.ceil(x.measureText(text).width / S);
  const W = tw + (dot ? 7 : 2);
  c.width = W * S; c.height = H * S;
  const ink = dark ? '#ffffff' : '#000000';
  const base = kind === 'off' ? GREY : ink;
  x.scale(S, S);
  x.globalAlpha = kind === 'away' ? 0.6 : kind === 'off' ? 0.9 : dark ? 1 : 0.85;
  x.font = font.replace(`${13 * S}px`, '13px'); x.fillStyle = base; x.textBaseline = 'alphabetic';
  x.fillText(text, 1, 12);
  const slot = tw / 24;
  byHour.forEach((m, i) => {
    const on = m > 0 || (kind === 'work' && i === nowI), h = on ? Math.max(1.2, Math.min(3.4, (m / 50) * 3.4)) : 0.8;
    const lit = kind === 'work' && i === nowI;
    x.save();
    if (lit) { x.globalAlpha = glow; x.fillStyle = ORANGE; }
    else { x.globalAlpha *= on ? 1 : 0.3; x.fillStyle = base; }
    const hh = lit ? Math.max(h, 2.4) : h;
    x.beginPath(); x.roundRect(1 + i * slot, H - 0.4 - hh, Math.max(0.6, slot * 0.7), hh, 0.4); x.fill();
    x.restore();
  });
  if (dot) { x.globalAlpha = 1; x.fillStyle = ORANGE; x.beginPath(); x.arc(tw + 4.2, 3.6, 2.4, 0, Math.PI * 2); x.fill(); }
  return c.toDataURL('image/png').split(',')[1].replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
let rep = null, rolled = '', lastDark = null;
const fresh = () => Boolean(rep?.fresh);
window.trayTick = async (dark) => {
  lastDark = dark;
  const [t, L] = await Promise.all([j(`/api/today?tz=${tz()}`), j('/api/reports/latest')]);
  if (L) rep = L;
  const p = t?.person;
  if (p) {
    const kind = globalThis.TeamCards?.presence(p).kind || 'off', dot = fresh();
    const text = hm(p.today?.you ?? 0), byHour = p.today?.youByHour || t.byHour || [], nowI = new Date().getHours();
    const key = [dark, kind, text, nowI, byHour.join(), dot].join('|');
    if (key !== sent) {
      const frames = kind === 'work' ? PULSE.map((g) => frame(text, byHour, kind, dark, nowI, g, dot)) : [frame(text, byHour, kind, dark, nowI, 1, dot)];
      sent = key;
      if (inApp) location.href = `/__joule/tray_${frames.join('.')}`;
    }
  }
  if (inApp && fresh() && rolled !== rep.latest) {
    rolled = rep.latest;
    await draw();
    setTimeout(() => act('show_popover'), 300);
  }
};
let marking = false;
const opened = () => {
  if (!inApp || !fresh() || marking) return;
  marking = true;
  const pp = $('#pp');
  pp.classList.remove('pp-roll'); void pp.offsetWidth; pp.classList.add('pp-roll');
  fetch('/api/reports/shown', { method: 'POST', headers: { 'x-puddle': '1', 'content-type': 'application/json' }, body: JSON.stringify({ id: rep.latest }) })
    .then((r) => (r.ok ? r.json() : null)).then((x) => { if (x) { rep = x; if (lastDark != null) window.trayTick(lastDark); } }).catch(() => {}).finally(() => { marking = false; });
};
window.puddleRefresh = () => { picks.reset(); opened(); return draw(); };
addEventListener('focus', opened);
$('#pp').addEventListener('animationend', (e) => { if (e.animationName === 'pm-roll') e.currentTarget.classList.remove('pp-roll'); });
