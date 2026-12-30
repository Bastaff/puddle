import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

export const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2' };
export const KEPT = 'public, max-age=31536000, immutable';
const REF = /(["'(])(\/[\w./-]+\.(?:js|css|svg|png|webp|woff2|json))(["')])/g;
const INLINE = /<script src="(\/[\w./-]+\.js)" data-inline><\/script>/g;
const SCRIPT = '<script src="(?:\\/[\\w./-]+\\.js)"><\\/script>', STYLE = '<link rel="stylesheet" href="(?:\\/[\\w./-]+\\.css)">';
const RUN = new RegExp(`(?:${SCRIPT}|${STYLE})(?:\\s*(?:${SCRIPT}|${STYLE}))+`, 'g');
const WRITTEN = /\.(js|css)$/, SQUEEZED = /\.(js|css|svg|json|txt|html)$/, ALL = '/all/';
const sum = (...parts) => { const h = createHash('sha256'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 16); };
const glue = (ext, texts) => (ext === '.js' ? `;${texts.join('\n;\n')}` : texts.join('\n'));

export function makeAssets({ roots, refuse = () => false, still = false, joined = process.env.PUDDLE_FILES !== 'apart' }) {
  const files = new Map(), marks = new Map(), texts = new Map(), groups = new Map(), packs = new Map();
  let squeezing = Promise.resolve();

  function find(p) {
    if (refuse(p) || path.posix.normalize(p) !== p) return null;
    for (const [at, dir] of roots) {
      if (!p.startsWith(at)) continue;
      const file = path.join(dir, path.normalize(p.slice(at.length)));
      if (file.startsWith(dir + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
    }
    return null;
  }
  function look(p) {
    const had = files.get(p), file = find(p), st = file && fs.statSync(file, { throwIfNoEntry: false });
    if (!st) { if (had) { files.delete(p); forget(); } return null; }
    if (had?.file === file && had.mtime === st.mtimeMs && had.size === st.size) return had;
    const raw = fs.readFileSync(file), f = { file, mtime: st.mtimeMs, size: st.size, raw, own: sum(raw), refs: WRITTEN.test(p) ? [...new Set([...raw.toString('utf8').matchAll(REF)].map((m) => m[2]))] : [] };
    files.set(p, f); forget();
    return f;
  }
  const forget = () => { marks.clear(); texts.clear(); packs.clear(); };
  const fresh = () => { if (!still) for (const p of [...files.keys()]) look(p); };
  const known = (p) => files.get(p) || look(p);

  function mark(p) {
    if (marks.has(p)) return marks.get(p);
    const seen = new Set([p]);
    for (const x of seen) for (const r of files.get(x).refs) if (!seen.has(r) && known(r)) seen.add(r);
    const v = sum(...[...seen].sort().flatMap((x) => [x, files.get(x).own]));
    marks.set(p, v);
    return v;
  }
  const url = (p) => (known(p) ? `${p}?v=${mark(p)}` : p);
  const versioned = (text) => text.replace(REF, (m, a, p, b) => `${a}${url(p)}${b}`);
  const text = (p) => { if (!texts.has(p)) texts.set(p, versioned(known(p).raw.toString('utf8'))); return texts.get(p); };

  function group(list) {
    const ext = path.extname(list[0]), p = `${ALL}${list.map((x) => x.slice(1, -ext.length)).join('+')}${ext}`;
    return { p, ext, list, v: sum(...list.map(mark)) };
  }
  function named(p) {
    const ext = path.extname(p), list = p.slice(ALL.length, -ext.length).split('+').map((x) => `/${x}${ext}`);
    return WRITTEN.test(p) && new Set(list).size === list.length && list.every(known) ? group(list) : null;
  }
  const alone = { js: (p) => `<script src="${p}"></script>`, css: (p) => `<link rel="stylesheet" href="${p}">` };
  function run(m) {
    const all = [...m.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((x) => x[1]);
    if (!all.every(known)) return m;
    return ['css', 'js'].map((kind) => {
      const list = [...new Set(all.filter((p) => p.endsWith(`.${kind}`)))];
      if (list.length < 2) return list.map(alone[kind]).join('');
      const g = group(list);
      groups.set(g.p, true);
      return alone[kind](`${g.p}?v=${g.v}`);
    }).join('');
  }
  function page(html) {
    fresh();
    const whole = html.replace(INLINE, (m, p) => (known(p) ? `<script>${text(p).replace(/<\/script/gi, '<\\/script')}</script>` : m));
    return versioned(joined ? whole.replace(RUN, run) : whole);
  }

  function get(p) {
    fresh();
    if (p.startsWith(ALL)) {
      const g = named(p);
      return g && { p, v: g.v, type: TYPES[g.ext], body: () => Buffer.from(glue(g.ext, g.list.map(text))), listed: groups.has(p) };
    }
    if (!known(p)) return null;
    return { p, v: mark(p), type: TYPES[path.extname(p)] || 'application/octet-stream', body: () => (WRITTEN.test(p) ? Buffer.from(text(p)) : files.get(p).raw), listed: true };
  }
  function pack(f) {
    const key = `${f.p}|${f.v}`;
    if (packs.has(key)) return packs.get(key);
    const raw = f.body(), k = { raw, gz: null, br: null, asked: false };
    if (f.listed) packs.set(key, k);
    return k;
  }
  function squeeze(k) {
    if (k.asked) return squeezing;
    k.asked = true;
    return (squeezing = squeezing.then(() => new Promise((ok) => zlib.brotliCompress(k.raw, { params: { [zlib.constants.BROTLI_PARAM_SIZE_HINT]: k.raw.length } }, (e, out) => { if (!e) k.br = out; ok(); }))));
  }
  function answer(req, res, { path: p, v, loose = 'no-cache', headers = {}, compress = true }) {
    const f = get(p);
    if (!f) return false;
    const etag = `"${f.v}"`, head = { 'cache-control': v === f.v ? KEPT : loose, etag, ...(compress ? { vary: 'accept-encoding' } : {}) };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); res.end(); return true; }
    const k = pack(f), takes = String(req.headers['accept-encoding'] || ''), small = !compress || !f.listed || k.raw.length <= 1024 || !SQUEEZED.test(p);
    if (!small && /\bbr\b/.test(takes)) squeeze(k);
    const how = small ? null : k.br && /\bbr\b/.test(takes) ? 'br' : /\bgzip\b/.test(takes) ? 'gzip' : null;
    const body = how === 'br' ? k.br : how ? (k.gz ||= zlib.gzipSync(k.raw, { level: 9 })) : k.raw;
    res.writeHead(200, { 'content-type': f.type, ...head, 'content-length': body.length, ...(how ? { 'content-encoding': how } : {}), ...headers });
    res.end(body);
    return true;
  }
  async function ready(htmls) {
    for (const h of htmls) for (const m of page(h).matchAll(/["'(](\/[\w./+-]+)\?v=[0-9a-f]{16}["')]/g)) { const f = get(m[1]); if (f && SQUEEZED.test(f.p)) { const k = pack(f); if (k.raw.length > 1024) await squeeze(k); } }
  }
  return { page, url: (p) => { fresh(); return url(p); }, get, answer, ready };
}
