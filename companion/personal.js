import { fromPuddle, localHost } from '../collector/env.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from '../collector/db.js';
import { parseFilters, planNow } from '../collector/queries.js';
import { makeBackfill, LOG_FOLDERS } from '../collector/backfill.js';
import { backfillThread } from '../collector/backfill-thread.js';
import { makeLogWatch, makePacer } from '../collector/log-watch.js';
import { meThread } from './me-thread.js';
import { watchLocks } from '../collector/lock-watch.js';
import { themeRoute, readTheme } from './theme.js';
import { startPresence, presenceRoute, presenceTable } from './presence.js';
import { sameKey } from './forwarder.js';
import { currentBuilt } from './update.js';
import { bundleOf } from './place.js';
import { said } from '../collector/scrub.js';
import { makeAssets, TYPES as MIME } from '../collector/assets.js';
import { pictures, imageHeaders, IMAGE_FILE } from '../collector/images.js';
import reportTool from '../plugin/bin/report.cjs';
import { localReports, localIndex, lastReport, reportFiles } from '../collector/local-reports.js';
import { ROWS, LINES, upTo, weekOf } from '../collector/public/report-index.js';
import { shareChoices, untickTimes, setShareChoice, sharePicker, projectsOf, latestReport, reportState, setReportShown } from '../collector/share-choices.js';

const COUNTED = /^\/api\/(card\/[a-z]+|work\/(tree|series|tools|explain|open)|reports\/index)$/;
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'collector', 'public');
const ME = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public', 'me');
export const localAssets = (...roots) => makeAssets({ roots: [...roots, ['/me/', ME], ['/', PUBLIC]] });

export const KEY_FILE = 'local-key';
const peers = new WeakMap();
export const sameUser = (req) => {
  const s = req.socket, port = s?.remotePort;
  if (!port) return Promise.resolve(false);
  if (!peers.has(s)) peers.set(s, new Promise((ok) => execFile('/usr/sbin/lsof', ['-nP', '-a', '-u', String(process.getuid()), `-iTCP:${port}`, '-Fn'], { timeout: 3000 },
    (_, out) => ok(String(out || '').split('\n').includes(`n127.0.0.1:${port}->127.0.0.1:${s.localPort}`)))));
  return peers.get(s);
};

export function makeAccess({ dir, port = 4600, scheme = 'puddle', built = currentBuilt(), bundle = bundleOf(), mine = sameUser, log = () => {} }) {
  const key = 'pk_' + randomBytes(32).toString('base64url'), file = path.join(dir, KEY_FILE), cookie = `puddle-${port}`;
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8').trim(); } catch { return ''; } };
  const has = (req) => sameKey(req.headers.authorization, key) || String(req.headers.cookie || '').split(/;\s*/).some((c) => c.startsWith(`${cookie}=`) && sameKey(c.slice(cookie.length + 1), key));
  const olderApp = () => Boolean(bundle && built) && Number(read('started-build')) !== built;
  return {
    key, cookie, scheme, guards: (p) => p.startsWith('/api/') || p === '/go',
    allows: async (req) => has(req) || (olderApp() && await mine(req)),
    publish() {
      const tmp = `${file}.${process.pid}`;
      try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700); fs.rmSync(tmp, { force: true }); fs.writeFileSync(tmp, key, { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, file); } catch (e) { log(`local key: ${e.message}`); }
    },
    forget() { if (read(KEY_FILE) === key) fs.rmSync(file, { force: true }); },
  };
}

export function safeHeaders(res, { frames = '', framedBy = '' } = {}) {
  const nonce = randomBytes(16).toString('base64');
  res.setHeader('x-content-type-options', 'nosniff');
  if (!framedBy) res.setHeader('x-frame-options', 'DENY');
  res.setHeader('content-security-policy', `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self' ${frames}; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${framedBy || "'none'"}`);
  return nonce;
}

