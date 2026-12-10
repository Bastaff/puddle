import { rhythm } from '../forecast.js';

const DAY = 86_400_000, MIN = 60_000;
const quarters = async (S, q, from, to) => {
  const since = new Map((q.scope || []).map((m) => [m.account_id, Math.floor(m.since || 0)]));
  const users = q.members || (q.user ? [q.user] : null);
  const rows = await S.all(`SELECT user_key, q, you, agent FROM work_qu WHERE q >= ? AND q < ?${users ? ` AND user_key IN (${users.map(() => '?').join(', ') || 'NULL'})` : ''}`, [Math.floor(from / 900_000) * 900_000, to, ...(users || [])]);
  const by = new Map();
  for (const r of rows) { const t = Number(r.q); if (t < (since.get(r.user_key) || 0) - 900_000) continue; (by.get(r.user_key) || by.set(r.user_key, []).get(r.user_key)).push({ q: t, you: Number(r.you) || 0, agent: Number(r.agent) || 0 }); }
  return by;
};

export const time = {
  name: 'time',
  reader: true,
  async read(S, q) {
    const now = q.now ?? Date.now(), off = Math.round(q.tz || 0) * MIN, dayOf = (t) => new Date(t + off).toISOString().slice(0, 10), td = dayOf(now);
    const by = await quarters(S, q, q.from, q.to);
    return { people: [...by].map(([user_key, list]) => {
      const days = new Map(), you = Array(24).fill(0), agent = Array(24).fill(0), typY = Array(24).fill(0), past = new Set();
      let A = 0, Y = 0;
      for (const r of list) {
        const d = dayOf(r.q), hr = new Date(r.q + off).getUTCHours(), x = days.get(d) || days.set(d, { agent: 0, you: 0 }).get(d);
        x.agent += r.agent; x.you += r.you; A += r.agent; Y += r.you;
        if (d === td) { you[hr] += r.you; agent[hr] += r.agent; } else if (r.agent > 0 || r.you > 0) { typY[hr] += r.you; past.add(d); }
      }
      const n = past.size;
      return { user_key, activeMinutes: Math.round(A),
        work: { you: Math.round(Y), agent: Math.round(A), days: [...days].filter(([, x]) => x.agent > 0 || x.you > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, x]) => [d, Math.round(x.agent), Math.round(x.you)]) },
        today: { minutes: Math.round(agent.reduce((a, v) => a + v, 0)), byHour: agent.map(Math.round), you: Math.round(you.reduce((a, v) => a + v, 0)), youByHour: you.map(Math.round), usualYou: n ? Math.round(typY.reduce((a, v) => a + v, 0) / n) : 0, typicalYou: typY.map((v) => (n ? Math.round(v / n) : 0)) } };
    }) };
  },
};

export const rhythmCard = {
  name: 'rhythm',
  reader: true,
  async read(S, q) {
    const now = q.now ?? Date.now(), off = Math.round(q.tz || 0) * MIN;
    const by = await quarters(S, q, now - 90 * DAY, now + 60_000);
    return { people: [...by].map(([user_key, list]) => {
      const hours = new Map(); let since = null;
      for (const r of list) {
        if (r.agent <= 0) continue;
        since = since == null ? r.q : Math.min(since, r.q);
        const k = new Date(r.q + off).toISOString().slice(0, 10), h = new Date(r.q + off).getUTCHours();
        (hours.get(k) || hours.set(k, new Float64Array(24)).get(k))[h] += r.agent;
      }
      const R = rhythm({ hours, since }, { now, tz: q.tz || 0 });
      return { user_key, rhythm: { now: R.now, heat: R.heat, peakHours: R.peakHours } };
    }) };
  },
};
