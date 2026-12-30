import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { freePort, slow } from './port.js';
import { localCookie, localKey } from '../scripts/local-key.mjs';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-access-')), dir = path.join(home, '.puddle');
process.env.HOME = home;
fs.mkdirSync(path.join(home, '.claude')); fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{}');
fs.mkdirSync(path.join(dir, 'reports'), { recursive: true }); fs.chmodSync(dir, 0o755);
fs.writeFileSync(path.join(dir, 'reports', 'r-1.json'), JSON.stringify({ range: { from: '2026-12-01', to: '2026-12-20' }, projects: [{ name: 'web', about: { icon: '//other.example/x.png' }, releases: [] }] }));
const { startCompanion } = await import('../companion/server.js');
const { makeAccess, readReports, KEY_FILE } = await import('../companion/personal.js');
const { makeCloud } = await import('../companion/cloud.js');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const skip = !fs.existsSync(CHROME) && 'needs Google Chrome';
const port = await freePort(2), API = `http://127.0.0.1:${port}`, ME = `http://127.0.0.1:${port + 1}`;
const POST = { 'x-puddle': '1', 'content-type': 'application/json' };
let app, browser;

before(async () => {
  app = startCompanion({ port, home, env: { PUDDLE_DIR: dir, HOME: home, PATH: process.env.PATH }, log: () => {} });
  for (const s of [app.server, app.personal.server]) if (!s.listening) await new Promise((r) => s.once('listening', r));
  if (!skip) browser = await chromium.launch({ executablePath: CHROME, headless: true });
});
after(async () => { await browser?.close(); app?.close(); fs.rmSync(home, { recursive: true, force: true }); });

const bearer = () => ({ authorization: `Bearer ${localKey(dir)}` });
const status = async (url, o = {}) => { const c = new AbortController(); const r = await fetch(url, { redirect: 'manual', signal: c.signal, ...o }); c.abort(); return r.status === 401 && r.headers.get('www-authenticate') !== 'Puddle' ? 'signed out' : r.status; };
const routes = (file) => [...new Set(fs.readFileSync(new URL(`../companion/${file}`, import.meta.url), 'utf8').match(/'\/api\/[a-z/.-]+'/g).map((s) => s.slice(1, -1)))]
  .map((p) => (p === '/api/card/' ? '/api/card/time' : p === '/api/reports/icon/' ? '/api/reports/icon/x.png' : p)).filter((p) => p.length > 5 && !p.endsWith('/'));

test('every data route on both ports needs the key', async () => {
  const all = [...routes('server.js').map((p) => API + p), ...routes('personal.js').map((p) => ME + p), `${ME}/api/work/tree`, `${API}/go`, `${ME}/go`];
  assert.ok(all.length > 45, `${all.length} routes found`);
  for (const u of all) {
    for (const o of [{}, { method: 'POST', headers: POST, body: '{}' }, { headers: { authorization: 'Bearer pk_wrong' } }, { headers: { cookie: `puddle-${port}=pk_wrong` } }]) assert.equal(await status(u, o), 401, `${o.method || 'GET'} ${u}`);
    assert.notEqual(await status(u, { headers: bearer() }), 401, `with the key: ${u}`);
  }
  for (const u of ['/api/scan', '/api/choices', '/api/today', '/api/status', '/api/theme'].map((p) => API + p).concat(['/api/events', '/api/reports', '/api/reports/latest', '/api/popover', '/api/live', '/api/today', '/api/mac', '/api/stream', '/api/card/time?from=0&to=1&tz=0'].map((p) => ME + p))) {
    assert.equal(await status(u, { headers: bearer() }), 200, u);
    assert.equal(await status(u, { headers: { cookie: `a=1; puddle-${port}=${localKey(dir)}` } }), 200, `cookie: ${u}`);
  }
  for (const u of [`${ME}/`, `${ME}/popover`, `${ME}/tokens.css`, `${API}/`]) assert.equal(await status(u), 200, `open: ${u}`);
});

