import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { readJson, exists, cleanTitle, onPath, editorExtensions, existing, uniqInstalls, walk, eachRecord, jwtClaims } from './util.js';
import { eachPiece, lineAt } from '../../collector/lines.js';
import { placedFollower } from '../places.js';
import { makeActive } from '../active.js';

const start = () => ({ meta: null, metaAt: null, limit: null, active: makeActive() });
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const windowOf = (w) => (w && typeof w === 'object' ? Object.fromEntries(['used_percent', 'window_minutes', 'resets_at', 'resets_in_seconds'].map((k) => [k, num(w[k])])) : null);
const newest = (had, t, rl) => (had && had[0] > t ? had : [t, { primary: windowOf(rl?.primary), secondary: windowOf(rl?.secondary) }]);
const metaOf = (p) => ({ cwd: p.cwd, repo: p.git?.repository_url || null, branch: p.git?.branch && p.git.branch !== 'HEAD' ? String(p.git.branch).slice(0, 100) : null, surface: p.originator || null, id: p.id || p.session_id || null, creator: p.creator_account_id || null, background: p.thread_source === 'guardian_review' });
const read = placedFollower('codex', {
  start,
  pack: (s) => ({ metaAt: s.metaAt, limit: s.limit, active: s.active.steps() }),
  open: (x, file) => ({ metaAt: x.metaAt, limit: x.limit ?? (x.limits || []).reduce((had, [t, rl]) => newest(had, t, rl), null), active: makeActive(x.active), meta: x.metaAt == null ? null : metaOf(JSON.parse(lineAt(file, x.metaAt)).payload || {}) }),
});
const whole = (f, st, take) => {
  const was = read.logs.get(f);
  if (was && was.size === st.size && was.mtime === st.mtimeMs) return { s: was };
  const s = { ino: st.ino, offset: st.size, size: st.size, mtime: st.mtimeMs, ...start() };
  read.logs.set(f, s);
  try { eachPiece(zlib.zstdDecompressSync(fs.readFileSync(f)), (text, at) => take(text, s, at)); } catch {}
  return { s };
};

const WORK = /^(team|business|self_serve_business|ent|enterprise|edu|education|hc)/;
const PLAN_NAMES = { free: 'Free', go: 'Go', plus: 'Plus', pro: 'Pro', prolite: 'Pro', promax: 'Pro', team: 'Business', business: 'Business', enterprise: 'Enterprise', edu: 'Edu' };

export function classifyCodex(auth) {
  if (!auth) return null;
  if (auth.auth_mode && /api|bedrock/i.test(auth.auth_mode) && !auth.tokens) return { kind: 'api', id: 'api-key', plan: 'API key', org: null };
  const claims = jwtClaims(auth.tokens?.id_token || '')?.['https://api.openai.com/auth'] || {};
  const plan = String(claims.chatgpt_plan_type || '').toLowerCase();
  const id = auth.tokens?.account_id || claims.chatgpt_account_id;
  if (!id) return null;
  const kind = !plan ? 'unknown' : WORK.test(plan) ? 'work' : 'personal';
  const org = (claims.organizations || []).find((o) => o.is_default)?.title;
  return { kind, id, plan: PLAN_NAMES[plan] || plan || 'ChatGPT account', org: kind === 'work' && org && org !== 'Personal' ? org : null };
}

export function codexPlan(rl, ts, org = null) {
  const out = { agent: 'codex', org, five_pct: null, five_reset: null, week_pct: null, week_reset: null, month_pct: null, month_reset: null, ts };
  for (const w of [rl.primary, rl.secondary]) {
    if (!w || w.used_percent == null) continue;
    const reset = w.resets_at ? Number(w.resets_at) * (Number(w.resets_at) < 1e12 ? 1000 : 1) : w.resets_in_seconds != null ? ts + Number(w.resets_in_seconds) * 1000 : null;
    const mins = Number(w.window_minutes) || (w === rl.primary ? 300 : 10080);
    const slot = mins <= 24 * 60 ? 'five' : mins <= 8 * 24 * 60 ? 'week' : 'month';
    out[slot + '_pct'] = Number(w.used_percent); out[slot + '_reset'] = reset;
  }
  return out.five_pct == null && out.week_pct == null && out.month_pct == null ? null : out;
}

