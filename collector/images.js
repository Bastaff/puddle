const TYPES = { png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
export const IMAGE_FILE = /^[\w-]+\.(png|svg|jpe?g|webp|gif)$/;
export const imageHeaders = (ext) => ({ 'content-type': TYPES[ext], 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });

export function pictures({ icon, shots, iconSmall, shotsMeta }, has, url) {
  const kept = (f) => typeof f === 'string' && IMAGE_FILE.test(f) && has(f), n = (v) => (Number.isFinite(v) && v > 0 ? v : null);
  const view = (v, src) => {
    if (!v || typeof v !== 'object' || !kept(v.src)) return null;
    const from = v.from && typeof v.from === 'object' ? v.from : {}, moves = n(from.frames) > 1;
    return { src: url(v.src), w: n(v.w), h: n(v.h), bytes: n(v.bytes), from: { src: url(src), w: n(from.w), h: n(from.h), bytes: n(from.bytes), frames: n(from.frames) || 1 }, ...(moves ? { poster: url(v.src), anim: url(src) } : {}) };
  };
  const out = {}, small = kept(icon) ? view(iconSmall, icon) : null, meta = Array.isArray(shotsMeta) ? shotsMeta : [];
  if (kept(icon)) out.icon = url(icon);
  if (small) out.iconSmall = small;
  const pics = (Array.isArray(shots) ? shots : []).flatMap((f, k) => (kept(f) ? [{ f, v: view(meta[k], f) }] : []));
  if (pics.length) out.shots = pics.map(({ f, v }) => v?.src || url(f));
  if (pics.some((x) => x.v)) out.shotsMeta = pics.map(({ f, v }) => v || { src: url(f) });
  return out;
}

export const LIMITS = { bytes: 5 * 1024 * 1024, side: 16_384, pixels: 1 << 26, frames: 1500, moving: 1 << 30 };

function png(b) {
  if (b.length < 33 || b.readUInt32BE(8) !== 13 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  let frames = 1;
  for (let i = 33; i + 12 <= b.length;) {
    const n = b.readUInt32BE(i), k = b.toString('latin1', i + 4, i + 8);
    if (k === 'IDAT') return { type: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20), frames };
    if (k === 'acTL') { if (n !== 8 || i + 20 > b.length) return null; frames = b.readUInt32BE(i + 8); }
    i += 12 + n;
  }
  return null;
}

function jpg(b) {
  for (let i = 2; i + 9 <= b.length && b[i] === 255;) {
    const m = b[i + 1];
    if (m === 255) { i++; continue; }
    if (m >= 192 && m <= 207 && ![196, 200, 204].includes(m)) return { type: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), frames: 1 };
    const n = b.readUInt16BE(i + 2);
    if (n < 2 || m === 0xda || m === 0xd9) return null;
    i += 2 + n;
  }
  return null;
}

function gif(b) {
  if (b.length < 13) return null;
  const table = (k) => (b[k] & 128 ? 3 << ((b[k] & 7) + 1) : 0);
  let i = 13 + table(10), frames = 0;
  const blocks = () => { while (i < b.length && b[i]) i += b[i] + 1; return i++ < b.length; };
  while (i < b.length && b[i] !== 0x3b) {
    if (b[i] === 0x2c && i + 10 < b.length) { i += 11 + table(i + 9); if (!blocks()) return null; frames++; }
    else if (b[i] === 0x21) { i += 2; if (!blocks()) return null; }
    else return null;
  }
  return frames && i < b.length ? { type: 'gif', w: b.readUInt16LE(6), h: b.readUInt16LE(8), frames } : null;
}

function webp(b) {
  if (b.length < 30 || b.readUInt32LE(4) + 8 > b.length) return null;
  const k = b.toString('latin1', 12, 16), le24 = (i) => b.readUIntLE(i, 3) + 1;
  if (k === 'VP8 ') return b.toString('hex', 23, 26) === '9d012a' ? { type: 'webp', w: b.readUInt16LE(26) & 16383, h: b.readUInt16LE(28) & 16383, frames: 1 } : null;
  if (k === 'VP8L') { const v = b.readUInt32LE(21); return b[20] === 0x2f ? { type: 'webp', w: (v & 16383) + 1, h: ((v >>> 14) & 16383) + 1, frames: 1 } : null; }
  if (k !== 'VP8X') return null;
  let frames = 0;
  for (let i = 12; i + 8 <= b.length;) { const n = b.readUInt32LE(i + 4); if (i + 8 + n > b.length) return null; if (b.toString('latin1', i, i + 4) === 'ANMF') frames++; i += 8 + n + (n & 1); }
  return { type: 'webp', w: le24(24), h: le24(27), frames: frames || 1 };
}

export function imageInfo(b) {
  const head = b.toString('latin1', 0, 12);
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return png(b);
  if (head.startsWith('\xff\xd8\xff')) return jpg(b);
  if (/^GIF8[79]a/.test(head)) return gif(b);
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return webp(b);
  return null;
}

const ICON_PARTS = ['IHDR', 'PLTE', 'tRNS', 'sRGB', 'gAMA', 'cHRM', 'iCCP', 'IDAT', 'IEND'];
export const ICON = { side: 128, bytes: 128 * (128 * 8 + 1) + 4096 };
export function iconProblem(b) {
  if (b.length > ICON.bytes) return 'too big';
  const x = imageInfo(b);
  if (x?.type !== 'png' || x.frames !== 1) return 'not a picture';
  if (!x.w || !x.h || Math.max(x.w, x.h) > ICON.side) return 'wrong size';
  for (let i = 8; i + 12 <= b.length;) {
    const k = b.toString('latin1', i + 4, i + 8);
    if (!ICON_PARTS.includes(k)) return 'has hidden details';
    i += 12 + b.readUInt32BE(i);
    if (k === 'IEND') return i === b.length ? null : 'has hidden details';
  }
  return 'not a picture';
}

export function imageProblem(b, max = LIMITS) {
  if (b.length > max.bytes) return 'too big';
  const x = imageInfo(b);
  if (!x) return 'not a picture';
  if (!x.w || !x.h || !x.frames) return 'empty picture';
  if (Math.max(x.w, x.h) > max.side || x.w * x.h > max.pixels) return 'too many pixels';
  return x.frames > max.frames || x.w * x.h * x.frames > max.moving ? 'too many frames' : null;
}