export const localPage = (html, nonce, scheme = 'puddle', assets = localAssets()) => {
  const s = assets.page(html).replace(/<script(?![^>]*\ssrc=)/gi, `<script nonce="${nonce}"`), tag = `<script src="${assets.url('/me/local.js')}" data-scheme="${scheme}"></script>`;
  return /<head>/i.test(s) ? s.replace(/<head>/i, (m) => m + tag) : s.replace(/<!doctype html>/i, (m) => m + tag);
};

export const locked = (res, p, nonce, scheme) => {
  const head = { 'www-authenticate': 'Puddle', 'cache-control': 'no-store' };
  if (p !== '/go') { res.writeHead(401, { ...head, 'content-type': 'application/json' }); return res.end('{"error":"locked"}'); }
  res.writeHead(401, { ...head, 'content-type': MIME['.html'] });
  res.end(localPage('<!doctype html><html data-locked><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Puddle</title><style>html{background:#f7f2e9}@media (prefers-color-scheme:dark){html{background:#17151a}}</style></head><body></body></html>', nonce, scheme));
};

const PERF_KEYS = { t: 'number', view: 'string', run: 'string', kind: 'string', label: 'string', ms: 'number', kb: 'number', at: 'number', ttfb: 'number', from: 'string', crossed: 'boolean' };
export const PERF_MAX = 3 * 1024 * 1024;
const troubleOf = (e) => { const at = String(e?.stack || '').split(e?.message || '\n').at(-1).match(/^\s+at .*/m)?.[0] || ''; return said(e instanceof SyntaxError ? `${e.name}${at}` : `${e?.message || e}${at}`); };
async function perfRoute(req, res, home) {
  const origin = String(req.headers.origin || '');
  let service = ''; try { service = new URL(fs.readFileSync(path.join(home, 'url'), 'utf8').trim()).origin; } catch {}
  const ok = !origin || /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || (service && origin === service);
  let body = '';
  for await (const c of req) { body += c; if (body.length > 256_000) break; }
  if (ok && body.length <= 256_000) {
    try {
      const rows = (JSON.parse(body) || []).slice(0, 500).map((e) => Object.fromEntries(Object.entries(PERF_KEYS).filter(([k, ty]) => typeof e?.[k] === ty)
        .map(([k]) => [k, typeof e[k] === 'string' ? e[k].slice(0, 80) : e[k]])));
      const file = path.join(home, 'logs', 'perf.ndjson');
      fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
      try { if (fs.statSync(file).size >= PERF_MAX) fs.renameSync(file, file + '.1'); } catch {}
      fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
    } catch {  }
  }
  res.writeHead(204, ok && origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}); res.end();
}

export function readReports(home) {
  const dir = path.join(home, 'reports');
  const has = (f) => fs.existsSync(path.join(dir, f)), url = (f) => `/api/reports/icon/${f}`;
  const icon = (p) => {
    if (!p?.about || typeof p.about !== 'object') return p;
    const { icon: _, shots, iconSmall, shotsMeta, ...rest } = p.about;
    return { ...p, about: { ...rest, ...pictures(p.about, has, url) } };
  };
  return reportFiles(home).filter((x) => Array.isArray(x.report.projects)).map(({ id, report }) => ({ id, ...report, projects: report.projects.map(icon) }));
}

const HELPER_VERSION = (() => { try { return fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'VERSION'), 'utf8').trim() || null; } catch { return null; } })() || `dev-${Date.now()}`;

