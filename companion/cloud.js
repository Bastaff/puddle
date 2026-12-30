import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { agent as agentOf } from '../collector/agents.js';
import { RULES } from '../collector/db.js';
import { fileMemory } from '../collector/file-memory.js';
import { said } from '../collector/scrub.js';
import { theSigner } from './signer.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOSTED = (() => { try { return fs.readFileSync(path.join(HERE, 'SERVICE'), 'utf8').split('\n').map((s) => s.trim().replace(/\/+$/, '')).filter((s) => /^https:\/\//.test(s)); } catch { return []; } })();
export function allowedUrl(u, env = process.env, hosted = HOSTED) {
  const extra = String(env.PUDDLE_ALLOWED_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const clean = String(u || '').replace(/\/+$/, '');
  return [...hosted, ...extra].includes(clean) ? clean : null;
}

export const serviceUrl = (env = process.env, hosted = HOSTED) => allowedUrl(env.PUDDLE_SERVICE_URL, env, hosted) || hosted[0] || null;
const NOWHERE = { status: 400, data: { error: 'This copy of Puddle was built without a website to sign in to.' } };

export const fingerprint = (id) => createHash('sha256').update('joule|' + id).digest('hex').slice(0, 16);

export const applied = (r) => Number(r?.data?.rules) >= RULES;

export const PAIR_WAIT = 60 * 60_000;
const SENT_KEPT = 90, SENT_FORM = /^~?[0-9a-f]{16}$/, dayNow = () => Math.floor(Date.now() / 86400_000);
const markOf = (sig) => createHash('sha256').update(sig).digest('hex').slice(0, 16);
function sentBefore(kept, today) {
  const sent = {};
  let old = false;
  for (const [id, was] of Object.entries(kept && typeof kept === 'object' ? kept : {})) {
    if (typeof was === 'string') { sent[id] = [was.startsWith('~') ? `~${markOf(was.slice(1))}` : markOf(was), today]; old = true; }
    else if (Array.isArray(was) && SENT_FORM.test(was[0]) && Number.isFinite(was[1])) sent[id] = [was[0], was[1]];
    else old = true;
  }
  return { sent, old };
}
const maskEmail = (e) => `${[...String(e || '')][0] || ''}…${String(e || '').slice(String(e || '').lastIndexOf('@'))}`;
const CANT = { status: 404, data: { error: 'Can\'t connect' } };

export function toShare(team = {}) {
  const share = { all: false, orgs: [], projects: [] };
  for (const [key, on] of Object.entries(team)) {
    if (!on) continue;
    const m = key.match(/^([a-z0-9-]+):(.+)$/);
    if (m && !agentOf(m[1]).unknown) { if (!['none', 'api-key', 'cloud'].includes(m[2])) share.orgs.push(fingerprint(m[2])); continue; }
    if (key.startsWith('dir:')) share.projects.push('dir:' + path.basename(key.slice(4)));
    else if (/^[a-z0-9.-]+\/[^/]/i.test(key)) share.projects.push('group:' + key.toLowerCase());
  }
  return share;
}

export function makeCloud({ dir, env = process.env, fetchImpl = fetch, log = () => {}, signer = theSigner(), ingest = null }) {
  const small = fileMemory(), read = (f) => { try { return small(path.join(dir, f)).trim(); } catch { return null; } };
  const inviteFile = path.join(dir, 'invite.json');
  const emailFile = path.join(dir, 'email');
  const keysFile = path.join(dir, 'keys.json');
  const flows = new Map();
  const KEY = /^jl_[A-Za-z0-9_-]{20,100}$/;
  const readKeys = () => { try { return JSON.parse(fs.readFileSync(keysFile, 'utf8')).filter((k) => KEY.test(k)); } catch { return []; } };
  const addKeys = (ks) => {
    const all = [...new Set([...readKeys(), ...ks.filter((k) => KEY.test(k || ''))])].slice(-20);
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(keysFile, JSON.stringify(all), { mode: 0o600 }); } catch {}
  };
  const settingsKeys = () => {
    const home = env.HOME || os.homedir();
    const files = [path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json')];
    const out = [];
    for (const f of files) { try { const h = JSON.parse(fs.readFileSync(f, 'utf8'))?.env?.OTEL_EXPORTER_OTLP_HEADERS || ''; const m = String(h).match(/Bearer\s+(jl_[A-Za-z0-9_-]+)/); if (m) out.push(m[1]); } catch {} }
    return out;
  };
  const keepKey = () => read('token') || readKeys().at(-1) || settingsKeys()[0] || null;
  const nonceFile = path.join(dir, 'pair-nonce');
  const startedHere = (nonce) => {
    const want = read('pair-nonce');
    try { if (!want || Date.now() - fs.statSync(nonceFile).mtimeMs > PAIR_WAIT) return false; } catch { return false; }
    const a = Buffer.from(String(nonce)), b = Buffer.from(want);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const settingUp = () => { try { return !JSON.parse(read('companion.json') || '{}').solo; } catch { return true; } };
  const plugin = env.PUDDLE_PLUGIN_BIN || path.join(HERE, '..', 'plugin', 'bin', 'puddle');
  const call = async (method, p, body, wait = 15_000) => {
    const url = read('url'), token = read('token');
    if (!url || !token) return { status: 401, data: { error: 'This computer isn\'t connected yet.' } };
    const text = body ? JSON.stringify(body) : undefined;
    const sig = await signer.sign(method, p, text || '');
    const r = await fetchImpl(url + p, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-puddle-sig': sig || (signer.enabled ? 'none' : 'off') }, body: text, signal: AbortSignal.timeout(wait) });
    signer.nonce(r.headers?.get?.('x-puddle-nonce'));
    const data = await r.json().catch(() => ({}));
    if (r.headers?.get?.('x-puddle-device') === 'register') register().catch((e) => log(`device: ${e.message}`));
    return { status: r.status, data };
  };
  let registering = false;
  async function register() {
    if (registering || !signer.enabled) return;
    registering = true;
    try {
      const d = await signer.device();
      if (!d?.pub) { log(`device key: ${d?.tier || 'none'}`); return; }
      const c = await call('POST', '/api/app/device/challenge', {});
      if (c.status !== 200 || !c.data?.challenge) return;
      const a = await signer.attest(c.data.challenge);
      const r = await call('POST', '/api/app/device', { pub: d.pub, tier: d.tier, challenge: c.data.challenge, keyId: a?.keyId || null, attestation: a?.attestation || null, attestError: a?.error ? String(a.error).slice(0, 120) : null });
      log(`device key registered (${d.tier}${a?.attestation ? ', attested' : ''}): ${r.status}`);
    } finally { registering = false; }
  }

  let syncing = false, contextsFine = false, contextsAfter = 0;
  const CONTEXT_BATCH = 100, CONTEXT_GAP = 500, CONTEXT_AGAIN = 3600_000;
  async function syncOnce(scanData, days) {
    const sentFile = path.join(dir, 'synced.json');
    const signIn = this.signInKey();
    const today = dayNow();
    let sent = {}, stale = false;
    try { const st = JSON.parse(fs.readFileSync(sentFile, 'utf8')); if (st?.signIn === signIn) ({ sent, old: stale } = sentBefore(st.sent, today)); else stale = true; } catch (e) { stale = e.code !== 'ENOENT'; }
    const since = Date.now() - days * 86400_000;
    const accounts = Object.fromEntries((scanData.accounts || []).map((a) => [a.key, a]));
    let n = 0, one = false;
    const todo = [], unsure = [], ask = contextsFine || Date.now() >= contextsAfter;
    for (const s of scanData.sessions || []) {
      const base = `${s.noRepo ? 'none' : s.repo}|${s.folder}|${s.title || ''}`, sig = s.branch ? `${base}|${s.branch}` : base;
      if (!s.id || s.end < since) continue;
      const mark = markOf(sig), was = sent[s.id];
      if (was && was[1] !== today) { was[1] = today; stale = true; }
      if (was?.[0] === mark) continue;
      const held = was?.[0] === `~${mark}`;
      if (held && !ask) continue;
      const a = accounts[s.account], id = s.account?.split(':').slice(1).join(':');
      const account = a && id && !['none', 'api-key', 'cloud'].includes(id)
        ? { org_hash: fingerprint(id), type: String(a.plan || a.kind || ''), name: a.kind === 'work' ? a.org || '' : '' } : undefined;
      (held ? unsure : todo).push({ sig, base, body: { session_id: s.id, agent: s.tool, repo: s.repo ? `https://${s.repo}` : s.noRepo ? null : '', folder: s.folder || '', title: s.title || '', branch: s.branch || '', source: 'app', account } });
    }
    const save = () => fs.writeFileSync(sentFile, JSON.stringify({ signIn, sent }), { mode: 0o600 });
    const note = (t, r) => { const sig = r.data?.branch ? t.sig : t.base; sent[t.body.session_id] = [applied(r) ? markOf(sig) : `~${markOf(sig)}`, today]; };
    for (const [id, [, seen]] of Object.entries(sent)) if (today - seen > SENT_KEPT) { delete sent[id]; stale = true; }
    if (stale) { try { save(); } catch (e) { log(`sync: ${e.code || e.name}`); } }
    const heard = (r) => { contextsFine = applied(r); if (!contextsFine) contextsAfter = Date.now() + CONTEXT_AGAIN; };
    todo.push(...unsure);
    const fresh = todo.length - unsure.length;
    for (let i = 0; i < todo.length && (i < fresh || contextsFine || Date.now() >= contextsAfter);) {
      if (one) {
        const t = todo[i++];
        const r = await call('POST', '/api/session-context', t.body).catch(() => null);
        if (r?.status === 200) { heard(r); note(t, r); n++; save(); }
        continue;
      }
      const chunk = todo.slice(i, i + CONTEXT_BATCH);
      const r = await call('POST', '/api/session-context', { sessions: chunk.map((t) => t.body) }).catch(() => null);
      if (r?.status === 200 && r.data?.saved != null) { heard(r); for (const t of chunk) note(t, r); n += chunk.length; save(); i += chunk.length; }
      else if (r?.status === 200 || r?.status === 400) one = true;
      else break;
      if (i < todo.length) await new Promise((ok) => setTimeout(ok, CONTEXT_GAP));
    }
    return { sent: n };
  }
  return {
    connected: () => Boolean(read('token') && read('url')),
    signInKey: () => { const t = read('token'), u = read('url'); return t && u ? fingerprint(u + '|' + t) : null; },
    async sendCode(email) {
      const base = serviceUrl(env); if (!base) return NOWHERE;
      const key = String(email || '').trim().toLowerCase();
      const r = await fetchImpl(base + '/api/app/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, bind: true, flow: flows.get(key) }), signal: AbortSignal.timeout(15_000) });
      const { flow, ...data } = await r.json().catch(() => ({}));
      if (r.ok && flow) flows.set(key, flow);
      return { status: r.status, data };
    },
    async signIn(email, code) {
      const base = serviceUrl(env); if (!base) return NOWHERE;
      const key = String(email || '').trim().toLowerCase();
      const r = await fetchImpl(base + '/api/app/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code, flow: flows.get(key), label: `${env.USER || 'Mac'} · Puddle app`, keep: keepKey() }), signal: AbortSignal.timeout(15_000) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) flows.delete(key);
      return r.ok ? this.connect(base, d) : { status: r.status, data: d };
    },
    async pairInfo(code, url, nonce) {
      const base = allowedUrl(url, env);
      if (!base) return CANT;
      if (nonce ? !startedHere(nonce) : this.connected() || !settingUp()) return { status: 403, data: { error: 'Start from Puddle', start: true, current: this.connected() ? this.email() : null } };
      const r = await fetchImpl(`${base}/api/auth/pair-info?code=${encodeURIComponent(String(code || ''))}`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
      const d = r?.status === 200 ? await r.json().catch(() => null) : null;
      if (typeof d?.email !== 'string' || !d.email) return CANT;
      const mine = this.email();
      if (this.connected() && ![mine, maskEmail(mine)].includes(d.email)) return { status: 409, data: { error: 'Sign out first', email: d.email, current: mine } };
      return { status: 200, data: { email: d.email } };
    },
    async pair(code, url, nonce) {
      const base = allowedUrl(url, env);
      if (!base) return { status: 400, data: { error: 'That link points somewhere Puddle doesn\'t know. Open "Get Puddle" from Puddle\'s own website.' } };
      const may = await this.pairInfo(code, url, nonce);
      if (may.status !== 200) return may;
      const mine = this.connected() ? this.email() : null;
      const r = await fetchImpl(base + '/api/pair/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, label: `${env.USER || 'Mac'} · Puddle app`, keep: keepKey(), ...(nonce ? { nonce } : {}) }), signal: AbortSignal.timeout(15_000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return { status: r.status, data: d };
      fs.rmSync(nonceFile, { force: true });
      if (mine && d.email !== mine) {
        await fetchImpl(base + '/api/token/revoke', { method: 'POST', headers: { authorization: `Bearer ${d.token}`, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(10_000) }).catch(() => log('pairing: another account\'s key could not be cancelled'));
        return { status: 409, data: { error: 'Sign out first', email: d.email, current: mine } };
      }
      return this.connect(base, d);
    },
    async connect(base, d) {
      if (env.PUDDLE_DEV) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(dir, 'token'), d.token, { mode: 0o600 }); fs.writeFileSync(path.join(dir, 'url'), base, { mode: 0o600 });
        addKeys([d.token]);
        if (d.invite) fs.writeFileSync(inviteFile, JSON.stringify({ code: d.invite.code, team: d.invite.team, at: Date.now() }), { mode: 0o600 });
        if (d.email) fs.writeFileSync(emailFile, String(d.email), { mode: 0o600 });
        return { status: 200, data: { email: d.email, invite: d.invite, connected: ['Puddle Dev: your history is mirrored to the local website'] } };
      }
      const out = await new Promise((resolve) => execFile('sh', [plugin, 'connect'], { env: { ...env, PUDDLE_TOKEN: d.token, PUDDLE_URL: base, PUDDLE_DIR: dir } },
        (err, stdout, stderr) => resolve({ ok: !err, text: String(stdout || '') + String(stderr || '') })));
      if (!out.ok) { log(`connect failed: ${said(out.text)}`); return { status: 500, data: { error: 'Puddle connected your account but couldn\'t switch on tracking. Try again from Settings.' } }; }
      addKeys([d.token]);
      if (d.invite) fs.writeFileSync(inviteFile, JSON.stringify({ code: d.invite.code, team: d.invite.team, at: Date.now() }), { mode: 0o600 });
      if (d.email) fs.writeFileSync(emailFile, String(d.email), { mode: 0o600 });
      return { status: 200, data: { email: d.email, invite: d.invite, connected: out.text.trim().split('\n') } };
    },
    async useInvite(linkOrCode) {
      const code = (String(linkOrCode || '').match(/(?:\/join\/)?([A-Za-z0-9_-]{10,40})\/?\s*$/) || [])[1];
      if (!code) return { status: 400, data: { error: 'That doesn\'t look like an invite link.' } };
      if (!this.connected()) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(inviteFile, JSON.stringify({ code, team: null, at: Date.now() }), { mode: 0o600 }); return { status: 202, data: { saved: true } }; }
      const r = await call('GET', `/api/app/invite/${encodeURIComponent(code)}`);
      if (r.status === 410 || r.status === 404) return { status: 410, data: { error: 'This invite has expired. Ask for a new link.' } };
      if (r.status !== 200) return r;
      if (r.data.member) return { status: 409, data: { error: `You're already in ${r.data.team.name}.` } };
      fs.writeFileSync(inviteFile, JSON.stringify({ code, team: r.data.team, at: Date.now() }), { mode: 0o600 });
      return { status: 200, data: { team: r.data.team } };
    },
    declineInvite() { fs.rmSync(inviteFile, { force: true }); },
    async invite() {
      let pending = null; try { pending = JSON.parse(fs.readFileSync(inviteFile, 'utf8')); } catch {}
      if (!pending) return null;
      const r = await call('GET', `/api/app/invite/${encodeURIComponent(pending.code)}`).catch(() => null);
      if (!r || r.status !== 200) return r?.status === 410 ? (fs.rmSync(inviteFile, { force: true }), null) : { code: pending.code, team: pending.team, owner: null };
      if (r.data.member) { fs.rmSync(inviteFile, { force: true }); return null; }
      return { code: pending.code, team: r.data.team, owner: r.data.owner };
    },
    async syncContexts(scanData, { days = 90 } = {}) {
      if (!this.connected() || syncing) return { sent: 0 };
      syncing = true;
      try { return await syncOnce.call(this, scanData, days); } finally { syncing = false; }
    },

    async preview(body, wait) { return this.connected() ? call('POST', '/v1/preview', body, wait) : { status: 401 }; },
    async ingest(body, wait) { return this.connected() ? call('POST', '/v1/logs', body, wait) : { status: 401 }; },
    async forget(body, wait) { return this.connected() ? call('POST', '/v1/gone', body, wait) : { status: 401 }; },
    async healKeys() {
      if (!this.connected()) return { adopted: 0, refused: 0 };
      const now = read('token');
      addKeys([now, ...settingsKeys()]);
      const others = readKeys().filter((k) => k !== now);
      if (!others.length) return { adopted: 0, refused: 0 };
      const r = await call('POST', '/api/app/keys', { keys: others }).catch(() => null);
      const res = r?.status === 200 ? r.data.keys || [] : [];
      const adopted = res.filter((x) => x === 'adopted').length, refused = res.filter((x) => x === 'refused').length;
      if (adopted) log(`device keys: ${adopted} earlier key(s) valid again`);
      if (refused) {
        const keep = readKeys().filter((k) => k === now || res[others.indexOf(k)] !== 'refused');
        try { fs.writeFileSync(keysFile, JSON.stringify(keep), { mode: 0o600 }); } catch {}
      }
      return { adopted, refused };
    },
    email: () => read('email') || null,
    async signOut({ forget = true, revoke = forget } = {}) {
      const url = read('url'), keys = [...new Set([read('token'), ...(forget ? readKeys() : [])].filter((k) => KEY.test(k || '')))];
      let revoked = true;
      if (revoke && url) {
        for (const k of keys) {
          let s = 0;
          for (let i = 0; i < 2 && !(s === 200 || s === 401); i++) s = await fetchImpl(url + '/api/token/revoke', { method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(10_000) }).then((r) => r.status, () => 0);
          if (!(s === 200 || s === 401)) revoked = false;
        }
        if (!revoked) { addKeys(keys); log('sign out: the website could not be reached to cancel this Mac\'s key'); }
      }
      if (forget && revoked) fs.rmSync(keysFile, { force: true });
      if (!forget) addKeys(keys);
      let agents = { ok: true, text: '' };
      if (!env.PUDDLE_DEV) {
        agents = await new Promise((resolve) => execFile('sh', [plugin, 'off'], { env: { ...env, PUDDLE_DIR: dir } },
          (err, stdout, stderr) => resolve({ ok: !err, text: String(stdout || '') + String(stderr || '') })));
        if (!agents.ok) log(`sign out: ${said(agents.text)}`);
      }
      for (const f of [inviteFile, emailFile, path.join(dir, 'token'), path.join(dir, 'url')]) fs.rmSync(f, { force: true });
      return { ok: agents.ok && revoked, revoked, agents: agents.ok, text: agents.text.trim().slice(0, 300) };
    },
    credentials: () => ({ token: read('token'), url: read('url') }),
    async connectAgent(only) {
      if (env.PUDDLE_DEV || !this.connected()) return { ok: false, text: 'not connected' };
      const via = ingest?.() || null;
      return new Promise((resolve) => execFile('sh', [plugin, 'connect'], { env: { ...env, PUDDLE_ONLY: only, PUDDLE_TOKEN: read('token'), PUDDLE_URL: read('url'), PUDDLE_DIR: dir, ...(via ? { PUDDLE_INGEST: via.url, PUDDLE_INGEST_TOKEN: via.token } : {}) } },
        (err, stdout, stderr) => resolve({ ok: !err, text: String(stdout || '') + String(stderr || '') })));
    },
    async refreshStatusLine() {
      if (env.PUDDLE_DEV || !this.connected()) return;
      await new Promise((resolve) => execFile('sh', [plugin, 'statusline'], { env: { ...env, PUDDLE_DIR: dir } }, (err, stdout, stderr) => { if (err) log(`status line: ${said(stderr || err.message)}`); resolve(); }));
    },
    async plan(reading) { return this.connected() ? call('POST', '/api/plan', reading) : { status: 401 }; },
    async presence(body) { return this.connected() ? call('POST', '/api/app/presence', body) : { status: 401 }; },
    async releases() { return this.connected() ? call('GET', '/api/app/releases') : { status: 401 }; },
    async sendIcon(bytes) { return this.connected() ? this.forward('/api/app/releases/icon', bytes, { type: 'image/png' }) : { status: 401 }; },
    async sendRelease(body) { return this.connected() ? call('POST', '/api/app/releases', body, 30_000) : { status: 401 }; },
    async dashboardLink(next) { return this.connected() ? call('POST', '/api/auth/device-link', next ? { next } : undefined) : { status: 401, data: {} }; },
    async nav() { return this.connected() ? call('GET', '/api/app/nav') : { status: 401, data: {} }; },
    async forward(p, body, { encoding = null, type = 'application/json', plain = body } = {}) {
      const url = read('url'), token = read('token');
      if (!url || !token) return { status: 401 };
      const sig = await signer.sign('POST', p, plain);
      const r = await fetchImpl(url + p, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': type, ...(encoding ? { 'content-encoding': encoding } : {}), 'x-puddle-sig': sig || (signer.enabled ? 'none' : 'off') }, body, signal: AbortSignal.timeout(30_000) });
      signer.nonce(r.headers?.get?.('x-puddle-nonce'));
      if (r.headers?.get?.('x-puddle-device') === 'register') register().catch(() => {});
      await r.arrayBuffer().catch(() => null);
      return { status: r.status };
    },
    async report(body) {
      if (this.connected()) return call('POST', '/api/app/report', body);
      const base = serviceUrl(env); if (!base) return { status: 0, data: {} };
      const text = JSON.stringify(body), sig = await signer.sign('POST', '/api/app/report', text);
      const r = await fetchImpl(base + '/api/app/report', { method: 'POST', headers: { 'content-type': 'application/json', 'x-puddle-sig': sig || (signer.enabled ? 'none' : 'off') }, body: text, signal: AbortSignal.timeout(30_000) });
      return { status: r.status, data: await r.json().catch(() => ({})) };
    },
    async alive(report = null) { return this.connected() ? call('POST', '/api/app/alive', report || {}) : { status: 401 }; },
    async share(action, body = {}) {
      const extra = action === 'show' ? { show: body.show } : action === 'line' ? { line: String(body.line ?? '').slice(0, 200) } : action === 'handle' ? { handle: String(body.handle ?? '').slice(0, 60) }
        : action === 'index' ? { on: Boolean(body.on) } : action === 'links' ? { links: Object.fromEntries(['github', 'x', 'site'].map((k) => [k, String(body.links?.[k] ?? '').slice(0, 200)])) } : {};
      return action ? call('POST', '/api/me/share', { action, ...extra }) : call('GET', '/api/me/share');
    },
    async layouts() { return call('GET', '/api/me/layout'); },
    async setLayout(body) { return call('POST', '/api/me/layout', body); },
    async photo(p) {
      const url = read('url'), token = read('token');
      if (!url || !token) return null;
      const r = await fetchImpl(url + p, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    },
    async colour() { return call('GET', '/api/me/colour'); },
    async setColour(body) { return call('POST', '/api/me/colour', { colour: body?.colour, at: body?.at }); },
    async join(code, team) {
      const share = toShare(team);
      const r = await call('POST', '/api/app/join', { code, share });
      if (r.status === 200) fs.rmSync(inviteFile, { force: true });
      return r;
    },
  };
}
