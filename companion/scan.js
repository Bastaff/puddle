import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { canonicalRepo, repoParts } from '../collector/repo.js';
import { ADAPTERS } from './agents/index.js';
import { openPlaces, savePlaces } from './places.js';
import { client } from '../collector/agents.js';

const DAY = 86_400_000;
const SCAN_VERSION = 1;

const exists = (f) => { try { fs.accessSync(f); return true; } catch { return false; } };
const lsDir = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

export { classifyClaude, desktopAppDir, claudePlans, claudeHistoryFile } from './agents/claude-code.js';
export { classifyCodex, codexPlan } from './agents/codex.js';

const gitCache = new Map();
function gitStamp(cwd) {
  for (let d = cwd; ; d = path.dirname(d)) {
    try { return `${d}|${fs.statSync(path.join(d, '.git', 'config')).mtimeMs}`; } catch {}
    if (d === path.dirname(d)) return '';
  }
}
function gitRemote(cwd) {
  const had = gitCache.get(cwd);
  if (!exists(cwd)) return had || { url: null, none: false };
  const stamp = gitStamp(cwd);
  if (had?.stamp === stamp) return had;
  const got = { stamp, url: null, none: false };
  try { got.url = execFileSync('git', ['-C', cwd, 'remote', 'get-url', 'origin'], { encoding: 'utf8', timeout: 2000, env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'] }).trim() || null; } catch (e) { got.none = /not a git repository|no such remote/i.test(String(e.stderr || '')); }
  gitCache.set(cwd, got);
  return got;
}

export function parseRemote(url) {
  const p = repoParts(canonicalRepo(url));
  return p && { host: p.host, owner: p.owner, name: p.name };
}

function isScratch(cwd, home) {
  if (cwd.startsWith(home + '/')) return cwd.includes('/Library/Application Support/') || cwd.includes('/scratchpad');
  const tmp = [os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];
  return tmp.some((t) => cwd === t || cwd.startsWith(t + '/')) || cwd.includes('/scratchpad');
}

function placeOf(s, home) {
  const tilde = (p) => (p.startsWith(home + '/') ? '~' + p.slice(home.length) : p);
  if (isScratch(s.cwd, home)) return { key: 'scratch', type: 'scratch', label: 'Temporary and scratch folders' };
  if (s.cwd === home) return { key: 'home', type: 'home', label: 'Home folder, no project' };
  const own = ADAPTERS.find((a) => a.id === s.tool)?.place?.(s.cwd);
  if (own) return own;
  const git = s.repo ? { url: s.repo, none: false } : gitRemote(s.cwd), r = parseRemote(git.url);
  if (r) return { key: `${r.host}/${r.owner}`, type: 'owner', label: `${r.host}/${r.owner}`, repo: r.name, repoKey: `${r.host}/${r.owner}/${r.name}` };
  return { key: 'dir:' + s.cwd, type: 'folder', label: tilde(s.cwd), repo: null, noRepo: git.none };
}

const surfaceName = (raw) => { const c = client(raw); return !c ? 'terminal' : c.kind === 'editor' && !c.unknown ? c.label.replace(/ \(.*\)$/, '') : c.kind; };

const LOOSE = new Set(['scratch', 'home', 'chats']);

export function scan({ home = os.homedir(), env = process.env, days = 90, now = Date.now(), titles = null, placesFile = null } = {}) {
  openPlaces(placesFile, SCAN_VERSION);
  const since = now - days * DAY;
  const found = ADAPTERS.map((a) => { const d = a.detect(home, env); return { a, ...d, ctx: a.context(home, env, d.homes) }; });
  const sessions = found.flatMap((f) => f.homes.flatMap((h) => f.a.sessions(h, since, f.ctx, { titles })));
  savePlaces(SCAN_VERSION);

  const accounts = new Map();
  const addAccount = (tool, a, dir) => {
    if (!a) return null;
    const key = `${tool}:${a.id}`;
    if (!accounts.has(key)) accounts.set(key, { key, tool, ...a, dirs: [], surfaces: {}, sessions: 0, minutes: 0, lastUsed: 0 });
    if (dir && !accounts.get(key).dirs.includes(dir)) accounts.get(key).dirs.push(dir);
    return accounts.get(key);
  };
  for (const f of found) {
    for (const h of f.homes) addAccount(f.a.id, h.account, h.dir);
    for (const x of f.ctx.extraAccounts || []) addAccount(f.a.id, x.account, x.dir);
  }

  const places = new Map();
  const daily = new Map();
  const list = [];
  for (const s of sessions) {
    const act = s.active, mins = act.ms / 60_000, { first, last } = act;
    const acc = addAccount(s.tool, s.account) || addAccount(s.tool, { kind: 'unknown', id: 'none', plan: 'Not signed in', org: null });
    if (s.surface) acc.surfaces[surfaceName(s.surface)] = (acc.surfaces[surfaceName(s.surface)] || 0) + 1;
    acc.sessions++; acc.minutes += mins; acc.lastUsed = Math.max(acc.lastUsed, last);
    const pl = placeOf(s, home);
    if (!places.has(pl.key)) places.set(pl.key, { key: pl.key, type: pl.type, label: pl.label, repos: new Set(), tools: new Set(), accounts: {}, sessions: 0, minutes: 0, lastUsed: 0 });
    const p = places.get(pl.key);
    if (pl.repo) p.repos.add(pl.repo);
    p.tools.add(s.tool); p.accounts[acc.key] = (p.accounts[acc.key] || 0) + mins;
    p.sessions++; p.minutes += mins; p.lastUsed = Math.max(p.lastUsed, last);
    list.push({ id: s.id || null, title: s.title || null, titleSource: s.title ? s.titleSource || null : null, repo: pl.repoKey || null, noRepo: Boolean(pl.noRepo), folder: pl.type === 'folder' ? path.basename(s.cwd) : null, branch: s.branch || null, tool: s.tool, account: acc.key, place: pl.key, minutes: Math.round(mins * 10) / 10, start: first, end: last, surface: s.surface, byDay: act.byDay });
    for (const [d, m] of Object.entries(act.byDay)) daily.set(d, (daily.get(d) || 0) + m);
  }

  const accountList = [...accounts.values()].filter((a) => a.sessions || a.id !== 'none');
  const kindOf = Object.fromEntries(accountList.map((a) => [a.key, a.kind]));
  const placeList = [...places.values()].map((p) => {
    const total = Object.values(p.accounts).reduce((a, b) => a + b, 0) || 1;
    const workShare = Object.entries(p.accounts).filter(([k]) => kindOf[k] === 'work').reduce((a, [, v]) => a + v, 0) / total;
    return { ...p, repos: [...p.repos].sort(), tools: [...p.tools], workShare: Math.round(workShare * 100) / 100, minutes: Math.round(p.minutes) };
  }).sort((a, b) => LOOSE.has(a.type) - LOOSE.has(b.type) || b.minutes - a.minutes);

  const tools = found.map((f) => ({ id: f.a.id, name: f.a.name, installs: f.installs, homes: f.homes.map((h) => ({ dir: h.dir, telemetry: h.telemetry })), managed: f.managed }))
    .map((t) => ({ ...t, found: t.installs.length > 0 || t.homes.length > 0, sessions: sessions.filter((s) => s.tool === t.id).length }));

  const plans = found.flatMap((f) => f.a.plans?.(home, now, sessions.filter((s) => s.tool === f.a.id)) || []);
  return {
    days, scannedAt: now, tools, plans,
    accounts: accountList.map((a) => ({ ...a, minutes: Math.round(a.minutes) })),
    places: placeList,
    sessions: list.sort((a, b) => a.start - b.start),
    daily: [...daily.entries()].sort().map(([day, minutes]) => ({ day, minutes: Math.round(minutes) })),
    totals: { sessions: sessions.length, minutes: Math.round(placeList.reduce((a, p) => a + p.minutes, 0)), activeDays: daily.size },
    blindSpots: blindSpots(home, env),
    more: found.some((f) => f.ctx.more === true),
  };
}

function blindSpots(home, env) {
  const out = [];
  if (exists(path.join(home, '.vscode/extensions')) && lsDir(path.join(home, '.vscode/extensions')).some((e) => e.name.startsWith('ms-vscode-remote.'))) out.push('VS Code remote: sessions on other machines or containers stay there');
  if (process.platform === 'win32') out.push('WSL: Linux installs keep their own home folder');
  out.push(`Cloud sessions (${ADAPTERS.map((a) => a.blindSpot).filter(Boolean).join(', ')}) never touch this machine`);
  return out;
}
