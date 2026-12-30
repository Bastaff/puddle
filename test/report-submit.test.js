import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readReports } from '../companion/personal.js';
import { localReports, lastReport } from '../collector/local-reports.js';

const BIN = fileURLToPath(new URL('../plugin/bin/puddle', import.meta.url));
const NODE_DIR = path.dirname(process.execPath);
const PY = ['/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3'].find((p) => fs.existsSync(p) && spawnSync(p, ['-c', 'import json']).status === 0);
const run = (dir, cmd, input, { python = false, port } = {}) => {
  const bin = python ? path.join(dir, 'bin') : null;
  if (bin) { fs.mkdirSync(bin, { recursive: true }); try { fs.symlinkSync(PY, path.join(bin, 'python3')); } catch {} }
  const env = { PATH: python ? `${bin}:/usr/bin:/bin` : `${NODE_DIR}:/usr/bin:/bin`, HOME: dir, PUDDLE_DIR: path.join(dir, '.puddle'), ...(port ? { PUDDLE_PORT: port } : {}) };
  return spawnSync('sh', [BIN, cmd], { input, env, encoding: 'utf8' });
};
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-report-'));
const SLOW = 'Had the garden map checked and learned that one missing bed label had hidden all others.';
const SHAPED = 'Kept shaping the seed list until the pictures came first and the names sat quietly below.';
const good = () => ({
  range: { from: '2026-12-01', to: '2026-12-20' },
  projects: [{ name: 'puddle', releases: [
    { tag: 'v0.1.5', date: '2026-12-18', notes: [{ kind: 'new', text: 'Days card' }, { kind: 'fixed', text: 'Squares no longer overlap' }], ripples: [{ at: '2026-12-17T14:23', until: null, rounds: 1, move: 'investigate', kind: 'found', mood: null, text: SLOW }] },
    { tag: null, date: null, notes: [], ripples: [{ at: '2026-12-20T18:17', until: '2026-12-20T19:00', rounds: 3, move: 'design', kind: 'built', mood: 'delighted', text: SHAPED }] },
  ] }],
});
const GOOD_TEXT = `puddle
  v0.1.5 · 2026-12-18
    Release notes
      New · Days card
      Fixed · Squares no longer overlap
    Ripples
      2026-12-17 14:23 · Investigate · Found · ${SLOW}
  Next · not released
    Ripples
      2026-12-20 18:17–19:00 · Design · Built · Delighted · ${SHAPED} · 3 rounds

`;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const png = (size) => Buffer.concat([PNG, Buffer.alloc(size - PNG.length)]);
const noSystemNode = spawnSync('sh', ['-c', 'command -v node'], { env: { PATH: '/usr/bin:/bin' } }).status !== 0;

