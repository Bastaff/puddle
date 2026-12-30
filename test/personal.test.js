import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-personal-'));
process.env.HOME = home;
const { startCompanion: start } = await import('../companion/server.js');
let key = '';
const startCompanion = (o) => { const c = start(o); key = c.access.key; return c; };
const { PERF_MAX } = await import('../companion/personal.js');

const ask = (port, p, { host = `127.0.0.1:${port}`, method = 'GET', headers = {}, body = null } = {}) => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, setHost: host != null, headers: { ...(host != null ? { host } : {}), authorization: `Bearer ${key}`, ...headers } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: b })); });
  r.on('error', no); if (body) r.write(body); r.end();
});
const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server.address().port)));

test('both helper servers answer only to their own address: another name pointing here is refused', async () => {
  const c = startCompanion({ home, env: { PUDDLE_DIR: path.join(home, '.puddle'), HOME: home }, log: () => {}, listen: false });
  try {
    const api = await listen(c.server), me = await listen(c.personal.server);
    for (const port of [api, me]) {
      const p = port === api ? '/api/choices' : '/api/popover';
      assert.equal((await ask(port, p)).status, 200, '127.0.0.1');
      assert.equal((await ask(port, p, { host: `localhost:${port}` })).status, 200, 'localhost');
      assert.equal((await ask(port, p, { host: `evil.example:${port}` })).status, 403, 'a rebound name');
      assert.equal((await ask(port, p, { host: '127.0.0.1:9' })).status, 403, 'another port');
      assert.ok([400, 403].includes((await ask(port, p, { host: null })).status), 'no name');
    }
    assert.equal((await ask(api, '/v1/logs', { method: 'POST', host: `attacker.test:${api}`, headers: { authorization: `Bearer ${c.ingest.token}`, 'content-type': 'application/json' }, body: '{}' })).status, 403);
    assert.equal((await ask(api, '/v1/logs', { method: 'POST', headers: { authorization: `Bearer ${c.ingest.token}`, 'content-type': 'application/json' }, body: '{}' })).status, 200, 'agents post to 127.0.0.1');
  } finally { c.close(); }
});

test('page timings: only accepted origins are answered, and the file stays bounded', async () => {
  const c = startCompanion({ home, env: { PUDDLE_DIR: path.join(home, '.puddle'), HOME: home }, log: () => {}, listen: false });
  try {
    const me = await listen(c.personal.server), dir = path.join(home, '.puddle', 'logs'), file = path.join(dir, 'perf.ndjson');
    const row = JSON.stringify([{ t: 1, view: 'me', kind: 'load', ms: 5 }]);
    const evil = await ask(me, '/api/perf', { method: 'POST', headers: { origin: 'https://evil.example' }, body: row });
    assert.equal(evil.status, 204); assert.equal(evil.headers['access-control-allow-origin'], undefined, 'no * for pages elsewhere');
    assert.ok(!fs.existsSync(file), 'nothing written for them');
    const own = await ask(me, '/api/perf', { method: 'POST', headers: { origin: `http://127.0.0.1:${me}` }, body: row });
    assert.equal(own.headers['access-control-allow-origin'], `http://127.0.0.1:${me}`);
    assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1);
    fs.truncateSync(file, PERF_MAX);
    await ask(me, '/api/perf', { method: 'POST', body: row });
    assert.ok(fs.statSync(file).size < 1000, 'a full file is set aside and a fresh one started');
    assert.equal(fs.statSync(file + '.1').size, PERF_MAX, 'one earlier file kept, no more');
    fs.truncateSync(file, PERF_MAX);
    await ask(me, '/api/perf', { method: 'POST', body: row });
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('perf')).sort(), ['perf.ndjson', 'perf.ndjson.1']);
  } finally { c.close(); }
});

test('a request body that is not valid is never quoted in the log', async () => {
  const logs = [], c = startCompanion({ home, env: { PUDDLE_DIR: path.join(home, '.puddle'), HOME: home }, log: (l) => logs.push(l), listen: false });
  try {
    const me = await listen(c.personal.server);
    const r = await ask(me, '/api/flag-feedback', { method: 'POST', headers: { origin: `http://127.0.0.1:${me}`, 'x-claude-usage': '1' }, body: 'secret words' });
    assert.equal(r.status, 500);
    const line = logs.find((l) => l.startsWith('personal: '));
    assert.match(line, /^personal: SyntaxError/);
    assert.doesNotMatch(logs.join('\n'), /secret|words/);
    assert.ok(line.length <= 210, line);
  } finally { c.close(); }
});

test.after(() => fs.rmSync(home, { recursive: true, force: true }));

test('one request brings several answers, each the same as asked alone; only counts can be packed, and only with the key', async () => {
  const c = startCompanion({ home, env: { PUDDLE_DIR: path.join(home, '.puddle'), HOME: home }, log: () => {}, listen: false });
  try {
    const port = await listen(c.personal.server), q = `from=${Date.now() - 864e5}&to=${Date.now()}&tz=0`;
    const urls = [`/api/card/limits?${q}`, `/api/card/nothing?${q}`, '/api/reports/index', `/api/work/tree?${q}`], pack = (list) => `/api/pack?${list.map((u) => `of=${encodeURIComponent(u)}`).join('&')}`;
    let got = null, alone = [];
    for (let i = 0; i < 40; i++) {
      got = await ask(port, pack(urls)); alone = [];
      for (const u of urls) { const r = await ask(port, u); alone.push([r.status, JSON.parse(r.body)]); }
      if ((await ask(port, pack(urls))).body === got.body) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(got.status, 200);
    assert.deepEqual(JSON.parse(got.body), alone);
    for (const bad of [[], ['/api/export.csv'], ['/api/me/layout'], ['/api/pack?of=/api/card/limits'], [urls[0], '/api/share']]) assert.equal((await ask(port, pack(bad))).status, 400, bad.join());
    assert.notEqual((await ask(port, pack(urls), { headers: { authorization: '' } })).status, 200);
  } finally { c.close(); }
});
