import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DAY, readJson, exists, lsDir, cleanTitle, onPath, editorExtensions, existing, uniqInstalls, walk, eachRecord } from './util.js';
import { lineAt } from '../../collector/lines.js';
import { placedFollower } from '../places.js';
import { fileMemory } from '../../collector/file-memory.js';
import { makeActive } from '../active.js';

const SAID = { title: (r) => cleanTitle(r.customTitle), aiTitle: (r) => cleanTitle(r.aiTitle), branch: (r) => String(r.gitBranch).slice(0, 100), cwd: (r) => r.cwd, ownCwd: (r) => r.cwd };
const read = placedFollower('claude', {
  start: () => ({ title: null, aiTitle: null, branch: null, active: makeActive(), entries: [], cwd: null, ownCwd: null, said: {} }),
  pack: (s) => ({ said: s.said, entries: s.entries, active: s.active.steps() }),
  open: (x, file) => ({ said: x.said, entries: x.entries, active: makeActive(x.active), ...Object.fromEntries(Object.entries(x.said).map(([k, at]) => [k, SAID[k](JSON.parse(lineAt(file, at)))])) }),
});
const appFile = fileMemory();

const WORK = /^claude_(team|enterprise)/;
const PLAN_NAMES = { claude_team: 'Team', claude_enterprise: 'Enterprise', claude_max: 'Max', claude_pro: 'Pro' };

export function classifyClaude(oauth, env = {}) {
  if (oauth?.organizationUuid) {
    const type = oauth.organizationType || '';
    const kind = WORK.test(type) ? 'work' : /max|pro|free/.test(type) ? 'personal' : 'unknown';
    return { kind, id: oauth.organizationUuid, plan: PLAN_NAMES[type] || type.replace(/^claude_/, '') || 'Claude account', org: kind === 'work' ? oauth.organizationName || null : null, seat: oauth.seatTier || null };
  }
  if (env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX || env.CLAUDE_CODE_USE_FOUNDRY) return { kind: 'api', id: 'cloud', plan: 'Cloud provider', org: null };
  if (env.ANTHROPIC_API_KEY || env.apiKeyHelper) return { kind: 'api', id: 'api-key', plan: 'API key', org: null };
  return null;
}

export function desktopAppDir(home, platform = process.platform, env = process.env) {
  if (platform === 'darwin') return path.join(home, 'Library/Application Support/Claude');
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData/Roaming'), 'Claude');
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude');
}
function desktopOrgs(home, env) {
  const root = path.join(desktopAppDir(home, process.platform, env), 'claude-code-sessions');
  const orgs = [], bySession = new Map(), titles = new Map(), opened = new Map();
  for (const acct of lsDir(root).filter((e) => e.isDirectory())) {
    for (const org of lsDir(path.join(root, acct.name)).filter((e) => e.isDirectory())) {
      orgs.push(org.name);
      for (const f of lsDir(path.join(root, acct.name, org.name)).filter((e) => e.name.startsWith('local_') && e.name.endsWith('.json'))) {
        let rec = null; try { rec = appFile(path.join(root, acct.name, org.name, f.name), JSON.parse); } catch {}
        if (rec?.cliSessionId) { bySession.set(rec.cliSessionId, org.name); if (rec.title) titles.set(rec.cliSessionId, cleanTitle(rec.title)); if (rec.originCwd) opened.set(rec.cliSessionId, String(rec.originCwd)); }
      }
    }
  }
  return { orgs: [...new Set(orgs)], bySession, titles, opened };
}