const START_WAIT = 15_000;
const READ_ALL = 5 * 60_000, READ_SOON = 2000, READ_SHARE = 0.03, READ_REST = 60_000, PING = 25_000, SLEPT = 30_000;
export function startPersonal({ home, port = 4601, log = () => {}, listen = true, share = null, shareNext = null, layout = null, colour = null, site = null, access = null, command = () => null, onError = () => {}, onData = () => {}, onRead = () => {}, gentle = null } = {}) {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const store = openDb(path.join(home, 'personal.db'), { wait: START_WAIT });
  for (const f of ['personal.db', 'personal.db-wal', 'personal.db-shm']) try { fs.chmodSync(path.join(home, f), 0o600); } catch {}
  watchLocks(store.db, { log, who: 'helper' });
  const clients = new Set();
  let pending = null;
  const notify = () => { try { onData(); } catch {} if (pending) return; pending = setTimeout(() => { pending = null; for (const r of clients) r.write(`event: update\ndata: ${Date.now()}\n\n`); }, 500); };
  presenceTable(store.db);
  const presence = listen ? startPresence({ dir: home, db: store.db, log }) : null;
  const local = makeBackfill(store.db, { home, notify, log });
  local.startup();
  store.db.exec('PRAGMA busy_timeout = 0');
  let settlesAt = null, moved = 0, beat = Date.now();
  const thread = backfillThread({ file: path.join(home, 'personal.db'), home, notify, log, ...(gentle ? { thread: gentle.thread } : {}), onStatus: (st) => {
    if (st.error) { onError('backfill'); logs.doubt(); }
    onRead(st);
    settlesAt = st.settlesAt ? Math.max(Date.now() + 1000, st.settlesAt + 500) : null;
    if (settlesAt) reads.want(settlesAt);
    reads.done(st.cpuMs);
  } });
  const backfill = { ...local, run: (o) => thread.run(o), status: () => thread.status() };
  const reads = makePacer({ soonMs: READ_SOON, share: READ_SHARE, mostMs: READ_REST, run: () => {
    const only = logs.take();
    if (!only || only.length) moved++;
    else if (!settlesAt || settlesAt > Date.now()) { if (settlesAt) reads.want(settlesAt); return false; }
    thread.run({ only });
  } });
  const logs = makeLogWatch({ folders: LOG_FOLDERS, onChange: () => reads.soon() });
  const readAll = () => { if (listen) logs.start(); logs.doubt(); reads.want(Date.now()); };
  const first = setTimeout(readAll, 50);
  const every = setInterval(readAll, READ_ALL);
  const ping = setInterval(() => {
    for (const r of clients) r.write(': ping\n\n');
    const t = Date.now(), slept = t - beat > PING + SLEPT; beat = t;
    if (slept) readAll();
  }, PING);
  for (const t of [every, ping]) t.unref?.();

  const me = meThread({ file: path.join(home, 'personal.db'), log });
  fs.rm(path.join(home, 'answers'), { recursive: true, force: true }, () => {});
  const todayData = (tz) => me.ask({ kind: 'today', tz });

  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const quick = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 5000).unref?.())]);
  const NO_NET = /^(ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH)$/;
  const reach = (p) => quick(p).then((r) => ({ r }), (e) => ({ why: NO_NET.test(String(e?.cause?.code || e?.code || '')) ? 'offline' : 'slow' }));
  let lastNav = null;
  const assets = localAssets();
  const trusted = (req) => req.method === 'POST' && req.headers['x-claude-usage'] === '1' && (!req.headers.origin || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin));

  const page = () => fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
    .replace('<body>', '<body class="hosted personal">')
    .replace(/<title>[^<]*<\/title>/, '<title>Puddle · Me</title><link rel="stylesheet" href="/me/me.css">')
    .replace('<h2 data-learn="card:team">Team</h2>', '<h2 data-learn="card:team">Me</h2>');

  const reportIndex = () => { setImmediate(() => { try { reportTool.heal(home); } catch {} }); return { ...localIndex(home, (f) => `/api/reports/icon/${f}`).index(), command: command() }; };
  const answer = async (u, told) => {
    if (u.pathname === '/api/reports/index') return [200, reportIndex()];
    const tz = Number(u.searchParams.get('tz')) || 0, work = u.pathname.startsWith('/api/work/'), name = u.pathname.slice(10);
    if (work) {
      const r = await me.ask({ kind: 'work', what: name, search: u.searchParams.toString(), tz, contexts: site?.contexts ? await site.contexts() : {} }, told);
      return r == null ? [404, { error: 'not found' }] : [200, r];
    }
    if (name === 'limits') { const pl = site?.plan ? planNow(Object.values(site.plan())) : null; return [200, { people: pl ? [{ user_key: null, plan: pl, five_pct: pl.five_pct, week_pct: pl.week_pct }] : [] }]; }
    const sp = new URLSearchParams(u.searchParams); sp.sort();
    const r = await me.ask({ kind: 'card', name, search: sp.toString(), tz, user: u.searchParams.get('user'), projects: name === 'lines' && site?.projects ? site.projects() : null, contexts: name === 'work' ? (site?.contexts ? await site.contexts() : {}) : null, reported: name === 'flags' ? lastReport(home) : undefined }, told);
    return r?.building ? [503, { building: true }] : r ? [200, r] : [404, { error: 'not found' }];
  };

  const server = http.createServer(async (req, res) => {
    const nonce = safeHeaders(res, req.url.split('?')[0] === '/popover' ? { framedBy: `http://127.0.0.1:${port - 1}` } : {});
    const html = (text) => { res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' }); return res.end(localPage(text, nonce, access?.scheme, assets)); };
    if (!localHost(req)) return json(res, 403, { error: 'forbidden' });
    const url = URL.parse(req.url, 'http://localhost');
    if (!url) return json(res, 400, { error: 'bad address' });
    const p = url.pathname;
    try {
      if (access?.guards(p) && !(await access.allows(req))) return locked(res, p, nonce, access.scheme);
      if (p === '/api/stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(`retry: 3000\n\nevent: version\ndata: ${HELPER_VERSION}\n\n`); clients.add(res); req.on('close', () => clients.delete(res)); return;
      }
      if (p === '/api/site-nav' || p === '/api/me/nav') {
        const { r, why } = site ? await reach(site.nav().then((x) => { if (x?.status === 200) lastNav = x.data; return x; })) : {};
        if (r?.status === 200) return json(res, 200, r.data);
        if (why && site?.mac?.().connected) return json(res, 200, { ...(lastNav || { teams: [] }), [why]: true });
        return json(res, 200, { teams: [], signedOut: true, signIn: site?.mac?.().website === false ? null : `http://127.0.0.1:${port - 1}/?app&team` });
      }
      if (p === '/signout') {
        return html(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Puddle</title><style>html{background:#f7f2e9}@media (prefers-color-scheme:dark){html{background:#17151a}}</style><body style="font-family:system-ui;padding:40px;color:#888">Signing out…<script>
fetch('/api/app-signout', { method: 'POST', headers: { 'x-puddle': '1' } }).then((r) => r.json()).then((d) => { location.href = d.next || '/'; });</script>`);
      }
      if (p === '/api/app-signout' && req.method === 'POST') {
        if (!fromPuddle(req) || !site?.signOut) return json(res, 403, { error: 'forbidden' });
        await site.signOut();
        return json(res, 200, { next: `http://127.0.0.1:${port - 1}/?app` });
      }
      if (/^\/__(joule|puddle)\//.test(p)) { res.writeHead(204); return res.end(); }
      if (p === '/api/reports' && req.method === 'GET') { json(res, 200, readReports(home)); reportTool.heal(home); return; }
      if (p === '/api/reports/card' && req.method === 'GET') { json(res, 200, { ...localReports(home, (f) => `/api/reports/icon/${f}`), command: command() }); reportTool.heal(home); return; }
      const part = req.method === 'GET' && p.match(/^\/api\/reports\/(index|strip|list|entries)$/)?.[1];
      if (part === 'index') return json(res, 200, reportIndex());
      if (part) {
        const mine = localIndex(home, (f) => `/api/reports/icon/${f}`), ask = url.searchParams;
        if (part === 'list') return json(res, 200, mine.list({ project: ask.get('project'), after: ask.get('after'), limit: upTo(ask.get('limit'), ROWS) }));
        if (part === 'strip') return json(res, 200, mine.strip({ from: weekOf(ask.get('from')), to: weekOf(ask.get('to')) }));
        if (part === 'entries') return json(res, 200, mine.entries({ project: ask.get('project'), tags: ask.getAll('tag').slice(0, ROWS), after: ask.get('after'), limit: upTo(ask.get('limit'), LINES) }));
      }
      if (p === '/api/reports/latest' && req.method === 'GET') { json(res, 200, reportState(home)); reportTool.heal(home); return; }
      if (p === '/api/reports/shown' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        let b = ''; for await (const c of req) { b += c; if (b.length > 1024) return json(res, 413, { error: 'too big' }); }
        const latest = latestReport(home);
        let id = null; try { id = JSON.parse(b || '{}').id; } catch {}
        if (latest && id === latest) setReportShown(home, latest);
        return json(res, 200, reportState(home));
      }
      if (p === '/api/reports/share') {
        if (req.method === 'POST') {
          if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
          let b = ''; for await (const c of req) { b += c; if (b.length > 4096) return json(res, 413, { error: 'too big' }); }
          let v = null; try { v = JSON.parse(b || '{}'); } catch {}
          if (typeof v?.name !== 'string' || !v.name || typeof v.on !== 'boolean') return json(res, 400, { error: 'name and on' });
          setShareChoice(home, v.name, v.on, projectsOf(readReports(home)));
        } else if (req.method !== 'GET') return json(res, 405, { error: 'method' });
        return json(res, 200, { ...reportState(home), ...sharePicker(readReports(home), shareChoices(home), untickTimes(home)) });
      }
      if (p.startsWith('/api/reports/icon/') && req.method === 'GET') {
        const name = p.slice(18), ext = name.split('.').pop().toLowerCase();
        if (!IMAGE_FILE.test(name)) return json(res, 404, { error: 'not found' });
        try { const body = fs.readFileSync(path.join(home, 'reports', name)); res.writeHead(200, imageHeaders(ext)); return res.end(body); } catch { return json(res, 404, { error: 'not found' }); }
      }
      if (p === '/api/perf' && req.method === 'POST') return perfRoute(req, res, home);
      if (p === '/api/theme') return themeRoute(req, res, home, json);
      if (p === '/api/presence') return presenceRoute(req, res, home, json, (st) => { if (st.on) presence?.sample(); });
      if (p === '/go') {
        let to = url.searchParams.get('to') || '/';
        if (to === 'team') {
          const { r: n, why } = site ? await reach(site.nav()) : {};
          if (why && site?.mac?.().connected) { res.writeHead(302, { location: `/?${why}=1` }); return res.end(); }
          const t = n?.data?.teams?.find((x) => x.canView); to = t ? (t.slug ? `/team/${t.slug}` : `/?team=${t.id}`) : '/team/new';
        }
        const next = (to.startsWith('/') && !to.startsWith('//') ? to : '/') + (to.includes('?') ? '&' : '?') + 'app=' + encodeURIComponent(`http://127.0.0.1:${port}/`) + '&theme=' + readTheme(home);
        const { r, why } = site ? await reach(site.link(next)) : {};
        if (why && site?.mac?.().connected) { res.writeHead(302, { location: `/?${why}=1` }); return res.end(); }
        if (r?.status !== 200 || !r.data?.url) { res.writeHead(302, { location: `http://127.0.0.1:${port - 1}/?app&settings` }); return res.end(); }
        res.writeHead(302, { location: r.data.url, 'cache-control': 'no-store' }); return res.end();
      }
      if (p === '/api/share-next') return json(res, 200, { open: Boolean(share && shareNext?.()) });
      if (p === '/api/share') {
        if (!share) return json(res, 404, { error: 'not available' });
        if (req.method === 'POST' && (!fromPuddle(req) || (req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin)))) return json(res, 403, { error: 'forbidden' });
        let b = ''; if (req.method === 'POST') for await (const c of req) { b += c; if (b.length > 4096) return json(res, 413, { error: 'too big' }); }
        const body = req.method === 'POST' ? JSON.parse(b || '{}') : {};
        const r = await share(body.action || null, body).catch(() => ({ status: 502, data: { error: "Couldn't reach Puddle" } }));
        return json(res, r.status, r.data);
      }
      if (p === '/api/me/layout') {
        if (!layout) return json(res, 404, { error: 'not available' });
        if (req.method === 'POST' && (!fromPuddle(req) || (req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin)))) return json(res, 403, { error: 'forbidden' });
        let b = ''; if (req.method === 'POST') for await (const c of req) { b += c; if (b.length > 4096) return json(res, 413, { error: 'too big' }); }
        const r = await (req.method === 'POST' ? layout.set(JSON.parse(b || '{}')) : layout.get()).catch(() => ({ status: 502, data: { error: "Couldn't reach Puddle" } }));
        return json(res, r.status, r.data);
      }
      if (p === '/api/me/colour') {
        if (!colour) return json(res, 404, { error: 'not available' });
        if (req.method === 'GET') return json(res, 200, await colour.get());
        if (req.method !== 'POST' || !fromPuddle(req) || (req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin))) return json(res, 403, { error: 'forbidden' });
        let b = ''; for await (const c of req) { b += c; if (b.length > 1024) return json(res, 413, { error: 'too big' }); }
        let body = {}; try { body = JSON.parse(b || '{}'); } catch {}
        const r = await colour.set(body.colour);
        return r ? json(res, 200, r) : json(res, 400, { error: 'bad colour' });
      }
      if (p.startsWith('/api/me/photo/') && req.method === 'GET') {
        const f = colour?.photoFile?.(p.slice(14));
        try { const body = fs.readFileSync(f); res.writeHead(200, imageHeaders(f.split('.').pop())); return res.end(body); } catch { return json(res, 404, { error: 'not found' }); }
      }
      if (p === '/api/recover') return trusted(req) ? json(res, 200, backfill.run({ full: true })) : json(res, 403, { error: 'forbidden' });
      if (p === '/api/flag-feedback') {
        if (!trusted(req)) return json(res, 403, { error: 'forbidden' });
        let b = ''; for await (const c of req) { b += c; if (b.length > 8192) return json(res, 413, { error: 'too big' }); }
        for (let i = 0; ; i++) {
          try { return store.addFeedback(JSON.parse(b || '{}')) ? json(res, 200, { ok: true }) : json(res, 400, {}); }
          catch (e) { if (i >= 40 || !/locked|busy/i.test(`${e.message} ${e.errstr || ''}`)) throw e; await new Promise((r) => setTimeout(r, 250)); }
        }
      }
      if (p === '/api/mac') return site?.mac ? json(res, 200, site.mac()) : json(res, 404, { error: 'not available' });
      if ((p === '/api/report/preview' || p === '/api/report/send') && req.method === 'POST') {
        if (!trusted(req)) return json(res, 403, { error: 'forbidden' });
        if (!site?.report) return json(res, 404, { error: 'not available' });
        if (p === '/api/report/preview') return json(res, 200, await site.report.preview());
        let b = ''; for await (const c of req) { b += c; if (b.length > 8192) return json(res, 413, { error: 'too big' }); }
        let body = {}; try { body = JSON.parse(b || '{}'); } catch {}
        return json(res, 200, await site.report.send(body));
      }
      if (p === '/api/popover') {
        const m = site?.mac?.() || {}, nav = lastNav || null;
        return json(res, 200, { connected: Boolean(m.connected), website: Boolean(m.website), team: nav?.teams?.[0]?.name || null, update: site?.update?.() || null });
      }
      if (p === '/api/update/check' && req.method === 'POST') {
        if (!fromPuddle(req) || !site?.check) return json(res, 403, { error: 'forbidden' });
        return json(res, 200, await site.check());
      }
      if (p === '/api/update/install' && req.method === 'POST') {
        if (!fromPuddle(req) || !site?.install) return json(res, 403, { error: 'forbidden' });
        site.install(); return json(res, 202, site.update());
      }
      if (p.startsWith('/api/')) {
        if (req.method !== 'GET') return json(res, 409, { error: 'Not available in the personal view' });
        const told = (t) => res.setHeader('server-timing', `db;dur=${t.ms}, turn;dur=${t.wait}, total;dur=${t.all}`);
        const ask = (what, more = {}) => me.ask({ kind: 'page', what, search: url.searchParams.toString(), ...more }, told);
        const tz = Number(url.searchParams.get('tz')) || 0;
        const counted = COUNTED.test(p) && await answer(url, told);
        if (counted) return json(res, ...counted);
        if (p === '/api/pack') {
          const of = url.searchParams.getAll('of').map((u) => new URL(u, 'http://127.0.0.1'));
          if (!of.length || !of.every((u) => COUNTED.test(u.pathname))) return json(res, 400, { error: 'bad pack' });
          const began = Date.now(), spent = [], got = await Promise.all(of.map((u) => answer(u, (t) => spent.push(t.ms)).catch(() => [500, null])));
          res.setHeader('server-timing', `db;dur=${spent.reduce((a, b) => a + b, 0)}, total;dur=${Date.now() - began}`);
          return json(res, 200, got);
        }
        switch (p) {
          case '/api/live': { const r = await ask('live'); return json(res, 200, { ...r, health: { ...r.health, recovery: backfill.status(), demo: false, hosted: true } }); }
          case '/api/catchup': { const rd = thread.reading(); return json(res, 200, { reading: rd && rd.total >= 10e6 ? rd : null, sending: site?.sending?.() || null }); }
          case '/api/events': return json(res, 200, await ask('events', { limit: Math.min(1000, Number(url.searchParams.get('limit')) || 100) }));
          case '/api/today': return json(res, 200, await todayData(tz));
          case '/api/export.csv': {
            const rows = await ask('export'), cols = rows.length ? Object.keys(rows[0]) : [];
            const cell = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
            res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="puddle-me.csv"' });
            return res.end([cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n'));
          }
          default: return json(res, 404, { error: 'not found' });
        }
      }
      if (p === '/' || p === '/index.html') return html(fs.readFileSync(path.join(ME, 'index.html'), 'utf8').replace(/<head>/i, `<head><meta name="puddle-version" content="${HELPER_VERSION}">`));
      if (p === '/popover') return html(fs.readFileSync(path.join(ME, 'popover.html'), 'utf8'));
      if (p === '/work') return html(fs.readFileSync(path.join(PUBLIC, 'work.html'), 'utf8').replace(/<head>/i, `<head><meta name="puddle-version" content="${HELPER_VERSION}">`));
      if (p === '/releases') return html(fs.readFileSync(path.join(PUBLIC, 'releases.html'), 'utf8').replace(/<head>/i, `<head><meta name="puddle-version" content="${HELPER_VERSION}">`));
      if (p === '/report') return html(fs.readFileSync(path.join(ME, 'report.html'), 'utf8'));
      if (p === '/mac') return html(fs.readFileSync(path.join(ME, 'mac.html'), 'utf8'));
      if (p === '/dashboard') return html(page());
      const doc = path.extname(p) === '.html' && assets.get(p);
      if (doc) return html(doc.body().toString('utf8'));
      if (assets.answer(req, res, { path: p, v: url.searchParams.get('v'), compress: false })) return;
      return json(res, 404, { error: 'not found' });
    } catch (e) { log(`personal: ${troubleOf(e)}`); if (!res.headersSent) json(res, 500, { error: 'internal error' }); }
  });
  if (listen) {
    server.on('error', (e) => log(e.code === 'EADDRINUSE' ? `Port ${port} is busy: the personal dashboard is probably already running` : e.message));
    server.listen(port, '127.0.0.1', () => log(`Puddle · Me: http://127.0.0.1:${port}`));
  }
  return { server, store, backfill, moved: () => moved, todayData, close() { presence?.stop(); clearTimeout(first); reads.close(); clearInterval(every); logs.close(); clearInterval(ping); local.stop(); thread.close(); me.close(); server.close(); try { store.close(); } catch {} } };
}
