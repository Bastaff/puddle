import { FILE, KEY } from './scrub.js';

export const MOVES = ['design', 'plan', 'ask', 'approve', 'bug', 'pushback', 'status', 'delegate', 'decide', 'verify', 'ship', 'tidy', 'handson', 'investigate', 'options', 'rule'];
export const KINDS = ['found', 'decided', 'built', 'fixed', 'dropped', 'open'];
export const MOODS = ['delighted', 'angry', 'impatient', 'confused', 'worried', 'doubtful', 'sorry'];
export const NOTES = ['new', 'better', 'fixed'];
export const SHORT = 100, LINE = 672, REPORT_BYTES = 339920;
export const MOST = { projects: 16, releases: 68, notes: 216, ripples: 808, langs: 16, soft: 20 };
const ADDED = '"rounds":1,'.length, ICON = '"icon":"",'.length + 64, ENVELOPE = 256;
export const SEND_BYTES = REPORT_BYTES + MOST.ripples * ADDED + MOST.projects * (SHORT * 4 + ICON) + ENVELOPE;
export const ICON_HASH = /^[0-9a-f]{64}$/;
export const REPORT_ID = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z(-\d{1,4})?$/;

const DAY = /^\d{4}-\d{2}-\d{2}$/, AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const CONTROL = /[\u0000-\u001f\u007f]/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LINK = /\bhttps?:\/\/([A-Za-z0-9.-]+)(:\d+)?[^\s"'<>)]*/g;
const QUERY = /(\bhttps?:\/\/[^\s"'<>)?#]*)[?#][^\s"'<>)]*?[^\s"'<>).,;:!?](?=[.,;:!?]*(?:[\s"'<>)]|$))/g, LOGIN = /\bhttps?:\/\/[^\s/]*@/;
const LIBRARY = /\b(?:Node|Vue|Next|Nuxt|Three|Express|React|Ember|Chart|D3|Discord|Nest|Alpine|Electron|Socket|ASP)\.(?:js|io|NET)\b/g, SLUG = /(?<=[\s/])[a-z]+(?:-[a-z0-9]{1,20})+(?=[\s/.,]|$)/g;
const PLACE = /(?<![\w~])(?:~[\w.-]*|\.{1,2})\/\S|\b[A-Za-z]:\\\S/;
const PRIVATE = [/(?:~|\/)(?:[^\s"'<>:,()]+\/)+[^\s"'<>:,()]*/, /\b(jl|sk|pk|ghp|gho|xox[abp])_[A-Za-z0-9_-]{8,}/, /\b[A-Fa-f0-9]{32,}\b/, /\b[A-Za-z0-9+/_-]{40,}={0,2}/];

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const list = (v, max = Infinity) => (Array.isArray(v) ? v.slice(0, max) : []);
const text = (v, max = SHORT) => { const t = typeof v === 'string' ? v.replace(CONTROL, ' ').trim() : ''; return t && [...t].length <= max ? t : null; };
const secret = (t) => EMAIL.test(t) || LOGIN.test(t) || KEY.test(t) || PRIVATE.slice(1).some((re) => re.test(t.replace(LINK, (u) => u.replaceAll('/', ' ').replace(SLUG, ''))));
const located = (t) => { const s = t.replace(LINK, '<url>'); return PLACE.test(s) || PRIVATE[0].test(s) || FILE.test(s.replace(LIBRARY, 'library')); };
const words = (v, max = LINE) => { const t = text(v, max)?.replace(QUERY, '$1'); return t && !secret(t) && !located(t) ? t : null; };
const day = (v) => (typeof v === 'string' && DAY.test(v) ? v : null);
const at = (v) => (typeof v === 'string' && AT.test(v) ? v : null);
const whole = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const one = (v, of) => (of.includes(v) ? v : null);
const kept = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)));

function aboutOf(a) {
  if (!obj(a)) return null;
  const g = obj(a.github), owner = g && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(g.owner) ? g.owner : null, repo = g && /^[\w.-]{1,100}$/.test(g.repo) ? g.repo : null;
  const out = kept({
    what: words(a.what), site: typeof a.site === 'string' && /^https?:\/\/[^\s/@?#]+\.[^\s@?#]+$/.test(a.site.trim()) ? words(a.site) : null, licence: words(a.licence, SHORT),
    langs: list(a.langs, MOST.langs).map((l) => ({ name: words(l?.name, SHORT), percent: l?.percent })).filter((l) => l.name && typeof l.percent === 'number' && l.percent >= 0 && l.percent <= 100),
    soft: list(a.soft, MOST.soft).map((x) => words(x, SHORT)).filter(Boolean),
    github: owner && repo ? kept({ owner, repo, stars: whole(g.stars), downloads: whole(g.downloads), releases: whole(g.releases), private: typeof g.private === 'boolean' ? g.private : null }) : null,
    commits: whole(a.commits), icon: ICON_HASH.test(a.icon) ? a.icon : null,
  });
  return Object.keys(out).length ? out : null;
}

export function sentReport(r) {
  if (!obj(r) || !Array.isArray(r.projects)) return null;
  const from = day(r.range?.from), to = day(r.range?.to);
  if (!from || !to || to < from) return null;
  let notes = MOST.notes, ripples = MOST.ripples;
  const some = (v, left, make) => list(v).map((x) => (obj(x) ? make(x) : null)).filter(Boolean).slice(0, left);
  const projects = list(r.projects, MOST.projects).filter(obj).flatMap((p) => {
    const name = words(p.name, SHORT);
    if (!name) return [];
    return [kept({ name, about: aboutOf(p.about) })].map((out) => ({ ...out, releases: list(p.releases, MOST.releases).filter(obj).map((x) => {
      const N = some(x.notes, notes, (n) => { const kind = one(n.kind, NOTES), t = words(n.text); return kind && t ? { kind, text: t } : null; });
      const Y = some(x.ripples, ripples, (y) => {
        const start = at(y.at), move = one(y.move, MOVES), kind = one(y.kind, KINDS), t = words(y.text);
        return start && move && kind && t ? kept({ at: start, until: at(y.until), rounds: whole(y.rounds) || 1, move, kind, mood: one(y.mood, MOODS), text: t }) : null;
      });
      notes -= N.length; ripples -= Y.length;
      return { tag: words(x.tag, SHORT), date: day(x.date), notes: N, ripples: Y };
    }).filter((x) => x.tag || x.notes.length || x.ripples.length) }));
  });
  return projects.length ? { range: kept({ from, to, until: at(r.range.until) }), projects } : null;
}

export const iconsOf = (report) => [...new Set(report.projects.map((p) => p.about?.icon).filter(Boolean))];
