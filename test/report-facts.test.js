import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { visuals, margin, frames } = createRequire(import.meta.url)('../plugin/bin/report-visuals.cjs');
const tools = createRequire(import.meta.url)('../plugin/bin/report-facts.cjs');
const BIN = fileURLToPath(new URL('../plugin/bin/puddle', import.meta.url));
const temp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-facts-')));
const run = (home, bin, ...args) => spawnSync('sh', [BIN, ...args], { env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, PUDDLE_DIR: path.join(home, '.puddle') }, encoding: 'utf8' });
const maker = (repo) => (at, ...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'ignore', env: { ...process.env, ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}) } });
const put = (repo, files) => { for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), body); } };
const onlyNode = (home) => { const bin = path.join(home, 'bin'); fs.mkdirSync(bin); fs.symlinkSync(process.execPath, path.join(bin, 'node')); return bin; };

test('report-facts: counts a day\'s commits whole, on the default branch, with tags, licence and languages', () => {
  const home = temp(), repo = path.join(home, 'work/shop'), bin = onlyNode(home);
  try {
    fs.mkdirSync(repo, { recursive: true });
    const git = maker(repo), day = (h) => new Date(`2026-12-10T${h}`).toISOString();
    put(repo, { LICENSE: 'Permission is hereby granted, free of charge, to any person ... without restriction', 'src/a.js': 'x'.repeat(750), 'src/b.css': 'x'.repeat(200), 'c.py': 'x'.repeat(30), 'd.rb': 'x'.repeat(20), 'node_modules/big.ts': 'x'.repeat(9999), 'dist/out.js': 'x'.repeat(9999), 'README.md': 'x'.repeat(9999) });
    git(null, 'init', '-q', '-b', 'main'); git(null, 'add', '-Af');
    git(day('00:00:05'), 'commit', '-q', '-m', 'one'); git(day('23:59:50'), 'commit', '-q', '--allow-empty', '-m', 'two');
    git(day('12:00:00'), 'tag', '-a', 'v1', '-m', 'v1');
    git(new Date('2026-12-11T00:00:05').toISOString(), 'commit', '-q', '--allow-empty', '-m', 'three');
    git(null, 'checkout', '-q', '-b', 'dev'); git(day('10:00:00'), 'commit', '-q', '--allow-empty', '-m', 'not on main');
    git(null, 'remote', 'add', 'origin', 'git@github.com:acme/shop.git');
    const r = run(home, bin, 'report-facts', repo, '--from', '2026-12-10', '--to', '2026-12-10');
    assert.equal(r.status, 0, r.stderr);
    const f = JSON.parse(r.stdout);
    assert.equal(f.branch, 'main');
    assert.equal(f.commits, 2);
    assert.deepEqual(f.tags, [{ tag: 'v1', date: '2026-12-10', inRange: true }]);
    assert.deepEqual([f.licence, f.licenceFile], ['MIT', 'LICENSE']);
    assert.deepEqual(f.langs, [{ name: 'JavaScript', percent: 75 }, { name: 'CSS', percent: 20 }, { name: 'Python', percent: 3 }, { name: 'Other', percent: 2 }]);
    assert.deepEqual(f.origin, { host: 'github.com', owner: 'acme', repo: 'shop' });
    assert.ok(!('github' in f), 'no gh: no numbers, and no zeros');
    assert.match(run(home, bin, 'report-facts', path.join(home, 'work')).stderr, /not a git repository; the repositories inside it: shop/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('report-facts: takes GitHub\'s numbers from gh, and leaves them out when gh can\'t answer', () => {
  const home = temp(), repo = path.join(home, 'shop'), bin = onlyNode(home);
  try {
    fs.mkdirSync(repo);
    const git = maker(repo); git(null, 'init', '-q', '-b', 'main'); git(null, 'remote', 'add', 'origin', 'https://github.com/acme/old.git');
    const gh = (body) => fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    gh(`case "$*" in *releases*) printf '3\\n4\\n' ;; *) printf '%s' '{"full_name":"acme/shop","private":true,"stargazers_count":2,"description":"A shop"}' ;; esac`);
    const f = JSON.parse(run(home, bin, 'report-facts', repo).stdout);
    assert.deepEqual(f.github, { owner: 'acme', repo: 'shop', stars: 2, private: true, releases: 2, downloads: 7 });
    assert.equal(f.what, 'A shop');
    gh('exit 4');
    assert.ok(!('github' in JSON.parse(run(home, bin, 'report-facts', repo).stdout)));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('report-facts: names the software its manifests state, frameworks first, never from examples or code it would have to run', () => {
  const home = temp(), repo = path.join(home, 'shop'), software = (files) => {
    fs.rmSync(repo, { recursive: true, force: true }); put(repo, files);
    const git = maker(repo); git(null, 'init', '-q', '-b', 'main'); git(null, 'add', '-Af'); git(null, 'commit', '-q', '-m', 'one');
    return tools.software(tools.gitIn(repo));
  };
  try {
    assert.deepEqual(software({ 'package.json': JSON.stringify({ engines: { node: '>=22' }, dependencies: { pg: '1', react: '1', 'react-native': '1' }, devDependencies: { vite: '1' } }), 'examples/a/package.json': '{"dependencies":{"vue":"1"}}', 'node_modules/x/package.json': '{"dependencies":{"express":"1"}}', 'web/package.json': '{broken' }), ['React Native', 'Node.js', 'PostgreSQL', 'Vite']);
    assert.deepEqual(software({ 'src-tauri/Cargo.toml': '[package]\nname = "redis"\n[dependencies]\ntauri = { version = "2" }\n[dev-dependencies.rusqlite]\nversion = "1"\naxum = "x"\n', 'Formula/shop.rb': '', 'cloud/main.tf': '' }), ['Tauri', 'SQLite', 'Terraform', 'Homebrew']);
    assert.deepEqual(software({ 'pyproject.toml': '[project]\nname = "flask"\ndependencies = [\n  "fastapi[all]>=0.1",\n  "psycopg2_binary",\n]\n', 'api/requirements-dev.txt': '# django\n-r x\ngoogle-cloud-storage==1\n', Dockerfile: 'FROM --platform=linux/amd64 docker.io/node:22\n' }), ['FastAPI', 'Node.js', 'PostgreSQL', 'Google Cloud', 'Docker']);
    assert.deepEqual(software({ 'go.mod': 'module x\nrequire (\n\tgithub.com/jackc/pgx/v5 v5.1.0\n\tgithub.com/redis/go-redis v1.0.0 // indirect\n)\n', Gemfile: "gem 'rails', '~> 8'\n# gem 'pg'\n", Podfile: "pod 'Firebase/Auth'\n", 'Package.swift': '.package(url: "https://github.com/groue/GRDB.swift.git", from: "7.0.0")', 'app/pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\ndev_dependencies:\n  sqflite: 1\n' }), ['Flutter', 'Ruby on Rails', 'PostgreSQL', 'SQLite', 'Firebase']);
    assert.deepEqual(software({ 'a.mjs': "import { DatabaseSync } from 'node:sqlite';\n" }), ['SQLite']);
    assert.deepEqual(software({ 'README.md': 'React, Django' }), []);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('every software icon in the map exists, and an unknown name has none', () => {
  const icons = new URL('../collector/public/brands/', import.meta.url), src = fs.readFileSync(new URL('../collector/public/soft.js', import.meta.url), 'utf8'), box = {};
  new Function('globalThis', src)(box);
  const shown = new Set();
  for (const n of ['Node.js', 'node', 'React', 'React Native', 'Postgres', 'PostgreSQL 16', 'SQLite', 'Tauri 2', 'GCP', 'BigQuery', 'Homebrew', 'Stripe', 'Terraform', 'Airflow']) { const f = box.Soft.icon(n); assert.ok(f, n); shown.add(f.replace(/^\/brands\/|\?.*$/g, '')); }
  assert.deepEqual([...shown].sort(), fs.readdirSync(icons).filter((f) => f.endsWith('.png')).sort());
  for (const n of ['MySQL', '', null, 'constructor', '../x']) assert.equal(box.Soft.icon(n), null);
});

const chunk = (kind, body) => { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length, 0); b.write(kind, 4, 'latin1'); body.copy(b, 8); return b; };
function png(w, h, gap = 0, { filter = 0, extra = [] } = {}) {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h), px = (x, y) => (x >= gap && x < w - gap && y >= gap && y < h - gap ? 255 : 0);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = filter; for (let x = 0; x < w; x++) raw[y * (w * 4 + 1) + 4 + x * 4] = px(x, y) - (filter === 1 && x ? px(x - 1, y) : filter === 2 && y ? px(x, y - 1) : 0); }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), ...extra, chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const animated = (n) => { const b = Buffer.alloc(8); b.writeUInt32BE(n, 0); return [chunk('acTL', b)]; };
const gif = (w, h, n) => { const head = Buffer.from('474946383961000000000000' + '00', 'hex'); head.writeUInt16LE(w, 6); head.writeUInt16LE(h, 8); return Buffer.concat([head, ...Array.from({ length: n }, () => Buffer.from('21f90400000000002c0000000001000100000201' + '0000', 'hex')), Buffer.from(';')]); };

test('measures margins through every row filter used, and counts frames', () => {
  for (const filter of [0, 1, 2]) assert.equal(margin(png(200, 200, 20, { filter })), 0.1, `filter ${filter}`);
  assert.equal(margin(png(200, 200)), 0);
  assert.equal(margin(png(10, 10, 5)), 1, 'nothing visible');
  assert.equal(frames(png(8, 8, 0, { extra: animated(12) }), 'png'), 12);
  assert.equal(frames(gif(8, 8, 3), 'gif'), 3);
});

test('report-visuals: ranks the website\'s icon first, flags the rest, and offers only real pictures of the repo', () => {
  const home = temp(), repo = path.join(home, 'shop');
  try {
    put(repo, {
      'public/index.html': '<link rel="icon" href="/brand/mark.png?v=2"><link rel="icon" href="https://cdn.example/x.png"><meta property="og:image" content="https://shop.example/og.png">',
      'public/brand/mark.png': png(256, 256), 'public/og.png': png(1200, 630),
      'src-tauri/icons/icon.png': png(256, 256, 26), 'assets/logo.png': png(400, 100), 'favicon.png': png(32, 32),
      'app-icon.png': '<html>not a picture</html>',
      'README.md': '![badge](https://img.shields.io/x.png)\n![logo](assets/logo.png)\n<picture><source media="(prefers-color-scheme: dark)" srcset="shots/main-dark.png"><img src="shots/main.png"></picture>\n![live](shots/main-live.png)\n![small](shots/small.gif)\n![text](shots/fake.png)\n![out](../secret.png)',
      'shots/main.png': png(900, 600), 'shots/main-dark.png': png(900, 600), 'shots/main-live.png': png(900, 600, 0, { extra: animated(9) }), 'shots/small.gif': gif(300, 200, 2), 'shots/fake.png': 'SECRET=1',
      'docs/screenshots/two.png': png(800, 500), 'docs/untracked.png': png(800, 500),
    });
    put(home, { 'secret.png': png(900, 600) });
    fs.symlinkSync(path.join(home, 'secret.png'), path.join(repo, 'docs/screenshots/link.png'));
    const git = maker(repo); git(null, 'init', '-q'); git(null, 'add', '-A'); git(null, 'rm', '-q', '--cached', 'docs/untracked.png');
    const v = visuals(repo), rel = (x) => path.relative(repo, x.path);
    assert.deepEqual(v.icons.map((x) => [rel(x), x.source, x.square, x.margin, x.preferred, x.flags]), [
      ['public/brand/mark.png', 'website icon', true, 0, true, []],
      ['favicon.png', 'icon file', true, 0, false, ['under 128 px']],
      ['src-tauri/icons/icon.png', 'Mac app icon', true, 0.102, false, ['margin over 2%']],
      ['assets/logo.png', 'icon file', false, 0, false, ['not square', 'under 128 px']],
    ]);
    assert.deepEqual(v.shots.map((x) => [rel(x), x.source, x.frames, x.flags]), [
      ['shots/main-live.png', 'README', 9, []],
      ['docs/screenshots/two.png', 'screenshots folder', 1, []],
      ['shots/small.gif', 'README', 2, ['under 600 px wide']],
      ['public/og.png', 'share image', 1, ['may be a logo banner']],
    ]);
    assert.deepEqual(v.shots[0].variants.map((x) => [rel(x), x.theme || 'light']), [['shots/main.png', 'light'], ['shots/main-dark.png', 'dark']]);
    assert.ok(!JSON.stringify(v).match(/secret|link\.png|untracked|fake/));
    fs.rmSync(path.join(repo, 'public/brand/mark.png'));
    fs.symlinkSync(path.join(home, 'secret.png'), path.join(repo, 'public/brand/mark.png'));
    assert.ok(!visuals(repo).icons.some((x) => rel(x) === 'public/brand/mark.png'), 'a tracked file swapped for a link is refused');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('report-visuals: says plainly when a repository has no pictures', () => {
  const home = temp(), repo = path.join(home, 'shop'), bin = onlyNode(home);
  try {
    put(repo, { 'a.js': '1' }); const git = maker(repo); git(null, 'init', '-q'); git(null, 'add', '-A');
    const r = run(home, bin, 'report-visuals', repo), v = JSON.parse(r.stdout);
    assert.deepEqual([v.icons, v.shots], [[], []]);
    assert.equal(v.say, 'No usable icon and no usable screenshot in this repository: leave about.icon and about.shots out, Puddle draws its own.');
    fs.rmSync(path.join(bin, 'node'));
    const none = run(home, bin, 'report-visuals', repo);
    assert.equal(none.status, 1);
    assert.match(none.stderr, /^puddle: report-visuals needs Node\.js/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