test('the key belongs to one account and one launch', () => {
  assert.equal(fs.statSync(path.join(dir, KEY_FILE)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-key-'));
  try {
    const a = makeAccess({ dir: d }), b = makeAccess({ dir: d });
    assert.notEqual(a.key, b.key); assert.ok(a.key.length > 40);
    a.publish(); b.publish(); a.forget(); assert.equal(localKey(d), b.key, 'a leaving helper keeps the next one\'s key');
    b.forget(); assert.equal(localKey(d), '');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('an older app is let in, for this account only, until the new one starts', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-grace-'));
  const opts = { dir: d, built: 200, bundle: '/Applications/Puddle.app' };
  let access; const s = http.createServer(async (req, res) => { res.writeHead(await access.allows(req) ? 200 : 401, { 'www-authenticate': 'Puddle' }); res.end(); });
  const p = await new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port))), ask = () => status(`http://127.0.0.1:${p}/api/status`);
  try {
    fs.writeFileSync(path.join(d, 'started-build'), '100');
    access = makeAccess(opts); assert.equal(await ask(), 200, 'same account, really asked of macOS');
    access = makeAccess({ ...opts, mine: async () => false }); assert.equal(await ask(), 401, 'another account');
    access = makeAccess({ ...opts, bundle: null }); assert.equal(await ask(), 401, 'not an installed app');
    fs.writeFileSync(path.join(d, 'started-build'), '200');
    access = makeAccess(opts); assert.equal(await ask(), 401, 'the new app has started');
  } finally { s.closeAllConnections(); s.close(); fs.rmSync(d, { recursive: true, force: true }); }
});

test('size limits, bad addresses, icons', async () => {
  const big = (n) => ({ method: 'POST', headers: { ...POST, 'x-claude-usage': '1', ...bearer() }, body: JSON.stringify({ x: 'a'.repeat(n) }) });
  assert.equal(await status(`${ME}/api/share`, big(5000)), 413);
  assert.equal(await status(`${ME}/api/flag-feedback`, big(9000)), 413);
  for (const p of [port, port + 1]) {
    const code = await new Promise((ok, no) => http.get({ host: '127.0.0.1', port: p, path: '//', headers: { host: `127.0.0.1:${p}` } }, (r) => { r.resume(); ok(r.statusCode); }).on('error', no));
    assert.equal(code, 400);
  }
  assert.equal(await status(`${ME}/`), 200, 'still running');
  const text = JSON.stringify(readReports(dir)); assert.match(text, /"web"/); assert.doesNotMatch(text, /other\.example/);
});

test('every answer is typed, unframed and self-contained', async () => {
  for (const u of [`${API}/`, `${API}/api/scan`, `${ME}/`, `${ME}/report`, `${ME}/mac`, `${ME}/work`, `${ME}/releases`, `${ME}/dashboard`, `${ME}/signout`, `${ME}/fmt.js`, `${ME}/api/reports`]) {
    const r = await fetch(u), csp = r.headers.get('content-security-policy');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', u); assert.equal(r.headers.get('x-frame-options'), 'DENY', u);
    assert.match(csp, /default-src 'self'.*connect-src 'self';.*object-src 'none'.*frame-ancestors 'none'/, u); assert.doesNotMatch(csp.match(/script-src[^;]*/)[0], /unsafe/, u);
    if (/html/.test(r.headers.get('content-type'))) for (const m of (await r.text()).matchAll(/<script(?![^>]*\ssrc=)[^>]*>/gi)) assert.ok(csp.includes(`'${m[0].match(/nonce="([^"]+)"/)?.[1] && `nonce-${m[0].match(/nonce="([^"]+)"/)[1]}`}'`), `${u}: ${m[0]}`);
  }
  assert.match((await fetch(`${ME}/popover`)).headers.get('content-security-policy'), new RegExp(`frame-ancestors http://127\\.0\\.0\\.1:${port}$`));
});

function pairing({ connected = null, solo = false } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-pair-')), calls = [];
  if (connected) { fs.writeFileSync(path.join(d, 'token'), 'jl_old'); fs.writeFileSync(path.join(d, 'url'), 'https://puddle.example'); fs.writeFileSync(path.join(d, 'email'), connected); }
  if (solo) fs.writeFileSync(path.join(d, 'companion.json'), JSON.stringify({ solo: true }));
  const site = { email: 'ann@x.io', masked: 'a…@x.io', info: 200 };
  const cloud = makeCloud({ dir: d, home: d, env: { PUDDLE_DEV: '1', PUDDLE_DIR: d, HOME: d, PUDDLE_ALLOWED_URLS: 'https://puddle.example' }, log: () => {},
    fetchImpl: async (u, o = {}) => {
      const p = new URL(u).pathname; calls.push([p, o.body ? JSON.parse(o.body) : null, o.headers?.authorization]);
      if (p === '/api/auth/pair-info') return Response.json(site.info === 200 ? { email: site.masked, bound: true } : { error: 'expired' }, { status: site.info });
      if (p === '/api/pair/redeem') return Response.json({ token: 'jl_new', email: site.email, invite: null });
      return Response.json({});
    } });
  const start = (n = 'n0nce') => { fs.writeFileSync(path.join(d, 'pair-nonce'), n, { mode: 0o600 }); return n; };
  return { d, cloud, calls, site, start, token: () => fs.readFileSync(path.join(d, 'token'), 'utf8'), end: () => fs.rmSync(d, { recursive: true, force: true }) };
}
const SITE = 'https://puddle.example';

test('pairing: the account is named first, and only a flow Puddle started, or a new Mac, may connect', async () => {
  const cases = [
    ['a new Mac, link from the website', {}, null, 200], ['started here', {}, 'n0nce', 200], ['another start', {}, 'other', 403],
    ['using Puddle alone, link nobody asked for', { solo: true }, null, 403], ['using Puddle alone, started here', { solo: true }, 'n0nce', 200],
    ['connected, link nobody asked for', { connected: 'ann@x.io' }, null, 403], ['connected, same account, started here', { connected: 'ann@x.io' }, 'n0nce', 200],
    ['connected to someone else', { connected: 'bob@x.io' }, 'n0nce', 409],
  ];
  for (const [name, state, nonce, want] of cases) {
    const m = pairing(state); m.start();
    try {
      const i = await m.cloud.pairInfo('c', SITE, nonce); assert.equal(i.status, want, name);
      if (want === 200) assert.equal(i.data.email, 'a…@x.io', name);
      assert.equal((await m.cloud.pair('c', SITE, nonce)).status, want, name);
      assert.equal(m.calls.some(([p]) => p === '/api/pair/redeem'), want === 200, name);
      if (want === 200) assert.equal(m.token(), 'jl_new', name); else if (state.connected) assert.equal(m.token(), 'jl_old', name);
      if (want === 200 && nonce) { assert.equal(m.calls.find(([p]) => p === '/api/pair/redeem')[1].nonce, nonce); assert.equal((await m.cloud.pairInfo('c', SITE, nonce)).status, 403, `${name}: once`); }
    } finally { m.end(); }
  }
});

test('pairing: no answer, an old start, a crafted site or a look-alike account never connects', async () => {
  const m = pairing({ connected: 'amy@x.io' });
  try {
    m.site.info = 404; m.start(); assert.equal((await m.cloud.pair('c', SITE, 'n0nce')).status, 404);
    assert.equal((await m.cloud.pairInfo('c', 'https://evil.example', 'n0nce')).status, 404);
    m.site.info = 200; const r = await m.cloud.pair('c', SITE, 'n0nce');
    assert.equal(r.status, 409, 'same masked address, another account'); assert.equal(m.token(), 'jl_old');
    assert.ok(m.calls.some(([p, , a]) => p === '/api/token/revoke' && a === 'Bearer jl_new'));
    m.start(); const old = new Date(Date.now() - 2 * 3600_000); fs.utimesSync(path.join(m.d, 'pair-nonce'), old, old);
    assert.equal((await m.cloud.pairInfo('c', SITE, 'n0nce')).status, 403, 'an old start');
  } finally { m.end(); }
});

const watch = async (context) => {
  const page = await context.newPage(), bad = [];
  page.on('console', (m) => { if (/content security policy|refused to/i.test(m.text())) bad.push(m.text()); });
  page.on('pageerror', (e) => bad.push(e.message));
  const answers = []; page.on('response', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) answers.push([new URL(r.url()).pathname, r.status() === 401 && !r.headers()['www-authenticate'] ? 'signed out' : r.status()]); });
  return { page, bad, answers };
};

test('pages load through the hand-off with nothing blocked', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  try {
    await context.addCookies([localCookie(dir, port)]);
    for (const u of [`${ME}/`, `${ME}/popover`, `${ME}/report`, `${ME}/mac`, `${ME}/work`, `${ME}/releases`, `${ME}/dashboard`, `${API}/?app`]) {
      const { page, bad, answers } = await watch(context);
      await page.goto(u, { timeout: slow(30_000) }); await page.waitForTimeout(1500);
      assert.deepEqual(bad, [], u); assert.ok(answers.length, `${u} asked for data`); assert.deepEqual(answers.filter(([, s]) => s === 401), [], u);
      assert.ok((await page.evaluate(() => document.body.innerText.trim().length)) > 0, `${u} drew something`);
      assert.equal(await page.evaluate(() => document.cookie), '', 'pages can\'t read the key'); await page.close();
    }
  } finally { await context.close(); }
});

