import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const currentVersion = () => { try { return fs.readFileSync(path.join(HERE, 'VERSION'), 'utf8').trim() || null; } catch { return null; } };
export const currentBuilt = () => { try { return Number(fs.readFileSync(path.join(HERE, 'BUILT'), 'utf8').trim()) || null; } catch { return null; } };
export const appBundle = (execPath = process.execPath) => {
  const m = execPath.match(/^(.*\.app)\/Contents\/MacOS\/[^/]+$/);
  return m && !m[1].includes('/AppTranslocation/') ? m[1] : null;
};

export const TEAM = 'QTZU933VL4';
export const TEAM_REQUIREMENT = `=anchor apple generic and certificate leaf[subject.OU] = "${TEAM}"`;
export const signedByTeam = (app) => run('/usr/bin/codesign', ['--verify', '-R', TEAM_REQUIREMENT, app]).then(() => true, () => false);

export const bundleId = (app) => run('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(app, 'Contents/Info.plist')]).then((r) => String(r.stdout).trim() || null, () => null);
export const codeIntact = (app) => run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);

export const APP_NAME = /^(Puddle|Joule)( Dev)?\.app$/;
export const placeFor = (bundle, fresh) => {
  const name = path.basename(fresh);
  if (!APP_NAME.test(name)) throw new Error('the download isn\'t named Puddle: not installed');
  return path.join(path.dirname(bundle), name);
};

export const AUTO_AFTER = 24 * 3600_000;
export function makeUpdater({ serviceUrl, log = () => {}, fetchImpl = fetch, current = currentVersion(), built = currentBuilt(), bundle = appBundle(), dir = null, now = () => Date.now(),
  release = !process.env.PUDDLE_DEV, intact = codeIntact, teamSigned = signedByTeam, idOf = bundleId }) {
  const state = { current, latest: null, available: false, status: 'idle', error: null, checked: null, since: null, staged: false, autoDue: false };
  const seenFile = dir ? path.join(dir, 'update.json') : null;
  const seen = () => { try { return JSON.parse(fs.readFileSync(seenFile, 'utf8')); } catch { return {}; } };
  let staged = null;
  try {
    for (const n of fs.readdirSync(os.tmpdir())) {
      if (!n.startsWith('puddle-update-') && !n.startsWith('joule-update-')) continue;
      const p = path.join(os.tmpdir(), n);
      if (now() - fs.statSync(p).mtimeMs > 10 * 60_000) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch {}
  async function check() {
    const base = serviceUrl();
    if (!base || !current) return state;
    try {
      const r = await fetchImpl(`${base}/api/app/latest`, { signal: AbortSignal.timeout(15_000) });
      const d = await r.json();
      state.latest = d.version || null;
      state.available = Boolean(d.version && d.version !== current && (built ? Number(d.built) > built : true));
      state.checked = Date.now();
      if (state.available && seenFile) {
        const sv = seen();
        if (sv.version !== d.version) { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(seenFile, JSON.stringify({ version: d.version, since: now() })); } catch {} }
        state.since = sv.version === d.version ? sv.since : now();
      }
      state.autoDue = Boolean(state.available && state.since && now() - state.since >= AUTO_AFTER);
      if (state.available && bundle && !staged && state.status === 'idle') stage().catch((e) => log(`update download: ${e.message}`));
    } catch (e) { log(`update check: ${e.message}`); }
    return state;
  }
  async function install() {
    if (!state.available || state.status === 'installing') return state;
    if (!bundle) { state.error = 'This copy of Puddle can\'t update itself. Download the new one from the Get Puddle page.'; return state; }
    state.status = 'installing'; state.error = null;
    let work = null;
    try {
      const st = staged?.version === state.latest && fs.existsSync(staged.app) ? staged : await stage();
      work = st.work;
      if (st === staged) await verify(st.app);
      const fresh = st.app, v = st.version, place = placeFor(bundle, fresh);
      const old = path.join(work, 'old.app');
      fs.renameSync(bundle, old);
      if (place !== bundle && fs.existsSync(place)) fs.renameSync(place, path.join(work, 'other.app'));
      try { await run('/usr/bin/ditto', [fresh, place]); } catch (e) { fs.rmSync(place, { recursive: true, force: true }); fs.renameSync(old, bundle); throw e; }
      log(`updated ${current} → ${v}; restarting`);
      state.status = 'restarting';
      const label = /^[a-z0-9.]+$/.test(process.env.PUDDLE_COLLECTOR_LABEL || '') ? process.env.PUDDLE_COLLECTOR_LABEL : null;
      if (process.env.PUDDLE_COLLECTOR === '1' && label) {
        const uid = process.getuid?.() ?? 0;
        spawn('/bin/sh', ['-c', 'sleep 1; /bin/launchctl kickstart -k "$1"; [ -z "$2" ] || { sleep 2; exec /usr/bin/open "$2"; }', 'sh', `gui/${uid}/${label}`, place !== bundle ? place : ''], { detached: true, stdio: 'ignore' }).unref();
        setTimeout(() => process.exit(0), 300);
      } else {
        spawn('/bin/sh', ['-c', 'sleep 2; exec /usr/bin/open "$1"', 'sh', place], { detached: true, stdio: 'ignore' }).unref();
        setTimeout(() => { try { process.kill(process.ppid, 'SIGTERM'); } catch {} process.exit(0); }, 300);
      }
    } catch (e) {
      state.status = 'idle'; state.error = `Update failed: ${e.message}`; log(state.error);
      if (work) fs.rmSync(work, { recursive: true, force: true });
      staged = null; state.staged = false;
    }
    return state;
  }
  async function verify(app) {
    await intact(app);
    if ((release || (bundle && (await teamSigned(bundle)))) && !(await teamSigned(app))) throw new Error('the download isn\'t signed by Puddle\'s developer: not installed');
    if (bundle) { const want = await idOf(bundle), got = await idOf(app); if (!want || got !== want) throw new Error(`the download is ${got || 'another app'}, not ${want || 'this app'}: not installed`); }
    const read = (f) => { try { return fs.readFileSync(path.join(app, 'Contents/Resources/app/companion', f), 'utf8').trim(); } catch { return null; } };
    const version = read('VERSION'), newBuilt = Number(read('BUILT')) || null;
    if (version !== state.latest) throw new Error(`downloaded version ${version}, expected ${state.latest}`);
    if (built && !(newBuilt > built)) throw new Error(`the download (built ${newBuilt || 'unknown'}) isn't newer than this copy (built ${built}): not installed`);
    return version;
  }
  async function stage() {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-update-'));
    try {
      const r = await fetchImpl(`${serviceUrl()}/download/mac`, { signal: AbortSignal.timeout(10 * 60_000) });
      if (!r.ok) throw new Error(`download failed (${r.status})`);
      const zip = path.join(work, 'download.zip');
      fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
      await run('/usr/bin/ditto', ['-x', '-k', zip, work]);
      const apps = fs.readdirSync(work).filter((f) => f.endsWith('.app'));
      if (apps.length !== 1) throw new Error(`expected one app in the download, found ${apps.length}`);
      const app = path.join(work, apps[0]);
      placeFor(bundle || work, app);
      const version = await verify(app);
      if (staged?.work && staged.work !== work) fs.rmSync(staged.work, { recursive: true, force: true });
      staged = { version, app, work }; state.staged = true;
      return staged;
    } catch (e) { fs.rmSync(work, { recursive: true, force: true }); throw e; }
  }
  return { state, check, install, stage };
}
