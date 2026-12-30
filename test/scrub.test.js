import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOG_WIDTH, SAID, said, scrubLine } from '../collector/scrub.js';
import { tailLog } from '../companion/diagnose.js';
import { makeCloud } from '../companion/cloud.js';

const home = '/Users/pat';

test('no part of a path survives in a log line, with or without spaces and quotes', () => {
  for (const [line, want] of [
    ['read /Users/pat/Client work/Secret Client/x/y.jsonl', 'read <path>'],
    ['mirror: /Users/pat/Client work/Secret Client/x/y.jsonl failed: EIO', 'mirror: <path> failed: EIO'],
    ["ENOENT: no such file or directory, open '/Users/pat/Client work/Pat's Secret/x.js'", "ENOENT: no such file or directory, open '<path>'"],
    ["ENOENT: no such file or directory, stat '/Volumes/Secret Disk/Secret Client'", "ENOENT: no such file or directory, stat '<path>'"],
    ["open 'Secret Client/x y.js' now", "open '<path>' now"],
    ["open '/Users/pat/Client work/Secret Cl", "open '<path>"],
    ['scandir /Users/pat/Secret Client', 'scandir <path>'],
    ['rename /Users/pat/Secret A/b c.txt -> /Users/pat/Secret B/d e.txt', 'rename <path> -> <path>'],
    ['read /Users/pat/Client (Secret) Ltd/a, b.js failed', 'read <path> failed'],
    ['at run (file:///Applications/Secret Dev.app/Contents/personal.js:300:12)', 'at run (<path>:300:12)'],
    ['/Users/pat/Library/CloudStorage/GoogleDrive-pat@secret.com/My Drive/Secret/x', '<path>'],
    ['/Users/patricia/Secret One/x', '<path>'],
    ['~/Secret Client', '<path>'], ['../Secret Client/repo', '<path>'], ['read secret/db.js twice', 'read <path> twice'],
  ]) assert.equal(scrubLine(line, home), want, line);
  for (const line of ['check-in failed: ETIMEDOUT, 12 s after waking', 'read 12/24 and/or v0.3.12', 'mirror: local website said 500']) assert.equal(scrubLine(line, home), line);
  assert.equal(scrubLine(`keys ${'AKIA'}IOSFODNN7EXAMPLE ${'sk'}-ant-api03-abcdefghijkl`, home), 'keys <key> <key>');
});

test('a very long line is scrubbed quickly', () => {
  const began = performance.now();
  for (const s of ['/a b', 'a/', "'/", ' /a/b.c', '~/ ', 'a.']) assert.ok(scrubLine(s.repeat(60_000), home).length <= LOG_WIDTH);
  assert.ok(performance.now() - began < 2000);
});

test('the log sent with a problem report holds no folder names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-tail-')), file = path.join(dir, 'companion.log');
  try {
    fs.writeFileSync(file, "scan: ENOENT, open '/Users/pat/Secret Client/a b.js'\nread /Users/pat/Secret Client/x\n");
    assert.deepEqual(tailLog(file, home), ["scan: ENOENT, open '<path>'", 'read <path>']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('what a helper command printed is cut and scrubbed before it is logged', async () => {
  assert.equal(said('one\n  two /Users/pat/Secret Client/x.js', home), 'one · two <path>');
  assert.equal(said('ab '.repeat(200), home).length, SAID);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-said-')), logs = [];
  try {
    const plugin = path.join(dir, 'plugin');
    fs.writeFileSync(plugin, `echo "cannot write '/Users/pat/Secret Client/settings.json' ${'long '.repeat(100)}" >&2\nexit 1\n`);
    const cloud = makeCloud({ dir, env: { PATH: process.env.PATH, HOME: dir, PUDDLE_PLUGIN_BIN: plugin }, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) }), log: (l) => logs.push(l) });
    await cloud.connect('https://puddle.test', { token: 'jl_abcdefghijklmnopqrstuvwx' });
    fs.writeFileSync(path.join(dir, 'url'), 'https://puddle.test'); fs.writeFileSync(path.join(dir, 'token'), 'jl_abcdefghijklmnopqrstuvwx');
    await cloud.refreshStatusLine();
    await cloud.signOut({ forget: false });
    assert.deepEqual(logs.map((l) => l.split(':')[0]), ['connect failed', 'status line', 'sign out']);
    for (const l of logs) { assert.doesNotMatch(l, /Secret|settings/); assert.ok(l.length <= SAID + 20, `${l.length}`); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
