import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeUpdater, appBundle, placeFor, APP_NAME, signedByTeam, TEAM, TEAM_REQUIREMENT } from '../companion/update.js';

const published = (version, built = null) => async (url) => {
  assert.match(url, /\/api\/app\/latest$/);
  return { json: async () => ({ version, built, url: 'https://x/download/mac' }) };
};

test('an update is offered when the published version differs, never from a repo checkout', async () => {
  const u = makeUpdater({ serviceUrl: () => 'https://puddle.example', fetchImpl: published('abc1234'), current: 'abc1234', built: null, bundle: '/Applications/Puddle.app' });
  assert.equal((await u.check()).available, false, 'same version: nothing to do');
  const v = makeUpdater({ serviceUrl: () => 'https://puddle.example', fetchImpl: published('def5678'), current: 'abc1234', built: null, bundle: '/Applications/Puddle.app' });
  const s = await v.check();
  assert.equal(s.available, true);
  assert.equal(s.latest, 'def5678');
  const dev = makeUpdater({ serviceUrl: () => 'https://puddle.example', fetchImpl: published('def5678'), current: null, built: null });
  assert.equal((await dev.check()).available, false, 'no version stamp (development): never offered');
  const loose = makeUpdater({ serviceUrl: () => 'https://puddle.example', fetchImpl: published('def5678'), current: 'abc1234', built: null, bundle: null });
  await loose.check();
  assert.match((await loose.install()).error, /can't update itself/);
});

test('only a newer build is offered, never an older one', async () => {
  const mine = 2_000_000;
  const older = makeUpdater({ serviceUrl: () => 'https://j', fetchImpl: published('old1', 1_000_000), current: 'new1', built: mine, bundle: '/Applications/Puddle.app' });
  assert.equal((await older.check()).available, false);
  const unknown = makeUpdater({ serviceUrl: () => 'https://j', fetchImpl: published('old1'), current: 'new1', built: mine, bundle: '/Applications/Puddle.app' });
  assert.equal((await unknown.check()).available, false, 'a published build without a build time is older than any stamped one');
  const newer = makeUpdater({ serviceUrl: () => 'https://j', fetchImpl: published('new2', 3_000_000), current: 'new1', built: mine, bundle: '/Applications/Puddle.app' });
  assert.equal((await newer.check()).available, true);
});

test('a new app takes the old one\'s place, under its own name', () => {
  assert.equal(placeFor('/Applications/Puddle.app', '/tmp/x/Puddle.app'), '/Applications/Puddle.app');
  assert.equal(placeFor('/Applications/Joule.app', '/tmp/x/Puddle.app'), '/Applications/Puddle.app');
  assert.equal(placeFor('/Users/a/Apps/Joule.app', '/tmp/x/Puddle.app'), '/Users/a/Apps/Puddle.app');
  assert.equal(placeFor('/Applications/Puddle Dev.app', '/tmp/x/Puddle Dev.app'), '/Applications/Puddle Dev.app');
});

test('a download with any other name is refused before anything is replaced', async () => {
  for (const n of ['Puddle$(touch x).app', 'Puddle`id`.app', 'Puddle;id.app', 'Puddle".app', 'Puddle 2.app', 'Puddle.app\n', 'Evil.app']) {
    assert.ok(!APP_NAME.test(n), n);
    assert.throws(() => placeFor('/Applications/Puddle.app', `/tmp/x/${n}`), /isn't named Puddle/);
  }
  const f = fixture({}, 'Puddle$(touch hacked).app');
  try {
    const { u } = updater(f, { teamSigned: async () => true });
    u.state.latest = '2.0.0'; u.state.available = true;
    await assert.rejects(u.stage(), /isn't named Puddle/);
    const s = await u.install();
    assert.match(s.error, /isn't named Puddle/);
    assert.equal(s.status, 'idle');
    assert.equal(fs.readFileSync(path.join(f.bundle, 'Contents/Resources/app/companion/VERSION'), 'utf8').trim(), '1.0.0');
  } finally { f.done(); }
});

test('only a real, settled Puddle.app counts as installable', () => {
  assert.equal(appBundle('/Applications/Puddle.app/Contents/MacOS/node'), '/Applications/Puddle.app');
  assert.equal(appBundle('/private/var/folders/x/AppTranslocation/ABC/d/Puddle.app/Contents/MacOS/node'), null);
  assert.equal(appBundle('/opt/homebrew/bin/node'), null);
});

test("a Puddle signed by Puddle's developer takes only updates signed by them; anything else isn't team-signed", async () => {
  assert.match(TEAM_REQUIREMENT, new RegExp(`leaf\\[subject\\.OU\\] = "${TEAM}"`));
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-adhoc-')) + '/Tiny.app';
  fs.mkdirSync(`${app}/Contents/MacOS`, { recursive: true });
  fs.copyFileSync('/usr/bin/true', `${app}/Contents/MacOS/Tiny`);
  fs.writeFileSync(`${app}/Contents/Info.plist`, '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Tiny</string><key>CFBundleIdentifier</key><string>test.tiny</string></dict></plist>');
  execFileSync('/usr/bin/codesign', ['-s', '-', '--force', app]);
  assert.equal(await signedByTeam(app), false);
  assert.equal(await signedByTeam('/nonexistent.app'), false);
  fs.rmSync(path.dirname(app), { recursive: true, force: true });
});

const tinyApp = (at, { id = 'rip.puddle.mac', version = '2.0.0', built = 3_000_000 } = {}) => {
  fs.mkdirSync(`${at}/Contents/MacOS`, { recursive: true }); fs.mkdirSync(`${at}/Contents/Resources/app/companion`, { recursive: true });
  fs.copyFileSync('/usr/bin/true', `${at}/Contents/MacOS/Tiny`);
  fs.writeFileSync(`${at}/Contents/Info.plist`, `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Tiny</string><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>`);
  fs.writeFileSync(`${at}/Contents/Resources/app/companion/VERSION`, version + '\n');
  if (built != null) fs.writeFileSync(`${at}/Contents/Resources/app/companion/BUILT`, built + '\n');
  execFileSync('/usr/bin/codesign', ['-s', '-', '--force', at]);
  return at;
};
const updateFrom = (download, latest = { version: '2.0.0', built: 3_000_000 }) => {
  const zip = fs.readFileSync(download);
  return async (url) => (/\/api\/app\/latest$/.test(url) ? { json: async () => latest } : { ok: true, status: 200, arrayBuffer: async () => zip });
};
const fixture = (opts, name = 'Puddle.app') => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-upd-')), src = path.join(root, 'src');
  const bundle = tinyApp(path.join(root, 'Applications', 'Puddle.app'), { version: '1.0.0', built: 2_000_000 });
  tinyApp(path.join(src, name), opts);
  const zip = path.join(root, 'download.zip');
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', path.join(src, name), zip]);
  return { root, bundle, zip, done: () => fs.rmSync(root, { recursive: true, force: true }) };
};
const updater = (f, more = {}) => { const lines = []; return { lines, u: makeUpdater({ serviceUrl: () => 'https://j', fetchImpl: updateFrom(f.zip), current: '1.0.0', built: 2_000_000, bundle: f.bundle, log: (l) => lines.push(l), ...more }) }; };

test('a release build installs only downloads signed by Puddle\'s developer, even when its own signature is off', async () => {
  const f = fixture();
  try {
    const { u } = updater(f, { release: true, teamSigned: async () => false });
    u.state.latest = '2.0.0';
    await assert.rejects(u.stage(), /isn't signed by Puddle's developer/);
    for (const [more, why] of [[{ release: false, teamSigned: async () => false }, 'Puddle Dev (ad hoc) still updates from an ad hoc build'], [{ release: true, teamSigned: async () => true }, 'a signed release takes a signed update']]) {
      const { u: ok } = updater(f, more); ok.state.latest = '2.0.0';
      const st = await ok.stage(); fs.rmSync(st.work, { recursive: true, force: true });
      assert.equal(st.version, '2.0.0', why);
    }
  } finally { f.done(); }
});

test('a download that is not newer than the running copy, or is another app, is refused', async () => {
  for (const [opts, why] of [[{ built: 2_000_000 }, /isn't newer/], [{ built: 1_000_000 }, /isn't newer/], [{ built: null }, /isn't newer/], [{ id: 'rip.puddle.mac.dev' }, /rip\.puddle\.mac\.dev, not rip\.puddle\.mac/]]) {
    const f = fixture(opts);
    try {
      const { u } = updater(f, { teamSigned: async () => true });
      u.state.latest = '2.0.0';
      await assert.rejects(u.stage(), why);
      assert.ok(fs.existsSync(f.bundle));
    } finally { f.done(); }
  }
});

test('a copy staged earlier is checked again before it replaces the app; a refusal leaves the app in place', async () => {
  const f = fixture();
  try {
    let trusted = true;
    const { u, lines } = updater(f, { teamSigned: async () => trusted });
    await u.check();
    for (let i = 0; i < 100 && !u.state.staged; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(u.state.staged, true);
    trusted = false;
    const s = await u.install();
    assert.match(s.error, /isn't signed by Puddle's developer/);
    assert.equal(s.status, 'idle'); assert.equal(s.staged, false);
    assert.equal(fs.readFileSync(path.join(f.bundle, 'Contents/Resources/app/companion/VERSION'), 'utf8').trim(), '1.0.0', 'the running app is untouched');
    assert.equal(lines.filter((l) => /Update failed/.test(l)).length, 1, 'one short line in the log');
  } finally { f.done(); }
});
