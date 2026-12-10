import { parseFilters } from '../collector/queries.js';
import { readCard, tableOf, cardByName } from '../collector/cards/index.js';
import { sqliteSql } from '../collector/sql.js';

export function makeMeAnswers(db) {
  const S = sqliteSql(db);
  let top = null;
  const topUser = () => {
    if (top && Date.now() - top.at < 60_000) return top.u;
    let u = null; try { u = db.prepare(`SELECT user_key FROM ${tableOf(cardByName.get('totals'))} WHERE user_key IS NOT NULL GROUP BY user_key ORDER BY SUM(prompts) DESC LIMIT 1`).get()?.user_key ?? null; } catch {}
    if (u) top = { at: Date.now(), u }; return u;
  };
  return {
    async card({ name, search, tz, user, projects, contexts }) {
      const f = parseFilters(new URLSearchParams(search)), who = user || topUser(), m = projects ? new Map(Object.entries(projects)) : null;
      return readCard(S, name, { from: f.from, to: f.to, tz, now: Date.now(), members: who ? [who] : [], user: null, ...(m ? { projectOf: (sid) => m.get(sid) || null } : {}), ...(contexts ? { contexts: new Map(Object.entries(contexts)) } : {}) });
    },
    async today({ tz, now = Date.now() }) {
      const who = topUser(), local = new Date(now + tz * 60_000), monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - ((local.getUTCDay() + 6) % 7)) - tz * 60_000;
      const q = { from: monday, to: now + 60_000, tz, now, members: who ? [who] : [], user: null };
      const [t, p] = await Promise.all([readCard(S, 'time', q), readCard(S, 'presence', q)]);
      const mine = t?.people?.[0] || null, today = mine?.today || { minutes: 0, byHour: Array(24).fill(0) };
      return { person: mine && { ...mine, now: p?.people?.[0]?.now || null }, activeSeconds: today.minutes * 60, byHour: today.byHour, weekMinutes: mine?.work?.agent || 0 };
    },
  };
}
