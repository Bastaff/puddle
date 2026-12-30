import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { imageInfo, imageProblem, imageHeaders, LIMITS } from '../collector/images.js';
import { localReports } from '../collector/local-reports.js';
import { startPersonal } from '../companion/personal.js';

const report = createRequire(import.meta.url)('../plugin/bin/report.cjs');
const BIN = fileURLToPath(new URL('../plugin/bin/', import.meta.url));
const SIPS = fs.existsSync('/usr/bin/sips') ? false : 'needs sips, on every Mac';
const PY = ['/usr/bin/python3', '/opt/homebrew/bin/python3'].find((p) => fs.existsSync(p) && spawnSync(p, ['-c', 'import json']).status === 0);
const temp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-images-')));
const chunk = (kind, body = Buffer.alloc(0)) => { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length, 0); b.write(kind, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + body.length)), 8 + body.length); return b; };
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x, i * 4)); return b; };
const head = (w, h) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.concat([u32(w, h), Buffer.from([8, 6, 0, 0, 0])]))]);
function png(w, h, { alpha = 255, extra = [], colour = (x, y) => [x & 255, y & 255, (x * y) & 255] } = {}) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 4 + 1) + 1 + x * 4, c = colour(x, y); raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; raw[i + 3] = x < 4 && y < 4 ? alpha : 255; }
  return Buffer.concat([head(w, h), ...extra, chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND')]);
}
const acTL = (n) => chunk('acTL', u32(n, 0));
const frame = Buffer.from('21f90400000000002c0000000001000100000201' + '0000', 'hex');
const gif = (w, h, n) => { const b = Buffer.from('47494638396100000000000000', 'hex'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return Buffer.concat([b, ...Array(n).fill(frame), Buffer.from(';')]); };
const riff = (...chunks) => { const body = Buffer.concat([Buffer.from('WEBP'), ...chunks.flatMap(([k, d]) => { const n = Buffer.alloc(4); n.writeUInt32LE(d.length); return [Buffer.from(k), n, d, Buffer.alloc(d.length & 1)]; })]), n = Buffer.alloc(4); n.writeUInt32LE(body.length); return Buffer.concat([Buffer.from('RIFF'), n, body]); };
const vp8x = (w, h) => { const d = Buffer.alloc(10); d.writeUIntLE(w - 1, 4, 3); d.writeUIntLE(h - 1, 7, 3); return ['VP8X', d]; };
const jpg = (w, h) => Buffer.from(`ffd8ffe000040000ffc0001108${h.toString(16).padStart(4, '0')}${w.toString(16).padStart(4, '0')}03000000`, 'hex');
const good = (about) => ({ range: { from: '2026-12-01', to: '2026-12-20' }, projects: [{ name: 'shop', about, releases: [] }] });

test('reads type, size and frames from headers alone', () => {
  assert.deepEqual(imageInfo(png(6, 5)), { type: 'png', w: 6, h: 5, frames: 1 });
  assert.deepEqual(imageInfo(png(6, 5, { extra: [acTL(9)] })), { type: 'png', w: 6, h: 5, frames: 9 });
  assert.deepEqual(imageInfo(jpg(1280, 640)), { type: 'jpg', w: 1280, h: 640, frames: 1 });
  assert.deepEqual(imageInfo(gif(30, 20, 3)), { type: 'gif', w: 30, h: 20, frames: 3 });
  assert.deepEqual(imageInfo(riff(vp8x(300, 200), ['ANMF', Buffer.alloc(17)], ['ANMF', Buffer.alloc(4)])), { type: 'webp', w: 300, h: 200, frames: 2 });
  for (const [b, type] of [[png(6, 5, { extra: [acTL(9)] }), 'png'], [gif(30, 20, 3), 'gif'], [jpg(1280, 640), 'jpg'], [riff(vp8x(300, 200), ['ANMF', Buffer.alloc(17)]), 'webp']]) {
    const x = imageInfo(b);
    assert.deepEqual([report.typeOf(b), ...report.sizeOf(b, type), report.frames(b, type)], [x.type, x.w, x.h, x.frames], 'the report program reads the same');
  }
});

test('refuses cut, hostile and foreign files before anything decodes them', () => {
  for (const b of [png(6, 5, { extra: [acTL(3)] }), jpg(1280, 640), gif(30, 20, 3), riff(vp8x(300, 200), ['ANMF', Buffer.alloc(17)])]) {
    for (let n = 0; n < b.length; n++) assert.doesNotThrow(() => imageProblem(b.subarray(0, n)));
    assert.equal(imageProblem(b.subarray(0, 16)), 'not a picture');
  }
  const says = (b) => imageProblem(b);
  assert.equal(says(png(6, 5)), null);
  assert.equal(says(Buffer.concat([head(0, 5), chunk('IDAT')])), 'empty picture');
  assert.equal(says(gif(0, 0, 1)), 'empty picture');
  assert.equal(says(Buffer.concat([head(0xffffffff, 0xffffffff), chunk('IDAT')])), 'too many pixels');
  assert.equal(says(Buffer.concat([head(16_384, 16_384), chunk('IDAT')])), 'too many pixels');
  assert.equal(says(Buffer.concat([head(8, 8), acTL(0xffffffff), chunk('IDAT')])), 'too many frames');
  assert.equal(says(Buffer.concat([head(8, 8), acTL(0), chunk('IDAT')])), 'empty picture');
  assert.equal(says(gif(4000, 4000, 100)), 'too many frames');
  assert.equal(says(gif(1, 1, LIMITS.frames + 1)), 'too many frames');
  assert.equal(says(Buffer.alloc(LIMITS.bytes + 1)), 'too big');
  for (const b of ['<svg xmlns="http://www.w3.org/2000/svg"/>', '<html>', '', '%PDF-1.7']) assert.equal(says(Buffer.from(b)), 'not a picture');
  const loop = Buffer.concat([head(8, 8), u32(0xffffffff), Buffer.from('zzzz'), Buffer.alloc(8)]);
  assert.equal(says(loop), 'not a picture');
});

const submit = (dir, input, python) => spawnSync(python ? PY : process.execPath, [path.join(BIN, python ? 'report.py' : 'report.cjs'), 'submit', dir], { input: JSON.stringify(input), encoding: 'utf8' });
const read = (dir) => { const folder = path.join(dir, 'reports'), f = fs.readdirSync(folder).find((x) => x.endsWith('.json')); return { folder, stem: f.slice(0, -5), about: JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')).projects[0].about }; };

test('saving a report also writes small pictures, the same from both programs', { skip: SIPS || (!PY && 'needs python3') }, () => {
  const dir = temp(), put = (n, b) => { fs.writeFileSync(path.join(dir, n), b); return path.join(dir, n); };
  try {
    const flat = () => [40, 90, 200];
    const icon = put('icon.png', png(512, 512)), shots = [put('wide.png', png(1600, 900, { colour: flat })), put('clear.png', png(1400, 700, { alpha: 0 })), put('moving.png', png(300, 200, { extra: [acTL(7)] }))];
    const all = [false, true].map((python) => {
      const home = path.join(dir, python ? 'py' : 'js'), r = submit(home, good({ icon, shots }), python);
      assert.equal(r.status, 0, r.stderr);
      const { folder, stem, about } = read(home);
      return { about: JSON.parse(JSON.stringify(about).replaceAll(stem, 'ID')), files: Object.fromEntries(fs.readdirSync(folder).filter((f) => !f.endsWith('.json')).map((f) => [f.replace(stem, 'ID'), fs.readFileSync(path.join(folder, f)).toString('base64')])), modes: fs.readdirSync(folder).map((f) => fs.statSync(path.join(folder, f)).mode & 0o777) };
    });
    assert.deepEqual(all[0].about, all[1].about);
    assert.ok(Object.keys(all[0].files).every((f) => all[0].files[f] === all[1].files[f]) && Object.keys(all[0].files).length === Object.keys(all[1].files).length, 'byte for byte');
    assert.ok(all.every((x) => x.modes.every((m) => m === 0o600)));
    const { icon: full, iconSmall, shots: files, shotsMeta } = all[0].about;
    assert.equal(full, 'ID-1.png');
    assert.deepEqual([iconSmall.src, iconSmall.w, iconSmall.h, iconSmall.from.w], ['ID-1-v128.png', 128, 128, 512]);
    assert.deepEqual(files, ['ID-1-s1.png', 'ID-1-s2.png', 'ID-1-s3.png']);
    assert.deepEqual(shotsMeta.map((v) => [v.w, v.h, v.from.frames]), [[1280, 720, 1], [1280, 640, 1], [300, 200, 7]], 'never made larger');
    assert.match(shotsMeta[1].src, /\.png$/, 'see-through corners stay see-through');
    for (const v of [iconSmall, ...shotsMeta]) assert.equal(Buffer.from(all[0].files[v.src], 'base64').length, v.bytes);
    assert.equal(imageInfo(Buffer.from(all[0].files[shotsMeta[2].src], 'base64')).frames, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('small pictures carry no place, camera or comment, and stand upright', { skip: SIPS || (!PY && 'needs python3') }, () => {
  const dir = temp();
  try {
    const plain = path.join(dir, 'plain.png'), photo = path.join(dir, 'photo.jpg');
    fs.writeFileSync(plain, png(64, 32));
    execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', plain, '--out', photo], { stdio: 'ignore' });
    const tiff = Buffer.from('49492a0008000000' + '0300' + '0f0102000a00000032000000' + '120103000100000006000000' + '2588040001000000' + '3c000000' + '00000000' + Buffer.from('SECRETCAM\0').toString('hex') + '0100' + '01000200020000004e000000' + '00000000', 'hex');
    const seg = (m, b) => { const h = Buffer.from([255, m, 0, 0]); h.writeUInt16BE(b.length + 2, 2); return Buffer.concat([h, b]); };
    const j = fs.readFileSync(photo), tagged = Buffer.concat([j.subarray(0, 2), seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff])), seg(0xfe, Buffer.from('SECRETNOTE')), j.subarray(2)]);
    fs.writeFileSync(photo, tagged);
    const text = path.join(dir, 'text.png'), b = png(64, 32);
    fs.writeFileSync(text, Buffer.concat([b.subarray(0, 33), chunk('tEXt', Buffer.from('Author\0SECRETNAME')), chunk('eXIf', tiff), b.subarray(33)]));
    for (const python of [false, true]) {
      const home = path.join(dir, String(python)), r = submit(home, good({ shots: [photo, text] }), python);
      assert.equal(r.status, 0, r.stderr);
      const { folder, about } = read(home);
      for (const v of about.shotsMeta) {
        const made = fs.readFileSync(path.join(folder, v.src)).toString('latin1');
        assert.ok(!/SECRET|Exif|eXIf|tEXt|xmp/i.test(made), v.src);
        assert.deepEqual([v.w, v.h], [32, 64], 'turned the way the camera said');
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a Mac without the tool, or a picture it can\'t read, keeps the originals only', () => {
  const dir = temp();
  try {
    const folder = path.join(dir, 'reports'); fs.mkdirSync(folder);
    const img = { type: 'png', body: png(300, 300) };
    fs.writeFileSync(path.join(folder, 'a.png'), img.body);
    assert.equal(report.variant(folder, 'a.png', img, true, '/nowhere/sips'), null);
    assert.equal(report.variant(folder, 'a.png', img, true, '/usr/bin/false'), null);
    assert.equal(report.variant(folder, 'a.png', { type: 'png', body: Buffer.concat([head(60_000, 60_000), chunk('IDAT')]) }, true), null, 'too many pixels to open');
    assert.deepEqual(fs.readdirSync(folder), ['a.png'], 'nothing left behind');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('reports saved before get their small pictures once, and pages get both', { skip: SIPS }, async () => {
  const dir = temp(), folder = path.join(dir, 'reports'), id = '20261220T100000Z';
  let me;
  try {
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, `${id}-1.png`), png(400, 400));
    fs.writeFileSync(path.join(folder, `${id}-1-s1.png`), png(300, 200, { extra: [acTL(5)] }));
    fs.writeFileSync(path.join(folder, `${id}-1-s2.png`), 'broken');
    const saved = good({ icon: `${id}-1.png`, shots: [`${id}-1-s1.png`, `${id}-1-s2.png`] }), file = path.join(folder, `${id}.json`);
    fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
    fs.writeFileSync(path.join(folder, '20261221T100000Z.json'), JSON.stringify(good({ icon: '../../etc/passwd', shots: 'x' })));
    assert.deepEqual(localReports(dir).projects[0].about, {}, 'the newest facts win');
    fs.rmSync(path.join(folder, '20261221T100000Z.json'));
    const made = await Promise.all([report.heal(dir), report.heal(dir)]);
    assert.deepEqual(made, [2, 2], 'two asks, one run');
    const after = fs.readFileSync(file, 'utf8'), now = JSON.parse(after).projects[0].about;
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual([now.icon, now.shots, now.shotsMeta[1]], [saved.projects[0].about.icon, saved.projects[0].about.shots, null]);
    assert.equal(await report.heal(dir), 0);
    assert.equal(fs.readFileSync(file, 'utf8'), after);
    assert.ok(!fs.readdirSync(folder).some((f) => f.endsWith('.tmp')));

    const a = localReports(dir, (f) => `/i/${f}`).projects[0].about, [one, two] = a.shotsMeta;
    assert.equal(a.icon, `/i/${id}-1.png`);
    assert.equal(a.iconSmall.src, `/i/${id}-1-v128.png`);
    assert.deepEqual(a.shots, [one.src, `/i/${id}-1-s2.png`]);
    assert.deepEqual([one.poster, one.anim, one.from.frames], [one.src, `/i/${id}-1-s1.png`, 5]);
    assert.deepEqual(two, { src: `/i/${id}-1-s2.png` });

    me = startPersonal({ home: dir, port: 0 });
    const server = me.server || me;
    if (!server.listening) await new Promise((ok) => server.once('listening', ok));
    const get = (p) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: server.address().port, path: p }, (r) => { const l = []; r.on('data', (x) => l.push(x)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(l) })); }).on('error', no));
    const listed = JSON.parse((await get('/api/reports')).body)[0].projects[0].about, pic = await get(listed.iconSmall.src);
    assert.equal(pic.status, 200);
    for (const [k, v] of Object.entries(imageHeaders('png'))) assert.equal(pic.headers[k], v);
    assert.equal(pic.body.length, listed.iconSmall.bytes);
  } finally { await me?.stop?.(); me?.close?.(); fs.rmSync(dir, { recursive: true, force: true }); }
});
