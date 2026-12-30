import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../plugin/bin/puddle', import.meta.url));
const run = (home, cmd, extra = {}) => execFileSync('sh', [BIN, cmd], { env: { PATH: process.env.PATH, HOME: home, PUDDLE_DIR: path.join(home, '.puddle'), ...extra }, encoding: 'utf8' });
const setup = () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-off-'));
  fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.claude/settings.json'), '{\n  "model": "opus",\n  "statusLine": { "type": "command", "command": "echo mine" }\n}\n');
  fs.writeFileSync(path.join(home, '.codex/config.toml'), 'model = "gpt-5"\n');
  return home;
};
const files = (home) => [fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8'), fs.readFileSync(path.join(home, '.codex/config.toml'), 'utf8')];

test('connect, then off: both files byte for byte as before (your own status line back)', () => {
  const home = setup(), before = files(home);
  try {
    run(home, 'connect', { PUDDLE_TOKEN: 'jl_test', PUDDLE_URL: 'http://127.0.0.1:9' });
    const [claude, codex] = files(home);
    assert.match(claude, /"PUDDLE"/); assert.match(codex, /# >>> puddle/);
    run(home, 'off');
    assert.deepEqual(files(home), before);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('off on a Mac that never connected changes nothing, not even the spacing', () => {
  const home = setup(), before = files(home);
  try { run(home, 'off'); assert.deepEqual(files(home), before); } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('connect through the Mac: agents send to Puddle on this Mac with a local key, never the website key', async () => {
  const { agentConnections } = await import('../companion/connections.js');
  const home = setup();
  try {
    run(home, 'connect', { PUDDLE_TOKEN: 'jl_websitekey', PUDDLE_URL: 'https://puddle.example', PUDDLE_INGEST: 'http://127.0.0.1:4600', PUDDLE_INGEST_TOKEN: 'pl_localkey' });
    const [claude, codex] = files(home), env = JSON.parse(claude).env;
    assert.equal(env.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://127.0.0.1:4600');
    assert.equal(env.OTEL_EXPORTER_OTLP_HEADERS, 'Authorization=Bearer pl_localkey');
    assert.match(codex, /endpoint = "http:\/\/127\.0\.0\.1:4600\/v1\/logs"/); assert.match(codex, /Bearer pl_localkey/);
    assert.ok(!claude.includes('jl_websitekey') && !codex.includes('jl_websitekey'), 'the website key stays out of the agents\' files');
    assert.deepEqual(agentConnections({ home, token: 'pl_localkey', url: 'http://127.0.0.1:4600' }), { 'claude-code': 'connected', codex: 'connected' });
    run(home, 'connect', { PUDDLE_TOKEN: 'jl_websitekey', PUDDLE_URL: 'https://puddle.example' });
    assert.deepEqual(agentConnections({ home, token: 'pl_localkey', url: 'http://127.0.0.1:4600' }), { 'claude-code': 'stale', codex: 'stale' }, 'a Mac still sending to the website: stale, so Puddle reconnects it by itself');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

const ON = { PUDDLE_TOKEN: 'jl_test', PUDDLE_URL: 'http://127.0.0.1:9' };
const mode = (f) => fs.statSync(f).mode & 0o777;

test('Codex tables written inside Puddle\'s marks survive connect and off, with or without the end mark', () => {
  const theirs = '\n[mcp_servers.foo]\ncommand = "echo"\n\n[features]\nmemories = true\n', END = '# <<< puddle <<<\n';
  for (const last of [END, '']) for (const again of [true, false]) {
    const home = setup(), file = path.join(home, '.codex/config.toml');
    try {
      run(home, 'connect', ON);
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(END, 'environment = "prod"\n' + theirs + last));
      if (again) run(home, 'connect', ON);
      run(home, 'off');
      const left = fs.readFileSync(file, 'utf8');
      assert.equal(left, 'model = "gpt-5"\n' + theirs + '[otel]\nenvironment = "prod"\n');
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
  }
});

test('an exporter of theirs is left alone: as its own table, or put inside Puddle\'s marks', () => {
  const home = setup(), file = path.join(home, '.codex/config.toml');
  try {
    const own = '[otel.exporter.otlp-http]\nendpoint = "https://their.collector"\n';
    fs.writeFileSync(file, own);
    assert.match(run(home, 'connect', ON), /Codex: skipped/);
    assert.equal(fs.readFileSync(file, 'utf8'), own);
    fs.writeFileSync(file, 'model = "gpt-5"\n');
    run(home, 'connect', ON);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^exporter.*$/m, 'exporter = "none"'));
    assert.match(run(home, 'connect', ON), /Codex: skipped/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'model = "gpt-5"\n[otel]\nexporter = "none"\nlog_user_prompt = false\n');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('links stay links, files keep their mode, and what Puddle writes is readable only by the person', () => {
  const home = setup(), dot = path.join(home, 'dotfiles');
  try {
    fs.mkdirSync(dot);
    const kept = { '.claude/settings.json': 0o600, '.codex/config.toml': 0o640 };
    for (const [f, m] of Object.entries(kept)) {
      const real = path.join(dot, path.basename(f));
      fs.renameSync(path.join(home, f), real); fs.chmodSync(real, m);
      fs.symlinkSync(path.join('..', 'dotfiles', path.basename(f)), path.join(home, f));
    }
    const before = files(home);
    const check = (when) => { for (const [f, m] of Object.entries(kept)) { assert.ok(fs.lstatSync(path.join(home, f)).isSymbolicLink(), `${when}: ${f} still a link`); assert.equal(mode(path.join(home, f)), m, `${when}: ${f}`); } };
    run(home, 'connect', ON); check('connect');
    run(home, 'connect', { ...ON, PUDDLE_TOKEN: 'jl_other' }); check('connect again');
    for (const f of fs.readdirSync(path.join(home, '.puddle')).filter((f) => f !== 'statusline.sh')) assert.equal(mode(path.join(home, '.puddle', f)), 0o600, f);
    assert.deepEqual(fs.readdirSync(dot).sort(), ['config.toml', 'settings.json'], 'no temporary files left');
    run(home, 'off'); check('off');
    assert.deepEqual(files(home), before);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('files Puddle creates for an agent are readable only by the person', () => {
  const home = setup();
  try {
    fs.rmSync(path.join(home, '.claude/settings.json')); fs.rmSync(path.join(home, '.codex/config.toml'));
    run(home, 'connect', ON);
    assert.deepEqual([mode(path.join(home, '.claude/settings.json')), mode(path.join(home, '.codex/config.toml'))], [0o600, 0o600]);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('Claude Code\'s own telemetry values come back on off, whatever else changed in the file', () => {
  const mine = { OTEL_METRICS_EXPORTER: 'prometheus', OTEL_LOG_USER_PROMPTS: '1', OTEL_LOG_TOOL_DETAILS: '1', OTEL_LOG_RAW_API_BODIES: 'file:/tmp/x', OTEL_TRACES_EXPORTER: 'console', MY_VAR: 'a' };
  for (const older of [false, true]) {
    const home = setup(), file = path.join(home, '.claude/settings.json');
    try {
      fs.writeFileSync(file, JSON.stringify({ env: mine }));
      run(home, 'connect', ON);
      const on = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(on.env.OTEL_METRICS_EXPORTER, 'otlp'); assert.equal(on.env.OTEL_LOG_USER_PROMPTS, '0');
      for (const k of ['OTEL_LOG_TOOL_DETAILS', 'OTEL_LOG_RAW_API_BODIES']) assert.equal(on.env[k], undefined, `${k}: off while connected`);
      assert.equal(on.env.OTEL_TRACES_EXPORTER, 'console', 'not Puddle\'s, untouched');
      if (older) { fs.rmSync(path.join(home, '.puddle/claude-settings.backup.env')); on.env.OTEL_LOG_TOOL_DETAILS = '1'; on.env.OTEL_LOG_RAW_API_BODIES = 'file:/tmp/x'; }
      on.model = 'sonnet'; on.env.MY_VAR = 'b'; on.env.NEW_VAR = 'c';
      fs.writeFileSync(file, JSON.stringify(on));
      if (!older) run(home, 'connect', { ...ON, PUDDLE_TOKEN: 'jl_other' });
      run(home, 'off');
      assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { env: { ...mine, MY_VAR: 'b', NEW_VAR: 'c' }, model: 'sonnet' }, older ? 'connected by an older Puddle' : 'connected by this one');
      assert.deepEqual(fs.readdirSync(path.join(home, '.puddle')).filter((f) => /backup/.test(f)), []);
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
  }
});