test('a page whose key is out of date renews it by itself in the app, and points to the app elsewhere', { skip }, async () => {
  const inApp = await browser.newContext(), outside = await browser.newContext();
  try {
    await inApp.addInitScript(() => { globalThis.__TAURI_INTERNALS__ = {}; });
    await inApp.addCookies([{ ...localCookie(dir, port), value: 'pk_yesterday' }]);
    let asked = 0; await inApp.route('**/__puddle/let_in', async (r) => { asked++; await inApp.addCookies([localCookie(dir, port)]); await r.fulfill({ status: 204 }); });
    for (const p of ['/', '/popover', '/report']) {
      await inApp.addCookies([{ ...localCookie(dir, port), value: 'pk_yesterday' }]);
      const { page, bad, answers } = await watch(inApp), before = asked;
      await page.goto(ME + p, { timeout: slow(30_000) }); await page.waitForTimeout(2500);
      assert.ok(asked > before, `${p} asked the app`); assert.ok(answers.some(([, s]) => s === 200), `${p} got its data`);
      assert.equal(await page.locator('#open-in-puddle').count(), 0); assert.deepEqual(bad, [], p); await page.close();
    }
    const { page } = await watch(outside); await page.goto(`${ME}/report`);
    assert.equal(await page.locator('#open-in-puddle').getAttribute('href', { timeout: slow(10_000) }), 'puddle://open?to=%2Freport');
  } finally { await inApp.close(); await outside.close(); }
});

