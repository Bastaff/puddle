import zlib from 'node:zlib';

const chunk = (kind, body = Buffer.alloc(0)) => { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length, 0); b.write(kind, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + body.length)), 8 + body.length); return b; };
export function icon({ side = 32, red = 200, extra = null } = {}) {
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]), raw = Buffer.alloc((side * 4 + 1) * side);
  head.writeUInt32BE(side, 0); head.writeUInt32BE(side, 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) raw.set([red, 90, 40, 255], y * (side * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), ...(extra ? [chunk(extra, Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]))] : []), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND')]);
}
