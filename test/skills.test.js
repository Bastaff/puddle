import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { keepSkills, removeSkills, makeSkills, reportCommand } from '../companion/skills.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEMPLATE = path.join(ROOT, 'plugin/skills/report/SKILL.md');
const BIN = path.join(ROOT, 'plugin/bin/puddle');
const homeWith = (...dirs) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle skills-'));
  for (const d of dirs) fs.mkdirSync(path.join(home, d), { recursive: true });
  return home;
};
const skill = (home, rel, name = 'puddle-report') => { try { return fs.readFileSync(path.join(home, rel, name, 'SKILL.md'), 'utf8'); } catch { return null; } };
const keep = (home, env = {}, template = TEMPLATE) => keepSkills({ home, env, dir: path.join(home, env.PUDDLE_DEV ? '.puddle-dev' : '.puddle'), bin: BIN, template });

test('writes the command only for agents found on this Mac', () => {
  const home = homeWith('.claude', '.gemini/antigravity');
  try {
    assert.deepEqual(keep(home), ['claude-code', 'antigravity']);
    assert.ok(skill(home, '.claude/skills'));
    assert.ok(skill(home, '.gemini/config/skills'));
    assert.equal(skill(home, '.codex/skills'), null);
    assert.ok(!fs.existsSync(path.join(home, '.codex')));
    assert.deepEqual(keep(home), [], 'unchanged: nothing rewritten');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('the command shown on Me is the one the found agents take', () => {
  const both = homeWith('.claude', '.codex', '.gemini/antigravity'), codex = homeWith('.codex'), none = homeWith();
  try {
    assert.deepEqual(reportCommand({ home: both }), { text: '/puddle-report', agents: ['claude-code', 'antigravity'] });
    assert.deepEqual(reportCommand({ home: both, env: { PUDDLE_DEV: '1' } }).text, '/puddle-report-dev');
    assert.deepEqual(reportCommand({ home: codex }), { text: '$puddle-report', agents: ['codex'] });
    assert.deepEqual(reportCommand({ home: none }), { text: '/puddle-report', agents: [] });
  } finally { for (const h of [both, codex, none]) fs.rmSync(h, { recursive: true, force: true }); }
});

test('the command is named, marked and runs this copy of puddle with its own data folder', () => {
  const home = homeWith('.claude', '.codex');
  try {
    keep(home);
    const claude = skill(home, '.claude/skills'), codex = skill(home, '.codex/skills');
    assert.match(claude, /^---\nname: puddle-report\nmetadata:\n {2}managed-by: puddle\ndescription: /);
    assert.ok(claude.includes(`\`PUDDLE_DIR="${path.join(home, '.puddle')}" "${BIN}" report-last\``));
    assert.ok(claude.includes(`\`PUDDLE_DIR="${path.join(home, '.puddle')}" "${BIN}" report-submit\``));
    assert.ok(!/`puddle report-/.test(claude));
    assert.match(claude, /types \/puddle-report,/);
    assert.match(codex, /types \$puddle-report,/);
    const cmd = claude.match(/`(PUDDLE_DIR=[^`]+ report-last)`/)[1];
    fs.mkdirSync(path.join(home, '.puddle/reports'), { recursive: true });
    fs.writeFileSync(path.join(home, '.puddle/reports/a.json'), JSON.stringify({ range: { to: '2026-12-20' } }));
    assert.equal(execFileSync('sh', ['-c', cmd], { env: { PATH: process.env.PATH, HOME: os.tmpdir() }, encoding: 'utf8' }), '2026-12-20\n', 'the absolute command works from any folder, with a space in the path');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('refreshes a marked copy when the app changes, leaves an unmarked one alone', () => {
  const home = homeWith('.claude', '.codex');
  try {
    keep(home);
    const t2 = path.join(home, 'SKILL.md');
    fs.writeFileSync(t2, fs.readFileSync(TEMPLATE, 'utf8') + '\nNew line.\n');
    fs.mkdirSync(path.join(home, '.codex/skills/puddle-report/notes'), { recursive: true });
    fs.writeFileSync(path.join(home, '.codex/skills/puddle-report/SKILL.md'), '---\nname: puddle-report\n---\nmine\n');
    assert.deepEqual(keep(home, {}, t2), ['claude-code']);
    assert.match(skill(home, '.claude/skills'), /New line\.\n$/);
    assert.equal(skill(home, '.codex/skills'), '---\nname: puddle-report\n---\nmine\n');
    fs.mkdirSync(path.join(home, '.gemini/antigravity'), { recursive: true });
    fs.mkdirSync(path.join(home, '.gemini/config/skills/puddle-report'), { recursive: true });
    assert.deepEqual(keep(home, {}, t2), [], 'a folder of the same name without SKILL.md stays untouched');
    assert.equal(skill(home, '.gemini/config/skills'), null);
    assert.deepEqual(removeSkills({ home }), ['claude-code']);
    assert.equal(skill(home, '.codex/skills'), '---\nname: puddle-report\n---\nmine\n');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('Puddle Dev keeps its own copy beside Puddle\'s, and each removes only its own', () => {
  const home = homeWith('.claude', '.codex');
  try {
    keep(home); keep(home, { PUDDLE_DEV: '1' });
    const dev = skill(home, '.claude/skills', 'puddle-report-dev');
    assert.match(dev, /^---\nname: puddle-report-dev\n/);
    assert.ok(dev.includes(`PUDDLE_DIR="${path.join(home, '.puddle-dev')}"`));
    assert.match(skill(home, '.codex/skills', 'puddle-report-dev'), /types \$puddle-report-dev,/);
    assert.ok(skill(home, '.claude/skills').includes(`PUDDLE_DIR="${path.join(home, '.puddle')}"`));
    assert.deepEqual(removeSkills({ home, env: { PUDDLE_DEV: '1' } }), ['claude-code', 'codex']);
    assert.equal(skill(home, '.claude/skills', 'puddle-report-dev'), null);
    assert.ok(!fs.existsSync(path.join(home, '.claude/skills/puddle-report-dev')));
    assert.ok(skill(home, '.claude/skills') && skill(home, '.codex/skills'));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('honours CLAUDE_CONFIG_DIR and CODEX_HOME', () => {
  const home = homeWith('alt-claude', 'alt-codex');
  try {
    const env = { CLAUDE_CONFIG_DIR: path.join(home, 'alt-claude'), CODEX_HOME: path.join(home, 'alt-codex') };
    assert.deepEqual(keepSkills({ home, env, dir: path.join(home, '.puddle'), bin: BIN, template: TEMPLATE }), ['claude-code', 'codex']);
    assert.ok(skill(home, 'alt-claude/skills') && skill(home, 'alt-codex/skills'));
    assert.deepEqual(removeSkills({ home, env }), ['claude-code', 'codex']);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('the helper stops writing once removed', () => {
  const home = homeWith('.claude');
  try {
    const s = makeSkills({ home, env: { PUDDLE_PLUGIN_BIN: BIN }, dir: path.join(home, '.puddle') });
    assert.deepEqual(s.keep(), ['claude-code']);
    assert.deepEqual(s.remove(), ['claude-code']);
    assert.deepEqual(s.keep(), []);
    assert.equal(skill(home, '.claude/skills'), null);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('puddle off removes Puddle\'s copies only', () => {
  const home = homeWith('.claude', '.codex', '.gemini/antigravity');
  try {
    keep(home); keep(home, { PUDDLE_DEV: '1' });
    fs.mkdirSync(path.join(home, '.gemini/config/skills/other'), { recursive: true });
    fs.writeFileSync(path.join(home, '.gemini/config/skills/other/SKILL.md'), 'x');
    execFileSync('sh', [BIN, 'off'], { env: { PATH: process.env.PATH, HOME: home, PUDDLE_DIR: path.join(home, '.puddle') } });
    for (const rel of ['.claude/skills', '.codex/skills', '.gemini/config/skills']) {
      assert.ok(!fs.existsSync(path.join(home, rel, 'puddle-report')), rel);
      assert.ok(skill(home, rel, 'puddle-report-dev'), rel);
    }
    assert.ok(fs.existsSync(path.join(home, '.gemini/config/skills/other/SKILL.md')));
    execFileSync('sh', [BIN, 'off'], { env: { PATH: process.env.PATH, HOME: home, PUDDLE_DIR: path.join(home, '.puddle-dev') } });
    assert.equal(skill(home, '.claude/skills', 'puddle-report-dev'), null);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
