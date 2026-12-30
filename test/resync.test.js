import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { makeCloud } from '../companion/cloud.js';

test('session projects are sent again after signing in again, never twice within one sign-in', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-resync-'));
  const posted = [], requests = [];
  const fetchImpl = async (url, opts) => {
    const b = JSON.parse(opts.body), list = b.sessions || [b];
    requests.push(list.length); posted.push(...list.map((x) => x.session_id));
    return { status: 200, json: async () => ({ saved: list.length }) };
  };
  const cloud = makeCloud({ dir, env: {}, fetchImpl });
  const signIn = (token) => { fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(dir, 'token'), token); };
  const scan = { accounts: [], sessions: [{ id: 's1', tool: 'claude-code', repo: 'github.com/acme/web', folder: 'web', end: Date.now() }, { id: 's2', tool: 'codex', folder: 'notes', end: Date.now() }] };

  fs.writeFileSync(path.join(dir, 'synced.json'), JSON.stringify({ s1: 'github.com/acme/web|web|', s2: 'undefined|notes|' }));
  signIn('key-1');
  assert.equal((await cloud.syncContexts(scan)).sent, 2, 'first sync after this sign-in sends everything');
  assert.equal((await cloud.syncContexts(scan)).sent, 0, 'nothing twice within one sign-in');

  signIn('key-2');
  assert.equal((await cloud.syncContexts(scan)).sent, 2, 'a new sign-in sends every project again');
  assert.deepEqual(posted, ['s1', 's2', 's1', 's2']);
  assert.deepEqual(requests, [2, 2], 'one request per batch, not one per session');
  assert.ok(!fs.readFileSync(path.join(dir, 'synced.json'), 'utf8').includes('key-2'), 'the device key itself is never written down');
});

test('a session sent before Puddle knew its branch is sent once more with it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-branch-'));
  try {
    fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(dir, 'token'), 'key-1');
    const posted = [];
    let keeps = false;
    const cloud = makeCloud({ dir, env: {}, fetchImpl: async (url, opts) => { const b = JSON.parse(opts.body); posted.push(...(b.sessions || [b])); return { status: 200, json: async () => ({ saved: (b.sessions || [b]).length, ...(keeps ? { branch: true } : {}) }) }; } });
    const scan = { accounts: [], sessions: [{ id: 's1', tool: 'claude-code', repo: 'github.com/acme/web', folder: null, title: 'Fix login', branch: 'fix/login', end: Date.now() }, { id: 's2', tool: 'codex', folder: 'notes', branch: null, end: Date.now() }] };
    assert.equal((await cloud.syncContexts({ accounts: [], sessions: scan.sessions.map(({ branch, ...s }) => s) })).sent, 2);
    assert.equal((await cloud.syncContexts(scan)).sent, 1, 'a website that does not keep branches yet is sent it');
    assert.equal((await cloud.syncContexts(scan)).sent, 1, 'and again, until one keeps it');
    keeps = true;
    posted.length = 0;
    assert.equal((await cloud.syncContexts(scan)).sent, 1, 'only the session with a branch goes again');
    assert.deepEqual(posted.map((x) => [x.session_id, x.branch, x.title]), [['s1', 'fix/login', 'Fix login']]);
    assert.equal((await cloud.syncContexts(scan)).sent, 0, 'and only once');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a Mac back after days away sends hundreds of sessions in a few batches, and still works when only one is taken at a time', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-batch-'));
  fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(dir, 'token'), 'key-1');
  const sessions = Array.from({ length: 1800 }, (_, i) => ({ id: `d${i}`, tool: 'claude-code', folder: 'work', end: Date.now() }));
  const requests = [];
  const cloud = makeCloud({ dir, env: {}, fetchImpl: async (url, opts) => { const b = JSON.parse(opts.body); requests.push(b.sessions ? b.sessions.length : 1); return { status: 200, json: async () => ({ saved: b.sessions?.length ?? 1 }) }; } });
  assert.equal((await cloud.syncContexts({ accounts: [], sessions })).sent, 1800);
  assert.ok(requests.length <= 20, `${requests.length} requests for 1800 sessions`);

  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-batch-old-'));
  fs.writeFileSync(path.join(old, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(old, 'token'), 'key-1');
  const one = [];
  const legacy = makeCloud({ dir: old, env: {}, fetchImpl: async (url, opts) => { const b = JSON.parse(opts.body); if (!b.session_id) return { status: 400, json: async () => ({ error: 'session_id required' }) }; one.push(b.session_id); return { status: 200, json: async () => ({}) }; } });
  assert.equal((await legacy.syncContexts({ accounts: [], sessions: sessions.slice(0, 5) })).sent, 5, 'an older website still gets every session');
  assert.deepEqual(one, ['d0', 'd1', 'd2', 'd3', 'd4']);
});

