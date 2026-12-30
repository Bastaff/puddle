import { planNow } from '../queries.js';
import { planLabel } from '../agents.js';

export default {
  name: 'limits',
  uses: [],
  reader: true,
  async read(S, q) {
    const now = q.now ?? Date.now();
    if (q.plans) return { people: [...q.plans].map(([u, plan]) => ({ user_key: u, plan, five_pct: plan?.five_pct ?? null, week_pct: plan?.week_pct ?? null })) };
    let acc = []; try { acc = await S.all(`SELECT account_id, org_hash, label FROM device_accounts`); } catch {}
    const accName = new Map(acc.map((r) => [`${r.account_id}|${r.org_hash}`, r.label]));
    const shares = new Map((q.scope || []).map((m) => [m.account_id, m]));
    const users = q.members || (q.user ? [q.user] : null);
    const rows = await S.all(`SELECT * FROM plan_limits WHERE ts > ?${users ? ` AND user_key IN (${users.map(() => '?').join(',') || 'NULL'})` : ''}`, [now - 8 * 864e5, ...(users || [])]).catch(() => []);
    const by = new Map();
    for (const r of rows) {
      const m = shares.get(r.user_key);
      if (m && !m.all && !(r.org_hash && (m.orgs || []).includes(r.org_hash))) continue;
      (by.get(r.user_key) || by.set(r.user_key, []).get(r.user_key)).push({ ...r, label: accName.get(`${r.user_key}|${r.org_hash}`) || planLabel(r.agent) });
    }
    return { people: [...by].map(([u, list]) => { const plan = planNow(list, now); return { user_key: u, plan, five_pct: plan?.five_pct ?? null, week_pct: plan?.week_pct ?? null }; }) };
  },
};
