import fs from 'node:fs';
import path from 'node:path';
import { readJson, exists, cleanTitle, onPath, existing, uniqInstalls, walk, eachRecord } from './util.js';
import { placedFollower } from '../places.js';
import { makeActive } from '../active.js';
import { antigravityConversations } from '../../collector/antigravity-backfill.js';

const read = placedFollower('antigravity', { start: () => ({ active: makeActive() }), pack: (s) => ({ active: s.active.steps() }), open: (x) => ({ active: makeActive(x.active) }) });

const SURFACES = [
  ['antigravity-app', '.gemini/antigravity'],
  ['antigravity-cli', '.gemini/antigravity-cli'],
  ['antigravity-ide', '.gemini/antigravity-ide'],
];

function classifyAntigravity(home, dir, surface) {
  if (surface === 'antigravity-cli') {
    const settings = readJson(path.join(dir, 'settings.json'));
    if (settings?.gcp) return { kind: 'work', id: 'google-gcp', plan: 'Google Cloud', org: null };
    return settings ? { kind: 'personal', id: 'google', plan: 'Google account', org: null } : null;
  }
  const appStorage = readJson(path.join(home, 'Library/Application Support/Antigravity/app_storage.json'));
  if (!appStorage) return null;
  if (appStorage['jetski.onboarding.lastLoginIsGcpTos'] === 'true') return { kind: 'work', id: 'google-gcp', plan: 'Google Cloud', org: null };
  if (appStorage['jetski.onboarding.lastLoginUsername']) return { kind: 'personal', id: 'google', plan: 'Google account', org: null };
  return null;
}

export default {
  id: 'antigravity',
  detect(home, env) {
    const installs = uniqInstalls([
      ...onPath('agy', env).map((p) => ({ kind: 'command line', path: p })),
      ...existing([
        ['desktop app', '/Applications/Antigravity.app'],
        ['desktop app', path.join(home, 'Applications/Antigravity.app')],
      ]),
    ]);
    const homes = SURFACES
      .map(([surface, rel]) => ({ surface, dir: path.join(home, rel) }))
      .filter((x) => exists(x.dir))
      .map(({ surface, dir }) => ({
        dir,
        surface,
        account: classifyAntigravity(home, dir, surface),
        telemetry: null,
      }));
    return { installs, homes, managed: false };
  },
  context: () => ({ extraAccounts: [] }),
  place: (cwd) => (SURFACES.some(([, rel]) => cwd.endsWith('/' + rel)) ? { key: 'chats:antigravity', type: 'chats', label: 'Quick chats in Antigravity' } : null),
  sessions(h, since, ctx) {
    const out = [];
    const summaries = antigravityConversations(h.dir);
    const brainDir = path.join(h.dir, 'brain');
    for (const f of walk(brainDir, (n) => n === 'transcript.jsonl')) {
      if (!f.endsWith(path.join('.system_generated', 'logs', 'transcript.jsonl'))) continue;
      const rel = path.relative(brainDir, f);
      const id = rel.split(path.sep)[0];
      if (!id) continue;
      const meta = summaries.get(id);
      if (meta?.isSubagent) continue;
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (st.mtimeMs < since) { read.logs.delete(f); continue; }
      const s = {
        id,
        tool: 'antigravity',
        account: h.account,
        cwd: meta?.cwd || h.dir,
        active: null,
        surface: h.surface || 'antigravity-app',
        title: meta?.title ? cleanTitle(meta.title) : null,
        titleSource: meta?.title ? 'generated' : null,
      };
      const { s: log, more } = read.read(f, st, (text, log) => eachRecord(text, (r) => {
        const t = Date.parse(r.created_at);
        if (!t) return;
        if (r.type === 'USER_INPUT' || r.type === 'PLANNER_RESPONSE') log.active.add(t);
      }));
      if (more) ctx.more = true;
      s.active = log.active.since(since);
      if (s.cwd && s.active) out.push(s);
    }
    return out;
  },
};
