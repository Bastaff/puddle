import fs from 'node:fs';
import path from 'node:path';

const REPORT = /^(\d{8}T\d{6}Z)(?:-(\d+))?\.json$/;
const file = (dir, name) => path.join(dir, 'reports', name);

export const MAX_PINS = 10;
export const MENU_KEEPS = 3 * 24 * 3600_000;
const choice = (v) => typeof v === 'boolean' || (Number.isInteger(v) && v >= 0);

export function shareChoices(dir) {
  try {
    const v = JSON.parse(fs.readFileSync(file(dir, 'share.json'), 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, on]) => choice(on))) : {};
  } catch { return {}; }
}

const write = (dir, name, body) => {
  fs.mkdirSync(path.join(dir, 'reports'), { recursive: true, mode: 0o700 });
  const f = file(dir, name), tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  fs.renameSync(tmp, f);
  fs.chmodSync(f, 0o600);
};

export function untickTimes(dir) {
  try {
    const v = JSON.parse(fs.readFileSync(file(dir, 'unticked'), 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, at]) => Number.isFinite(at))) : {};
  } catch { return {}; }
}

export const hasTag = (p) => (Array.isArray(p?.releases) ? p.releases : []).some((r) => r?.tag);
const rels = (p) => (Array.isArray(p?.releases) ? p.releases : []);
const lastRelease = (p) => rels(p).filter((r) => r?.tag).reduce((m, r) => (String(r.date || '') > m ? String(r.date || '') : m), '');
const lastWork = (p) => rels(p).reduce((m, r) => (r?.ripples instanceof Set ? [...r.ripples] : Array.isArray(r?.ripples) ? r.ripples.map((y) => y?.at) : []).reduce((n, at) => (String(at || '') > n ? String(at || '') : n), m), '');
export const projectKey = (n) => String(n).trim().toLowerCase().replace(/[\s_-]+/g, ' ');
export const byRecent = (a, b) => lastRelease(b).localeCompare(lastRelease(a)) || lastWork(b).localeCompare(lastWork(a)) || a.name.localeCompare(b.name);

export function pins(choices, projects) {
  const known = projects.filter((p) => p && typeof p.name === 'string');
  if (Object.values(choices).some((v) => typeof v === 'number')) {
    return known.filter((p) => choices[p.name] > 0).sort((a, b) => choices[a.name] - choices[b.name] || byRecent(a, b)).slice(0, MAX_PINS).map((p) => p.name);
  }
  return known.filter((p) => choices[p.name] === true).sort(byRecent).slice(0, MAX_PINS).map((p) => p.name);
}

export const suggested = (choices, projects) => (Object.keys(choices).length ? [] : projects.filter((p) => p && typeof p.name === 'string' && hasTag(p)).sort(byRecent).slice(0, MAX_PINS).map((p) => p.name));

export function setShareChoice(dir, name, on, projects, now = Date.now()) {
  const list = pins(shareChoices(dir), projects), at = list.indexOf(name), key = projectKey(name), unticked = untickTimes(dir);
  if (on && at < 0 && list.length < MAX_PINS && projects.some((p) => p?.name === name)) list.push(name);
  if (!on && at >= 0) list.splice(at, 1);
  const { [key]: was, ...others } = unticked;
  if (!on && at >= 0) write(dir, 'unticked', JSON.stringify({ ...others, [key]: now }, null, 2) + '\n');
  else if (was != null && list.includes(name)) write(dir, 'unticked', JSON.stringify(others, null, 2) + '\n');
  const all = Object.fromEntries(projects.filter((p) => typeof p?.name === 'string').map((p) => [p.name, list.indexOf(p.name) + 1]));
  write(dir, 'share.json', JSON.stringify(all, null, 2) + '\n');
  return all;
}

export const projectsOf = (reports) => {
  const byName = new Map();
  for (const r of reports) for (const p of Array.isArray(r?.projects) ? r.projects : []) {
    if (!p || typeof p.name !== 'string') continue;
    const k = projectKey(p.name);
    if (!byName.has(k)) byName.set(k, { name: p.name, releases: [] });
    byName.get(k).releases.push(...rels(p));
  }
  return [...byName.values()];
};

