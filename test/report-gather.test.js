import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { trim, longest, cut } = createRequire(import.meta.url)('../plugin/bin/report-gather.cjs');
const BIN = fileURLToPath(new URL('../plugin/bin/puddle', import.meta.url));
const slug = (s) => s.replace(/[^A-Za-z0-9]/g, '-');
const temp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-gather-')));
const run = (home, ...args) => spawnSync('sh', [BIN, 'report-gather', ...args], { env: { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, PUDDLE_DIR: path.join(home, '.puddle') }, encoding: 'utf8' });
const iso = (s) => new Date(s).toISOString();
let n = 0;
const rec = (at, more) => ({ uuid: `u${++n}`, sessionId: 's1', timestamp: iso(at), entrypoint: 'claude-desktop', isSidechain: false, ...more });
const human = (at, text, more = {}) => rec(at, { type: 'user', origin: { kind: 'human' }, turnOrigin: 'human', message: { role: 'user', content: text }, ...more });
const reply = (at, text, more = {}) => rec(at, { type: 'assistant', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] }, ...more });
const write = (home, dir, id, rows, cwd) => {
  const d = path.join(home, '.claude/projects', dir);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${id}.jsonl`), rows.map((r) => JSON.stringify({ cwd, ...r })).join('\n') + '\n');
};
const DAY = ['--from', '2026-12-10', '--to', '2026-12-10'];

test('prints what the person typed and the last reply to it, and nothing else', () => {
  const home = temp(), cwd = path.join(home, 'shop');
  try {
    const rows = [
      human('2026-12-09T23:59', 'MARK-before'), reply('2026-12-09T23:59:30', 'MARK-offer'),
      human('2026-12-10T09:00', 'MARK-typed <system-reminder>MARK-reminder</system-reminder>'),
      reply('2026-12-10T09:01', 'MARK-between', { message: { stop_reason: 'tool_use', content: [{ type: 'text', text: 'MARK-between' }, { type: 'tool_use', name: 'Bash', input: { command: 'MARK-command' } }] } }),
      rec('2026-12-10T09:02', { type: 'user', message: { content: [{ type: 'tool_result', content: 'MARK-output' }] } }),
      reply('2026-12-10T09:02:30', 'MARK-side', { isSidechain: true }),
      reply('2026-12-10T09:03', 'MARK-final'),
      rec('2026-12-10T09:04', { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'MARK-queued' } }),
      rec('2026-12-10T09:04:10', { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'task-notification', origin: { kind: 'task-notification' }, prompt: 'MARK-notice' } }),
      human('2026-12-10T09:05', 'MARK-asks\n<pasted_content id="a1">\nMARK-pasted\n</pasted_content id="a1">'),
      reply('2026-12-10T09:06', 'MARK-answered'),
      rec('2026-12-10T09:07', { type: 'user', isCompactSummary: true, message: { content: 'MARK-compaction' } }),
      rec('2026-12-10T09:08', { type: 'user', isMeta: true, message: { content: 'MARK-meta' } }),
      rec('2026-12-10T09:09', { type: 'user', message: { content: '<command-name>/model</command-name><command-args>MARK-local</command-args>' } }),
      rec('2026-12-10T09:09', { type: 'user', message: { content: '<local-command-stdout>MARK-stdout</local-command-stdout>' } }),
      rec('2026-12-10T09:09', { type: 'user', message: { content: '[Request interrupted by user] MARK-stopped' } }),
      rec('2026-12-10T09:10', { type: 'user', origin: { kind: 'peer' }, message: { content: 'MARK-peer' } }),
      rec('2026-12-10T09:10', { type: 'user', turnOrigin: 'sdk', message: { content: 'MARK-script' } }),
      human('2026-12-10T09:11', '<bash-input>MARK-shell</bash-input><bash-stdout>MARK-shellout</bash-stdout>'),
      human('2026-12-10T09:12', '<command-message>loop</command-message><command-name>/loop</command-name><command-args>MARK-args</command-args>'),
      human('2026-12-11T00:00', 'MARK-after'),
    ];
    write(home, slug(cwd), 's1', rows, cwd);
    write(home, slug(cwd), 's2', rows, cwd);
    const r = run(home, ...DAY);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual([...r.stdout.matchAll(/^(?:\[(\S+)\] )?(user pasted|user|reply before that|reply): (.*)$/gm)].map((m) => [m[1], m[2], m[3].trim()]), [
      [undefined, 'reply before that', 'MARK-offer'],
      ['2026-12-10T09:00', 'user', 'MARK-typed'],
      [undefined, 'reply', 'MARK-final'],
      ['2026-12-10T09:04', 'user', 'MARK-queued'],
      ['2026-12-10T09:05', 'user', 'MARK-asks'],
      ['2026-12-10T09:05', 'user pasted', 'MARK-pasted'],
      [undefined, 'reply', 'MARK-answered'],
      ['2026-12-10T09:12', 'user', '/loop MARK-args'],
    ], 'a copied log adds nothing');
    assert.match(r.stdout, /^Claude Code · 2026-12-10T00:00:00 to 2026-12-10T23:59:59 · 1 conversations · 4 messages · page 1 of 1\nrange: \{"from":"2026-12-10","to":"2026-12-10","until":"2026-12-10T23:59:59"\}\n/);
    assert.ok(!fs.existsSync(path.join(home, '.puddle')), 'nothing written');
    assert.deepEqual(fs.readdirSync(home).sort(), ['.claude']);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('names the folder a conversation was opened in, and a worktree as its main folder', () => {
  const home = temp(), shop = path.join(home, 'shop'), app = path.join(home, 'app'), repo = path.join(home, 'repo'), tree = path.join(home, 'side');
  try {
    write(home, slug(shop), 's1', [human('2026-12-10T08:00', 'MARK-one', { cwd: path.join(shop, 'api') }), human('2026-12-10T08:01', 'MARK-two', { cwd: shop })]);
    write(home, slug(shop), 's2', [human('2026-12-10T08:00', 'MARK-three', { sessionId: 's2', cwd: shop })]);
    const meta = path.join(home, process.platform === 'darwin' ? 'Library/Application Support/Claude' : '.config/Claude', 'claude-code-sessions/a/o');
    fs.mkdirSync(meta, { recursive: true });
    fs.writeFileSync(path.join(meta, 'local_1.json'), JSON.stringify({ cliSessionId: 's2', originCwd: app }));
    fs.mkdirSync(repo);
    const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'ignore' });
    git('init', '-q'); git('commit', '-q', '--allow-empty', '-m', 'x'); git('worktree', 'add', '-q', tree);
    write(home, slug(tree), 's3', [human('2026-12-10T08:00', 'MARK-four', { sessionId: 's3', cwd: tree })]);
    write(home, 'elsewhere', 's4', [human('2026-12-10T08:00', 'MARK-five', { sessionId: 's4', cwd: path.join(home, 'gone/.claude/worktrees/x') })]);
    const r = run(home, ...DAY);
    assert.deepEqual([...r.stdout.matchAll(/^== (.+) · conversation \d+$/gm)].map((m) => path.relative(home, m[1])), ['app', 'gone', 'repo', 'shop']);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('cuts replies to one length that fits, keeps messages whole, and pages the rest', () => {
  assert.equal(longest([10, 20, 30], 100), Infinity);
  assert.equal(longest([10, 500, 700], 210), 100);
  assert.equal([...cut('😀'.repeat(50), 10).matchAll(/😀/gu)].length, 10);
  const talk = (k) => [{ folder: '/a', rows: Array.from({ length: k }, (_, i) => [{ who: 'user', t: i, text: 'u'.repeat(400) }, { who: 'reply', t: i, text: 'r'.repeat(3000) }]).flat() }];
  const heavy = trim(talk(100), 1);
  assert.ok(heavy.talks[0].rows.every((r) => r.who !== 'user' || r.text.length === 400));
  assert.equal(heavy.max, Math.floor((89_000 - 200 * 32 - 100 * 400) / 100));
  assert.equal(trim(talk(5), 1).max, Infinity, 'a light day keeps every reply whole');
  const home = temp(), cwd = path.join(home, 'shop');
  try {
    write(home, slug(cwd), 's1', Array.from({ length: 60 }, (_, i) => [human(`2026-12-10T10:${String(i).padStart(2, '0')}`, `MARK-${i}. ${'word '.repeat(60)}`), reply(`2026-12-10T10:${String(i).padStart(2, '0')}:30`, 'long '.repeat(600))]).flat(), cwd);
    let args = DAY, seen = [], total = 0, pages = 0;
    for (let k = 0; k < 9 && args; k++) {
      const r = run(home, ...args);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(Buffer.byteLength(r.stdout) < 30_000, `a page of ${Buffer.byteLength(r.stdout)} bytes`);
      seen.push(...[...r.stdout.matchAll(/MARK-(\d+)\./g)].map((m) => Number(m[1]))); total += r.stdout.length; pages++;
      args = r.stdout.match(/^Next page: report-gather (.+)$/m)?.[1].split(' ');
    }
    assert.deepEqual(seen, Array.from({ length: 60 }, (_, i) => i));
    assert.ok(pages > 1 && total < 100_000, `${pages} pages, ${total} characters`);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('starts where the last report stopped, and names a bad date', () => {
  const home = temp(), cwd = path.join(home, 'shop');
  try {
    write(home, slug(cwd), 's1', [human('2026-12-10T08:00', 'MARK-old'), human('2026-12-10T09:00', 'MARK-new')], cwd);
    fs.mkdirSync(path.join(home, '.puddle/reports'), { recursive: true });
    fs.writeFileSync(path.join(home, '.puddle/reports/20261210T230000Z.json'), JSON.stringify({ range: { from: '2026-12-09', to: '2026-12-10', until: '2026-12-10T08:30:00' }, projects: [] }));
    const r = run(home, '--to', '2026-12-10');
    assert.ok(r.stdout.includes('MARK-new') && !r.stdout.includes('MARK-old'));
    assert.match(run(home, '--from', 'monday').stderr, /^puddle: --from: needs YYYY-MM-DD/);
    assert.match(run(home, '--from', '2026-12-11', '--to', '2026-12-10').stderr, /^puddle: --from: needs a time before/);
    assert.match(run(home, ...DAY, '--page', '9').stderr, /^puddle: --page: needs 1 to 1/);
    assert.equal(run(home, '--since', 'x').status, 2);
    assert.match(run(home, '--from', '2026-12-01', '--to', '2026-12-02').stdout, /Nothing typed in this range\./);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
