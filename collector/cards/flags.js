import * as R from '../flags.js';
import { catOf } from './tools.js';

const DEFAULT_FAIL = { read: 0.02, edit: 0.05, run: 0.08, web: 0.06, agent: 0.03, mcp: 0.05, other: 0.03 };
const newestOf = (vs) => vs.filter((v) => R.parseVersion(v)).sort((a, b) => { const x = R.parseVersion(a), y = R.parseVersion(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }).pop() || null;
const DAY = 864e5;

export default {
  name: 'flags',
  reader: true,
  async read(S, q0, read) {
    const only = q0.team ? new Set(q0.members || []) : null;
    const q = only ? { ...q0, members: q0.team, where: (alias) => q0.whereFor({ ...q0, members: q0.team }, alias) } : q0;
    const now = q.now ?? Date.now(), tz = q.tz || 0;
    const users = q.members || (q.user ? [q.user] : null);
    const [ctxCard, tot, usual, tools, errs, pr, lim, ppl, times, verRows, streaks, fb] = await Promise.all([
      read('context', q).catch(() => null), read('totals', q), read('totals', { ...q, from: q.from - 28 * DAY, to: q.from }), read('tools', q), read('errors', q), read('prompts', { ...q, only: 'tasks' }),
      q.limits ? Promise.resolve(q.limits) : read('limits', q),
      S.all(`SELECT user_key, timezone FROM users${users ? ` WHERE user_key IN (${users.map(() => '?').join(',') || 'NULL'})` : ''}`, users || []).catch(() => []),
      promptTimes(S, q, now),
      S.all(`SELECT user_key, app_version v FROM sessions WHERE app_version IS NOT NULL AND last_seen > ? GROUP BY 1, 2 ORDER BY 1, 2`, [now - 14 * DAY]).catch(() => []),
      stuck(S, q),
      S.all(`SELECT user_key, kind, verdict, ts FROM (SELECT user_key, kind, verdict, ts, ROW_NUMBER() OVER (PARTITION BY user_key, kind ORDER BY ts DESC, id DESC) rn FROM flag_feedback WHERE ts > ?) x WHERE rn = 1`, [now - 14 * DAY]).catch(() => [])]);
    const P = (x) => new Map((x?.people || []).map((p) => [p.user_key, p]));
    const CX = P(ctxCard), T = P(tot), U = P(usual), TL = P(tools), E = P(errs), PR = P(pr), L = P(lim), TZ = new Map(ppl.map((r) => [r.user_key, r.timezone]));
    const versions = new Map(); for (const r of verRows) if (!users || users.includes(r.user_key)) (versions.get(r.user_key) || versions.set(r.user_key, []).get(r.user_key)).push(r.v);
    const teamNewest = newestOf([...versions.values()].flat());
    const teamTool = new Map();
    for (const p of TL.values()) for (const r of p.toolStats || []) { const t = teamTool.get(r.tool) || { calls: 0, fails: 0 }; t.calls += r.calls; t.fails += r.fails; teamTool.set(r.tool, t); }
    const rereads = [...PR.values()].map((p) => p.tasks).filter((x) => x && x.mainCalls >= 50).map((x) => x.rereadPerCall).sort((a, b) => a - b);
    const fbOf = (u, k) => fb.find((r) => r.user_key === u && r.kind === k);
    const who = new Set([...T.keys(), ...L.keys()]);
    return { people: [...who].filter((k) => !only || only.has(k)).map((k) => {
      const row = T.get(k) || {}, mine = TL.get(k)?.toolStats || [], asks = TL.get(k)?.asksBy || [], e = E.get(k) || {}, plan = L.get(k) || {};
      const ref = (tool) => { const t = teamTool.get(tool) || { calls: 0, fails: 0 }, me = mine.find((x) => x.tool === tool) || { calls: 0, fails: 0 }; return ((t.fails - me.fails) + 20 * DEFAULT_FAIL[catOf(tool)]) / ((t.calls - me.calls) + 20); };
      const u = U.get(k), usualRow = u ? { tokens: u.tokens, prompts: u.prompts, days: u.activeDays } : undefined;
      const flags = [
        R.quietRule(times.get(k) || [], TZ.get(k), now),
        ...R.failureRules(mine, ref),
        R.stuckRule(streaks.get(k) || []),
        R.hookRule(e.hooks || []),
        ...R.apiErrorRule(e.apiErrors || {}, row.requests || 0),
        R.limitRule(plan.five_pct ?? null, plan.week_pct ?? null, plan.plan ?? null, tz),
        R.frictionRule(row.prompts || 0, asks.map((r) => ({ tool: r.tool, n: r.n }))),
        R.rejectRule(asks.reduce((a, r) => a + r.n, 0), asks.reduce((a, r) => a + r.rej, 0)),
        R.contextRule(e.autoCompactions || 0, row.sessions || 0) || nearlyFull(CX.get(k)?.context),
        R.heavyRule({ prompts: row.prompts || 0, tokens: row.tokens || 0 }, usualRow),
        ...R.taskRules(PR.get(k)?.tasks || undefined, rereads),
        R.versionRule(newestOf(versions.get(k) || []), teamNewest, versions.size),
        ...(q.setup ? R.setupRules(q.setup.byUser?.get(k), { ...row, ...plan }, { latest: q.setup.latest, now, tzMin: tz }) : []),
      ].filter(Boolean).map((fl) => ({ ...fl, at: when(fl, { row, mine, asks, e, streak: streaks.get(k) || [] }) }));
      return { user_key: k, hiddenFlags: flags.filter((fl) => fbOf(k, fl.kind)?.verdict === 'no').map((fl) => fl.kind),
        flags: flags.filter((fl) => fbOf(k, fl.kind)?.verdict !== 'no').map((fl) => ({ ...fl, acknowledged: fbOf(k, fl.kind)?.verdict === 'yes' }))
          .sort((a, b) => (a.acknowledged - b.acknowledged) || R.LEVEL_RANK[a.level] - R.LEVEL_RANK[b.level]) };
    }) };
  },
};

const nearlyFull = (c) => (c?.full ? { kind: 'context', level: 'info', text: `${c.full} conversation${c.full === 1 ? '' : 's'} got nearly full (90%+)`, evidence: { full: c.full }, at: c.fullAt || null } : null);
const latest = (xs) => Math.max(0, ...xs.map(Number).filter(Number.isFinite)) || null;
function when(fl, { row, mine, asks, e, streak }) {
  switch (fl.kind) {
    case 'quiet': case 'heavy': case 'subagents': case 'longconvos': return row.lastActive ?? null;
    case 'broken': return latest(mine.filter((t) => String(t.tool).startsWith(fl.tool)).map((t) => t.lastFail));
    case 'failures': return latest(mine.map((t) => t.lastFail));
    case 'stuck': return latest(streak.map((s) => s.ts));
    case 'hook': return e.hooks?.find((h) => h.name === fl.evidence?.name)?.lastErr ?? null;
    case 'ratelimit': return e.apiLast?.['429'] ?? null;
    case 'auth': return latest([e.apiLast?.['401'], e.apiLast?.['403']].filter(Boolean));
    case 'friction': return latest(asks.map((r) => r.lastAsk));
    case 'rejects': return latest(asks.map((r) => r.lastRej));
    case 'context': return fl.at ?? e.lastCompaction ?? null;
    default: return null;
  }
}

async function promptTimes(S, q, now) {
  const t = q.tableOf('totals'), w = q.whereFor({ ...q, from: now - 60 * DAY, to: now + 60_000 }, 'c');
  const rows = await S.all(`SELECT c.user_key, c.bucket, SUM(prompts) n FROM ${t} c WHERE prompts > 0 AND ${w.sql} GROUP BY c.user_key, c.bucket ORDER BY 2`, w.params);
  const m = new Map(); for (const r of rows) { const l = m.get(r.user_key) || m.set(r.user_key, []).get(r.user_key); for (let i = 0; i < Math.min(10, Number(r.n) || 1); i++) l.push(Number(r.bucket)); }
  return m;
}

async function stuck(S, q) {
  const t = q.tableOf('prompts'), w = q.where('c');
  const rows = await S.all(`SELECT c.user_key, c.prompt_id, streak_tool, streak, c.ts + COALESCE(wall, 0) end_ts FROM ${t} c WHERE streak >= 4 AND ${w.sql} ORDER BY c.ts + COALESCE(wall, 0) DESC LIMIT 50`, w.params);
  const out = new Map();
  for (const r of rows) (out.get(r.user_key) || out.set(r.user_key, []).get(r.user_key)).push({ user: r.user_key, prompt: r.prompt_id, tool: r.streak_tool, length: Number(r.streak), ts: Number(r.end_ts) || null });
  return out;
}
