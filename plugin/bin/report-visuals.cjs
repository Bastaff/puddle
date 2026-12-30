const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { image, typeOf, sizeOf, frames, square, ICONS, SHOTS, ICON_MAX, SHOT_MAX } = require('./report.cjs');
const { repoOf, gitIn, SKIP } = require('./report-facts.cjs');

const PICTURE = /\.(png|svg|jpe?g|webp|gif)$/i, ICON_MIN = 128, SHOT_MIN = 600, MARGIN = 0.02, PIXELS = 1 << 24, ICON_N = 5, SHOT_N = 12;
const NOT_SHOT = /(^|[-_./])(logo|logotype|wordmark|word-mark|icon|icons|favicon|badge|badges|button|avatar|avatars|sponsor|sponsors|tray|mark|appiconset|download)([-_.@/0-9]|$)/i;
const ICON_SOURCES = ['website icon', 'web manifest', 'icon file', 'iOS or Play Store icon', 'Mac app icon'];
const SHOT_SOURCES = ['README', 'share image', 'screenshots folder', 'social preview'];
const read = (f, max) => { try { const s = fs.lstatSync(f); return s.isFile() && s.size <= max ? fs.readFileSync(f) : null; } catch { return null; } };

function margin(b) {
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), depth = b[24], colour = b[25], channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour];
  if (!w || !h || w * h > PIXELS || !channels) return null;
  if (colour !== 4 && colour !== 6 && colour !== 3) return 0;
  const data = [];
  let clear = null;
  for (let i = 8; i + 12 <= b.length;) {
    const n = b.readUInt32BE(i), kind = b.toString('latin1', i + 4, i + 8), body = b.subarray(i + 8, i + 8 + n);
    if (kind === 'IDAT') data.push(body); else if (kind === 'tRNS') clear = body; else if (kind === 'IEND') break;
    i += 12 + n;
  }
  if (colour === 3 && !clear) return 0;
  if (b[28] || (colour === 3 ? depth > 8 : depth !== 8 && depth !== 16)) return null;
  const bits = channels * depth, bpp = Math.max(1, bits >> 3), row = Math.ceil(w * bits / 8);
  let raw; try { raw = zlib.inflateSync(Buffer.concat(data), { maxOutputLength: (row + 1) * h }); } catch { return null; }
  if (raw.length < (row + 1) * h) return null;
  const alpha = colour === 3
    ? (line, x) => { const v = (line[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1); return v < clear.length ? clear[v] : 255; }
    : (line, x) => line[x * bpp + bpp - depth / 8];
  let prev = Buffer.alloc(row), top = -1, bottom = -1, left = w, right = -1;
  for (let y = 0; y < h; y++) {
    const at = y * (row + 1), f = raw[at], line = raw.subarray(at + 1, at + 1 + row);
    if (f) for (let i = 0; i < row; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, u = prev[i];
      if (f === 1) line[i] += a;
      else if (f === 2) line[i] += u;
      else if (f === 3) line[i] += (a + u) >> 1;
      else { const c = i >= bpp ? prev[i - bpp] : 0, p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c); line[i] += pa <= pu && pa <= pc ? a : pu <= pc ? u : c; }
    }
    let x = 0; while (x < w && alpha(line, x) < 128) x++;
    if (x < w) { let z = w - 1; while (alpha(line, z) < 128) z--; if (top < 0) top = y; bottom = y; if (x < left) left = x; if (z > right) right = z; }
    prev = line;
  }
  return top < 0 ? 1 : Math.max(left / w, (w - 1 - right) / w, top / h, (h - 1 - bottom) / h);
}

const attr = (tag, k) => { const m = tag.match(new RegExp(`(?:^|[\\s"'])${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\\{?["'\`]([^"'\`]*))`, 'i')); return m ? m[1] ?? m[2] ?? m[3] : null; };

