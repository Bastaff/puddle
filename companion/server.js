import { puddleEnv, dataDir, fromPuddle, localHost } from '../collector/env.js';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudePlans, claudeHistoryFile } from './scan.js';
import { scanThread } from './scan-thread.js';
import { topConversations } from '../collector/queries.js';
import { lastReport } from '../collector/local-reports.js';
import { startPersonal, makeAccess, safeHeaders, localPage, localAssets, locked } from './personal.js';
import { makeColour } from './colour.js';
import { makeCloud, serviceUrl } from './cloud.js';
import { makeUpdater, currentVersion, currentBuilt } from './update.js';
import { makeErrors, setupReport, statusLineIsPuddle, whyOf } from './report.js';
import { diagnose, tailLog } from './diagnose.js';
import { theSigner } from './signer.js';
import { ingestKey, sameKey, makeForwarder } from './forwarder.js';
import { makeCodexLimits } from './codex-limits.js';
import { makeAntigravityLimits } from './antigravity-limits.js';
import { makeCost, noteStop } from './cost.js';
import { keepShort } from './log-file.js';
import { said, scrubLine } from '../collector/scrub.js';
import { makeTitles } from './titles.js';
import { startMirror } from './mirror.js';
import { startPresenceSend, noteTeams } from './presence.js';
import { makePlan } from './plan.js';
import { makeTeamReports } from './team-reports.js';
import { themeRoute } from './theme.js';
import { planLabel } from '../collector/agents.js';
import { makeKeeper, agentConnections } from './connections.js';
import { makeGentle } from './gentle.js';
import { makeSkills, reportCommand } from './skills.js';
import { bundleOf, realBundle, placeKind } from './place.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const assets = localAssets(['/', PUBLIC]);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

export function workFromScan(scan, from) {
  const d = new Date(from), fromDay = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const map = new Map();
  for (const s of scan.sessions || []) {
    const name = s.repo || s.folder; if (!name) continue;
    const m = Object.entries(s.byDay || {}).reduce((a, [k, v]) => a + (k >= fromDay ? v : 0), 0);
    if (m < 0.5) continue;
    const pr = map.get(name) || { name, repo: Boolean(s.repo), minutes: 0, sessions: 0, people: [], conversations: [] };
    pr.minutes += m; pr.sessions++; pr.conversations.push({ title: s.title || null, minutes: Math.round(m), last: s.end || null });
    map.set(name, pr);
  }
  return [...map.values()].map((x) => ({ ...x, minutes: Math.round(x.minutes), ...topConversations(x.conversations) }))
    .sort((a, b) => b.minutes - a.minutes).slice(0, 12);
}

