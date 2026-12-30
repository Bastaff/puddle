export const NOTES = ['new', 'better', 'fixed'];
export const FIRST = 24, ROWS = 60, HEAD = 12, LINES = 60, MOST = 400, NEAR = 24, SPAN = 36, MARKS = 22, TOP = 8;
export const START = '["~~",""]';
export const kindAt = (n) => Math.max(0, NOTES.indexOf(n.kind));
export const orderOf = (tag, date) => (tag ? `${date || ''}|${String(tag).replace(/\d+/g, (d) => d.padStart(12, '0'))}` : '~');
export const monday = (d) => { const t = Date.parse(`${String(d).slice(0, 10)}T00:00Z`); return Number.isNaN(t) ? null : new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); };
export const week = (d, n) => new Date(Date.parse(`${d}T00:00Z`) + n * 7 * 864e5).toISOString().slice(0, 10);
export const weekOf = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') ? monday(v) : null);
export const upTo = (v, d) => Math.min(MOST, Math.max(1, Math.floor(Number(v)) || d));
export const cursor = (v, n) => { try { const c = JSON.parse(v); return Array.isArray(c) && c.length === n && c.every((x) => typeof x === 'string' && x.length <= 2000) ? c : null; } catch { return null; } };

const down = (a, b) => (a < b ? 1 : a > b ? -1 : 0), up = (a, b) => -down(a, b);
export const marksOf = (list) => {
  const l = [...list].sort((a, b) => b[1] - a[1] || up(a[0], b[0])), rest = l.length > MARKS ? l.splice(MARKS - 1) : [];
  return rest.length ? [...l, [null, rest.reduce((s, x) => s + x[1], 0), rest.length]] : l;
};
export const topOf = (people) => [...people].sort((a, b) => plus(b.slice(1)) - plus(a.slice(1)) || up(a[0], b[0])).slice(0, TOP);
export const seenOf = (latest, last) => ((latest || '') > (last || '') ? latest : last || '');
const plus = (l) => l.reduce((a, b) => a + b, 0);
const add = (m, k, n = 1) => { if (k != null) m[k] = (m[k] || 0) + n; };
const three = (notes) => { const n = [0, 0, 0]; for (const x of notes) n[kindAt(x)]++; return n; };

const byKind = (notes) => NOTES.flatMap((_, k) => notes.filter((n) => kindAt(n) === k));

function gather(reports) {
  const byName = new Map();
  for (const { key, report } of reports) for (const p of report?.projects || []) {
    if (!byName.has(p.name)) byName.set(p.name, { name: p.name, about: null, rels: new Map() });
    const pj = byName.get(p.name);
    if (!pj.about && p.about && Object.keys(p.about).length) pj.about = p.about;
    for (const r of p.releases || []) {
      const tag = r.tag || '';
      if (!pj.rels.has(tag)) pj.rels.set(tag, { tag, date: null, notes: [], rips: [], own: new Map() });
      const rel = pj.rels.get(tag), texts = new Set(rel.notes.map((n) => n.text)); if (!rel.own.has(key)) rel.own.set(key, []);
      const own = rel.own.get(key), mine = new Set(own.map((n) => n.text));
      if (!rel.date && r.date) rel.date = r.date;
      for (const n of r.notes || []) {
        if (!mine.has(n.text)) { mine.add(n.text); own.push({ ...n, who: key }); }
        if (!texts.has(n.text)) { texts.add(n.text); rel.notes.push({ ...n, who: key }); }
      }
      for (const y of r.ripples || []) rel.rips.push({ ...y, who: key });
    }
  }
  for (const pj of byName.values()) for (const r of pj.rels.values()) { r.o = orderOf(r.tag, r.date); r.rips.sort((a, b) => up(String(a.at), String(b.at)) || up(a.who, b.who)); r.notes = byKind(r.notes); for (const [k, l] of r.own) r.own.set(k, byKind(l)); }
  return byName;
}

