import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeCloud } from '../companion/cloud.js';
import { placeKind, bundleOf } from '../companion/place.js';

const BIN = fileURLToPath(new URL('../plugin/bin/puddle', import.meta.url));
const plugin = (home, cmd, extra = {}) => execFileSync('sh', [BIN, cmd], { env: { PATH: process.env.PATH, HOME: home, PUDDLE_DIR: path.join(home, '.puddle'), ...extra }, encoding: 'utf8' });

test('where a copy of Puddle runs from: only a permanent place may register anything', () => {
  const home = '/Users/x', o = { home, tmp: '/private/var/folders/ab/T', exists: (p) => !p.includes('gone'), canWrite: (p) => !p.startsWith('/Volumes/Puddle') };
  assert.equal(placeKind('/Applications/Puddle.app', o), 'permanent');
  assert.equal(placeKind('/Users/x/Applications/Puddle.app', o), 'permanent');
  assert.equal(placeKind('/Users/x/Tools/Puddle.app', o), 'permanent');
  assert.equal(placeKind('/Users/x/Downloads/Puddle.app', o), 'temporary');
  assert.equal(placeKind('/Users/x/Downloads/Puddle 2/Puddle.app', o), 'temporary');
  assert.equal(placeKind('/private/var/folders/ab/T/AppTranslocation/1234/d/Puddle.app', o), 'temporary');
  assert.equal(placeKind('/Volumes/Puddle/Puddle.app', o), 'temporary', 'a read-only disk image');
  assert.equal(placeKind('/Volumes/Work/Apps/Puddle.app', o), 'permanent', 'a writable second disk');
  assert.equal(placeKind('/Users/x/.Trash/Puddle.app', o), 'trash');
  assert.equal(placeKind('/Applications/gone/Puddle.app', o), 'gone');
  assert.equal(placeKind(null, o), 'source');
  assert.equal(bundleOf('/Applications/Puddle Dev.app/Contents/MacOS/node'), '/Applications/Puddle Dev.app');
  assert.equal(bundleOf('/usr/local/bin/node'), null);
});

test('off removes what Puddle made: a Codex config it created, and old backups that would bring back stale settings', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-rm-'));
  try {
    fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(path.join(home, '.codex'));
    fs.writeFileSync(path.join(home, '.claude/settings.json'), '{\n  "model": "opus"\n}\n');
    plugin(home, 'connect', { PUDDLE_TOKEN: 'jl_test', PUDDLE_URL: 'http://127.0.0.1:9' });
    assert.ok(fs.existsSync(path.join(home, '.codex/config.toml')), 'connect made a Codex config');
    plugin(home, 'off');
    assert.equal(fs.existsSync(path.join(home, '.codex/config.toml')), false, 'and off takes it away again');
    assert.equal(fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8'), '{\n  "model": "opus"\n}\n');

    fs.writeFileSync(path.join(home, '.puddle/claude-settings.backup'), '{"old":true}');
    fs.writeFileSync(path.join(home, '.puddle/codex-config.backup'), 'old = 1\n');
    plugin(home, 'off');
    assert.deepEqual(fs.readdirSync(path.join(home, '.puddle')).filter((f) => /backup|statusline/.test(f)), [], 'no stale backups left to restore later');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('signing out cancels every key this Mac holds, and keeps them to try again when the website is out of reach', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-so-'));
  try {
    const seen = [];
    const write = () => { fs.writeFileSync(path.join(dir, 'token'), 'jl_aaaaaaaaaaaaaaaaaaaaaaaa'); fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.example'); fs.writeFileSync(path.join(dir, 'keys.json'), JSON.stringify(['jl_bbbbbbbbbbbbbbbbbbbbbbbb'])); };
    write();
    const down = makeCloud({ dir, env: { PUDDLE_DEV: '1' }, fetchImpl: async () => { throw new Error('offline'); } });
    const r1 = await down.signOut();
    assert.equal(r1.revoked, false); assert.equal(r1.ok, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'keys.json'), 'utf8')).sort(), ['jl_aaaaaaaaaaaaaaaaaaaaaaaa', 'jl_bbbbbbbbbbbbbbbbbbbbbbbb'], 'both keys kept for the next try');

    fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.example');
    const up = makeCloud({ dir, env: { PUDDLE_DEV: '1' }, fetchImpl: async (u, o) => { seen.push(o.headers.authorization); return { status: seen.length === 1 ? 200 : 401 }; } });
    const r2 = await up.signOut();
    assert.equal(r2.revoked, true, 'a key the website already forgot counts as cancelled');
    assert.deepEqual(seen.sort(), ['Bearer jl_aaaaaaaaaaaaaaaaaaaaaaaa', 'Bearer jl_bbbbbbbbbbbbbbbbbbbbbbbb']);
    assert.equal(fs.existsSync(path.join(dir, 'keys.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'token')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
