import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { canonicalRepo } from '../collector/repo.js';
import { scan, classifyClaude, classifyCodex, parseRemote, desktopAppDir } from '../companion/scan.js';

const jwt = (claims) => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const put = (f, data) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data)); };
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

test('plans: business accounts are work, personal plans are personal', () => {
  assert.equal(classifyClaude({ organizationUuid: 'o1', organizationType: 'claude_team', organizationName: 'Acme' }).kind, 'work');
  assert.equal(classifyClaude({ organizationUuid: 'o1', organizationType: 'claude_enterprise' }).kind, 'work');
  assert.equal(classifyClaude({ organizationUuid: 'o2', organizationType: 'claude_max' }).kind, 'personal');
  assert.equal(classifyClaude({ organizationUuid: 'o2', organizationType: 'claude_max', organizationName: 'me@x.io’s Organization' }).org, null, 'personal org names are not shown as a company');
  assert.equal(classifyClaude(null, { ANTHROPIC_API_KEY: 'x' }).kind, 'api');
  assert.equal(classifyClaude(null, { CLAUDE_CODE_USE_BEDROCK: '1' }).plan, 'Cloud provider');
  const codex = (plan) => classifyCodex({ auth_mode: 'chatgpt', tokens: { account_id: 'a', id_token: jwt({ 'https://api.openai.com/auth': { chatgpt_plan_type: plan } }) } });
  for (const p of ['business', 'enterprise', 'edu', 'team', 'self_serve_business_usage_based', 'ent26']) assert.equal(codex(p).kind, 'work', p);
  for (const p of ['free', 'go', 'plus', 'pro', 'prolite']) assert.equal(codex(p).kind, 'personal', p);
});

test('git remotes group by owner and never keep credentials', () => {
  assert.deepEqual(parseRemote('https://user:secret@github.com/Acme/Web-App.git'), { host: 'github.com', owner: 'acme', name: 'web-app' });
  assert.deepEqual(parseRemote('git@gitlab.com:acme/platform/api.git'), { host: 'gitlab.com', owner: 'acme/platform', name: 'api' });
  assert.equal(parseRemote('not a url'), null);
});