export function makeReportIndex({ range = null, people = [], reports = [] } = {}) {
  const all = gather(reports), views = new Map();
  const view = (person) => {
    if (views.has(person)) return views.get(person);
    const mine = (x) => x.who === person, out = new Map();
    for (const pj of all.values()) {
      const rels = person == null ? [...pj.rels.values()] : [...pj.rels.values()].map((r) => ({ ...r, notes: r.own.get(person) || [], own: new Map([[person, r.own.get(person) || []]]), rips: r.rips.filter(mine) })).filter((r) => r.notes.length || r.rips.length);
      if (person == null || rels.length) out.set(pj.name, { ...pj, rels: rels.sort((a, b) => down(a.o, b.o) || down(a.tag, b.tag)) });
    }
    views.set(person, out);
    return out;
  };
  const lines = (r) => ({ who: [...new Set([...[...r.own.values()].flat(), ...r.rips].map((x) => x.who))], notes: r.notes, ripples: r.rips, next: null });
  const row = (r, whole) => ({ tag: r.tag || null, date: r.date, n: three(r.notes), r: r.rips.length, ...(whole ? { e: lines(r) } : {}) });
  const cut = (list, after, limit, at) => {
    const from = after ? list.findIndex((x) => { const k = at(x); for (let i = 0; i < k.length; i++) if (k[i] !== after[i]) return k[i] < after[i]; return false; }) : 0;
    const got = from < 0 ? [] : list.slice(from, from + limit);
    return [got, from >= 0 && from + limit < list.length ? JSON.stringify(at(got.at(-1))) : null];
  };
  const news = (v) => [...v.values()].flatMap((pj) => pj.rels.filter((r) => r.tag && r.date).map((r) => ({ pj, r }))).sort((a, b) => down(a.r.o, b.r.o) || down(a.pj.name, b.pj.name) || down(a.r.tag, b.r.tag));
  const strip = (v, { from = null, to = null, whole = false } = {}) => {
    const per = {}, days = []; for (const pj of all.values()) for (const r of pj.rels.values()) { if (r.tag && r.date) { add(per, monday(r.date)); days.push(monday(r.date)); } for (const y of r.rips) days.push(monday(y.at)); }
    const tall = Math.max(0, ...Object.values(per)), ends = days.filter(Boolean).sort(), now = monday(new Date().toISOString()), last = to || (ends.at(-1) < now ? ends.at(-1) : now), first = from || (whole ? ends[0] || last : week(last, 1 - SPAN)), l = news(v).filter(({ r }) => monday(r.date) >= first && (!to || monday(r.date) <= to));
    if (tall <= MARKS) return { from: first, tall, rels: l.map((x) => [x.pj.name, x.r.tag, x.r.date]) };
    const by = new Map(); for (const { pj, r } of l) { const w = monday(r.date); if (!by.has(w)) by.set(w, new Map()); by.get(w).set(pj.name, (by.get(w).get(pj.name) || 0) + 1); }
    return { from: first, tall, marks: [...by].sort((a, b) => up(a[0], b[0])).map(([w, m]) => [w, marksOf(m)]) };
  };
  const list = (pj, after, limit, whole = false) => { const [got, next] = cut(pj.rels, after, limit, (r) => [r.o, r.tag]); return { rels: got.map((r) => row(r, whole)), next }; };
  const countsOf = (pj) => { const by = new Map(); for (const r of pj.rels) for (const [l, at] of [[[...r.own.values()].flat(), kindAt], [r.rips, () => 3]]) for (const x of l) { if (!by.has(x.who)) by.set(x.who, [0, 0, 0, 0]); by.get(x.who)[at(x)]++; } return [...by].map(([k, n]) => [k, ...n]); };

  return {
    index({ person = null, first = FIRST, whole = false } = {}) {
      const v = view(person), weeks = {}, shipped = {}, acts = {}, moods = {}, n = whole ? Infinity : first, sums = new Map();
      for (const pj of v.values()) for (const r of pj.rels) {
        if (r.tag && r.date) add(shipped, monday(r.date));
        for (const y of r.rips) { add(weeks, monday(y.at)); add(acts, y.move || ''); if (y.mood) add(moods, y.mood); }
      }
      for (const pj of all.values()) for (const [k, a, b, c, d] of countsOf({ rels: [...pj.rels.values()] })) { const s = sums.get(k) || [0, 0]; s[0] += a + b + c; s[1] += d; sums.set(k, s); }
      return {
        index: 1, range, people: people.map((p) => ({ ...p, notes: sums.get(p.key)?.[0] || 0, rips: sums.get(p.key)?.[1] || 0 })),
        projects: [...v.values()].map((pj) => ({ pj, seen: seenOf(pj.rels.find((r) => r.tag)?.date, pj.rels.map((r) => String(r.rips.at(-1)?.at || '')).sort().at(-1)?.slice(0, 10)), rips: plus(pj.rels.map((r) => r.rips.length)) })).sort((a, b) => down(a.seen, b.seen) || b.rips - a.rips || up(a.pj.name, b.pj.name)).map(({ pj }, i) => {
          const tagged = pj.rels.filter((r) => r.tag), dates = tagged.map((r) => r.date).filter(Boolean).sort();
          return { name: pj.name, about: pj.about, all: pj.rels.length, rel: tagged.length, n: three(pj.rels.flatMap((r) => r.notes)), r: pj.rels.reduce((s, r) => s + r.rips.length, 0), most: Math.max(0, ...pj.rels.map((r) => r.notes.length + r.rips.length)),
            last: pj.rels.map((r) => String(r.rips.at(-1)?.at || '')).sort().at(-1)?.slice(0, 10) || null, first: dates[0] || null, latest: tagged[0] ? [tagged[0].tag, tagged[0].date] : null, people: topOf(countsOf(pj)), ppl: countsOf(pj).length, ...(whole || i < NEAR ? list(pj, null, n, whole) : { rels: [], next: START }) };
        }),
        weeks: [...new Set([...Object.keys(weeks), ...Object.keys(shipped)])].sort().map((w) => [w, weeks[w] || 0, shipped[w] || 0]), acts, moods, recent: strip(v, { whole }),
      };
    },
    strip({ person = null, from = null, to = null } = {}) { return strip(view(person), { from, to }); },
    list({ person = null, project = null, after = null, limit = ROWS } = {}) {
      const v = view(person);
      return v.has(project) ? list(v.get(project), after && cursor(after, 2), limit) : { rels: [], next: null };
    },
    entries({ person = null, project, tags = [], after = null, limit = LINES } = {}) {
      const pj = view(person).get(project), c = after && cursor(after, 2);
      return { rels: tags.flatMap((t) => { const r = pj?.rels.find((x) => x.tag === t); if (!r) return []; const from = c ? r.rips.findIndex((y) => y.at > c[0] || (y.at === c[0] && y.who > c[1])) : 0, got = from < 0 ? [] : r.rips.slice(from, from + limit), last = got.at(-1); return [{ tag: t, ...lines(r), notes: c ? [] : r.notes, ripples: got, next: from >= 0 && from + limit < r.rips.length ? JSON.stringify([last.at, last.who]) : null }]; }) };
    },
  };
}