function visuals(folder) {
  const { root, error } = repoOf(folder);
  if (error) return { error };
  const git = gitIn(root), real = fs.realpathSync(root);
  const files = (git('ls-files', '-s', '-z') || '').split('\0').flatMap((l) => { const m = /^100\d+ \S+ 0\t([\s\S]+)$/.exec(l); return m && !SKIP.test(m[1]) ? [m[1]] : []; });
  const tracked = new Set(files), pictures = files.filter((f) => PICTURE.test(f));
  const find = (href, base) => {
    let p = String(href || '').trim(); if (!p || /^(data|javascript):/i.test(p)) return null;
    p = p.replace(/^(https?:)?\/\/[^/]+/i, '').replace(/[?#].*$/, ''); try { p = decodeURIComponent(p); } catch {}
    if (!PICTURE.test(p)) return null;
    const rel = path.posix.normalize(p.startsWith('/') ? p.slice(1) : path.posix.join(path.posix.dirname(base), p));
    if (tracked.has(rel)) return rel;
    const tail = `/${path.posix.normalize(p).replace(/^(\.\.?\/)*\/*/, '')}`;
    return pictures.filter((f) => `/${f}`.endsWith(tail)).sort((a, b) => a.length - b.length)[0] || null;
  };
  const text = (f) => read(path.join(root, f), 1 << 20)?.toString('utf8') || '';
  const holding = (re) => (git('grep', '-l', '-z', '-I', '-i', '-E', re) || '').split('\0').filter((f) => tracked.has(f) && !/\.(md|markdown|txt|json|lock)$/i.test(f) && !/(^|\/)(tests?|__tests__|spec|fixtures|examples?|mocks?|mock-[^/]*)(\/|$)|[.-](test|spec)\./i.test(f)).slice(0, 200);
  const found = { icons: new Map(), shots: new Map() }, add = (kind, f, rank, extra = {}) => { if (f && !found[kind].has(f)) found[kind].set(f, { file: f, rank, ...extra }); };

  for (const f of holding('rel=["\'`](shortcut )?(icon|apple-touch-icon)')) for (const [tag] of text(f).matchAll(/<link\b[^>]*>/gi)) if (/^(shortcut )?(icon|apple-touch-icon)/i.test(attr(tag, 'rel') || '')) add('icons', find(attr(tag, 'href'), f), 0);
  for (const f of files) if (/(^|\/)(manifest\.json|[^/]+\.webmanifest)$/i.test(f)) { try { for (const i of JSON.parse(text(f)).icons || []) add('icons', find(i?.src, f), 1); } catch {} }
  const mac = new Set(files.filter((f) => /\.appiconset\/Contents\.json$/.test(f) && /"idiom"\s*:\s*"mac"/.test(text(f)) && !/"idiom"\s*:\s*"(iphone|ipad|universal|ios-marketing)"/.test(text(f))).map((f) => path.posix.dirname(f)));
  for (const f of pictures) {
    const dir = path.posix.dirname(f), set = /\.appiconset$/.test(dir), store = /ic_launcher-playstore|playstore-icon|(^|\/)fastlane\/metadata\/android\/[^/]+\/images\/icon\./i.test(f);
    if (set) add('icons', f, mac.has(dir) ? 4 : 3);
    else if (store) add('icons', f, 3);
    else if (/(^|\/)(src-tauri|[^/]*app|mac(os)?|electron|build)\/icons?\/(icon|128x128(@2x)?)\.png$/i.test(f)) add('icons', f, 4);
    else if (/(^|\/)(favicon|apple-touch-icon|android-chrome|app-?icon|brand-?(icon|mark)|logo-?mark|mark|icon|logo)([-_.@0-9x]|color|colour|dark|light|live|still|static)*\.\w+$/i.test(f)) add('icons', f, 2);
  }

  for (const f of files.filter((x) => /^(\.github\/|docs\/)?readme(\.[\w-]+)?\.(md|markdown|rst|html)$/i.test(x) || /^readme$/i.test(x)).sort((a, b) => a.length - b.length)) {
    const s = text(f), hits = [];
    for (const m of s.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)) hits.push([m.index, m[1], null]);
    for (const m of s.matchAll(/<(img|source)\b[^>]*>/gi)) { const media = attr(m[0], 'media') || ''; for (const src of [attr(m[0], 'src'), ...(attr(m[0], 'srcset') || '').split(',').map((x) => x.trim().split(/\s+/)[0])]) if (src) hits.push([m.index, src, /dark/i.test(media) ? 'dark' : null]); }
    for (const [, src, theme] of hits.sort((a, b) => a[0] - b[0])) add('shots', find(src, f), 0, theme ? { theme } : {});
  }
  for (const f of holding('(og|twitter):image')) for (const [tag] of text(f).matchAll(/<meta\b[^>]*>/gi)) if (/^(og|twitter):image(:url|:src)?$/i.test(attr(tag, 'property') || attr(tag, 'name') || '')) add('shots', find(attr(tag, 'content'), f), 1);
  for (const f of pictures) {
    if (/(^|\/)(social|social-preview|social-card|og|og-image|opengraph-image|twitter-image)\.\w+$/i.test(f)) add('shots', f, 3);
    else if (/(^|\/)(screenshots?|screens|docs|fastlane|store|store-listing|app-?store|play-?store)\//i.test(f)) add('shots', f, 2);
  }

  const measure = (kind, x) => {
    const icon = kind === 'icons', file = path.join(root, x.file), max = icon ? ICON_MAX : SHOT_MAX;
    let st, at; try { st = fs.lstatSync(file); at = fs.realpathSync(file); } catch { return null; }
    if (!st.isFile() || at !== path.join(real, x.file)) return null;
    let body = read(file, max), refused = null;
    if (!body) { try { const fd = fs.openSync(file, 'r'); body = Buffer.alloc(1 << 16); body = body.subarray(0, fs.readSync(fd, body, 0, body.length, 0)); fs.closeSync(fd); } catch { return null; } }
    const type = typeOf(body), size = type && sizeOf(body, type);
    if (!type || (!icon && (type === 'svg' || NOT_SHOT.test(x.file)))) return null;
    try { image(file, '', icon ? ICONS : SHOTS, max); } catch (e) { refused = e.message.replace(/^: /, '').replace(/, got ".*"$/, ''); }
    const [w, h] = size || [null, null], n = st.size > max ? null : frames(body, type), space = !icon || !size || st.size > max ? null : type === 'png' ? margin(body) : type === 'jpg' ? 0 : null, flags = [];
    if (refused) flags.push(refused);
    if (!size) flags.push('size not readable');
    if (icon && size) {
      if (!square(size)) { flags.push('not square'); refused = 'not square'; }
      if (type !== 'svg' && Math.min(w, h) < ICON_MIN) flags.push(`under ${ICON_MIN} px`);
      if (space > MARGIN) flags.push('margin over 2%');
    }
    if (!icon && size && w < SHOT_MIN) flags.push(`under ${SHOT_MIN} px wide`);
    if (!icon && (x.rank === 1 || x.rank === 3)) flags.push('may be a logo banner');
    const name = path.posix.basename(x.file).replace(/\.\w+$/, ''), theme = x.theme || name.match(/(?:^|[-_.])(dark|light)(?=[-_.@]|$)/i)?.[1].toLowerCase() || null;
    const key = `${path.posix.dirname(x.file)}/${name.replace(/(^|[-_.])(dark|light|live|animated|anim|still|static)(?=[-_.@]|$)/gi, '').replace(/@\dx/g, '').replace(icon ? /[-_]?\d+(x\d+)?$/ : /$^/, '')}`;
    return { ...x, key, refused, out: { path: file, source: (icon ? ICON_SOURCES : SHOT_SOURCES)[x.rank], type, width: w && Math.round(w), height: h && Math.round(h), bytes: st.size, ...(icon ? { square: size ? square(size) : null, margin: space == null ? null : Math.round(space * 1000) / 1000 } : {}), frames: n, ...(theme ? { theme } : {}), flags } };
  };

  const ranked = (kind, most) => {
    const icon = kind === 'icons', groups = new Map();
    for (const x of found[kind].values()) { const m = measure(kind, x); if (m) { if (!groups.has(m.key)) groups.set(m.key, []); groups.get(m.key).push(m); } }
    const poor = (m) => (m.refused || !m.out.width ? 2 : m.out.flags.length ? 1 : 0), moves = (m) => (m.out.frames > 1 ? 1 : 0);
    const best = (a, b) => poor(a) - poor(b) || (a.out.theme === 'dark') - (b.out.theme === 'dark') || (icon ? moves(a) - moves(b) : moves(b) - moves(a)) || (b.out.type === 'svg') - (a.out.type === 'svg') || (b.out.width || 0) - (a.out.width || 0);
    const list = [...groups.values()].map((g) => { g.sort(best); return { g, rank: Math.min(...g.map((m) => m.rank)) }; });
    list.sort((a, b) => poor(a.g[0]) - poor(b.g[0]) || a.rank - b.rank);
    return list.slice(0, most).map(({ g }, i) => ({ ...g[0].out, preferred: poor(g[0]) < 2 && (!icon || i === 0), ...(g.length > 1 ? { variants: g.slice(1).map((m) => m.out) } : {}) }));
  };
  const icons = ranked('icons', ICON_N), shots = ranked('shots', SHOT_N), usable = (l) => l.some((x) => x.preferred);
  const none = [!usable(icons) && 'icon', !usable(shots) && 'shots'].filter(Boolean);
  return { folder: root, icons, shots, say: none.length ? `No usable ${none.join(' and no usable ').replace('shots', 'screenshot')} in this repository: leave ${none.map((x) => `about.${x}`).join(' and ')} out, Puddle draws its own.` : 'Look at each picture before using it.' };
}

function main(argv) {
  if (argv.length !== 1 || argv[0].startsWith('--')) { process.stderr.write('usage: puddle report-visuals <folder>\n'); return 2; }
  const out = visuals(argv[0]);
  if (out.error) { process.stderr.write(`puddle: ${out.error}\n`); return 1; }
  process.stdout.write(JSON.stringify(out, null, 1) + '\n');
  return 0;
}

module.exports = { visuals, margin, frames, main };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