test('the pairing screen names the account, and offers Turn on only when it can', { skip }, async () => {
  const context = await browser.newContext();
  try {
    await context.addCookies([localCookie(dir, port)]);
    for (const [code, json, h1, who, btn] of [
      [200, { email: 'a…@x.io' }, 'Turn on Puddle?', 'a…@x.io', 'Turn on'], [404, {}, 'Can’t connect', null, null],
      [409, { email: 'a…@x.io', current: 'bob@x.io' }, 'Sign out first', 'bob@x.io', 'Settings'],
      [403, { start: true, current: null }, 'Turn on Puddle?', null, 'Continue in browser'], [403, { start: true, current: 'bob@x.io' }, 'Already connected', 'bob@x.io', null],
    ]) {
      const { page, bad } = await watch(context); let sent;
      await page.route('**/api/pair/info', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: code, json }); });
      await page.goto(`${API}/?app&pair=abc&url=${encodeURIComponent(SITE)}&nonce=n1`);
      await page.locator('h1', { hasText: h1 }).waitFor({ timeout: slow(10_000) });
      assert.deepEqual(sent, { code: 'abc', url: SITE, nonce: 'n1' });
      assert.equal(await page.locator('#account').count() ? await page.locator('#account').innerText() : null, who, h1);
      assert.equal(await page.locator('#next').count() ? await page.locator('#next').innerText() : null, btn, h1);
      assert.deepEqual(bad.filter((b) => !/Failed to load/.test(b)), []); await page.close();
    }
  } finally { await context.close(); }
});

test('coming back from the website, /go continues by itself', { skip }, async () => {
  const context = await browser.newContext();
  const site = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(`<a href="${ME}/go?to=/team/new">go</a>`); });
  const p = await new Promise((r) => site.listen(0, '127.0.0.1', () => r(site.address().port)));
  try {
    await context.addCookies([localCookie(dir, port)]);
    const page = await context.newPage(); await page.goto(`http://localhost:${p}/`); await page.click('a');
    await page.waitForURL(`${API}/?app&settings`, { timeout: slow(15_000) });
  } finally { await context.close(); site.closeAllConnections(); site.close(); }
});
