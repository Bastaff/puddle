import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import reportTool from '../plugin/bin/report.cjs';
import { ICON, IMAGE_FILE, iconProblem } from '../collector/images.js';
import { REPORT_ID, SEND_BYTES, iconsOf, sentReport } from '../collector/report-fields.js';
import { reportKey } from '../collector/share-choices.js';
import { whyOf } from './report.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');

export function makeTeamReports({ dir, cloud, log = () => {}, onError = () => {} }) {
  const folder = path.join(dir, 'reports'), noteFile = path.join(dir, 'reports-sent.json'), known = new Map();
  let busy = false, closed = false;

  function iconOf(small) {
    if (!IMAGE_FILE.test(small?.src)) return null;
    const file = path.join(folder, small.src);
    try { const st = fs.lstatSync(file); if (!st.isFile() || st.size > ICON.bytes) return null; const bytes = fs.readFileSync(file); return iconProblem(bytes) ? null : { file, hash: sha(bytes) }; } catch { return null; }
  }
  function read(id) {
    let raw; try { raw = JSON.parse(fs.readFileSync(path.join(folder, `${id}.json`), 'utf8')); } catch { return null; }
    const files = {}, bare = Array.isArray(raw?.projects) && raw.projects.some((p) => p?.about?.icon && !p.about.iconSmall);
    const projects = Array.isArray(raw?.projects) ? raw.projects.map((p) => {
      const icon = iconOf(p?.about?.iconSmall);
      if (icon) files[icon.hash] = icon.file;
      return p?.about ? { ...p, about: { ...p.about, icon: icon?.hash } } : p;
    }) : null;
    const report = sentReport({ ...raw, projects });
    return report && { report, files, bare };
  }
  function here() {
    let names; try { names = fs.readdirSync(folder); } catch (e) { if (e.code === 'ENOENT') return { ids: [], reports: [] }; throw e; }
    const ids = names.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((id) => REPORT_ID.test(id)).sort((a, b) => reportKey(b).localeCompare(reportKey(a)));
    for (const id of known.keys()) if (!ids.includes(id)) known.delete(id);
    const reports = ids.flatMap((id) => {
      let st; try { st = fs.statSync(path.join(folder, `${id}.json`)); } catch { return []; }
      const stamp = `${st.mtimeMs}|${st.size}`, had = known.get(id);
      if (had?.stamp === stamp) return had.hash ? [{ id, hash: had.hash }] : [];
      const got = read(id), hash = got ? sha(JSON.stringify(got.report)) : null;
      known.set(id, { stamp, hash, files: got?.files || {}, icons: got ? iconsOf(got.report) : [] });
      if (got?.bare) reportTool.heal(dir);
      return hash ? [{ id, hash }] : [];
    });
    return { ids, reports };
  }
  const recall = () => {
    const signIn = cloud.signInKey();
    let n = null; try { n = JSON.parse(fs.readFileSync(noteFile, 'utf8')); } catch {}
    return { signIn, sent: [], refused: {}, ...(n?.signIn === signIn ? n : { sent: Array.isArray(n?.sent) ? n.sent : [] }) };
  };
  const remember = (note) => { const tmp = `${noteFile}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(note), { mode: 0o600 }); fs.renameSync(tmp, noteFile); };
  const failed = (status) => { if (status >= 500) onError('reports', whyOf(status)); return false; };

  async function send(note, body, done) {
    const r = await cloud.sendRelease(body);
    if (r.status === 200) { done(note); remember(note); return true; }
    if (r.status !== 400 && r.status !== 413) return failed(r.status);
    log(`report ${body.id}: refused (${r.status})`); onError('reports', whyOf(r.status));
    if (body.hash) { note.refused[body.id] = body.hash; remember(note); }
    return true;
  }

  async function pass(site) {
    const { ids, reports } = here(), note = recall(), mark = sha(JSON.stringify([ids, reports]));
    if (note.site === site && note.mark === mark) return true;
    const held = await cloud.releases();
    if (held.status !== 200 || !held.data?.reports || !Array.isArray(held.data.icons)) return failed(held.status);
    const has = held.data.reports, missing = reports.filter((r) => has[r.id] !== r.hash && note.refused[r.id] !== r.hash), gone = note.sent.filter((id) => !ids.includes(id));
    note.sent = [...new Set([...note.sent, ...ids.filter((id) => id in has)])];
    for (const id of gone) {
      if (closed) return false;
      if (id in has && !(await send(note, { id, gone: true }, () => {}))) return false;
      note.sent = note.sent.filter((x) => x !== id); remember(note);
    }
    for (const { id, hash } of missing) {
      if (closed) return false;
      const report = read(id)?.report, body = { id, hash, report };
      if (!report || sha(JSON.stringify(report)) !== hash) continue;
      if (!note.sent.includes(id)) { note.sent.push(id); remember(note); }
      if (Buffer.byteLength(JSON.stringify(body)) > SEND_BYTES) { log(`report ${id}: too large to send`); note.refused[id] = hash; remember(note); continue; }
      if (!(await send(note, body, (n) => { delete n.refused[id]; }))) return false;
    }
    const icons = new Map(reports.filter((r) => note.refused[r.id] !== r.hash).flatMap(({ id }) => known.get(id).icons.map((h) => [h, known.get(id).files[h]])));
    for (const h of [...held.data.icons, ...Object.keys(note.refused)]) icons.delete(h);
    let pictures = 0;
    for (const [hash, file] of icons) {
      if (closed) return false;
      let bytes; try { bytes = fs.readFileSync(file); } catch { continue; }
      if (sha(bytes) !== hash) continue;
      const r = await cloud.sendIcon(bytes);
      if (r.status !== 409) pictures++;
      if ([400, 413, 415].includes(r.status)) { log(`icon: refused (${r.status})`); onError('reports', whyOf(r.status)); note.refused[hash] = hash; remember(note); }
      else if (r.status !== 200 && r.status !== 409) return failed(r.status);
    }
    if (missing.length || gone.length || pictures) { log(`reports: ${missing.length} sent, ${gone.length} removed, ${pictures} icons`); return true; }
    remember({ ...note, site, mark });
    return true;
  }

  return {
    async keep(seen) {
      if (busy || closed || !cloud.connected() || !(Number(seen?.teams) > 0) || typeof seen.reports !== 'string') return false;
      busy = true;
      try { return await pass(seen.reports); }
      catch (e) { onError('reports', whyOf(e)); log(`reports: ${e.cause?.code || e.name}`); return false; }
      finally { busy = false; }
    },
    stop() { closed = true; },
  };
}