const slug = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');
const mains = new Map();
function mainFolder(cwd) {
  if (mains.has(cwd)) return mains.get(cwd);
  const cut = cwd.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0];
  if (!exists(cwd)) return cut;
  let main = cut;
  try {
    const own = execFileSync('git', ['-C', cwd, 'rev-parse', '--absolute-git-dir'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    main = own.match(/^(.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/)?.[1] || cut;
  } catch (e) { if (e.status == null) return cut; }
  mains.set(cwd, main);
  return main;
}

export const claudeHistoryFile = (home) => path.join(home, 'Library', 'Application Support', 'Claude', 'plan-usage-history.json');
export function claudePlans(home, now = Date.now()) {
  let j;
  try { j = JSON.parse(fs.readFileSync(claudeHistoryFile(home), 'utf8')); } catch { return []; }
  const newest = new Map();
  for (const x of Array.isArray(j?.samples) ? j.samples : []) {
    const ts = Number(x?.t) < 1e12 ? Number(x?.t) * 1000 : Number(x?.t);
    if (!ts || !x.org || !x.u || now - ts > 8 * DAY || (newest.get(x.org)?.ts || 0) > ts) continue;
    newest.set(x.org, { agent: 'claude', org: String(x.org), five_pct: x.u.fh ?? null, five_reset: null, week_pct: x.u.sd ?? null, week_reset: null, ts });
  }
  return [...newest.values()].filter((r) => r.five_pct != null || r.week_pct != null);
}

export default {
  id: 'claude-code',
  detect(home, env) {
    const installs = uniqInstalls([
      ...onPath('claude', env).map((p) => ({ kind: 'command line', path: p })),
      ...existing([['native installer', path.join(home, '.local/bin/claude')], ['older installer', path.join(home, '.claude/local/claude')], ['Homebrew', '/opt/homebrew/bin/claude'], ['desktop app', '/Applications/Claude.app'], ['desktop app', path.join(home, 'Applications/Claude.app')]]),
      ...editorExtensions(home, 'anthropic.claude-code-'),
    ]);
    const dirs = new Set([path.join(home, '.claude')]);
    if (env.CLAUDE_CONFIG_DIR) dirs.add(path.resolve(env.CLAUDE_CONFIG_DIR));
    for (const e of lsDir(home)) if (e.isDirectory() && /^\.claude[-_.]/.test(e.name) && exists(path.join(home, e.name, 'projects'))) dirs.add(path.join(home, e.name));
    const homes = [...dirs].filter((d) => exists(d)).map((dir) => {
      const isDefault = dir === path.join(home, '.claude');
      const cfg = readJson(isDefault ? path.join(home, '.claude.json') : path.join(dir, '.claude.json')) || readJson(path.join(dir, '.claude.json'));
      const settings = readJson(path.join(dir, 'settings.json')) || {};
      const env2 = { ...(settings.env || {}), apiKeyHelper: settings.apiKeyHelper };
      return { dir, account: classifyClaude(cfg?.oauthAccount, env2), telemetry: settings.env?.OTEL_EXPORTER_OTLP_ENDPOINT || null };
    });
    const mp = process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json' : process.platform === 'win32' ? 'C:\\Program Files\\ClaudeCode\\managed-settings.json' : '/etc/claude-code/managed-settings.json';
    return { installs, homes, managed: exists(mp) };
  },
  context(home, env, homes) {
    const desktop = desktopOrgs(home, env);
    const known = new Map(homes.filter((h) => h.account).map((h) => [h.account.id, h.account]));
    const accountFor = (id) => known.get(id) || { kind: 'unknown', id, plan: 'Other Claude account', org: null };
    return { desktop, accountFor, extraAccounts: desktop.orgs.map((id) => ({ account: accountFor(id), dir: 'desktop app' })) };
  },
  sessions(h, since, ctx, { titles = null } = {}) {
    const { desktop, accountFor } = ctx, out = [];
    for (const f of walk(path.join(h.dir, 'projects'), (n) => n.endsWith('.jsonl'))) {
      if (f.split(path.sep).includes('subagents')) continue;
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (st.mtimeMs < since) { read.logs.delete(f); continue; }
      const org = desktop.bySession.get(path.basename(f, '.jsonl'));
      const s = { id: path.basename(f, '.jsonl'), tool: 'claude-code', account: org ? accountFor(org) : h.account, cwd: null, active: null, surface: null, title: null, titleSource: null, branch: null };
      const dir = path.basename(path.dirname(f));
      const { s: log, more } = read.read(f, st, (text, log, from) => eachRecord(text, (r, at) => {
        const say = (k) => { const v = SAID[k](r); if (log[k] !== v) { log[k] = v; log.said[k] = at(); } };
        if (r.gitBranch && r.gitBranch !== 'HEAD') say('branch');
        if (r.type === 'custom-title' && r.customTitle) { say('title'); return; }
        if (r.type === 'ai-title' && r.aiTitle) { say('aiTitle'); return; }
        const t = Date.parse(r.timestamp);
        if (!t) return;
        const e = log.entries.at(-1);
        if (r.entrypoint && e?.entry === r.entrypoint) e.last = Math.max(e.last, t); else if (r.entrypoint) log.entries.push({ entry: r.entrypoint, last: t });
        if (r.type !== 'user' && r.type !== 'assistant') return;
        log.active.add(t);
        if (!r.cwd) return;
        if (log.cwd == null) say('cwd');
        if (!log.ownCwd && slug(r.cwd) === dir) say('ownCwd');
      }, from));
      if (more) ctx.more = true;
      s.title = log.title; s.branch = log.branch;
      const aiTitle = log.aiTitle;
      s.surface = log.entries.find((e) => e.last >= since)?.entry || null;
      s.active = log.active.since(since);
      const opened = desktop.opened?.get(s.id) || log.ownCwd || log.cwd;
      s.cwd = opened ? mainFolder(opened) : null;
      const app = desktop.titles?.get(s.id), line = titles?.get(s.id);
      if (s.title) s.titleSource = 'set';
      else if (app) { s.title = app; s.titleSource = 'app'; }
      else if (aiTitle) { s.title = aiTitle; s.titleSource = 'generated'; }
      else if (line) { s.title = line; s.titleSource = 'statusline'; }
      if (s.cwd && s.active) out.push(s);
    }
    return out;
  },
  plans: (home, now) => claudePlans(home, now),
  blindSpot: 'Claude Code on the web',
};
