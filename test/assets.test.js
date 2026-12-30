import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { makeAssets, KEPT } from '../collector/assets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'collector/public'), ME = path.join(ROOT, 'companion/public/me');
const PAGES = [...['index', 'person', 'work', 'project'].map((n) => path.join(PUBLIC, `${n}.html`)), ...['index', 'mac', 'popover', 'report'].map((n) => path.join(ME, `${n}.html`))];
const links = (html) => [...html.matchAll(/<(?:script|link)[^>]*\s(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
const small = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-assets-'));
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
  return { dir, put: (f, text) => fs.writeFileSync(path.join(dir, f), text), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
};
async function served(assets, extra, run) {
  const s = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); if (!assets.answer(req, res, { path: u.pathname, v: u.searchParams.get('v'), ...extra })) { res.writeHead(404); res.end(); } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const ask = (p, headers = {}) => new Promise((ok, no) => http.get({ port: s.address().port, path: p, headers }, (r) => { const b = []; r.on('data', (c) => b.push(c)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(b) })); }).on('error', no));
  try { await run(ask); } finally { s.close(); }
}

test('every file a page links is there under the hash of its contents, and a group is its files in order', () => {
  const a = makeAssets({ roots: [['/me/', ME], ['/', PUBLIC]], joined: true }), apart = makeAssets({ roots: [['/me/', ME], ['/', PUBLIC]], joined: false });
  for (const file of PAGES) {
    const raw = fs.readFileSync(file, 'utf8'), one = links(a.page(raw)), each = links(apart.page(raw));
    for (const u of [...one, ...each]) {
      const [p, v] = u.split('?v=');
      assert.equal(a.get(p)?.v, v, `${path.basename(file)}: ${u}`);
      if (p.startsWith('/all/') && p.endsWith('.js')) new vm.Script(a.get(p).body().toString(), { filename: p });
    }
    const flat = (list, ext) => list.map((u) => u.split('?')[0]).filter((p) => p.endsWith(ext)).flatMap((p) => (p.startsWith('/all/') ? p.slice(5, -ext.length).split('+').map((x) => `/${x}${ext}`) : [p]));
    for (const ext of ['.js', '.css']) assert.deepEqual(flat(one, ext), flat(each, ext), `${path.basename(file)}: the same ${ext} files in the same order`);
    for (const u of one.filter((x) => x.startsWith('/all/'))) {
      const p = u.split('?')[0], ext = path.extname(p), body = a.get(p).body().toString();
      let at = 0;
      for (const x of flat([p], ext)) { const text = a.get(x).body().toString(), i = body.indexOf(text, at); assert.ok(i >= at, `${p} holds ${x} whole, after the one before`); at = i + text.length; }
    }
  }
});

test('changing a file changes its address and that of everything that uses it, nothing else', () => {
  const d = small({ 'a.js': "import '/b.js';", 'b.js': 'export const b = 1;', 'c.js': 'let c;', 'd.css': 'a{background:url(/e.svg)}', 'e.svg': '<svg/>' });
  try {
    const a = makeAssets({ roots: [['/', d.dir]] }), all = () => Object.fromEntries(['a.js', 'b.js', 'c.js', 'd.css', 'e.svg'].map((f) => [f, a.url(`/${f}`)]));
    const was = all();
    assert.equal(a.get('/a.js').body().toString(), `import '${was['b.js']}';`);
    d.put('b.js', 'export const b = 22;'); d.put('e.svg', '<svg id="x"/>');
    const now = all();
    assert.deepEqual(Object.keys(was).filter((k) => was[k] !== now[k]), ['a.js', 'b.js', 'd.css', 'e.svg']);
    assert.equal(a.get('/a.js').body().toString(), `import '${now['b.js']}';`);
  } finally { d.done(); }
});

test('files that import each other both change', () => {
  const d = small({ 'a.js': "import '/b.js';", 'b.js': "import '/a.js';" });
  try {
    const a = makeAssets({ roots: [['/', d.dir]] }), was = [a.url('/a.js'), a.url('/b.js')];
    d.put('b.js', "import '/a.js'; let x;");
    assert.notEqual(a.url('/a.js'), was[0]); assert.notEqual(a.url('/b.js'), was[1]);
  } finally { d.done(); }
});

test('only plain neighbours are joined; modules, defer and marked scripts stay where they are; inlined text cannot end its tag', () => {
  const d = small({ 'a.js': 'let a;', 'b.js': 'let b;', 'c.js': "const s = '</script>';", 'm.js': 'export {};', 'x.css': 'a{}', 'y.css': 'b{}' });
  try {
    const a = makeAssets({ roots: [['/', d.dir]], joined: true }), bare = (h) => a.page(h).replace(/\?v=[0-9a-f]{16}/g, '');
    assert.equal(bare('<link rel="stylesheet" href="/x.css"><script src="/a.js"></script><link rel="stylesheet" href="/y.css">\n<script src="/b.js"></script>'), '<link rel="stylesheet" href="/all/x+y.css"><script src="/all/a+b.js"></script>');
    const kept = '<script src="/a.js" data-auto></script><script src="/b.js" defer></script><script type="module" src="/m.js"></script><script src="/a.js"></script>';
    assert.equal(bare(kept), kept);
    assert.equal(bare('<script src="/c.js" data-inline></script>'), "<script>const s = '<\\/script>';</script>");
    assert.equal(bare('<script src="/gone.js"></script><script src="/a.js"></script>'), '<script src="/gone.js"></script><script src="/a.js"></script>');
  } finally { d.done(); }
});

test('kept for good only under its own address; compressed once; nothing outside the folder', async () => {
  const long = `const x = '${'puddle '.repeat(900)}';`, d = small({ 'a.js': long, 'b.js': 'let b;', 'mock-a.js': 'let m;' });
  try {
    const a = makeAssets({ roots: [['/', d.dir]], refuse: (p) => p.startsWith('/mock-'), joined: true });
    const u = a.url('/a.js'), group = a.page('<script src="/a.js"></script><script src="/b.js"></script>').match(/src="([^"]+)"/)[1];
    await served(a, {}, async (ask) => {
      const r = await ask(u);
      assert.equal(r.headers['cache-control'], KEPT); assert.equal(r.body.toString(), long);
      assert.equal((await ask('/a.js')).headers['cache-control'], 'no-cache');
      assert.equal((await ask('/a.js?v=0000000000000000')).headers['cache-control'], 'no-cache');
      assert.equal((await ask(u, { 'if-none-match': r.headers.etag })).status, 304);
      const gz = await ask(u, { 'accept-encoding': 'gzip' });
      assert.equal(gz.headers['content-encoding'], 'gzip'); assert.equal(zlib.gunzipSync(gz.body).toString(), long);
      await a.ready([`<script src="/a.js"></script><script src="/b.js"></script>`]);
      const br = await ask(group, { 'accept-encoding': 'gzip, br' });
      assert.equal(br.headers['content-encoding'], 'br'); assert.ok(zlib.brotliDecompressSync(br.body).toString().includes(long)); assert.equal(br.headers['cache-control'], KEPT);
      for (const p of ['/mock-a.js', '/all/a+mock-a.js', '/all/a+a.js', '//a.js', '/all/a+gone.js', '/../package.json', '/%2e%2e/package.json']) assert.equal((await ask(p)).status, 404, p);
    });
    await served(a, { compress: false }, async (ask) => assert.equal((await ask(u, { 'accept-encoding': 'gzip, br' })).headers['content-encoding'], undefined));
  } finally { d.done(); }
});