export function watchClaudePlans(home, record, log = () => {}, wait = 1000) {
  const file = claudeHistoryFile(home);
  let timer = null, watcher;
  try {
    watcher = fs.watch(path.dirname(file), (ev, name) => {
      if (name && name !== path.basename(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => { for (const r of claudePlans(home)) record(r); }, wait);
      timer.unref?.();
    });
  } catch { return null; }
  watcher.on('error', (e) => log(`plan watch: ${e.message}`));
  return { close: () => { clearTimeout(timer); watcher.close(); } };
}

export function labelPlans(latest, sc) {
  const accounts = new Map((sc.accounts || []).map((a) => [a.id, a]));
  return Object.values(latest).map((r) => {
    const a = r.org ? accounts.get(r.org) : null, tool = planLabel(r.agent);
    const what = a ? (a.kind === 'work' ? a.org || 'work' : a.kind === 'personal' ? a.plan || 'personal' : null) : null;
    return { ...r, label: what ? `${tool} · ${what}` : tool };
  });
}

const SCAN_SOON = 30_000, SCAN_ALL = 5 * 60_000;

export const openDoor = (port) => new Promise((ok, no) => { const door = http.createServer(); door.once('error', no); door.listen(port, '127.0.0.1', () => { door.off('error', no); ok(door); }); });

export function startCompanion({ port = 4600, home = os.homedir(), env = process.env, log = console.log, listen = true, door = null, gentle = null } = {}) {
  puddleEnv(env);
  const dir = dataDir(home, env);
  const choicesFile = path.join(dir, 'companion.json');
  let shareAsk = 0, lastProblem = null;
  let sendSoon = () => {}, sending = () => null;
  const access = makeAccess({ dir, port, scheme: env.PUDDLE_DEV ? 'puddle-dev' : 'puddle', log });
  const personal = startPersonal({ home: dir, port: port + 1, log, listen, access, gentle, command: () => reportCommand({ home, env }), onData: () => sendSoon(), onError: (k) => errors.note(k), onRead: (st) => cost.read(st), share: (action, body) => cloud.share(action, body),
    shareNext: () => { const on = Date.now() - shareAsk < 120_000; shareAsk = 0; return on; },
    layout: { get: () => cloud.layouts(), set: (b) => cloud.setLayout(b) },
    colour: makeColour({ dir, cloud: () => cloud, name: () => (cloud.email() || '').split('@')[0], log }),
    site: { sending: () => sending(), update: () => updater.state, install: () => updater.install(), check: () => updater.check(), work: (from) => workFromScan(getScan(), from), plan: () => labelPlans(plan.latest(), getScan()),
      report: {
        async preview() {
          const report = await diagnose({ dir, serviceUrl: serviceUrl(env), scan: getScan(), agents: env.PUDDLE_DEV ? null : keeper.state(), cost: cost.summary(), errors: errors.list(), update: updater.state,
            signer: theSigner(), history: (() => { try { return personal.backfill.status(); } catch { return null; } })(), connected: cloud.connected(), version: currentVersion(), built: currentBuilt(), statusline: env.PUDDLE_DEV ? null : statusLineIsPuddle(home, dir) });
          lastProblem = { at: Date.now(), report, log: tailLog(path.join(dir, 'companion.log')) };
          return lastProblem;
        },
        async send(b = {}) {
          const message = String(b.message || '').slice(0, 2000), email = String(b.email || '').trim().slice(0, 200);
          if (b.details === false) {
            const r = await cloud.report({ v: 1, app: { version: currentVersion(), signedIn: cloud.connected() }, message: message || undefined, email: email || undefined }).catch((e) => ({ status: 0, data: { error: e.cause?.code || e.name } }));
            return { status: r.status, id: r.data?.id || null };
          }
          const p = lastProblem && Date.now() - lastProblem.at < 15 * 60_000 ? lastProblem : await this.preview();
          const r = await cloud.report({ ...p.report, log: b.log === false ? [] : p.log, message: message || undefined, email: email || undefined }).catch((e) => ({ status: 0, data: { error: e.cause?.code || e.name } }));
          return { status: r.status, id: r.data?.id || null };
        },
      },
      mac: () => ({ connected: cloud.connected(), email: cloud.email(), website: Boolean(serviceUrl(env)), version: currentVersion(), accounts: (getScan().accounts || []).filter((a) => Object.keys(a.surfaces || {}).length)
        .map(({ tool, kind, org, plan }) => ({ tool, kind, org, plan })) }),
      contexts: async () => Object.fromEntries(((await scanNow()).sessions || []).filter((x) => x.id && (x.repo || x.folder)).map((x) => [x.id, { repo: x.repo || null, folder: x.repo ? null : x.folder, title: x.title || null, branch: x.branch || null }])),
      projects: () => Object.fromEntries((getScan().sessions || []).filter((x) => x.id && (x.repo || x.folder)).map((x) => [x.id, x.repo || x.folder])), nav: async () => { const r = await cloud.nav(); if (!env.PUDDLE_DEV && r?.data) delete r.data.demo; return r; }, link: (next) => cloud.dashboardLink(next), signOut: async () => { await cloud.signOut(); fs.rmSync(choicesFile, { force: true }); keepSkills(); } } });
  let cached = null, scanning = null;
  const EMPTY = { days: 90, scannedAt: 0, tools: [], plans: [], accounts: [], places: [], sessions: [], daily: [], totals: { sessions: 0, minutes: 0, activeDays: 0 }, blindSpots: [] };
  const scanner = scanThread({ home, env, placesFile: path.join(dir, 'scan-places'), log, ...(gentle ? { thread: gentle.thread } : {}) });
  const refresh = () => {
    const moved = personal.moved();
    return scanning ||= scanner.request(titles.names()).then((data) => {
      scanning = null;
      if (data) { cached = { at: Date.now(), moved, data }; for (const r of data.plans || []) plan.record(r); claudeLimitHits(); }
      if (data?.more && !closed) refresh();
      return cached?.data || EMPTY;
    });
  };
  const claudeOrg = () => {
    const dir = env.CLAUDE_CONFIG_DIR;
    for (const f of dir ? [path.join(dir, '.claude.json')] : [path.join(home, '.claude.json'), path.join(home, '.claude', '.claude.json')]) {
      try { const id = JSON.parse(fs.readFileSync(f, 'utf8'))?.oauthAccount?.organizationUuid; if (id) return String(id).slice(0, 100); } catch {}
    }
    return null;
  };
  const claudeLimitHits = () => {
    let hits = []; try { hits = personal.backfill.status()?.limitHits || []; } catch {}
    const org = claudeOrg(), slot = { five_hour: 'five', seven_day: 'week' };
    for (const h of hits) {
      if (!h?.resets || h.resets <= Date.now() || !slot[h.kind]) continue;
      const cur = plan.latest()[`claude-code|${org || ''}`];
      if (cur && cur.ts >= h.ts) continue;
      plan.record({ ...(cur || {}), agent: 'claude-code', org, ts: h.ts, [`${slot[h.kind]}_pct`]: 100, [`${slot[h.kind]}_reset`]: h.resets });
    }
  };
  const getScan = () => {
    const age = cached ? Date.now() - cached.at : Infinity;
    if (age > SCAN_ALL || (age > SCAN_SOON && personal.moved() !== cached.moved)) refresh();
    return cached?.data || EMPTY;
  };
  const scanNow = async (fresh) => (fresh || !cached ? refresh() : getScan());
  const errors = makeErrors();
  const titles = makeTitles({ dir });
  const ingest = { url: `http://127.0.0.1:${port}`, token: ingestKey(dir) };
  const cloud = makeCloud({ dir, env, log, ingest: () => ingest });
  const codexLimits = makeCodexLimits({ home, env, record: (r) => plan.record(r), log });
  const agLimits = makeAntigravityLimits({ home, record: (r) => plan.record(r), account: () => (getScan().accounts || []).find((a) => a.tool === 'antigravity' && a.id !== 'none')?.id || null });
  const forwarder = makeForwarder({ send: (p, body, o) => cloud.forward(p, body, o), log, onError: (k) => errors.note(k) });
  const plan = makePlan({ dir, cloud, log, onError: (why) => errors.note('plan-send', why) });
  const teamReports = makeTeamReports({ dir, cloud, log, onError: (k, why) => errors.note(k, why) });
  let lastShape = null;
  const planWatch = watchClaudePlans(home, (r) => plan.record(r), log);
  let closed = false;
  const timers = [];
  const keeper = makeKeeper({ home, env, credentials: () => (cloud.connected() ? ingest : null), connect: (only) => cloud.connectAgent(only), log, onError: (k) => errors.note(k) });
  const skills = makeSkills({ home, env, dir, log, onError: (k) => errors.note(k) });
  const cost = makeCost({ dir, errors, timers: listen, ...(gentle ? { also: gentle.used } : {}) });
  const report = (sc = getScan()) => setupReport({ scan: sc, lineSeen: titles.seen(), version: currentVersion(), built: currentBuilt(),
    statusline: env.PUDDLE_DEV ? null : statusLineIsPuddle(home, dir), errors: errors.list(), agents: env.PUDDLE_DEV ? null : keeper.state(), cost: cost.summary(), reported: lastReport(dir), history: (() => { try { return personal.backfill.status(); } catch { return null; } })() });
  let tick = Date.now(), wokeAt = 0;
  const checkIn = async (again = false) => {
    let body = null; try { body = report(await scanNow()); } catch (e) { errors.note('scan'); log(`report: ${e.message}`); }
    const r = await cloud.alive(body).catch((e) => {
      log(`check-in failed: ${e.cause?.code || e.name}${wokeAt ? `, ${Math.round((Date.now() - wokeAt) / 1000)} s after waking` : ''}${again ? '' : ', trying again'}`);
      if (again) errors.note('check-in', whyOf(e));
      else setTimeout(() => { if (!closed) checkIn(true); }, 30_000).unref?.();
      return null;
    });
    if (r?.status === 401 && cloud.connected()) { log('key no longer valid: signing out'); await cloud.signOut({ forget: false }); fs.rmSync(choicesFile, { force: true }); keepSkills(); return; }
    if (r?.status >= 500) errors.note('check-in', whyOf(r.status));
    if (r?.status === 200 && r.data?.teams != null) noteTeams(dir, r.data.teams);
    if (r?.status === 200) teamReports.keep(r.data);
    if (r?.status === 200) await cloud.healKeys().catch((e) => { errors.note('keys'); log(`keys: ${e.message}`); });
  };
  const sync = async () => (closed ? null : Promise.all([checkIn(), cloud.syncContexts(await scanNow()).catch((e) => { errors.note('contexts'); log(`sync: ${e.message}`); })]));
  const onTick = () => {
    const t = Date.now(), late = t - tick - 120_000; tick = t;
    if (late < 60_000) return sync();
    wokeAt = t; setTimeout(sync, 15_000).unref?.();
  };
  const syncTimer = listen ? setInterval(onTick, 120_000) : null;
  if (listen) timers.push(setTimeout(sync, 3_000));
  const shorten = () => keepShort(path.join(dir, 'companion.log'));
  if (listen) { shorten(); timers.push(setInterval(shorten, 3600_000)); }
  const settled = listen && !['temporary', 'trash', 'gone'].includes(placeKind(bundleOf()));
  if (settled) timers.push(setTimeout(() => cloud.refreshStatusLine().catch(() => errors.note('statusline')), 5_000));
  const keepSkills = () => (settled && !closed ? skills.keep() : null);
  const keepAgents = () => (closed ? null : (keepSkills(), keeper.keep().catch((e) => { errors.note('connect'); log(`agents: ${e.message}`); })));
  if (settled) { timers.push(setTimeout(keepAgents, 8_000)); const t = setInterval(keepAgents, 600_000); t.unref?.(); timers.push(t); }
  const updater = makeUpdater({ serviceUrl: () => serviceUrl(env), log, dir });
  if (settled) timers.push(setTimeout(updater.check, 10_000), setInterval(updater.check, 15 * 60_000));
  const orgMaps = new WeakMap();
  const orgOf = (sid) => {
    const sc = getScan();
    let m = orgMaps.get(sc);
    if (!m) { m = new Map((sc.sessions || []).map((x) => [x.id, x.account || ''])); orgMaps.set(sc, m); }
    const acc = m.get(sid) || '', cut = acc.indexOf(':'), id = cut > 0 ? acc.slice(cut + 1) : null;
    return id && !['none', 'api-key', 'cloud'].includes(id) ? id : null;
  };
  const mirror = listen ? startMirror({ dir, cloud, log, orgOf }) : null;
  const presenceSend = listen ? startPresenceSend({ dir, cloud, log, onError: (k, why) => errors.note(k, why) }) : null;
  if (mirror) { sendSoon = mirror.nudge; sending = mirror.progress; }
  for (const t of timers) t.unref?.();
  syncTimer?.unref?.();
  const readBody = async (req) => { let b = ''; for await (const c of req) { b += c; if (b.length > 100_000) throw new Error('too large'); } return JSON.parse(b || '{}'); };
  const readChoices = () => { try { return JSON.parse(fs.readFileSync(choicesFile, 'utf8')); } catch { return null; } };

  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

  const server = (door || http.createServer()).on('request', async (req, res) => {
    const nonce = safeHeaders(res, { frames: `http://127.0.0.1:${port + 1}` });
    if (!localHost(req)) return json(res, 403, { error: 'forbidden' });
    const url = URL.parse(req.url, 'http://localhost');
    if (!url) return json(res, 400, { error: 'bad address' });
    try {
      if (access.guards(url.pathname) && !(await access.allows(req))) return locked(res, url.pathname, nonce, access.scheme);
      if (/^\/__(joule|puddle)\//.test(url.pathname)) { res.writeHead(204); return res.end(); }
      if (url.pathname === '/api/scan') return json(res, 200, await scanNow(url.searchParams.has('fresh')));
      if (url.pathname === '/api/theme') return themeRoute(req, res, dir, json);
      if ((url.pathname === '/api/statusline' || url.pathname === '/api/plan') && req.method === 'POST') {
        if (!fromPuddle(req) || req.headers.origin) return json(res, 403, { error: 'forbidden' });
        const b = await readBody(req);
        if (url.pathname === '/api/plan') return json(res, plan.record(b) ? 200 : 400, {});
        cost.statusLine();
        const named = titles.saw(b?.session_id, b?.session_name);
        if (typeof b?.plan?.shape === 'string' && b.plan.shape !== lastShape) { lastShape = b.plan.shape; log(`statusline limits: ${lastShape.slice(0, 300)}`); }
        const limited = b?.plan ? plan.record(b.plan) : false;
        return json(res, named || limited ? 200 : 400, {});
      }
      if (url.pathname === '/api/choices' && req.method === 'GET') return json(res, 200, readChoices() || {});
      if (url.pathname === '/api/today') {
        const t = await personal.todayData(Number(url.searchParams.get('tz')) || -new Date().getTimezoneOffset());
        const m = Math.round((t.activeSeconds || 0) / 60);
        return json(res, 200, { ...t, minutes: m, label: `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` });
      }
      if (url.pathname.startsWith('/api/card/') && req.method === 'GET') {
        const r = await fetch(`http://127.0.0.1:${port + 1}${url.pathname}${url.search}`, { headers: { authorization: `Bearer ${access.key}` } }).catch(() => null);
        res.writeHead(r?.status || 502, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(r ? await r.text() : '{}');
      }
      if (url.pathname === '/api/signout' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        await cloud.signOut();
        fs.rmSync(choicesFile, { force: true });
        keepSkills();
        return json(res, 200, { ok: true });
      }
      if ((url.pathname === '/api/remove' || url.pathname === '/api/detach') && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        const full = url.pathname === '/api/remove';
        skills.remove();
        const out = await cloud.signOut(full ? {} : { forget: false, revoke: false });
        fs.rmSync(choicesFile, { force: true });
        const left = Object.entries(env.PUDDLE_DEV ? {} : agentConnections({ home, env, token: null, url: null })).filter(([, s]) => s === 'stale' || s === 'connected').map(([a]) => a);
        const steps = { agents: out.agents && !left.length, key: full ? out.revoked : true };
        if (!steps.agents) log(`remove: agent settings still point at Puddle (${left.join(', ') || said(out.text)})`);
        return json(res, 200, { ok: steps.agents && steps.key, steps, dir });
      }
      if (url.pathname === '/api/quit' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        closed = true;
        json(res, 200, { pid: process.pid });
        setTimeout(() => process.exit(0), 100);
        return;
      }
      if (url.pathname === '/api/share-next' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        shareAsk = Date.now();
        return json(res, 200, { ok: true });
      }
      if (url.pathname === '/api/choices' && req.method === 'DELETE') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        fs.rmSync(choicesFile, { force: true });
        return json(res, 200, { ok: true });
      }
      if (url.pathname === '/api/choices' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        let body = ''; for await (const c of req) { body += c; if (body.length > 100_000) return json(res, 413, {}); }
        const choices = JSON.parse(body);
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(choicesFile, JSON.stringify({ ...choices, savedAt: Date.now() }, null, 2), { mode: 0o600 });
        return json(res, 200, { ok: true });
      }
      const cloudCalls = { '/api/pair': (b) => cloud.pair(b.code, b.url, b.nonce), '/api/pair/info': (b) => cloud.pairInfo(b.code, b.url, b.nonce), '/api/team/join': (b) => cloud.join(b.code, b.team),
        '/api/signin/code': (b) => cloud.sendCode(b.email), '/api/signin/verify': (b) => cloud.signIn(b.email, b.code) };
      if (cloudCalls[url.pathname] && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        const b = await readBody(req);
        const r = await cloudCalls[url.pathname](b).catch((e) => ({ status: 502, data: { error: `Couldn't reach Puddle: ${e.message}` } }));
        if (r.status === 200 && !['/api/signin/code', '/api/pair/info'].includes(url.pathname)) await sync();
        return json(res, r.status, r.data);
      }
      if (url.pathname === '/api/dashboard-link' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        const r = await cloud.dashboardLink().catch(() => ({ status: 502, data: {} }));
        return r.status === 200 && r.data.url ? json(res, 200, { url: r.data.url }) : json(res, 200, { url: serviceUrl() ? `${serviceUrl()}/login` : null });
      }
      if (url.pathname === '/api/update') return json(res, 200, updater.state);
      if ((url.pathname === '/v1/logs' || url.pathname === '/v1/metrics') && req.method === 'POST') {
        if (!sameKey(req.headers.authorization, ingest.token)) return json(res, 401, { error: 'unknown key' });
        const chunks = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > 20 * 1024 * 1024) return json(res, 413, { error: 'too big' }); chunks.push(c); }
        const enc = String(req.headers['content-encoding'] || '').toLowerCase();
        forwarder.take(url.pathname, Buffer.concat(chunks), { encoding: enc === 'gzip' ? 'gzip' : null, type: String(req.headers['content-type'] || 'application/json').slice(0, 80) });
        return json(res, 200, {});
      }
      if (url.pathname === '/api/bye' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        closed = true;
        await Promise.race([cloud.alive({ bye: 1 }).catch(() => null), new Promise((r) => setTimeout(r, 3000))]);
        return json(res, 200, {});
      }
      if (url.pathname === '/api/update/check' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        return json(res, 200, await updater.check());
      }
      if (url.pathname === '/api/update/install' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        updater.install();
        return json(res, 202, updater.state);
      }
      if (url.pathname === '/api/status') {
        const c = readChoices() || {};
        return json(res, 200, { connected: cloud.connected(), email: cloud.email(), service: serviceUrl(), needsSetup: !cloud.connected() && !c.solo,
          translocated: process.execPath.includes('/AppTranslocation/'), built: currentBuilt(), version: currentVersion(), collector: process.env.PUDDLE_COLLECTOR === '1',
          app: bundleOf() ? realBundle(bundleOf()) : null, place: placeKind(bundleOf()), pid: process.pid });
      }
      if (url.pathname === '/api/site-nav') { const r = await cloud.nav().catch(() => null); return json(res, 200, r?.status === 200 ? r.data : { teams: [] }); }
      if (url.pathname === '/api/invite/decline' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        cloud.declineInvite(); return json(res, 200, { ok: true });
      }
      if (url.pathname === '/api/invite/use' && req.method === 'POST') {
        if (!fromPuddle(req)) return json(res, 403, { error: 'forbidden' });
        const r = await cloud.useInvite((await readBody(req)).link).catch((e) => ({ status: 502, data: { error: e.message } }));
        return json(res, r.status, r.data);
      }
      if (url.pathname === '/api/invite') {
        const real = await cloud.invite().catch(() => null);
        if (real?.team) {
          const s = await scanNow();
          return json(res, 200, { real: true, code: real.code, team: real.team.name, from: real.owner || 'Your team',
            accounts: s.accounts.filter((a) => a.kind === 'work').map((a) => a.key), places: [] });
        }
        return json(res, 200, null);
      }
      const p = url.pathname === '/' ? '/index.html' : url.pathname, page = path.extname(p) === '.html' && assets.get(p);
      if (page) { res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(localPage(page.body().toString('utf8'), nonce, access.scheme, assets)); }
      if (assets.answer(req, res, { path: p, v: url.searchParams.get('v'), compress: false })) return;
      return json(res, 404, { error: 'not found' });
    } catch (e) { json(res, 500, { error: String(e.message || e) }); }
  });
  if (listen) {
    server.on('error', (e) => { if (e.code === 'EADDRINUSE') { log(`Port ${port} is busy — the companion preview is probably already running at http://127.0.0.1:${port}`); process.exit(1); } throw e; });
    const up = () => { access.publish(); log(`Puddle companion preview: http://127.0.0.1:${port}`); };
    if (door) up(); else server.listen(port, '127.0.0.1', up);
  } else access.publish();
  return { server, personal, access, cloud, checkIn, forwarder, ingest, close: () => { closed = true; teamReports.stop(); access.forget(); forwarder.close(); codexLimits.close(); agLimits.close(); scanner.close(); clearInterval(syncTimer); for (const t of timers) clearTimeout(t); mirror?.stop(); presenceSend?.stop(); cost.close(); plan.close(); planWatch?.close(); titles.close(); server.close(); personal.close(); gentle?.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { os.setPriority(10); } catch {}
  const plain = (m) => String(m).split('\n').map((l) => scrubLine(l.replace(/file:\/\/.*?\/([\w.-]+\.[cm]?js)(?=:\d)/g, '$1'))).join('\n'), log = (m) => console.log(plain(m));
  process.on('uncaughtException', (e) => { noteStop(dataDir(os.homedir(), process.env), e); console.error(plain(e?.stack || e)); process.exit(1); });
  const port = Number(process.env.PORT) || 4600;
  const door = await openDoor(port).catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy: another Puddle helper is running` : plain(e.message)); process.exit(1); });
  startCompanion({ port, door, log, gentle: makeGentle({ log }) });
  if (process.env.PUDDLE_LOOP_STATS) {
    const { monitorEventLoopDelay } = await import('node:perf_hooks');
    const loop = monitorEventLoopDelay({ resolution: 10 }); loop.enable();
    setInterval(() => { console.log(`loop ${JSON.stringify({ t: Date.now(), p50: loop.percentile(50) / 1e6, p99: loop.percentile(99) / 1e6, max: loop.max / 1e6 })}`); loop.reset(); }, 1000).unref();
  }
}
