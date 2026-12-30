import { rhythm } from '../forecast.js';

const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000, QUARTER = 900_000;
export function clocks(S, q, from, to, users) {
  const where = `FROM work_qu WHERE q >= ? AND q < ?${users ? ` AND user_key IN (${users.map(() => '?').join(', ') || 'NULL'})` : ''}`, p = [Math.floor(from / QUARTER) * QUARTER, to, ...(users || [])];
  const read = async () => {
    const by = new Map(), of = (u) => by.get(u) || by.set(u, []).get(u);
    if (S.dialect !== 'pg') { for (const r of await S.all(`SELECT user_key, q, you, agent ${where}`, p)) of(r.user_key).push({ q: Number(r.q), you: Number(r.you) || 0, agent: Number(r.agent) || 0 }); return by; }
    for (const r of await S.all(`SELECT user_key, string_agg(concat_ws(' ', q / ${QUARTER}, COALESCE(you, 0), COALESCE(agent, 0)), ' ') body ${where} GROUP BY user_key`, p)) {
      const n = r.body.split(' '), list = of(r.user_key);
      for (let i = 0; i < n.length; i += 3) list.push({ q: Number(n[i]) * QUARTER, you: Number(n[i + 1]), agent: Number(n[i + 2]) });
    }
    return by;
  };
  return q.once ? q.once(JSON.stringify([from, to, users]), read) : read();
}
const quarters = async (S, q, from, to) => {
  const since = new Map((q.scope || []).map((m) => [m.account_id, Math.floor(m.since || 0)])), out = new Map();
  for (const [u, list] of await clocks(S, q, from, to, q.members || (q.user ? [q.user] : null))) { const at = (since.get(u) || 0) - QUARTER, mine = at > 0 ? list.filter((r) => r.q >= at) : list; if (mine.length) out.set(u, mine); }
  return out;
};

export const time = {
  name: 'time',
  uses: ['work_qu'],
  reader: true,
  async read(S, q) {
    const now = q.now ?? Date.now(), off = Math.round(q.tz || 0) * MIN, dayOf = (t) => Math.floor((t + off) / DAY), dayName = (d) => new Date(d * DAY).toISOString().slice(0, 10), td = dayOf(now);
    const by = await quarters(S, q, q.from, q.to);
    return { people: [...by].map(([user_key, list]) => {
      const days = new Map(), you = Array(24).fill(0), agent = Array(24).fill(0), typY = Array(24).fill(0), past = new Set();
      let A = 0, Y = 0;
      for (const r of list) {
        const d = dayOf(r.q), hr = Math.floor((r.q + off) / HOUR) % 24, x = days.get(d) || days.set(d, { agent: 0, you: 0 }).get(d);
        x.agent += r.agent; x.you += r.you; A += r.agent; Y += r.you;
        if (d === td) { you[hr] += r.you; agent[hr] += r.agent; } else if (r.agent > 0 || r.you > 0) { typY[hr] += r.you; past.add(d); }
      }
      const n = past.size;
      return { user_key, activeMinutes: Math.round(A),
        work: { you: Math.round(Y), agent: Math.round(A), days: [...days].filter(([, x]) => x.agent > 0 || x.you > 0).sort((a, b) => a[0] - b[0]).map(([d, x]) => [dayName(d), Math.round(x.agent), Math.round(x.you)]) },
        today: { minutes: Math.round(agent.reduce((a, v) => a + v, 0)), byHour: agent.map(Math.round), you: Math.round(you.reduce((a, v) => a + v, 0)), youByHour: you.map(Math.round), usualYou: n ? Math.round(typY.reduce((a, v) => a + v, 0) / n) : 0, typicalYou: typY.map((v) => (n ? Math.round(v / n) : 0)) } };
    }) };
  },
};

export const rhythmCard = {
  name: 'rhythm',
  uses: ['work_qu'],
  reader: true,
  async read(S, q) {
    const now = q.now ?? Date.now(), off = Math.round(q.tz || 0) * MIN;
    const by = await quarters(S, q, now - 90 * DAY, now + 60_000);
    const names = new Map(), dayOf = (t) => { const d = Math.floor(t / DAY); return names.get(d) || names.set(d, new Date(d * DAY).toISOString().slice(0, 10)).get(d); };
    return { people: [...by].map(([user_key, list]) => {
      const hours = new Map(); let since = null;
      for (const r of list) {
        if (r.agent <= 0) continue;
        since = since == null ? r.q : Math.min(since, r.q);
        const k = dayOf(r.q + off), h = Math.floor((r.q + off) / 3_600_000) % 24;
        (hours.get(k) || hours.set(k, new Float64Array(24)).get(k))[h] += r.agent;
      }
      const R = rhythm({ hours, since }, { now, tz: q.tz || 0 });
      return { user_key, rhythm: { now: R.now, heat: R.heat, peakHours: R.peakHours } };
    }) };
  },
};