export const reportKey = (id) => { const m = `${id}.json`.match(REPORT); return m ? `${m[1]}${String(Number(m[2] || 1)).padStart(6, '0')}` : ''; };

export const reportTime = (id) => { const m = `${id}.json`.match(REPORT); return m ? Date.parse(m[1].replace(/^(....)(..)(..)T(..)(..)(..)Z$/, '$1-$2-$3T$4:$5:$6Z')) || 0 : 0; };
export const inMenu = ({ pin, reported = 0, unticked = 0 }, now) => pin > 0 || [reported, unticked].some((t) => Math.abs(now - t) <= MENU_KEEPS);

export function latestReport(dir) {
  let names = []; try { names = fs.readdirSync(path.join(dir, 'reports')); } catch {}
  let best = null;
  for (const f of names) if (REPORT.test(f) && reportKey(f.slice(0, -5)) > reportKey(best)) best = f.slice(0, -5);
  return best;
}

export const reportShown = (dir) => { try { return fs.readFileSync(file(dir, 'shown'), 'utf8').trim() || null; } catch { return null; } };
export const setReportShown = (dir, id) => write(dir, 'shown', `${id}\n`);
export function reportState(dir) {
  const latest = latestReport(dir), shown = reportShown(dir);
  return { latest, shown, fresh: Boolean(latest) && reportKey(latest) > reportKey(shown) };
}

export function sharePicker(reports, choices, unticked = {}, now = Date.now()) {
  const byName = new Map();
  for (const r of reports) for (const p of Array.isArray(r?.projects) ? r.projects : []) {
    if (!p || typeof p.name !== 'string') continue;
    const k = projectKey(p.name);
    if (!byName.has(k)) byName.set(k, { name: p.name, icon: null, reported: 0, rels: new Map() });
    const P = byName.get(k);
    const t = reportTime(r.id);
    if (t && (!P.reported || t < P.reported)) P.reported = t;
    if (!P.icon && typeof p.about?.icon === 'string' && p.about.icon.startsWith('/')) P.icon = p.about.icon;
    for (const x of Array.isArray(p.releases) ? p.releases : []) {
      const k = x?.tag || '';
      if (!P.rels.has(k)) P.rels.set(k, { tag: x?.tag || null, date: x?.date || null, notes: 0, ripples: new Set() });
      const R = P.rels.get(k);
      if (!R.date && x?.date) R.date = x.date;
      if (!R.notes && Array.isArray(x?.notes)) R.notes = x.notes.length;
      for (const y of Array.isArray(x?.ripples) ? x.ripples : []) if (y?.at) R.ripples.add(y.at);
    }
  }
  const all = [...byName.values()].map((P) => ({ name: P.name, releases: [...P.rels.values()], icon: P.icon, reported: P.reported }));
  const pinned = pins(choices, all), rank = (n) => pinned.indexOf(n) + 1;
  all.sort((a, b) => (rank(a.name) || MAX_PINS + 1) - (rank(b.name) || MAX_PINS + 1) || byRecent(a, b));
  const projects = all.map((P) => {
    const rels = P.releases, tagged = rels.filter((r) => r.tag).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))), pin = rank(P.name);
    return { name: P.name, icon: P.icon, tag: tagged[0]?.tag || null, releases: tagged.length, notes: rels.reduce((s, r) => s + r.notes, 0), ripples: rels.reduce((s, r) => s + r.ripples.size, 0), pin, menu: inMenu({ pin, reported: P.reported, unticked: unticked[projectKey(P.name)] }, now) };
  });
  const sum = (k) => projects.reduce((s, p) => s + p[k], 0);
  return { totals: { releases: sum('releases'), notes: sum('notes'), ripples: sum('ripples') }, max: MAX_PINS, suggested: suggested(choices, all), projects };
}