for (const python of [false, true]) {
  const name = python ? 'report.py' : 'report.cjs';
  const skip = python ? (!PY || !noSystemNode) && 'needs python3, and no node in /usr/bin' : false;

  test(`${name}: a project named again in other case or spacing keeps its first spelling`, { skip }, () => {
    const dir = temp();
    try {
      const first = good(); first.projects[0].name = 'Garden App';
      const again = good(); again.projects[0].name = ' garden-app ';
      assert.equal(run(dir, 'report-submit', JSON.stringify(first), { python }).status, 0);
      const r = run(dir, 'report-submit', JSON.stringify(again), { python });
      assert.equal(r.status, 0, r.stderr);
      const folder = path.join(dir, '.puddle', 'reports');
      const names = fs.readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')).projects[0].name);
      assert.deepEqual(names, ['Garden App', 'Garden App']);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: saves a good report, private, and says where with the counts`, { skip }, () => {
    const dir = temp();
    try {
      const r = run(dir, 'report-submit', JSON.stringify(good()), { python });
      assert.equal(r.status, 0, r.stderr);
      const folder = path.join(dir, '.puddle', 'reports'), [file] = fs.readdirSync(folder);
      assert.match(file, /^\d{8}T\d{6}Z\.json$/);
      assert.equal(fs.statSync(folder).mode & 0o777, 0o700);
      assert.equal(fs.statSync(path.join(folder, file)).mode & 0o777, 0o600);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')), good());
      assert.equal(r.stdout, `${GOOD_TEXT}Saved ${path.join(folder, file)} · 1 project · 2 release notes · 2 ripples · review: http://127.0.0.1:4601/report\n`);
      assert.equal(run(dir, 'report-submit', JSON.stringify(good()), { python, port: '4610' }).stdout.split('review: ')[1], 'http://127.0.0.1:4611/report\n');
      assert.equal(fs.readdirSync(folder).length, 2, 'a second report in the same second gets its own file');
      assert.equal(run(dir, 'report-last', '', { python }).stdout, '2026-12-21T00:00:00\n', 'the day after the last one read');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: rejects a bad report with one line naming the field, and saves nothing`, { skip }, () => {
    const dir = temp();
    const bad = [
      ['{x', /isn't valid JSON/],
      [{ ...good(), projects: {} }, /^puddle: projects: needs a list/],
      [{ ...good(), range: { from: '2026-12-01' } }, /^puddle: range\.to: needs YYYY-MM-DD/],
      [(() => { const g = good(); g.projects[0].releases[0].notes[0].kind = 'shiny'; return g; })(), /^puddle: projects\[0\]\.releases\[0\]\.notes\[0\]\.kind: "shiny" is not one of new, better, fixed/],
      [(() => { const g = good(); g.projects[0].releases[0].ripples[0].move = 'chat'; return g; })(), /ripples\[0\]\.move: "chat" is not one of design, plan/],
      [(() => { const g = good(); g.projects[0].releases[1].ripples[0].kind = 'shipped'; return g; })(), /releases\[1\]\.ripples\[0\]\.kind/],
      [(() => { const g = good(); g.projects[0].releases[1].ripples[0].mood = 'skeptical'; return g; })(), /ripples\[0\]\.mood: "skeptical" is not one of delighted/],
      [(() => { const g = good(); g.projects[0].releases[1].ripples[0].rounds = 0; return g; })(), /ripples\[0\]\.rounds/],
      [(() => { const g = good(); g.projects[0].releases[1].ripples[0].at = '20 Dec'; return g; })(), /ripples\[0\]\.at: needs YYYY-MM-DDTHH:MM/],
      [(() => { const g = good(); g.projects[0].releases[0].date = null; return g; })(), /releases\[0\]\.date: needs YYYY-MM-DD/],
      [(() => { const g = good(); g.projects[0].releases[0].notes[1].text = ' '; return g; })(), /notes\[1\]\.text: needs text/],
    ];
    try {
      for (const [input, want] of bad) {
        const r = run(dir, 'report-submit', typeof input === 'string' ? input : JSON.stringify(input), { python });
        assert.equal(r.status, 1, `${want}: ${r.stdout}`);
        assert.match(r.stderr, want);
        assert.equal(r.stderr.trim().split('\n').length, 1);
      }
      assert.ok(!fs.existsSync(path.join(dir, '.puddle', 'reports')));
      assert.equal(run(dir, 'report-last', '', { python }).stdout, '', 'no report yet: prints nothing');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: keeps project facts and copies the icon next to the report, never its path`, { skip }, () => {
    const dir = temp(), repo = path.join(dir, 'repo');
    try {
      fs.mkdirSync(path.join(repo, 'assets'), { recursive: true });
      const src = path.join(repo, 'assets', 'Logo.PNG'), png = PNG;
      fs.writeFileSync(src, png);
      const about = { what: 'A Mac app that counts agent work.', site: 'https://puddle.rip', licence: 'MIT', langs: [{ name: 'JavaScript', percent: 79 }, { name: 'CSS', percent: 13.5 }], soft: ['Node.js', 'SQLite'],
        github: { owner: 'Bastaff', repo: 'puddle', stars: 1, downloads: 2, releases: 3 }, commits: 4, icon: src };
      const g = good(); g.projects[0].about = { ...about, extra: 'dropped', stars: null };
      g.projects.push({ name: 'bare', about: { what: null }, releases: [] });
      const r = run(dir, 'report-submit', JSON.stringify(g), { python });
      assert.equal(r.status, 0, r.stderr);
      const folder = path.join(dir, '.puddle', 'reports'), file = fs.readdirSync(folder).find((f) => f.endsWith('.json')), stem = file.slice(0, -5);
      const text = fs.readFileSync(path.join(folder, file), 'utf8'), saved = JSON.parse(text);
      assert.deepEqual(saved.projects[0].about, { ...about, icon: `${stem}-1.png` });
      assert.ok(!('about' in saved.projects[1]), 'no facts: no about');
      assert.ok(!text.includes(repo), 'the icon path stays out of the report');
      assert.deepEqual(fs.readFileSync(path.join(folder, `${stem}-1.png`)), png);
      assert.equal(fs.statSync(path.join(folder, `${stem}-1.png`)).mode & 0o777, 0o600);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: copies up to 3 screenshots next to the report as file names`, { skip }, () => {
    const dir = temp(), repo = path.join(dir, 'repo');
    try {
      fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
      const a = path.join(repo, 'docs', 'Hero.GIF'), b = path.join(repo, 'scene.png');
      fs.writeFileSync(a, 'GIF89a'); fs.writeFileSync(b, png(5 * 1024 * 1024));
      const g = good(); g.projects[0].about = { shots: [a, b] };
      g.projects.push({ name: 'none', about: { shots: [] }, releases: [] });
      const r = run(dir, 'report-submit', JSON.stringify(g), { python });
      assert.equal(r.status, 0, r.stderr);
      const folder = path.join(dir, '.puddle', 'reports'), file = fs.readdirSync(folder).find((f) => f.endsWith('.json')), stem = file.slice(0, -5);
      const text = fs.readFileSync(path.join(folder, file), 'utf8'), saved = JSON.parse(text);
      assert.deepEqual(saved.projects[0].about, { shots: [`${stem}-1-s1.gif`, `${stem}-1-s2.png`] });
      assert.ok(!('about' in saved.projects[1]), 'no shots: no about');
      assert.ok(!text.includes(repo), 'the paths stay out of the report');
      assert.equal(fs.readFileSync(path.join(folder, `${stem}-1-s1.gif`), 'utf8'), 'GIF89a');
      assert.equal(fs.statSync(path.join(folder, `${stem}-1-s2.png`)).mode & 0o777, 0o600);
      const local = localReports(path.join(dir, '.puddle'), (f) => `/i/${f}`);
      assert.deepEqual(local.projects[0].about.shots, [`/i/${stem}-1-s1.gif`, `/i/${stem}-1-s2.png`]);
      assert.deepEqual(readReports(path.join(dir, '.puddle'))[0].projects[0].about.shots, [`/api/reports/icon/${stem}-1-s1.gif`, `/api/reports/icon/${stem}-1-s2.png`]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: rejects bad screenshots with one line naming the field`, { skip }, () => {
    const dir = temp(), pic = path.join(dir, 'a.png');
    fs.writeFileSync(pic, PNG);
    fs.writeFileSync(path.join(dir, 'big.jpg'), Buffer.alloc(5 * 1024 * 1024 + 1));
    fs.writeFileSync(path.join(dir, 'logo.svg'), '<svg/>');
    const facts = (shots) => { const g = good(); g.projects[0].about = { shots }; return g; };
    const bad = [
      [facts(pic), /about\.shots: needs a list/],
      [facts([pic, pic, pic, pic]), /about\.shots: needs at most 3 images, got 4/],
      [facts([pic, path.join(dir, 'logo.svg')]), /about\.shots\[1\]: needs a png, jpg, jpeg, webp, gif file/],
      [facts([path.join(dir, 'missing.png')]), /about\.shots\[0\]: no file at/],
      [facts([path.join(dir, 'big.jpg')]), /about\.shots\[0\]: needs a file of at most 5242880 bytes/],
    ];
    try {
      for (const [input, want] of bad) {
        const r = run(dir, 'report-submit', JSON.stringify(input), { python });
        assert.equal(r.status, 1, `${want}: ${r.stdout}`);
        assert.match(r.stderr, want);
        assert.equal(r.stderr.trim().split('\n').length, 1);
      }
      assert.ok(!fs.existsSync(path.join(dir, '.puddle', 'reports')));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: rejects bad project facts with one line naming the field`, { skip }, () => {
    const dir = temp();
    fs.writeFileSync(path.join(dir, 'big.png'), Buffer.alloc(1024 * 1024 + 1));
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const facts = (a) => { const g = good(); g.projects[0].about = a; return g; };
    const bad = [
      [facts('MIT'), /^puddle: projects\[0\]\.about: needs an object/],
      [facts({ site: 'javascript:alert(1)' }), /about\.site: needs a web address/],
      [facts({ site: 'puddle.rip' }), /about\.site: needs a web address/],
      [facts({ langs: [{ name: 'Go', percent: 120 }] }), /about\.langs\[0\]\.percent: needs a number from 0 to 100/],
      [facts({ langs: [['Go', 50]] }), /about\.langs\[0\]: needs an object/],
      [facts({ soft: ['Node.js', ''] }), /about\.soft\[1\]: needs text/],
      [facts({ github: { owner: 'bad owner', repo: 'x' } }), /about\.github\.owner: needs a GitHub user/],
      [facts({ github: { owner: 'Bastaff', repo: 'a/b' } }), /about\.github\.repo: needs a GitHub repository/],
      [facts({ github: { owner: 'Bastaff', repo: 'puddle', stars: -1 } }), /about\.github\.stars: needs a whole number from 0/],
      [facts({ commits: 2.5 }), /about\.commits: needs a whole number from 0/],
      [facts({ icon: path.join(dir, 'missing.png') }), /about\.icon: no file at/],
      [facts({ icon: path.join(dir, 'notes.txt') }), /about\.icon: needs a png, svg, jpg, jpeg, webp file/],
      [facts({ icon: path.join(dir, 'big.png') }), /about\.icon: needs a file of at most 1048576 bytes/],
    ];
    try {
      for (const [input, want] of bad) {
        const r = run(dir, 'report-submit', JSON.stringify(input), { python });
        assert.equal(r.status, 1, `${want}: ${r.stdout}`);
        assert.match(r.stderr, want);
        assert.equal(r.stderr.trim().split('\n').length, 1);
      }
      assert.ok(!fs.existsSync(path.join(dir, '.puddle', 'reports')));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}

for (const python of [false, true]) {
  const name = python ? 'report.py' : 'report.cjs';
  const skip = python ? (!PY || !noSystemNode) && 'needs python3, and no node in /usr/bin' : false;
  const refused = (dir, input, want) => {
    const r = run(dir, 'report-submit', typeof input === 'string' ? input : JSON.stringify(input), { python });
    assert.equal(r.status, 1, `${want}: ${r.stdout}`);
    assert.match(r.stderr, want);
    assert.equal(r.stderr.trim().split('\n').length, 1);
    assert.ok(!fs.existsSync(path.join(dir, '.puddle', 'reports')), 'nothing saved');
  };
  const facts = (a) => { const g = good(); g.projects[0].about = a; return g; };

  test(`${name}: takes only real image files, by their content`, { skip }, () => {
    const dir = temp(), at = (n, body) => { const f = path.join(dir, n); fs.writeFileSync(f, body); return f; };
    try {
      const real = at('real.png', PNG), link = path.join(dir, 'link.png'), svg = (s) => at('x.svg', s);
      fs.symlinkSync(real, link);
      refused(dir, facts({ icon: link }), /about\.icon: needs the file itself, not a link/);
      refused(dir, facts({ shots: [real, link] }), /about\.shots\[1\]: needs the file itself, not a link/);
      const dangling = path.join(dir, 'gone.png'); fs.symlinkSync(path.join(dir, 'nowhere'), dangling);
      refused(dir, facts({ icon: dangling }), /not a link/);
      fs.mkdirSync(path.join(dir, 'folder.png'));
      refused(dir, facts({ icon: path.join(dir, 'folder.png') }), /about\.icon: no file at/);
      spawnSync('mkfifo', [path.join(dir, 'pipe.png')]);
      refused(dir, facts({ icon: path.join(dir, 'pipe.png') }), /about\.icon: no file at/);
      refused(dir, facts({ icon: at('secret.png', 'AWS_SECRET=abc') }), /about\.icon: needs a png, svg, jpg, jpeg, webp file/);
      refused(dir, facts({ icon: at('utf16.svg', Buffer.from('\ufeff<svg><script/></svg>', 'utf16le')) }), /about\.icon: needs a png, svg/);
      refused(dir, facts({ icon: at('anim.png', 'GIF89a') }), /about\.icon: needs a png, svg/);
      for (const body of ['<script>1</script>', '<x:script/>', '<foreignObject/>', '<g onload="x()"/>', '<g fill="red"\nonclick = "x()"/>', '<image href="https://a.example/x.png"/>', '<use xlink:href = "//a.example/x"/>',
        '<a href="javascript:1"/>', '<g fill="url(https://a.example/x)"/>', '<g style="fill:url( \'//a.example\')"/>', '<style>@import "//a.example"</style>', '<set attributeName="href" to="javascript:1"/>', '<x:iframe src="//a.example"/>']) {
        refused(dir, facts({ icon: svg(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`) }), /about\.icon: needs an svg without scripts or outside links/);
      }
      const many = `${'<!--a-->'.repeat(5000)}<p/>`;
      refused(dir, facts({ icon: svg(many) }), /about\.icon: needs a png, svg/);
      const ok = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg"><use href="#a"/><image href="data:image/png;base64,AA"/><g fill="url(#b)" style="stroke:url(&quot;#c&quot;)"/></svg>';
      const g = facts({ icon: svg(ok), shots: [at('wrong.png', Buffer.from('ffd8ffe000104a46', 'hex')), at('noext', PNG), at('w.webp', 'RIFF\0\0\0\0WEBPVP8 ')] });
      const r = run(dir, 'report-submit', JSON.stringify(g), { python });
      assert.equal(r.status, 0, r.stderr);
      const folder = path.join(dir, '.puddle', 'reports'), kept = fs.readdirSync(folder).filter((f) => !f.endsWith('.json')).map((f) => f.replace(/^[^-]+-/, ''));
      assert.deepEqual(kept.sort(), ['1-s1.jpg', '1-s2.png', '1-s3.webp', '1.svg'], 'named by what they are');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: refuses paths, emails and keys in the text, naming the field`, { skip }, () => {
    const dir = temp();
    const note = (t) => { const g = good(); g.projects[0].releases[0].notes[0].text = t; return g; };
    const ripple = (t) => { const g = good(); g.projects[0].releases[0].ripples[0].text = t; return g; };
    try {
      refused(dir, note('Moved /Users/someone/app/main.js'), /releases\[0\]\.notes\[0\]\.text: has a file path: say it in plain words/);
      refused(dir, ripple('Looked in ~/work/app for it'), /releases\[0\]\.ripples\[0\]\.text: has a file path/);
      refused(dir, ripple('Mailed someone@example.com'), /ripples\[0\]\.text: has an email address/);
      refused(dir, note('Used sk_abcdefgh1234'), /notes\[0\]\.text: has a key/);
      refused(dir, note(`Pinned ${'a1'.repeat(16)}`), /has a key/);
      refused(dir, note(`Token ${'Zz9-'.repeat(10)}`), /has a key/);
      refused(dir, facts({ what: 'Lives in /opt/tools/app' }), /about\.what: has a file path/);
      refused(dir, facts({ soft: ['Node.js', '/usr/local/bin/node'] }), /about\.soft\[1\]: has a file path/);
      const r = run(dir, 'report-submit', JSON.stringify(note('Opens https://puddle.rip/docs/start and light/dark, 24/7')), { python });
      assert.equal(r.status, 0, r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: limits lengths, counts and the whole report`, { skip }, () => {
    const dir = temp(), fill = (n, x) => Array.from({ length: n }, () => x);
    const rel = (k, n) => { const g = good(); const r = g.projects[0].releases; r[0][k] = fill(n, r[0][k][0]); r[1][k] = []; return g; };
    try {
      const long = good(); long.projects[0].releases[0].notes[0].text = 'é '.repeat(336) + 'é';
      refused(dir, long, /notes\[0\]\.text: needs at most 672 characters, got 673/);
      const named = good(); named.projects[0].name = 'n'.repeat(101);
      refused(dir, named, /projects\[0\]\.name: needs at most 100 characters, got 101/);
      refused(dir, { ...good(), projects: fill(17, { name: 'p', releases: [] }) }, /^puddle: projects: needs at most 16, got 17/);
      refused(dir, { ...good(), projects: [{ name: 'p', releases: fill(69, { tag: null }) }] }, /projects\[0\]\.releases: needs at most 68, got 69/);
      refused(dir, rel('notes', 217), /^puddle: notes: needs at most 216 in one report, got 217/);
      refused(dir, rel('ripples', 809), /^puddle: ripples: needs at most 808 in one report, got 809/);
      refused(dir, JSON.stringify(good()) + ' '.repeat(339920), /^puddle: report: needs at most 339920 bytes/);
      const emoji = good(); emoji.projects[0].releases[0].notes[0].text = '😀'.repeat(672);
      const r = run(dir, 'report-submit', JSON.stringify(emoji), { python });
      assert.equal(r.status, 0, r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}

for (const python of [false, true]) {
  const name = python ? 'report.py' : 'report.cjs';
  const skip = python ? (!PY || !noSystemNode) && 'needs python3, and no node in /usr/bin' : false;
  const submit = (dir, r) => run(dir, 'report-submit', JSON.stringify(r), { python });
  const change = (fn) => { const g = good(); fn(g, g.projects[0].releases[0].ripples[0]); return g; };
  const facts = (a) => change((g) => { g.projects[0].about = a; });
  const sized = (w, h) => { const b = Buffer.alloc(24); PNG.copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

  test(`${name}: refuses reversed times, languages over 100 %, long or short ripples and icons that aren't square`, { skip }, () => {
    const dir = temp(), at = (n, body) => { const f = path.join(dir, n); fs.writeFileSync(f, body); return f; };
    const many = (n) => Array.from({ length: n }, () => 'word').join(' ');
    const jpg = Buffer.from('ffd8ffe000040000ffc00011080280050003', 'hex');
    const bad = [
      [change((g) => { g.range = { from: '2026-12-20', to: '2026-12-01' }; }), /^puddle: range\.to: needs a day from 2026-12-20 on, got "2026-12-01"/],
      [change((g) => { g.range.until = '2026-12-21T09:00'; }), /^puddle: range\.until: needs a time from 2026-12-01 to 2026-12-20/],
      [change((g, y) => { y.until = '2026-12-17T14:22'; }), /ripples\[0\]\.until: needs a time from 2026-12-17T14:23 on, got "2026-12-17T14:22"/],
      [facts({ langs: [{ name: 'Go', percent: 100 }, { name: 'C', percent: 100 }] }), /about\.langs: needs percents that add up to 100, got 200/],
      [change((g, y) => { y.text = many(40); }), /ripples\[0\]\.text: needs one sentence of 15 to 18 words, got 40/],
      [change((g, y) => { y.text = many(22); }), /got 22/],
      [change((g, y) => { y.text = many(12); }), /got 12/],
      [facts({ icon: at('banner.png', sized(1280, 640)) }), /about\.icon: needs a square image, got 1280×640/],
      [facts({ icon: at('banner.jpg', jpg) }), /about\.icon: needs a square image, got 1280×640/],
      [facts({ icon: at('banner.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 657 428.4"/>') }), /about\.icon: needs a square image, got 657×428/],
      [facts({ github: { owner: 'acme', repo: 'x', private: 'yes' } }), /about\.github\.private: needs true or false, got "yes"/],
    ];
    try {
      for (const [input, want] of bad) {
        const r = submit(dir, input);
        assert.equal(r.status, 1, `${want}: ${r.stdout}`);
        assert.match(r.stderr, want);
      }
      assert.ok(!fs.existsSync(path.join(dir, '.puddle', 'reports')));
      const ok = [
        change((g, y) => { g.range.until = '2026-12-20T09:00:05'; y.text = many(13); y.until = y.at; }), change((g, y) => { y.text = many(21); }), change((g, y) => { y.text = '共有ページの遅い読み込みを調べてもらった。'; }),
        facts({ langs: [{ name: 'Go', percent: 34 }, { name: 'C', percent: 34 }, { name: 'R', percent: 33 }], icon: at('near.png', sized(410, 404)), github: { owner: 'acme', repo: 'x', private: true } }),
      ];
      for (const input of ok) { const r = submit(dir, input); assert.equal(r.status, 0, r.stderr); }
      const folder = path.join(dir, '.puddle', 'reports'), saved = fs.readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')));
      assert.ok(saved.some((r) => r.projects[0].about?.github.private === true));
      assert.ok(saved.some((r) => r.range.until === '2026-12-20T09:00:05'));
      assert.equal(run(dir, 'report-last', '', { python }).stdout, '2026-12-21T00:00:00\n', 'the latest time any report read up to');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: a ripple an earlier report holds is dropped and counted, and saved tags are listed`, { skip }, () => {
    const dir = temp(), folder = path.join(dir, '.puddle', 'reports');
    try {
      assert.equal(submit(dir, good()).status, 0);
      const again = good(), [tagged, next] = again.projects[0].releases;
      again.projects[0].name = 'Puddle';
      again.range.until = '2026-12-20T20:00:00';
      tagged.notes = []; tagged.ripples[0].text = SHAPED;
      next.ripples[0].at = '2026-12-20T18:17:40';
      next.ripples.push({ ...next.ripples[0], at: '2026-12-20T19:30', until: null });
      again.projects.push({ ...good().projects[0], name: 'other', releases: [good().projects[0].releases[0]] });
      const r = submit(dir, again);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, / · 2 projects · 2 release notes · 2 ripples · 2 already saved, left out · review: /);
      const files = fs.readdirSync(folder).sort(), saved = JSON.parse(fs.readFileSync(path.join(folder, files.at(-1).includes('-2') ? files.at(-1) : files.find((f) => f.includes('-2')) || files.at(-1)), 'utf8'));
      assert.deepEqual(saved.projects[0].releases.map((x) => [x.tag, x.ripples.map((y) => y.at)]), [[null, ['2026-12-20T19:30']]], 'a release with nothing left is gone');
      assert.equal(saved.projects[1].releases[0].ripples.length, 1, 'the same minute in another project stays');
      assert.equal(run(dir, 'report-tags', '', { python }).stdout, 'puddle: v0.1.5\nother: v0.1.5\n');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test(`${name}: the next report starts where the last one stopped reading, never after it was saved`, { skip }, () => {
    const dir = temp(), folder = path.join(dir, '.puddle', 'reports'), last = () => run(dir, 'report-last', '', { python }).stdout.trim();
    const put = (f, range) => fs.writeFileSync(path.join(folder, f), JSON.stringify({ range, projects: [] }));
    const pad = (n) => String(n).padStart(2, '0'), local = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
    try {
      fs.mkdirSync(folder, { recursive: true });
      put('20261210T120000Z.json', { from: '2026-12-01', to: '2026-12-10' });
      assert.equal(last(), local('2026-12-10T12:00:00Z'), 'saved during its last day');
      put('20261212T120000Z.json', { from: '2026-12-10', to: '2026-12-11', until: '2026-12-11T08:30:10' });
      assert.equal(last(), '2026-12-11T08:30:10');
      put('20261213T120000Z.json', { from: '2026-11-01', to: '2026-11-05' });
      assert.equal(last(), '2026-12-11T08:30:10', 'a later report on older days changes nothing');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}

test('both report programs answer the same, word for word', { skip: (!PY || !noSystemNode) && 'needs python3, and no node in /usr/bin' }, () => {
  const a = temp(), b = temp(), clean = (r, dir) => ({ status: r.status, err: r.stderr, out: r.stdout.replaceAll(dir, '').replace(/\d{8}T\d{6}Z(-\d+)?/, 'ID') });
  const g = good(); g.projects[0].name = 'Café  App'; g.projects[0].releases[1].ripples[0].until = '2026-12-21T00:10'; g.projects[0].releases[1].ripples[0].move = 'handson';
  const langs = good(); langs.projects[0].about = { langs: [{ name: 'Go', percent: 66.6 }, { name: 'C', percent: 40.2 }] };
  try {
    for (const input of [g, g, langs, { ...good(), projects: [] }]) assert.deepEqual(clean(run(a, 'report-submit', JSON.stringify(input)), a), clean(run(b, 'report-submit', JSON.stringify(input), { python: true }), b));
    for (const cmd of ['report-last', 'report-tags']) assert.equal(run(a, cmd, '').stdout, run(b, cmd, '', { python: true }).stdout);
  } finally { for (const d of [a, b]) fs.rmSync(d, { recursive: true, force: true }); }
});

test('a private repository is never named, linked or counted on the Share page', () => {
  const dir = temp(), folder = path.join(dir, 'reports');
  try {
    fs.mkdirSync(folder);
    const g = good(), secret = { owner: 'hidden-owner', repo: 'hidden-repo', stars: 0, downloads: 0, releases: 0 };
    const about = (more, site) => ({ what: 'A Mac app.', commits: 7, site, github: { ...secret, ...more } });
    g.projects[0].about = about({ private: true }, 'https://github.com/hidden-owner/hidden-repo#readme');
    g.projects.push({ ...good().projects[0], name: 'open', about: about({ private: false }, 'https://github.com/hidden-owner/hidden-repo') });
    g.projects.push({ ...good().projects[0], name: 'site', about: about({ private: true }, 'https://example.com') });
    fs.writeFileSync(path.join(folder, '20261220T100000Z.json'), JSON.stringify(g));
    fs.writeFileSync(path.join(folder, 'share.json'), JSON.stringify({ puddle: true, open: true, site: true }));
    const by = Object.fromEntries(localReports(dir, (f) => f, { share: true }).projects.map((p) => [p.name, p.about]));
    assert.deepEqual(by.puddle, { what: 'A Mac app.', commits: 7 });
    assert.deepEqual(by.site, { what: 'A Mac app.', commits: 7, site: 'https://example.com' });
    assert.equal(by.open.github.owner, 'hidden-owner');
    assert.equal(localReports(dir).projects[0].about.github.private, true, 'the saved report keeps it');
    const src = fs.readFileSync(new URL('../collector/public/releases.js', import.meta.url), 'utf8'), at = src.indexOf('  const count = (v) =>'), end = src.indexOf('  function normal(');
    const facts = new Function(`${src.slice(at, end)} return facts;`)();
    const shown = facts(g.projects[0].about);
    assert.ok(!JSON.stringify(shown).includes('hidden'));
    assert.deepEqual([shown.owner, shown.repo, shown.stars, shown.downloads, shown.releases, shown.site], [null, null, null, null, null, null]);
    assert.equal(facts(g.projects[1].about).repo, 'hidden-repo');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('both report validators use the patterns of collector/scrub.js, letter for letter', () => {
  const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const found = [...src('collector/scrub.js').matchAll(/\.replace\((\/.+?\/)g, /g)].map((m) => m[1]);
  assert.equal(found.length, 7, 'a pattern added to scrub.js belongs in report.cjs and report.py too');
  const js = src('plugin/bin/report.cjs'), py = src('plugin/bin/report.py');
  for (const re of found) {
    assert.ok(js.includes(re), `report.cjs: ${re}`);
    assert.ok(py.includes(`r'''${re.slice(1, -1).replaceAll('\\/', '/')}'''`), `report.py: ${re}`);
  }
});

test('the Me server lists saved reports newest first and skips broken files', () => {
  const dir = temp(), folder = path.join(dir, 'reports');
  try {
    assert.deepEqual(readReports(dir), []);
    fs.mkdirSync(folder);
    const a = good(), b = { ...good(), range: { from: '2026-12-21', to: '2026-12-22' } };
    fs.writeFileSync(path.join(folder, '20261220T100000Z.json'), JSON.stringify(a));
    fs.writeFileSync(path.join(folder, '20261222T100000Z.json'), JSON.stringify(b));
    fs.writeFileSync(path.join(folder, '20261223T100000Z.json'), '{broken');
    assert.deepEqual(readReports(dir), [{ id: '20261222T100000Z', ...b }, { id: '20261220T100000Z', ...a }]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the last report is when it was saved, not when its file was last touched', () => {
  const dir = temp(), folder = path.join(dir, 'reports'), put = (f, x) => fs.writeFileSync(path.join(folder, f), typeof x === 'string' ? x : JSON.stringify(x));
  try {
    assert.equal(lastReport(dir), null, 'no folder: none');
    fs.mkdirSync(folder);
    put('share.json', { puddle: 1 });
    assert.equal(lastReport(dir), null, 'only state files: none');
    put('20261220T100000Z.json', { projects: [] });
    put('20261222T100000Z.json', { projects: [] });
    fs.utimesSync(path.join(folder, '20261220T100000Z.json'), new Date(), new Date());
    put('20261223T100000Z.json', '');
    put('20261224T100000Z.json', { other: 1 });
    assert.equal(lastReport(dir), Date.parse('2026-12-22T10:00:00Z'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('saved reports merge: newest wins per ripple and per release, icons become links', () => {
  const dir = temp(), folder = path.join(dir, 'reports');
  try {
    assert.deepEqual(localReports(dir), { range: null, projects: [] });
    fs.mkdirSync(folder);
    const rip = (at, text) => ({ at, until: null, rounds: 1, move: 'ask', kind: 'found', mood: null, text });
    const old = { range: { from: '2026-12-01', to: '2026-12-10' }, projects: [{ name: 'puddle', about: { what: 'Old line' }, releases: [{ tag: null, date: null, notes: [{ kind: 'new', text: 'Old note' }], ripples: [rip('2026-12-02T10:00', 'old wording'), rip('2026-12-03T10:00', 'only in old')] }] }] };
    const now = { range: { from: '2026-12-02', to: '2026-12-12' }, projects: [{ name: 'puddle', about: { what: 'New line', icon: '20261212T100000Z-1.png' }, releases: [{ tag: null, date: null, notes: [{ kind: 'better', text: 'New note' }], ripples: [rip('2026-12-02T10:00', 'new wording')] }] }] };
    fs.writeFileSync(path.join(folder, '20261210T100000Z.json'), JSON.stringify(old));
    fs.writeFileSync(path.join(folder, '20261212T100000Z.json'), JSON.stringify(now));
    fs.writeFileSync(path.join(folder, '20261212T100000Z-1.png'), 'x');
    fs.writeFileSync(path.join(folder, '20261213T100000Z.json'), '{broken');
    const r = localReports(dir, (f) => `/icon/${f}`), [p] = r.projects;
    assert.deepEqual(r.range, { from: '2026-12-01', to: '2026-12-12' });
    assert.deepEqual(p.about, { what: 'New line', icon: '/icon/20261212T100000Z-1.png' });
    assert.deepEqual(p.releases[0].notes, [{ kind: 'better', text: 'New note' }]);
    assert.deepEqual(p.releases[0].ripples.map((x) => x.text), ['new wording', 'only in old']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
