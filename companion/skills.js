import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MARK = 'managed-by: puddle';
const MARKED = /^ {2}managed-by: puddle$/m;
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const quote = (s) => `"${String(s).replace(/["\\$`]/g, '\\$&')}"`;

export const skillName = (env = {}) => (env.PUDDLE_DEV ? 'puddle-report-dev' : 'puddle-report');

export function skillHomes({ home, env = {} }) {
  const claude = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const codex = env.CODEX_HOME || path.join(home, '.codex');
  const gemini = path.join(home, '.gemini');
  return [
    { agent: 'claude-code', found: exists(claude), dir: path.join(claude, 'skills'), typed: '/' },
    { agent: 'codex', found: exists(codex), dir: path.join(codex, 'skills'), typed: '$' },
    { agent: 'antigravity', found: ['antigravity', 'antigravity-cli', 'antigravity-ide'].some((d) => exists(path.join(gemini, d))), dir: path.join(gemini, 'config', 'skills'), typed: '/' },
  ];
}

export function reportCommand({ home, env = {} }) {
  const found = skillHomes({ home, env }).filter((h) => h.found), typed = found.some((h) => h.typed === '/') ? '/' : found[0]?.typed || '/';
  return { text: typed + skillName(env), agents: found.filter((h) => h.typed === typed).map((h) => h.agent) };
}

export function skillText(template, { name, typed, dir, bin }) {
  const run = (cmd) => `\`PUDDLE_DIR=${quote(dir)} ${quote(bin)} ${cmd}\``;
  return template
    .replace(/^name: report$/m, `name: ${name}\nmetadata:\n  ${MARK}`)
    .replaceAll('/puddle:report', typed + name)
    .replaceAll('`puddle report-last`', run('report-last'))
    .replaceAll('`puddle report-submit`', run('report-submit'));
}

export function keepSkills({ home, env = {}, dir, bin, template }) {
  const text = read(template);
  if (!text) return [];
  const name = skillName(env), done = [];
  for (const h of skillHomes({ home, env })) {
    if (!h.found) continue;
    const f = path.join(h.dir, name, 'SKILL.md'), have = read(f);
    const want = skillText(text, { name, typed: h.typed, dir, bin });
    if (have === want || (have != null ? !MARKED.test(have) : exists(path.dirname(f)))) continue;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', want);
    fs.renameSync(f + '.tmp', f);
    done.push(h.agent);
  }
  return done;
}

export function removeSkills({ home, env = {} }) {
  const name = skillName(env), gone = [];
  for (const h of skillHomes({ home, env })) {
    const f = path.join(h.dir, name, 'SKILL.md');
    if (!MARKED.test(read(f) || '')) continue;
    fs.rmSync(f, { force: true });
    try { fs.rmdirSync(path.dirname(f)); } catch {}
    gone.push(h.agent);
  }
  return gone;
}

export function makeSkills({ home, env = {}, dir, log = () => {}, onError = () => {} }) {
  const bin = path.resolve(env.PUDDLE_PLUGIN_BIN || path.join(HERE, '..', 'plugin', 'bin', 'puddle'));
  const template = path.join(bin, '..', '..', 'skills', 'report', 'SKILL.md');
  let off = false;
  return {
    keep() {
      if (off) return [];
      try { const done = keepSkills({ home, env, dir: path.resolve(dir), bin, template }); if (done.length) log(`report command: written for ${done.join(', ')}`); return done; }
      catch (e) { log(`report command: ${e.message}`); onError('skills'); return []; }
    },
    remove() {
      off = true;
      try { return removeSkills({ home, env }); } catch (e) { log(`report command: ${e.message}`); onError('skills'); return []; }
    },
  };
}