function codexTitles(dir) {
  const m = new Map();
  try { for (const line of fs.readFileSync(path.join(dir, 'session_index.jsonl'), 'utf8').split('\n')) { try { const r = JSON.parse(line); if (r.id && r.thread_name) m.set(r.id, cleanTitle(r.thread_name)); } catch {} } } catch {}
  return m;
}

export default {
  id: 'codex',
  detect(home, env) {
    const installs = uniqInstalls([
      ...onPath('codex', env).map((p) => ({ kind: 'command line', path: p })),
      ...existing([['Homebrew', '/opt/homebrew/bin/codex'], ['inside the ChatGPT app', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'], ['desktop app', '/Applications/Codex.app']]),
      ...editorExtensions(home, 'openai.chatgpt-'),
    ]);
    const dirs = new Set([path.join(home, '.codex')]);
    if (env.CODEX_HOME) dirs.add(path.resolve(env.CODEX_HOME));
    const homes = [...dirs].filter(exists).map((dir) => {
      let toml = ''; try { toml = fs.readFileSync(path.join(dir, 'config.toml'), 'utf8'); } catch {}
      return { dir, account: classifyCodex(readJson(path.join(dir, 'auth.json'))), telemetry: (toml.match(/endpoint\s*=\s*"([^"]+)"/) || [])[1] || null };
    });
    return { installs, homes, managed: exists('/etc/codex/managed_config.toml') || exists('/etc/codex/requirements.toml') };
  },
  context: () => ({ extraAccounts: [] }),
  sessions(h, since, ctx) {
    const out = [], titles = codexTitles(h.dir);
    for (const f of walk(path.join(h.dir, 'sessions'), (n) => n.startsWith('rollout-') && (n.endsWith('.jsonl') || n.endsWith('.jsonl.zst')))) {
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (st.mtimeMs < since) { read.logs.delete(f); continue; }
      const s = { tool: 'codex', account: h.account, cwd: null, repo: null, branch: null, active: null, surface: null, title: null, titleSource: null };
      const take = (text, log, from) => eachRecord(text, (r, at) => {
        const t = Date.parse(r.timestamp);
        if (r.type === 'session_meta') { log.meta = metaOf(r.payload || {}); log.metaAt = at(); }
        if (!t) return;
        const rl = r.type === 'event_msg' && r.payload?.type === 'token_count' ? r.payload.rate_limits || r.payload.info?.rate_limits : null;
        log.active.add(t);
        if (rl) log.limit = newest(log.limit, t, rl);
      }, from);
      const { s: log, more } = f.endsWith('.zst') ? whole(f, st, take) : read.read(f, st, take);
      if (more) ctx.more = true;
      if (log.meta) {
        const m = log.meta;
        s.cwd = m.cwd; s.repo = m.repo; s.branch = m.branch; s.surface = m.surface; s.id = m.id;
        if (m.creator && m.creator !== h.account?.id) s.account = { kind: 'unknown', id: m.creator, plan: 'Another ChatGPT account', org: null };
      }
      s.active = log.active.since(since);
      if (log.limit && log.limit[0] >= since) s.plan = codexPlan(log.limit[1], log.limit[0], s.account?.id);
      const name = s.id && titles.get(s.id);
      if (name) { s.title = name; s.titleSource = 'index'; }
      if (s.cwd && s.active && !log.meta?.background) out.push(s);
    }
    return out;
  },
  plans(home, now, sessions) {
    const newest = new Map();
    for (const p of sessions.filter((x) => x.plan).map((x) => x.plan)) if ((newest.get(p.org)?.ts || 0) < p.ts) newest.set(p.org, p);
    return [...newest.values()];
  },
  place: (cwd) => (/\/Documents\/Codex\/\d{4}-\d{2}-\d{2}\//.test(cwd) ? { key: 'chats', type: 'chats', label: 'Quick chats in the Codex app' } : null),
  blindSpot: 'Codex cloud tasks',
};
