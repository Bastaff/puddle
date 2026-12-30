import { parseFilters, makeQueries } from '../collector/queries.js';
import { readCard, tablesReady, tableOf, cardByName } from '../collector/cards/index.js';
import { sqliteSql } from '../collector/sql.js';
import { SUMS_VERSION } from '../collector/cards/mac.js';
import { workHeld } from '../collector/worktable.js';
import { openWork, spansOf } from '../collector/workopen.js';

export function makeMeAnswers(db) {
  const S = sqliteSql(db);
  let top = null, wq = null, sums = { at: 0, v: false };
  const summed = () => {
    if (Date.now() - sums.at < 60_000) return sums.v;
    let v = false;
    try {
      const st = new Map(db.prepare(`SELECT k, v FROM rollup_state WHERE k IN ('sums', 'work')`).all().map((r) => [r.k, r.v]));
      v = st.get('sums') === SUMS_VERSION && workHeld(st.get('work'));
    } catch {}
    sums = { at: Date.now(), v };
    return v;
  };
  const topUser = () => {
    if (top && Date.now() - top.at < 60_000) return top.u;
    let u = null; try { u = db.prepare(`SELECT user_key FROM ${tableOf(cardByName.get('totals'))} WHERE user_key IS NOT NULL GROUP BY user_key ORDER BY SUM(prompts) DESC LIMIT 1`).get()?.user_key ?? null; } catch {}
    if (u) top = { at: Date.now(), u }; return u;
  };
  const pages = () => (wq ??= makeQueries(db, { rollup: summed }));
  return {
    async page({ what, search, limit }) {
      const q = pages(), f = parseFilters(new URLSearchParams(search));
      return what === 'live' ? { ...(await q.live(f)), health: await q.health() } : what === 'events' ? q.feed(f, limit) : what === 'export' ? q.exportEvents(f) : null;
    },
    async card({ name, search, tz, user, projects, contexts, reported }) {
      if (!user && !(await tablesReady(S, ['totals']))) return { building: true };
      const f = parseFilters(new URLSearchParams(search)), who = user || topUser(), m = projects ? new Map(Object.entries(projects)) : null;
      return readCard(S, name, { from: f.from, to: f.to, tz, now: Date.now(), members: who ? [who] : [], user: null, ...(m ? { projectOf: (sid) => m.get(sid) || null } : {}), ...(contexts ? { contexts: new Map(Object.entries(contexts)) } : {}), ...(reported !== undefined ? { setup: { byUser: new Map([[who, { report: { reported } }]]) } } : {}) });
    },
    async work({ what, search, tz, contexts }) {
      const sp = new URLSearchParams(search), arg = (k) => (sp.get(k) ? String(sp.get(k)).slice(0, 200) : null), who = topUser(), q = pages();
      const f = { ...parseFilters(sp), members: who ? [who] : [], user: null }, person = arg('person') === 'me' ? who || 'me' : arg('person'), o = { person, project: arg('project'), session: arg('session'), tz, contexts: new Map(Object.entries(contexts || {})) };
      if (what === 'open') return openWork((kind, { from, to }, { all = false, open = false, ...x } = {}) => {
        const g = { ...f, from, to }, y = { tz, contexts: o.contexts, ...x };
        return kind === 'tree' ? q.workTree(g, { ...y, all, open }) : kind === 'series' ? q.workSeries(g, y) : q.workTools(g, y);
      }, { spans: spansOf(sp), person, project: o.project, session: o.session, sub: arg('sub') });
      if (what === 'explain') return q.workExplain(f, { ...o, person: o.person || who, part: arg('part') || 'time', at: Number(arg('at')) || null, until: Number(arg('until')) || null });
      return what === 'tree' ? q.workTree(f, { ...o, all: sp.get('all') === '1', open: sp.get('open') === '1' }) : what === 'series' ? q.workSeries(f, { ...o, sub: arg('sub') }) : q.workTools(f, o);
    },
    async today({ tz, now = Date.now() }) {
      const who = await tablesReady(S, ['totals']) ? topUser() : null, local = new Date(now + tz * 60_000), seven = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - 6) - tz * 60_000;
      const q = { from: seven, to: now + 60_000, tz, now, members: who ? [who] : [], user: null };
      const [t, p] = await Promise.all([readCard(S, 'time', q), readCard(S, 'presence', q)]);
      const mine = t?.people?.[0] || null, today = mine?.today || { you: 0, youByHour: Array(24).fill(0) };
      return { person: mine && { ...mine, now: p?.people?.[0]?.now || null }, activeSeconds: today.you * 60, byHour: today.youByHour, weekMinutes: mine?.work?.you || 0 };
    },
  };
}
