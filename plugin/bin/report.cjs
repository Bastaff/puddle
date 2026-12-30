const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');

const MOVES = ['design', 'plan', 'ask', 'approve', 'bug', 'pushback', 'status', 'delegate', 'decide', 'verify', 'ship', 'tidy', 'handson', 'investigate', 'options', 'rule'];
const KINDS = ['found', 'decided', 'built', 'fixed', 'dropped', 'open'];
const MOODS = ['delighted', 'angry', 'impatient', 'confused', 'worried', 'doubtful', 'sorry'];
const NOTES = ['new', 'better', 'fixed'];
const DAY = /^\d{4}-\d{2}-\d{2}$/, AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

class Bad extends Error {}
const no = (where, why) => { throw new Bad(`${where}: ${why}`); };
const show = (v) => (v === undefined ? 'missing' : JSON.stringify(v));
const SHORT = 100, LINE = 672, STDIN_MAX = 339920;
const WORDS = [13, 21], NO_SPACES = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/, GAP = 25;
const MOST = { projects: 16, releases: 68, notes: 216, ripples: 808, langs: 16, soft: 20 };
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LINK = /\bhttps?:\/\/([A-Za-z0-9.-]+)(:\d+)?[^\s"'<>)]*/g;
const PRIVATE = [
  ['a file path', /(?:~|\/)(?:[^\s"'<>:,()]+\/)+[^\s"'<>:,()]*/],
  ['a key', /\b(jl|sk|pk|ghp|gho|xox[abp])_[A-Za-z0-9_-]{8,}/],
  ['a key', /\b[A-Fa-f0-9]{32,}\b/],
  ['a key', /\b[A-Za-z0-9+/_-]{40,}={0,2}/],
];
const text = (v, where, max = SHORT) => {
  if (typeof v !== 'string' || !v.trim()) no(where, `needs text, got ${show(v)}`);
  const n = [...v.trim()].length;
  if (n > max) no(where, `needs at most ${max} characters, got ${n}`);
  return v.trim();
};
const words = (v, where, max = LINE) => {
  const t = text(v, where, max), s = t.replace(CONTROL, ''), u = s.replace(LINK, '<url>');
  const has = EMAIL.test(s) ? 'an email address' : PRIVATE.find(([, re]) => re.test(u))?.[0];
  if (has) no(where, `has ${has}: say it in plain words`);
  return t;
};
const sentence = (v, where) => {
  const t = words(v, where), n = (t.match(/[^ \t\r\n\u00a0\u2009\u202f]+/g) || []).length;
  if (!NO_SPACES.test(t) && (n < WORDS[0] || n > WORDS[1])) no(where, `needs one sentence of 15 to 18 words, got ${n}`);
  return t;
};
const one = (v, list, where) => (list.includes(v) ? v : no(where, `${show(v)} is not one of ${list.join(', ')}`));
const day = (v, where) => (typeof v === 'string' && DAY.test(v) ? v : no(where, `needs YYYY-MM-DD, got ${show(v)}`));
const at = (v, where) => (typeof v === 'string' && AT.test(v) ? v : no(where, `needs YYYY-MM-DDTHH:MM, got ${show(v)}`));
const list = (v, where, max = Infinity) => (!Array.isArray(v) ? no(where, `needs a list, got ${show(v)}`) : v.length > max ? no(where, `needs at most ${max}, got ${v.length}`) : v);
const obj = (v, where) => (v && typeof v === 'object' && !Array.isArray(v) ? v : no(where, `needs an object, got ${show(v)}`));
const whole = (v, where) => (Number.isInteger(v) && v >= 0 ? v : no(where, `needs a whole number from 0, got ${show(v)}`));
const ICONS = ['png', 'svg', 'jpg', 'jpeg', 'webp'], ICON_MAX = 1024 * 1024;
const SVG = /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*(?:<!DOCTYPE[^>[]*>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*<svg[\s>/]/i;
const UNSAFE = [
  /<(?:[^\s<>/:]+:)?(?:script|foreignObject|iframe|embed|object)/i,
  /[\s"'/]on[a-z]+\s*=/i,
  /attributeName\s*=\s*["']\s*(?:[^\s"':]+:)?(?:href|on)/i,
  /href\s*=(?!\s*["']\s*(?:#|data:))/i,
  /url\((?!\s*(?:["']|&quot;|&apos;|&#3[49];)?\s*(?:#|data:))/i,
  /@import|<!ENTITY/i,
  /<\?xml[^>]*encoding\s*=\s*["'](?!utf-8["'])/i,
];
const SHOTS = ['png', 'jpg', 'jpeg', 'webp', 'gif'], SHOT_MAX = 5 * 1024 * 1024, SHOT_N = 3;

function typeOf(b) {
  const head = b.subarray(0, 12).toString('latin1');
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpg';
  if (/^GIF8[79]a/.test(head)) return 'gif';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'webp';
  try { return SVG.test(new TextDecoder('utf-8', { fatal: true }).decode(b)) ? 'svg' : null; } catch { return null; }
}

function sizeOf(b, type) {
  const be = (i) => b.readUInt16BE(i), le = (i) => b.readUInt16LE(i), le24 = (i) => b.readUIntLE(i, 3), at = (i, n) => b.toString('latin1', i, i + n);
  if (type === 'png' && b.length >= 24) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (type === 'gif' && b.length >= 10) return [le(6), le(8)];
  if (type === 'webp' && b.length >= 30) {
    if (at(12, 4) === 'VP8X') return [le24(24) + 1, le24(27) + 1];
    if (at(12, 4) === 'VP8 ') return [le(26) & 16383, le(28) & 16383];
    if (at(12, 4) === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 16383) + 1, ((v >>> 14) & 16383) + 1]; }
  }
  if (type === 'jpg') for (let i = 2; i + 9 <= b.length && b[i] === 255;) {
    const m = b[i + 1];
    if (m === 255) { i++; continue; }
    if (m >= 192 && m <= 207 && ![196, 200, 204].includes(m)) return [be(i + 7), be(i + 5)];
    i += 2 + be(i + 2);
  }
  if (type === 'svg') {
    const tag = b.toString('utf8').match(/<svg[^>]*>/i)?.[0] || '', side = (k) => Number(tag.match(new RegExp(`[ \\t\\r\\n]${k}[ \\t\\r\\n]*=[ \\t\\r\\n]*["'][ \\t\\r\\n]*([0-9]+(?:[.][0-9]+)?)(?:px)?[ \\t\\r\\n]*["']`, 'i'))?.[1] || 0);
    if (side('width') && side('height')) return [side('width'), side('height')];
    const box = tag.match(/viewBox[ \t\r\n]*=[ \t\r\n]*["'][ \t\r\n]*[-0-9.]+[ \t\r\n,]+[-0-9.]+[ \t\r\n,]+([0-9]+(?:[.][0-9]+)?)[ \t\r\n,]+([0-9]+(?:[.][0-9]+)?)/i);
    if (box) return [Number(box[1]), Number(box[2])];
  }
  return null;
}

function frames(b, type) {
  if (type === 'png') { for (let i = 8; i + 12 <= b.length;) { const k = b.toString('latin1', i + 4, i + 8); if (k === 'acTL') return b.readUInt32BE(i + 8) || 1; if (k === 'IDAT') break; i += 12 + b.readUInt32BE(i); } return 1; }
  if (type === 'webp') { let n = 0; for (let i = 12; i + 8 <= b.length;) { const s = b.readUInt32LE(i + 4); if (b.toString('latin1', i, i + 4) === 'ANMF') n++; i += 8 + s + (s & 1); } return n || 1; }
  if (type !== 'gif' || b.length < 13) return 1;
  let i = 13 + (b[10] & 128 ? 3 << ((b[10] & 7) + 1) : 0), n = 0;
  const blocks = () => { while (i < b.length && b[i]) i += b[i] + 1; i++; };
  while (i < b.length) {
    if (b[i] === 0x2c) { n++; i += 10 + (b[i + 9] & 128 ? 3 << ((b[i + 9] & 7) + 1) : 0) + 1; blocks(); }
    else if (b[i] === 0x21) { i += 2; blocks(); } else break;
  }
  return n || 1;
}
const square = ([w, h]) => GAP * Math.abs(w - h) <= Math.max(w, h);

function readOnce(file, v, where, max) {
  let st; try { st = fs.lstatSync(file); } catch { no(where, `no file at ${show(v)}`); }
  if (st.isSymbolicLink()) no(where, `needs the file itself, not a link, got ${show(v)}`);
  if (!st.isFile()) no(where, `no file at ${show(v)}`);
  let fd; try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch { no(where, `can't read ${show(v)}`); }
  try {
    st = fs.fstatSync(fd);
    if (!st.isFile()) no(where, `no file at ${show(v)}`);
    if (st.size > max) no(where, `needs a file of at most ${max} bytes, got ${st.size}`);
    return upTo(fd, st.size);
  } finally { fs.closeSync(fd); }
}

function upTo(fd, size) {
  const b = Buffer.alloc(size);
  let n = 0;
  while (n < size) { const k = fs.readSync(fd, b, n, size - n, null); if (!k) break; n += k; }
  return b.subarray(0, n);
}

function image(v, where, kinds = ICONS, max = ICON_MAX) {
  if (typeof v !== 'string' || !v.trim()) no(where, `needs the path of an image file, got ${show(v)}`);
  const file = path.resolve(v.trim()), body = readOnce(file, v, where, max), type = typeOf(body);
  if (!kinds.includes(type)) no(where, `needs a ${kinds.join(', ')} file, got ${show(v)}`);
  if (type === 'svg' && UNSAFE.some((re) => re.test(body.toString('utf8')))) no(where, `needs an svg without scripts or outside links, got ${show(v)}`);
  return { type, body };
}

function icon(v, where) {
  const img = image(v, where), size = sizeOf(img.body, img.type);
  if (size && !square(size)) no(where, `needs a square image, got ${Math.round(size[0])}×${Math.round(size[1])}`);
  return img;
}

const SIPS = '/usr/bin/sips', ICON_SIDE = 128, SHOT_SIDE = 1280, QUALITY = '80', PIXELS = 1 << 26, SIPS_MS = 10_000;
const TURN = { 2: ['-f', 'horizontal'], 3: ['-r', '180'], 4: ['-f', 'vertical'], 5: ['-f', 'horizontal', '-r', '90'], 6: ['-r', '90'], 7: ['-r', '90', '-f', 'horizontal'], 8: ['-r', '270'] };
const PNG_KEEP = ['IHDR', 'PLTE', 'tRNS', 'sRGB', 'gAMA', 'cHRM', 'iCCP', 'IDAT'];

function orientation(b) {
  let i = b.indexOf('Exif\0\0', 0, 'latin1') + 6;
  if (i === 5) i = b.indexOf('eXIf', 0, 'latin1') + 4;
  if (i === 3 || i + 10 > b.length) return 1;
  const big = b.toString('latin1', i, i + 2) === 'MM', two = (k) => (k + 2 > b.length ? 0 : big ? b.readUInt16BE(k) : b.readUInt16LE(k));
  const at = i + (big ? b.readUInt32BE(i + 4) : b.readUInt32LE(i + 4));
  for (let k = 0; k < two(at); k++) if (two(at + 2 + k * 12) === 0x0112) return two(at + 10 + k * 12);
  return 1;
}

function strip(b) {
  const type = typeOf(b), out = [];
  if (type === 'png') {
    out.push(b.subarray(0, 8));
    for (let i = 8; i + 12 <= b.length;) {
      const k = b.toString('latin1', i + 4, i + 8), end = i + 12 + b.readUInt32BE(i);
      if (end > b.length) return null;
      if (k === 'IEND') { out.push(b.subarray(i, end)); return Buffer.concat(out); }
      if (PNG_KEEP.includes(k)) out.push(b.subarray(i, end));
      i = end;
    }
  }
  if (type === 'jpg') {
    out.push(b.subarray(0, 2));
    for (let i = 2; i + 4 <= b.length && b[i] === 255;) {
      const m = b[i + 1], end = i + 2 + b.readUInt16BE(i + 2);
      if (m === 0xda) { out.push(b.subarray(i)); return Buffer.concat(out); }
      if (!((m >= 0xe1 && m <= 0xef && m !== 0xe2 && m !== 0xee) || m === 0xfe || (m === 0xe2 && b.toString('latin1', i + 4, i + 16) !== 'ICC_PROFILE\0'))) out.push(b.subarray(i, end));
      i = end;
    }
  }
  return null;
}

function seeThrough(b) {
  if (b[24] !== 8 || (b[25] !== 6 && b[25] !== 4)) return b[25] === 3 && b.includes('tRNS', 0, 'latin1');
  const data = [], bpp = b[25] === 6 ? 4 : 2, row = b.readUInt32BE(16) * bpp;
  for (let i = 8; i + 12 <= b.length;) { const n = b.readUInt32BE(i); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') data.push(b.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  const raw = require('zlib').inflateSync(Buffer.concat(data)), f = raw[0];
  for (let i = bpp, a = 0; i <= row; i += bpp) { a = (raw[i] + (f === 1 || f === 4 ? a : f === 3 ? a >> 1 : 0)) & 255; if (a < 255) return true; }
  return false;
}

function* smaller(file, { type, body }, size, icon, tmp) {
  if (!size || !(size[0] >= 1 && size[1] >= 1) || size[0] * size[1] > PIXELS) return null;
  const side = icon ? ICON_SIDE : SHOT_SIDE, fit = type === 'svg' || Math.max(...size) > side ? ['-Z', String(side)] : [];
  let turn = null, best = null;
  for (const kind of icon ? ['png'] : type === 'jpg' ? ['jpeg'] : ['png', 'jpeg']) {
    const args = () => ['-s', 'format', kind, ...(kind === 'jpeg' ? ['-s', 'formatOptions', QUALITY] : []), ...(turn || []), ...fit, file, '--out', tmp];
    let made = yield args();
    if (made && !turn) { turn = TURN[orientation(made)] || []; if (turn.length) made = yield args(); }
    made = made && strip(made);
    if (!made) return best;
    if (!best || made.length < best.length) best = made;
    if (kind === 'png' && seeThrough(made)) break;
  }
  const own = !icon && !fit.length && !turn.length && frames(body, type) === 1 ? strip(body) : null;
  return own && own.length <= best.length ? own : best;
}

function variantOf(folder, name, img, icon) {
  const { type, body } = img, size = sizeOf(body, type), tmp = path.join(folder, `${name}.${process.pid}.tmp`);
  return {
    tmp, work: smaller(path.join(folder, name), img, size, icon, tmp),
    done(made) {
      const wh = made && sizeOf(made, typeOf(made));
      if (!wh) return null;
      const src = `${name.replace(/\.\w+$/, '')}-v${icon ? ICON_SIDE : SHOT_SIDE}.${typeOf(made)}`;
      fs.writeFileSync(tmp, made, { mode: 0o600 });
      fs.chmodSync(tmp, 0o600);
      fs.renameSync(tmp, path.join(folder, src));
      return { src, w: wh[0], h: wh[1], bytes: made.length, from: { w: Math.round(size[0]), h: Math.round(size[1]), bytes: body.length, frames: frames(body, type) } };
    },
  };
}

function variant(folder, name, img, icon, tool = SIPS) {
  if (!fs.existsSync(tool)) return null;
  const v = variantOf(path.resolve(folder), name, img, icon);
  try {
    let step = v.work.next();
    while (!step.done) {
      let made = null;
      try { fs.rmSync(v.tmp, { force: true }); execFileSync(tool, step.value, { stdio: 'ignore', timeout: SIPS_MS }); made = fs.readFileSync(v.tmp); } catch {}
      step = v.work.next(made);
    }
    return v.done(step.value);
  } catch { return null; } finally { fs.rmSync(v.tmp, { force: true }); }
}

async function variantLater(folder, name, img, icon, tool = SIPS) {
  const v = variantOf(path.resolve(folder), name, img, icon);
  try {
    let step = v.work.next();
    while (!step.done) {
      let made = null;
      fs.rmSync(v.tmp, { force: true });
      const ok = await new Promise((done) => execFile(tool, step.value, { timeout: SIPS_MS }, (e) => done(!e)));
      if (ok) try { made = fs.readFileSync(v.tmp); } catch {}
      step = v.work.next(made);
    }
    return v.done(step.value);
  } catch { return null; } finally { fs.rmSync(v.tmp, { force: true }); }
}

const tried = new Set(), healing = new Map();
async function healAll(dir, tool) {
  const folder = path.join(dir, 'reports');
  let made = 0;
  for (const { name, report } of saved(dir)) {
    if (!SAVED.test(name) || tried.has(path.join(folder, name))) continue;
    tried.add(path.join(folder, name));
    let more = false;
    const one = async (f, icon) => {
      if (typeof f !== 'string' || path.basename(f) !== f) return null;
      try { return await variantLater(folder, f, image(path.join(folder, f), '', icon ? ICONS : SHOTS, icon ? ICON_MAX : SHOT_MAX), icon, tool); } catch { return null; }
    };
    for (const p of each(report.projects)) {
      const a = p.about;
      if (!a || typeof a !== 'object') continue;
      if (a.icon && !a.iconSmall) { const v = await one(a.icon, true); if (v) { a.iconSmall = v; more = true; made++; } }
      if (Array.isArray(a.shots) && !a.shotsMeta) {
        const l = []; for (const s of a.shots) l.push(await one(s, false));
        if (l.some(Boolean)) { a.shotsMeta = l; more = true; made += l.filter(Boolean).length; }
      }
    }
    if (!more) continue;
    const file = path.join(folder, name), tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 }); fs.renameSync(tmp, file); } catch { fs.rmSync(tmp, { force: true }); }
  }
  return made;
}
function heal(dir, tool = SIPS) {
  if (!fs.existsSync(tool)) return Promise.resolve(0);
  if (!healing.has(dir)) healing.set(dir, healAll(dir, tool).catch(() => 0).finally(() => healing.delete(dir)));
  return healing.get(dir);
}

function about(a, w) {
  obj(a, w);
  const out = {}, has = (k) => a[k] != null;
  if (has('what')) out.what = words(a.what, `${w}.what`);
  if (has('site')) out.site = typeof a.site === 'string' && /^https?:\/\/[^\s/]+\.[^\s]+$/.test(a.site.trim()) ? text(a.site, `${w}.site`, LINE) : no(`${w}.site`, `needs a web address starting with https://, got ${show(a.site)}`);
  if (has('licence')) out.licence = words(a.licence, `${w}.licence`, SHORT);
  if (has('langs')) out.langs = list(a.langs, `${w}.langs`, MOST.langs).map((l, k) => { const u = `${w}.langs[${k}]`; obj(l, u); const pc = l.percent; if (typeof pc !== 'number' || !(pc >= 0 && pc <= 100)) no(`${u}.percent`, `needs a number from 0 to 100, got ${show(pc)}`); return { name: words(l.name, `${u}.name`, SHORT), percent: pc }; });
  if (out.langs) { const sum = out.langs.reduce((s, l) => s + l.percent, 0); if (sum > 100 + out.langs.length / 2) no(`${w}.langs`, `needs percents that add up to 100, got ${Math.round(sum)}`); }
  if (has('soft')) out.soft = list(a.soft, `${w}.soft`, MOST.soft).map((x, k) => words(x, `${w}.soft[${k}]`, SHORT));
  if (has('github')) {
    const g = obj(a.github, `${w}.github`), u = `${w}.github`, gh = {};
    gh.owner = typeof g.owner === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(g.owner) ? g.owner : no(`${u}.owner`, `needs a GitHub user or organisation name, got ${show(g.owner)}`);
    gh.repo = typeof g.repo === 'string' && /^[\w.-]{1,100}$/.test(g.repo) ? g.repo : no(`${u}.repo`, `needs a GitHub repository name, got ${show(g.repo)}`);
    for (const k of ['stars', 'downloads', 'releases']) if (g[k] != null) gh[k] = whole(g[k], `${u}.${k}`);
    if (g.private != null) gh.private = typeof g.private === 'boolean' ? g.private : no(`${u}.private`, `needs true or false, got ${show(g.private)}`);
    out.github = gh;
  }
  if (has('commits')) out.commits = whole(a.commits, `${w}.commits`);
  if (has('icon')) out.icon = icon(a.icon, `${w}.icon`);
  if (has('shots')) {
    const l = list(a.shots, `${w}.shots`);
    if (l.length > SHOT_N) no(`${w}.shots`, `needs at most ${SHOT_N} images, got ${l.length}`);
    if (l.length) out.shots = l.map((x, k) => image(x, `${w}.shots[${k}]`, SHOTS, SHOT_MAX));
  }
  return out;
}

function check(data) {
  obj(data, 'report');
  const r = obj(data.range, 'range');
  const range = { from: day(r.from, 'range.from'), to: day(r.to, 'range.to') };
  if (range.to < range.from) no('range.to', `needs a day from ${range.from} on, got ${show(range.to)}`);
  if (r.until != null) {
    range.until = at(r.until, 'range.until');
    if (range.until.slice(0, 10) < range.from || range.until.slice(0, 10) > range.to) no('range.until', `needs a time from ${range.from} to ${range.to}, got ${show(range.until)}`);
  }
  const projects = list(data.projects, 'projects', MOST.projects).map((p, i) => {
    const w = `projects[${i}]`;
    obj(p, w);
    const a = p.about == null ? null : about(p.about, `${w}.about`);
    return { name: words(p.name, `${w}.name`, SHORT), ...(a && Object.keys(a).length ? { about: a } : {}), releases: list(p.releases, `${w}.releases`, MOST.releases).map((x, j) => {
      const v = `${w}.releases[${j}]`;
      obj(x, v);
      const tag = x.tag == null ? null : text(x.tag, `${v}.tag`);
      const date = tag == null ? (x.date == null ? null : day(x.date, `${v}.date`)) : day(x.date, `${v}.date`);
      return {
        tag, date,
        notes: list(x.notes ?? [], `${v}.notes`).map((n, k) => { const u = `${v}.notes[${k}]`; obj(n, u); return { kind: one(n.kind, NOTES, `${u}.kind`), text: words(n.text, `${u}.text`) }; }),
        ripples: list(x.ripples ?? [], `${v}.ripples`).map((n, k) => {
          const u = `${v}.ripples[${k}]`;
          obj(n, u);
          const rounds = n.rounds ?? 1;
          if (!Number.isInteger(rounds) || rounds < 1) no(`${u}.rounds`, `needs a whole number from 1, got ${show(n.rounds)}`);
          const start = at(n.at, `${u}.at`), until = n.until == null ? null : at(n.until, `${u}.until`);
          if (until && until.slice(0, 16) < start.slice(0, 16)) no(`${u}.until`, `needs a time from ${start} on, got ${show(until)}`);
          return { at: start, until, rounds, move: one(n.move, MOVES, `${u}.move`), kind: one(n.kind, KINDS, `${u}.kind`), mood: n.mood == null ? null : one(n.mood, MOODS, `${u}.mood`), text: sentence(n.text, `${u}.text`) };
        }),
      };
    }) };
  });
  const c = counts({ projects });
  for (const k of ['notes', 'ripples']) if (c[k] > MOST[k]) no(k, `needs at most ${MOST[k]} in one report, got ${c[k]}`);
  return { range, projects };
}

const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

const projectKey = (n) => String(n).trim().toLowerCase().replace(/[\s_-]+/g, ' ');

const SAVED = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z(-\d+)?\.json$/;

function saved(dir) {
  const folder = path.join(dir, 'reports');
  let names = []; try { names = fs.readdirSync(folder).filter((f) => f.endsWith('.json')).sort(); } catch {}
  return names.flatMap((name) => { try { const report = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')); return report && typeof report === 'object' ? [{ name, report }] : []; } catch { return []; } });
}
const each = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

function fresh(dir, report) {
  const had = new Map();
  for (const { report: r } of saved(dir)) for (const p of each(r.projects)) {
    if (typeof p.name !== 'string') continue;
    const k = projectKey(p.name);
    if (!had.has(k)) had.set(k, new Set());
    for (const x of each(p.releases)) for (const y of each(x.ripples)) if (typeof y.at === 'string') had.get(k).add(y.at.slice(0, 16));
  }
  let dropped = 0;
  const projects = report.projects.map((p) => {
    const old = had.get(projectKey(p.name));
    if (!old) return p;
    return { ...p, releases: p.releases.flatMap((x) => {
      const ripples = x.ripples.filter((y) => !old.has(y.at.slice(0, 16))), gone = x.ripples.length - ripples.length;
      dropped += gone;
      return gone && !ripples.length && !x.notes.length ? [] : [{ ...x, ripples }];
    }) };
  });
  return { report: { ...report, projects }, dropped };
}

function tags(dir) {
  const by = new Map();
  for (const { report: r } of saved(dir)) for (const p of each(r.projects)) {
    if (typeof p.name !== 'string') continue;
    const k = projectKey(p.name);
    if (!by.has(k)) by.set(k, { name: p.name, tags: [] });
    for (const x of each(p.releases)) if (typeof x.tag === 'string' && each(x.notes).length && !by.get(k).tags.includes(x.tag)) by.get(k).tags.push(x.tag);
  }
  return [...by.values()].map((p) => `${p.name}: ${p.tags.join(', ') || 'none'}\n`).join('');
}

const cap = (s) => (s === 'handson' ? 'Hands-on' : s[0].toUpperCase() + s.slice(1));
const clock = (s) => s.slice(0, 16).replace('T', ' ');
function print(report) {
  const out = [];
  for (const p of report.projects) {
    out.push(p.name);
    for (const x of p.releases) {
      out.push(`  ${x.tag ?? 'Next'} · ${x.date ?? 'not released'}`);
      if (x.notes.length) out.push('    Release notes', ...x.notes.map((n) => `      ${cap(n.kind)} · ${n.text}`));
      if (x.ripples.length) out.push('    Ripples', ...x.ripples.map((y) => `      ${clock(y.at)}${y.until ? `–${y.until.slice(0, 10) === y.at.slice(0, 10) ? y.until.slice(11, 16) : clock(y.until)}` : ''} · ${cap(y.move)} · ${cap(y.kind)}${y.mood ? ` · ${cap(y.mood)}` : ''} · ${y.text}${y.rounds > 1 ? ` · ${y.rounds} rounds` : ''}`));
    }
  }
  return out.length ? `${out.join('\n')}\n\n` : '';
}

function save(dir, report, now = new Date()) {
  const folder = path.join(dir, 'reports');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.chmodSync(folder, 0o700);
  let file;
  for (let i = 1; !file; i++) {
    const f = path.join(folder, `${stamp(now)}${i > 1 ? `-${i}` : ''}.json`);
    try { fs.writeFileSync(f, '', { flag: 'wx', mode: 0o600 }); file = f; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  const known = new Map();
  for (const f of fs.readdirSync(folder).filter((x) => /^\d{8}T\d{6}Z(-\d+)?\.json$/.test(x)).sort()) {
    try { for (const p of JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')).projects || []) if (typeof p?.name === 'string' && !known.has(projectKey(p.name))) known.set(projectKey(p.name), p.name); } catch {}
  }
  const out = { ...report, projects: report.projects.map((p0, k) => {
    const p = { ...p0, name: known.get(projectKey(p0.name)) || p0.name };
    if (!p.about?.icon && !p.about?.shots) return p;
    const keep = (src, tail) => {
      const name = `${path.basename(file, '.json')}-${k + 1}${tail}.${src.type}`;
      fs.writeFileSync(path.join(folder, name), src.body, { mode: 0o600 });
      fs.chmodSync(path.join(folder, name), 0o600);
      return name;
    };
    const about = { ...p.about }, { icon, shots } = p.about;
    if (icon) about.icon = keep(icon, '');
    if (shots) about.shots = shots.map((s, j) => keep(s, `-s${j + 1}`));
    const small = icon && variant(folder, about.icon, icon, true), views = (shots || []).map((s, j) => variant(folder, about.shots[j], s, false));
    if (small) about.iconSmall = small;
    if (views.some(Boolean)) about.shotsMeta = views;
    return { ...p, about };
  }) };
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  return file;
}

function counts(report) {
  const rel = report.projects.flatMap((p) => p.releases);
  return { projects: report.projects.length, notes: rel.reduce((s, r) => s + r.notes.length, 0), ripples: rel.reduce((s, r) => s + r.ripples.length, 0) };
}

function last(dir) {
  const two = (n) => String(n).padStart(2, '0'), time = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  let best = '';
  for (const { name, report } of saved(dir)) {
    const { to, until } = report.range || {}, m = SAVED.exec(name);
    if (typeof to !== 'string' || !DAY.test(to)) continue;
    let end = to;
    if (m) {
      const [y, mo, d] = to.split('-').map(Number), read = typeof until === 'string' && AT.test(until) ? until : time(new Date(y, mo - 1, d + 1)), at = time(new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])));
      end = read < at ? read : at;
    }
    if (end > best) best = end;
  }
  return best;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function main(argv) {
  const [cmd, dir, port] = argv;
  if (cmd === 'last') { const to = last(dir); if (to) process.stdout.write(to + '\n'); return 0; }
  if (cmd === 'tags') { process.stdout.write(tags(dir)); return 0; }
  if (cmd !== 'submit') { process.stderr.write('usage: report submit|last|tags <dir> [port]\n'); return 2; }
  let data;
  const input = upTo(0, STDIN_MAX + 1);
  if (input.length > STDIN_MAX) { process.stderr.write(`puddle: report: needs at most ${STDIN_MAX} bytes\n`); return 1; }
  try { data = JSON.parse(input.toString('utf8')); } catch (e) { process.stderr.write(`puddle: the report isn't valid JSON (${e.message})\n`); return 1; }
  let report;
  try { report = check(data); } catch (e) { if (e instanceof Bad) { process.stderr.write(`puddle: ${e.message}\n`); return 1; } throw e; }
  const kept = fresh(dir, report), file = save(dir, kept.report), c = counts(kept.report);
  process.stdout.write(`${print(kept.report)}Saved ${file} · ${plural(c.projects, 'project', 'projects')} · ${plural(c.notes, 'release note', 'release notes')} · ${plural(c.ripples, 'ripple', 'ripples')}${kept.dropped ? ` · ${kept.dropped} already saved, left out` : ''} · review: http://127.0.0.1:${port || 4601}/report\n`);
  return 0;
}

module.exports = { check, save, last, tags, fresh, print, counts, image, typeOf, sizeOf, frames, square, strip, variant, heal, ICONS, SHOTS, ICON_MAX, SHOT_MAX, MOVES, KINDS, MOODS };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