test('scan: finds accounts, projects and loose spots on a fake machine', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-scan-'));
  try {
    const now = Date.now(), t = (min) => new Date(now - min * 60_000).toISOString();
    const repo = path.join(home, 'code', 'web');
    fs.mkdirSync(repo, { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:Acme/web.git'], { cwd: repo });
    const side = path.join(home, 'side');
    fs.mkdirSync(side);

    put(path.join(home, '.claude.json'), { oauthAccount: { organizationUuid: 'org-acme', organizationType: 'claude_team', organizationName: 'Acme', emailAddress: 'dev@acme.io' } });
    put(path.join(home, '.claude/projects/x/s1.jsonl'), jsonl([
      { type: 'attachment', cwd: path.join(home, 'Library/Application Support/Claude/scratch'), sessionId: 's1', timestamp: t(30) },
      { type: 'user', cwd: repo, sessionId: 's1', gitBranch: 'main', timestamp: t(30), message: { role: 'user', content: 'fix the bug' } },
      { type: 'assistant', cwd: repo, sessionId: 's1', gitBranch: 'fix/login', timestamp: t(29), message: { role: 'assistant', content: [] } },
      { type: 'user', cwd: repo, sessionId: 's1', timestamp: t(28), message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } },
      { type: 'user', cwd: repo, sessionId: 's1', timestamp: t(27), message: { role: 'user', content: '<command-name>/clear</command-name>' } },
      { type: 'user', cwd: repo, sessionId: 's1', gitBranch: 'HEAD', timestamp: t(26), message: { role: 'user', content: [{ type: 'text', text: 'and add a test' }] } },
    ]));
    put(path.join(home, '.claude-personal/.claude.json'), { oauthAccount: { organizationUuid: 'org-me', organizationType: 'claude_max' } });
    put(path.join(home, '.claude-personal/projects/y/s2.jsonl'), jsonl([
      { type: 'user', cwd: side, sessionId: 's2', gitBranch: 'HEAD', timestamp: t(20), message: { role: 'user', content: 'hello' } },
      { type: 'assistant', cwd: side, sessionId: 's2', timestamp: t(19), message: { content: [] } },
      { type: 'ai-title', sessionId: 's2', aiTitle: 'Saying hello' },
    ]));
    put(path.join(desktopAppDir(home), 'claude-code-sessions/acct-1/org-acme/local_a.json'), { cliSessionId: 's1', cwd: repo, title: 'Fix  the login\nbug' });
    put(path.join(desktopAppDir(home), 'claude-code-sessions/acct-1/org-second/local_b.json'), { cliSessionId: 's3', cwd: side, title: 'The app\'s name' });
    put(path.join(home, '.claude/projects/z/s3.jsonl'), jsonl([
      { type: 'user', cwd: side, sessionId: 's3', entrypoint: 'claude-desktop', timestamp: t(15), message: { role: 'user', content: 'plan my trip' } },
      { type: 'ai-title', sessionId: 's3', aiTitle: 'Trip planning' },
      { type: 'custom-title', sessionId: 's3', customTitle: 'Lisbon trip' },
    ]));
    put(path.join(home, '.codex/auth.json'), { auth_mode: 'chatgpt', tokens: { account_id: 'acc-me', id_token: jwt({ 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus', organizations: [{ is_default: true, title: 'Personal' }] } }) } });
    const chat = path.join(home, 'Documents/Codex/2026-10-01/what-is-a-monad');
    put(path.join(home, '.codex/sessions/2026/10/01/rollout-1.jsonl'), jsonl([
      { type: 'session_meta', timestamp: t(10), payload: { id: 'cx-1', cwd: chat, originator: 'Codex Desktop', creator_account_id: 'acc-me', git: { branch: 'dev', commit_hash: 'abc' } } },
      { type: 'response_item', timestamp: t(10), payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>…' }] } },
      { type: 'response_item', timestamp: t(9), payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'what is a monad' }] } },
    ]));

    fs.writeFileSync(path.join(home, '.codex/session_index.jsonl'), jsonl([{ id: 'cx-1', thread_name: 'Old name', updated_at: t(10) }, { id: 'cx-1', thread_name: 'Monads explained', updated_at: t(9) }]));

    const r = scan({ home, env: { PATH: '' }, now });
    const acc = Object.fromEntries(r.accounts.map((a) => [a.key, a]));
    assert.equal(acc['claude-code:org-acme'].kind, 'work');
    assert.equal(acc['claude-code:org-acme'].org, 'Acme');
    assert.equal(acc['claude-code:org-me'].kind, 'personal');
    assert.equal(acc['codex:acc-me'].plan, 'Plus');
    assert.equal(acc['claude-code:org-second'].kind, 'unknown', 'an org only the app knows is never assumed to be work');
    assert.equal(acc['claude-code:org-second'].sessions, 1);
    assert.deepEqual(acc['claude-code:org-second'].surfaces, { app: 1 });
    assert.equal(acc['claude-code:org-acme'].sessions, 1, 'the second org\'s session is not counted as Acme work');
    assert.ok(!JSON.stringify(r).includes('dev@acme.io'), 'no emails in the scan');

    const place = Object.fromEntries(r.places.map((p) => [p.key, p]));
    assert.deepEqual(place['github.com/acme'].repos, ['web'], 'the repo groups under its owner, not the scratch folder logged first');
    assert.ok(!JSON.stringify(r).includes('"prompts"'), 'prompts are counted in one place, from the stored events');
    assert.equal(place['github.com/acme'].workShare, 1);
    assert.equal(place['dir:' + side].label, '~/side');
    assert.equal(r.places.at(-1).key, 'chats', 'loose spots come last');

    assert.equal(r.sessions.length, 4);
    const title = Object.fromEntries(r.sessions.map((x) => [x.id, x.title]));
    assert.deepEqual(title, { s1: 'Fix the login bug', s2: 'Saying hello', s3: 'Lisbon trip', 'cx-1': 'Monads explained' });
    assert.deepEqual(Object.fromEntries(r.sessions.map((x) => [x.id, x.branch])), { s1: 'fix/login', s2: null, s3: null, 'cx-1': 'dev' }, 'the latest named branch; HEAD is none');
    for (const s of r.sessions) assert.ok(Object.values(s.byDay).reduce((a, b) => a + b, 0) > 0);
    for (const id of ['claude-code', 'codex']) assert.ok(r.tools.find((t) => t.id === id)?.found, `${id} is found`);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('scan: a conversation belongs to the folder it was opened in', () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-scan-opened-')));
  const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, stdio: 'ignore' });
  try {
    const now = Date.now(), t = (min) => new Date(now - min * 60_000).toISOString();
    put(path.join(home, '.claude.json'), { oauthAccount: { organizationUuid: 'o1', organizationType: 'claude_max' } });
    const parent = path.join(home, 'Parent'), sub = path.join(parent, 'code'), other = path.join(home, 'other');
    const main = path.join(home, 'main'), wt = path.join(home, 'elsewhere', 'brave-hopper-1a2b'), gone = path.join(parent, '.claude/worktrees/calm-curie-3c4d');
    const scratch = path.join(home, 'Library/Application Support/Claude/scratch');
    for (const d of [sub, other, main, path.dirname(wt), scratch]) fs.mkdirSync(d, { recursive: true });
    git(sub, 'init', '-q'); git(sub, 'remote', 'add', 'origin', 'git@github.com:Acme/sub.git');
    git(main, 'init', '-q'); git(main, 'commit', '-q', '--allow-empty', '-m', 'x'); git(main, 'worktree', 'add', '-q', wt);
    const slug = (d) => d.replace(/[^A-Za-z0-9]/g, '-');
    const log = (id, dir, cwds, first = []) => put(path.join(home, '.claude/projects', dir, `${id}.jsonl`), jsonl([...first, ...cwds.map((cwd, i) => ({ type: i % 2 ? 'assistant' : 'user', cwd, sessionId: id, timestamp: t(60 - i), message: { role: 'user', content: 'x' } }))]));
    log('parent', 'x', [parent, sub, sub, sub]);
    log('slug', slug(parent), [sub, sub, parent, sub]);
    log('meta', slug(sub), [sub, sub, sub]);
    put(path.join(desktopAppDir(home), 'claude-code-sessions/a/o1/local_m.json'), { cliSessionId: 'meta', cwd: sub, originCwd: other });
    log('worktree', slug(wt), [wt, wt]);
    log('gone', slug(gone), [gone, sub]);
    log('scratch', 'y', [other, sub, sub], [{ type: 'attachment', cwd: scratch, sessionId: 'scratch', timestamp: t(61) }]);
    log('repo', slug(sub), [sub, other, other]);
    const by = () => Object.fromEntries(scan({ home, env: { PATH: '' }, now }).sessions.map((s) => [s.id, s]));
    const r = by(), name = (id) => [r[id].repo, r[id].folder];
    assert.deepEqual(name('parent'), [null, 'Parent'], 'commands in a subfolder, and its remote, do not rename it');
    assert.deepEqual(name('slug'), [null, 'Parent'], 'the cwd that names the log folder wins over the first turn');
    assert.deepEqual(name('meta'), [null, 'other'], 'the app\'s own record wins');
    assert.deepEqual(name('worktree'), [null, 'main']);
    assert.deepEqual(name('gone'), [null, 'Parent'], 'a removed worktree still names its project');
    assert.deepEqual(name('scratch'), [null, 'other']);
    assert.deepEqual(name('repo'), ['github.com/acme/sub', null]);
    assert.equal(r.parent.noRepo, true); assert.equal(r.worktree.noRepo, true); assert.equal(r.repo.noRepo, false);
    git(main, 'remote', 'add', 'origin', 'git@github.com:Acme/main.git');
    fs.rmSync(other, { recursive: true });
    const later = by();
    assert.equal(later.worktree.repo, 'github.com/acme/main', 'a remote added later is seen');
    fs.rmSync(parent, { recursive: true });
    assert.equal(by().repo.repo, 'github.com/acme/sub', 'a removed folder keeps the repo it had');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('scan: a growing log is read on between scans, and gives what reading it whole gives', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-scan-grow-'));
  try {
    const now = Date.now(), t = (min) => new Date(now - min * 60_000).toISOString();
    put(path.join(home, '.claude.json'), { oauthAccount: { organizationUuid: 'o1', organizationType: 'claude_max' } });
    const a = path.join(home, 'code', 'a'), b = path.join(home, 'code', 'b');
    fs.mkdirSync(a, { recursive: true }); fs.mkdirSync(b, { recursive: true });
    const rows = [];
    for (let i = 0; i < 60; i++) {
      rows.push({ type: 'user', sessionId: 'g1', cwd: i % 3 ? a : b, entrypoint: 'cli', gitBranch: i < 40 ? `b${i % 4}` : 'HEAD', timestamp: t(300 - i), message: { role: 'user', content: `prompt ${i}` } });
      rows.push({ type: 'assistant', sessionId: 'g1', cwd: i % 3 ? a : b, timestamp: t(300 - i), message: { content: [] } });
      if (i === 20) rows.push({ type: 'ai-title', aiTitle: 'First name' });
      if (i === 50) rows.push({ type: 'custom-title', customTitle: 'Given name' });
    }
    const codexRows = [{ type: 'session_meta', timestamp: t(200), payload: { id: 'cx1', cwd: a, originator: 'codex_cli_rs' } }];
    for (let i = 0; i < 30; i++) codexRows.push({ type: 'event_msg', timestamp: t(199 - i), payload: { type: i % 5 ? 'agent_message' : 'user_message' } });
    const text = jsonl(rows), ctext = jsonl(codexRows);
    const file = path.join(home, '.claude', 'projects', 'x', 'g1.jsonl'), cfile = path.join(home, '.codex', 'sessions', '2026', 'rollout-cx1.jsonl');
    const pick = (r) => JSON.parse(JSON.stringify({ sessions: r.sessions, places: r.places, totals: r.totals, daily: r.daily }));
    const grown = { scan };
    let x = 7;
    for (let at = 0, ct = 0; at < text.length || ct < ctext.length;) {
      const n = 1 + ((x = (x * 48271) % 2147483647) % 900);
      put(file, text.slice(0, (at += n))); put(cfile, ctext.slice(0, (ct += n)));
      grown.scan({ home, env: { PATH: '' }, now });
    }
    const got = pick(grown.scan({ home, env: { PATH: '' }, now }));
    for (const f of [file, cfile]) { fs.copyFileSync(f, f + '.new'); fs.renameSync(f + '.new', f); }
    const whole = pick(scan({ home, env: { PATH: '' }, now }));
    assert.deepEqual(got, whole);
    const g1 = whole.sessions.find((s) => s.id === 'g1');
    assert.equal(g1.title, 'Given name');
    assert.equal(g1.branch, 'b3');
    assert.ok(whole.sessions.some((s) => s.id === 'cx1'));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('only a network remote names a repo, without sign-in, query or path', () => {
  for (const [url, want] of [
    ['git@github.com:Acme/App.git', 'github.com/acme/app'], ['https://github.com/acme/app', 'github.com/acme/app'], ['ssh://git@github.com:22/acme/app.git', 'github.com/acme/app'],
    ['git@github.com:/acme/app.git', 'github.com/acme/app'], ['git@github-work:acme/app.git', 'github-work/acme/app'], ['https://github-work/acme/app', 'github-work/acme/app'], ['git@git.sr.ht:~pat/app', 'git.sr.ht/~pat/app'],
    ['https://github.com/a/b.git?token=abc', 'github.com/a/b'], ['https://github.com/a/b#abc', 'github.com/a/b'], ['https://u:p/w@h.com/a/b.git', 'h.com/a/b'], ['https://u:p@x/w@h.com/a/b.git', 'h.com/a/b'],
  ]) assert.equal(canonicalRepo(url), want, url);
  for (const url of ['file:///Users/x/Secret Client/repo.git', 'file:///Users/x/a@b.c:d/e/f', '~/work/client/repo', '../client/repo', './client/repo/x', '/Users/x/client/repo', 'work/client/repo', 'C:/Users/x/repo',
    'pat@mac.local:/Users/pat/client/repo', 'ssh://pat@mac.local/Users/pat/client/repo', 'pat@mac.local:~/client/repo', 'https://file/users/x/secret client/repo', 'https://~/work/client/repo', 'https://../client/repo', '', null]) assert.equal(canonicalRepo(url), null, String(url));
});