test('what was sent is kept as a short hash: an older plain list is rewritten without sending again, and forgotten after 90 days', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-synced-')), file = path.join(dir, 'synced.json'), realNow = Date.now;
  try {
    fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(dir, 'token'), 'key-1');
    const posted = [];
    const cloud = makeCloud({ dir, env: {}, fetchImpl: async (url, opts) => { const list = JSON.parse(opts.body).sessions; posted.push(...list.map((x) => x.session_id)); return { status: 200, json: async () => ({ saved: list.length, branch: true, rules: 1e9 }) }; } });
    const signIn = cloud.signInKey(), session = (id, title) => ({ id, tool: 'claude-code', repo: 'github.com/acme/secret', folder: 'client', title, branch: 'fix/login', end: Date.now() });
    const plain = (title) => `github.com/acme/secret|client|${title}|fix/login`;
    fs.writeFileSync(file, JSON.stringify({ signIn, sent: { s1: plain('One'), s2: `~${plain('Two')}`, s3: plain('Old name'), gone: plain('Gone'), odd: 5, empty: null } }));
    const scan = { accounts: [], sessions: [session('s1', 'One'), session('s2', 'Two'), session('s3', 'New name')] };
    await cloud.syncContexts(scan);
    assert.deepEqual(posted.sort(), ['s2', 's3'], 'the unsure one and the renamed one only');
    const kept = () => JSON.parse(fs.readFileSync(file, 'utf8')).sent;
    assert.deepEqual(Object.keys(kept()).sort(), ['gone', 's1', 's2', 's3']);
    for (const v of Object.values(kept())) assert.match(v[0], /^[0-9a-f]{16}$/);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /acme|client|login|One|name/);
    assert.equal((await cloud.syncContexts(scan)).sent, 0);
    Date.now = () => realNow() + 91 * 86400_000;
    scan.sessions = [session('s1', 'One')];
    assert.equal((await cloud.syncContexts(scan)).sent, 0, 'one still there is not sent again');
    assert.deepEqual(Object.keys(kept()), ['s1'], 'one not seen for 90 days is dropped');
    Date.now = realNow;
    for (const bad of ['', '{', 'null', '5', '[]', JSON.stringify({ signIn, sent: 'x' }), JSON.stringify({ signIn, sent: { s1: [1, 2] } }), JSON.stringify({ signIn: 'other', sent: { s1: plain('One') } })]) {
      fs.writeFileSync(file, bad);
      assert.equal((await cloud.syncContexts(scan)).sent, 1, bad);
      assert.deepEqual(Object.keys(kept()).includes('s1'), true, bad);
    }
    fs.writeFileSync(file, JSON.stringify({ signIn: 'other', sent: { s1: plain('One') } }));
    await cloud.syncContexts({ accounts: [], sessions: [] });
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /acme/, 'an earlier sign-in leaves no names');
  } finally { Date.now = realNow; fs.rmSync(dir, { recursive: true, force: true }); }
});
