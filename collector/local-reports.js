import fs from 'node:fs';
import path from 'node:path';
import { shareChoices, pins, projectKey, reportKey, reportTime } from './share-choices.js';
import { pictures } from './images.js';
import { makeReportIndex } from './public/report-index.js';

function open(a) {
  if (a.github?.private !== true) return a;
  const { github, site, ...rest } = a;
  return site == null || /^(https?:\/\/)?(www\.)?github\.com\//i.test(String(site).trim()) ? rest : { ...rest, site };
}

export function lastReport(dir) {
  const folder = path.join(dir, 'reports');
  let names; try { names = fs.readdirSync(folder); } catch (e) { return e.code === 'ENOENT' ? null : undefined; }
  const ids = names.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter(reportKey).sort((a, b) => reportKey(b).localeCompare(reportKey(a)));
  for (const id of ids) try { if (Array.isArray(JSON.parse(fs.readFileSync(path.join(folder, `${id}.json`), 'utf8'))?.projects)) return reportTime(id) || undefined; } catch {}
  return null;
}

export function mergeReports(reports, aboutOf = (a) => a) {
  const byName = new Map();
  let from = null, to = null;
  for (const r of reports) {
    if (!r || !Array.isArray(r.projects)) continue;
    if (r.range?.from && (!from || r.range.from < from)) from = r.range.from;
    if (r.range?.to && (!to || r.range.to > to)) to = r.range.to;
    for (const p of r.projects) {
      if (!p || typeof p.name !== 'string') continue;
      const k = projectKey(p.name);
      if (!byName.has(k)) byName.set(k, { name: p.name, about: null, rels: new Map() });
      const P = byName.get(k);
      if (!P.about && p.about && typeof p.about === 'object') P.about = aboutOf(p.about);
      for (const x of Array.isArray(p.releases) ? p.releases : []) {
        const k = x.tag || '';
        if (!P.rels.has(k)) P.rels.set(k, { tag: x.tag || null, date: x.date || null, notes: null, ripples: new Map() });
        const R = P.rels.get(k);
        if (!R.date && x.date) R.date = x.date;
        if (!R.notes && Array.isArray(x.notes) && x.notes.length) R.notes = x.notes;
        for (const y of Array.isArray(x.ripples) ? x.ripples : []) if (y?.at && !R.ripples.has(y.at)) R.ripples.set(y.at, y);
      }
    }
  }
  const projects = [...byName.values()].map((P) => ({
    name: P.name, ...(P.about ? { about: P.about } : {}),
    releases: [...P.rels.values()].map((R) => ({ tag: R.tag, date: R.date, notes: R.notes || [], ripples: [...R.ripples.values()].sort((a, b) => String(a.at).localeCompare(String(b.at))) })),
  }));
  return { range: from && to ? { from, to } : null, projects };
}

const kept = new Map();
function filesOf(dir) {
  const folder = path.join(dir, 'reports'), had = kept.get(dir), files = new Map();
  let names = []; try { names = fs.readdirSync(folder).filter((f) => /^[\w-]+\.json$/.test(f)).sort().reverse(); } catch {}
  let same = Boolean(had);
  for (const f of names) {
    let stamp; try { const st = fs.statSync(path.join(folder, f)); stamp = `${st.mtimeMs}|${st.size}|${st.ino}`; } catch { continue; }
    const old = had?.files.get(f);
    if (old?.stamp === stamp) { files.set(f, old); continue; }
    let report = null; try { report = JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')); } catch {}
    files.set(f, { stamp, report }); same = false;
  }
  if (same && files.size === had.files.size) return had;
  const now = { files, merged: null, index: null };
  kept.delete(dir); kept.set(dir, now);
  if (kept.size > 4) kept.delete(kept.keys().next().value);
  return now;
}
export const reportFiles = (dir) => [...filesOf(dir).files].flatMap(([f, { report }]) => (report ? [{ id: f.slice(0, -5), report }] : []));
const mergedOf = (x) => (x.merged ||= mergeReports([...x.files.values()].map((f) => f.report)));

function aboutWith(dir, iconUrl, share) {
  const folder = path.join(dir, 'reports');
  const link = (f) => { const st = fs.statSync(path.join(folder, f)); return iconUrl(f, `${Math.round(st.mtimeMs).toString(36)}-${st.size.toString(36)}`); };
  return ({ icon, shots, iconSmall, shotsMeta, ...rest }) => ({ ...(share ? open(rest) : rest), ...pictures({ icon, shots, iconSmall, shotsMeta }, (f) => fs.existsSync(path.join(folder, f)), link) });
}
const dressed = (projects, about) => projects.map((p) => (p.about ? { ...p, about: about(p.about) } : p));

export function localReports(dir, iconUrl = (f) => f, { share = false } = {}) {
  const merged = mergedOf(filesOf(dir)), range = merged.range, projects = dressed(merged.projects, aboutWith(dir, iconUrl, share));
  return { range, projects: share ? pins(shareChoices(dir), projects).map((n) => projects.find((p) => p.name === n)) : projects };
}

export function localIndex(dir, iconUrl = (f) => f) {
  const x = filesOf(dir), { range, projects } = mergedOf(x), all = (x.index ||= makeReportIndex({ range, reports: [{ key: 'me', report: { projects } }] }));
  return { ...all, index: (q) => { const d = q ? all.index(q) : (x.whole ||= all.index()); return { ...d, projects: dressed(d.projects, aboutWith(dir, iconUrl, false)) }; } };
}
