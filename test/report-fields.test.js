import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import reportTool from '../plugin/bin/report.cjs';
import { MOVES, KINDS, MOODS, SEND_BYTES, REPORT_BYTES, sentReport } from '../collector/report-fields.js';
import { ICON, iconProblem } from '../collector/images.js';
import { icon } from './icon.js';
import { makeTeamReports } from '../companion/team-reports.js';

const LINE = 'Had the garden map checked and learned that one missing bed label had hidden all others.';
const ripple = (at = '2026-12-17T14:23', more = {}) => ({ at, until: null, rounds: 1, move: 'investigate', kind: 'found', mood: null, text: LINE, ...more });
const full = () => ({ range: { from: '2026-12-01', to: '2026-12-20', until: '2026-12-20T10:00' }, projects: [{ name: 'garden', about: { what: 'Plans beds', site: 'https://garden.test/app', licence: 'MIT', langs: [{ name: 'Rust', percent: 100 }], soft: ['Tauri'],
  github: { owner: 'pat', repo: 'garden', stars: 1, downloads: 2, releases: 3, private: true }, commits: 4 }, releases: [{ tag: 'v1', date: '2026-12-18', notes: [{ kind: 'new', text: 'Days card' }], ripples: [ripple('2026-12-17T14:23', { until: '2026-12-17T15:00', rounds: 2, mood: 'sorry' })] }] }] });

test('everything the command accepts is sent, the rest is left out', () => {
  assert.deepEqual([MOVES, KINDS, MOODS], [reportTool.MOVES, reportTool.KINDS, reportTool.MOODS]);
  assert.deepEqual(sentReport(reportTool.check(full())), full());
  const more = full(), p = more.projects[0], x = p.releases[0];
  Object.assign(more, { secret: 'x' }); more.range.zone = 'x'; p.path = 'x'; x.commit = 'x'; x.notes[0].file = 'x'; x.ripples[0].prompt = 'x';
  Object.assign(p.about, { icon: 'a.png', iconSmall: { src: 'a.png' }, shots: ['b.png'], shotsMeta: [{}] }); p.about.github.token = 'x'; p.about.langs[0].x = 1;
  assert.deepEqual(sentReport(more), full());
  const pic = full(); pic.projects[0].about.icon = 'b'.repeat(64); assert.equal(sentReport(pic).projects[0].about.icon, 'b'.repeat(64), 'an icon goes as its fingerprint');
  for (const text of ['Opened /Users/pat/garden/main.rs first', 'Wrote to pat@garden.test about it', 'Used sk_abcdefgh12345 there', 'x'.repeat(673), '', 4, null]) {
    const r = full(); r.projects[0].releases[0].notes.push({ kind: 'new', text }); r.projects[0].releases[0].ripples.push(ripple('2026-12-18T10:00', { text })); r.projects[0].about.what = text;
    const s = sentReport(r).projects[0]; assert.deepEqual([s.releases[0].notes.length, s.releases[0].ripples.length, 'what' in s.about], [1, 1, false], String(text).slice(0, 40));
  }
  for (const site of ['https://pat:pw@garden.test/', 'javascript:alert(1)', 'https://garden.test/?token=abc']) { const r = full(); r.projects[0].about.site = site; assert.ok(!('site' in sentReport(r).projects[0].about), site); }
  for (const bad of [null, [], {}, { projects: [] }, { range: { from: 'x', to: 'y' }, projects: [] }, { ...full(), range: { from: '2026-12-20', to: '2026-12-01' } }]) assert.equal(sentReport(bad), null);
});

test('an icon is a small plain png, whatever its name says', () => {
  assert.equal(iconProblem(icon()), null); assert.equal(iconProblem(icon({ side: 128 })), null);
  assert.equal(iconProblem(icon({ side: 129 })), 'wrong size'); assert.equal(iconProblem(icon({ side: 0 })), 'wrong size');
  assert.equal(iconProblem(Buffer.alloc(ICON.bytes + 1)), 'too big');
  for (const x of ['<svg xmlns="http://www.w3.org/2000/svg"/>', '<html><script>', '', 'GIF89a']) assert.equal(iconProblem(Buffer.from(x)), 'not a picture');
  for (const k of ['tEXt', 'eXIf', 'iTXt']) assert.equal(iconProblem(icon({ extra: k })), 'has hidden details');
  assert.equal(iconProblem(icon({ extra: 'acTL' })), 'not a picture');
  assert.equal(iconProblem(Buffer.concat([icon(), Buffer.from('<script>')])), 'has hidden details');
  const b = icon(); for (let n = 0; n < b.length; n++) assert.ok(iconProblem(b.subarray(0, n)), `cut at ${n}`);
});

test('the largest report the command takes still fits', () => {
  const r = full(), base = r.projects[0];
  const long = 'é'.repeat(100);
  r.projects = Array.from({ length: 16 }, (_, i) => ({ ...base, about: undefined, name: `${long.slice(3)}${100 + i}`, releases: [] }));
  let n = 0; while (n < 808) { r.projects[n % 16].releases[0] ??= { tag: null, date: null, notes: [], ripples: [] }; const y = ripple(`2026-12-${String(1 + (n % 20)).padStart(2, '0')}T${String(n % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`); delete y.rounds; delete y.until; delete y.mood; y.text = `${LINE}${'é'.repeat(115)}`; r.projects[n % 16].releases[0].ripples.push(y); n++; }
  const input = Buffer.byteLength(JSON.stringify(r)); assert.ok(input > REPORT_BYTES * 0.8 && input <= REPORT_BYTES, `${input}`);
  const body = Buffer.byteLength(JSON.stringify({ id: '20261220T100000Z-12', hash: 'a'.repeat(64), report: (() => { const s = sentReport(reportTool.check(r)); for (const p of s.projects) p.about = { icon: 'a'.repeat(64) }; return s; })() }));
  assert.equal(sentReport(r).projects.flatMap((p) => p.releases[0].ripples).length, 808);
  assert.ok(body > input && body <= SEND_BYTES, `${body} of ${SEND_BYTES}`);
});

function mac(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-send-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'reports'));
  const site = { teams: 1, held: {}, icons: [], calls: [], fail: null, n: 0, key: 'one' }, errors = [];
  const tag = () => createHash('sha256').update(JSON.stringify([site.teams, site.held, site.icons, site.n])).digest('hex').slice(0, 16);
  const cloud = {
    connected: () => true, signInKey: () => site.key,
    async releases() { site.calls.push('ask'); return site.old ? { status: 404, data: {} } : { status: 200, data: { teams: site.teams, reports: { ...site.held }, icons: [...site.icons] } }; },
    async sendIcon(b) { const f = site.failIcon?.(); if (f instanceof Error) throw f; if (f) return { status: f }; const h = createHash('sha256').update(b).digest('hex'); site.icons.push(h); site.calls.push(`#${h.slice(0, 4)}`); return { status: 200 }; },
    async sendRelease(b) {
      const f = site.fail?.(b); if (f instanceof Error) throw f; if (f) return { status: f, data: {} };
      site.calls.push(b.gone ? `-${b.id}` : `+${b.id}`); site.n++;
      if (b.gone) delete site.held[b.id]; else { site.held[b.id] = b.hash; site.last = b; }
      return site.lost ? (() => { throw Object.assign(new Error('x'), { code: 'ECONNRESET' }); })() : { status: 200, data: {} };
    },
  };
  const make = () => makeTeamReports({ dir, cloud, onError: (k, why) => errors.push(`${k}:${why}`) });
  let m = make();
  return { dir, site, errors, restart: () => { m.stop(); m = make(); }, write: (id, r) => fs.writeFileSync(path.join(dir, 'reports', `${id}.json`), typeof r === 'string' ? r : JSON.stringify(r)), drop: (id) => fs.rmSync(path.join(dir, 'reports', `${id}.json`)),
    async beat() { site.calls = []; await m.keep(site.old ? { teams: site.teams } : { teams: site.teams, reports: tag() }); return site.calls; } };
}
const A = '20261220T100000Z', B = '20261221T100000Z', C = '20261222T100000Z';

test('a Mac sends what the website misses, once, and replaces what changed', async (t) => {
  const m = mac(t); m.write(A, full()); m.write(B, full()); m.write('share', { garden: 1 }); m.write(C, '{"range":');
  m.site.teams = 0; assert.deepEqual(await m.beat(), [], 'no team, nothing sent');
  m.site.teams = 1; m.site.old = true; assert.deepEqual(await m.beat(), [], 'a website that does not know reports');
  m.site.old = false;
  assert.deepEqual(await m.beat(), ['ask', `+${B}`, `+${A}`]);
  assert.deepEqual(Object.keys(m.site.last).sort(), ['hash', 'id', 'report']); assert.deepEqual(m.site.last.report, full());
  assert.deepEqual(await m.beat(), ['ask'], 'checked once'); assert.deepEqual(await m.beat(), []);
  m.restart(); assert.deepEqual(await m.beat(), [], 'a restart sends nothing again');
  const small = full(); small.projects[0].about.iconSmall = { src: 'x.png' }; m.write(B, small);
  assert.deepEqual((await m.beat()).filter((x) => x !== 'ask'), [], 'a picture made smaller is no change');
  const next = full(); next.projects[0].releases[0].notes[0].text = 'Better days card'; m.write(B, next); m.write(C, full());
  assert.deepEqual(await m.beat(), ['ask', `+${C}`, `+${B}`]);
  await m.beat(); m.write(C, '{"range":'); assert.ok(!(await m.beat()).includes(`-${C}`), 'half written is not deleted');
  assert.equal(fs.statSync(path.join(m.dir, 'reports-sent.json')).mode & 0o777, 0o600);
});

test('offline, a lost answer, a quit in between and a refusal', async (t) => {
  const m = mac(t); m.write(A, full()); m.write(B, full());
  m.site.fail = () => Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } });
  assert.deepEqual(await m.beat(), ['ask']); assert.deepEqual(m.errors, ['reports:dns']);
  m.site.fail = null; m.site.lost = true;
  assert.deepEqual(await m.beat(), ['ask', `+${B}`]);
  m.site.lost = false; m.restart();
  assert.deepEqual(await m.beat(), ['ask', `+${A}`], 'the one that arrived is not sent again');
  await m.beat(); m.write(C, full()); m.site.fail = () => 503;
  assert.deepEqual(await m.beat(), ['ask']); assert.equal(m.errors.at(-1), 'reports:http-5xx');
  m.site.fail = () => 429; assert.deepEqual(await m.beat(), ['ask']);
  m.site.fail = () => 400; await m.beat(); m.site.fail = null; await m.beat();
  assert.deepEqual(await m.beat(), [], 'a refused report is not tried again');
  const next = full(); next.projects[0].name = 'orchard'; m.write(C, next);
  assert.deepEqual(await m.beat(), ['ask', `+${C}`], 'until it changes');
});

test('a report deleted on this Mac goes from the website; another Mac\'s stays; a new team gets all', async (t) => {
  const m = mac(t); m.write(A, full()); m.site.held[C] = 'other'; await m.beat(); await m.beat();
  fs.rmSync(path.join(m.dir, 'reports-sent.json')); m.restart(); await m.beat();
  m.drop(A); m.site.key = 'two';
  assert.deepEqual(await m.beat(), ['ask', `-${A}`]); assert.deepEqual(Object.keys(m.site.held), [C]);
  assert.deepEqual(await m.beat(), ['ask']); assert.deepEqual(await m.beat(), []);
  m.write(B, full()); await m.beat(); await m.beat();
  m.site.held[B] = ''; m.site.teams = 2;
  assert.deepEqual(await m.beat(), ['ask', `+${B}`]);
});

test('an icon is sent after its report, once however many reports use it; a bad one never holds the text', async (t) => {
  const m = mac(t), put = (n, b) => fs.writeFileSync(path.join(m.dir, 'reports', n), b), hash = (b) => createHash('sha256').update(b).digest('hex');
  const withIcon = (src) => { const r = full(); r.projects[0].about.icon = 'x.svg'; r.projects[0].about.iconSmall = { src }; return r; };
  const one = icon({ red: 1 }), two = icon({ red: 2 });
  put('a.png', one); put('b.png', one); put('c.png', two); put('bad.png', '<svg onload="x"/>'); put('big.png', Buffer.alloc(ICON.bytes + 1)); fs.symlinkSync(path.join(m.dir, 'reports', 'c.png'), path.join(m.dir, 'reports', 'link.png'));
  m.write(A, withIcon('a.png')); m.write(B, withIcon('b.png'));
  assert.deepEqual(await m.beat(), ['ask', `+${B}`, `+${A}`, `#${hash(one).slice(0, 4)}`]);
  assert.equal(m.site.last.report.projects[0].about.icon, hash(one)); assert.ok(!JSON.stringify(m.site.last).includes('.png'));
  await m.beat(); assert.deepEqual(await m.beat(), []);
  m.site.icons = []; m.site.failIcon = () => Object.assign(new Error('x'), { code: 'ECONNRESET' });
  assert.deepEqual(await m.beat(), ['ask']); m.restart(); m.site.failIcon = null;
  assert.deepEqual(await m.beat(), ['ask', `#${hash(one).slice(0, 4)}`], 'only the icon again');
  for (const [i, src] of ['bad.png', 'big.png', 'link.png', '../a.png', 'none.png'].entries()) {
    const id = `2026122${i + 2}T100000Z`; m.write(id, withIcon(src));
    assert.deepEqual(await m.beat(), ['ask', `+${id}`], src); assert.ok(!('icon' in m.site.last.report.projects[0].about), src);
  }
  await m.beat(); m.write(C, withIcon('c.png')); m.site.failIcon = () => 415;
  assert.deepEqual(await m.beat(), ['ask', `+${C}`], 'the text arrives when the website refuses the icon');
  m.site.failIcon = null; await m.beat(); assert.deepEqual(await m.beat(), [], 'a refused icon is not tried again');
});

test('a text with a path or a key is left out, a tag too, and a link loses its query', () => {
  const sent = (text, tag = 'v1') => { const r = full(); Object.assign(r.projects[0].releases[0], { tag, notes: [{ kind: 'new', text }] }); return sentReport(r).projects[0].releases[0]; };
  const note = (text) => sent(text).notes[0]?.text ?? null;
  for (const text of ['Keeps ~/notes.md open', 'Rewrote collector/db.js today', 'Moved ../client away', 'Rewrote src/.env today', `Used ${'AKIA'}IOSFODNN7EXAMPLE there`, `Used ${'sk'}-ant-api03-abcdefghijkl there`,
    'See https://h.com/ghp_abcdefghijklmnop', 'See https://tok@localhost/x', 'See https://h.com/x?a="ghp_abcdefghijklmnop"', 'Opened C:\\Users\\pat first']) assert.equal(note(text), null, text);
  for (const text of ['Out as v0.3.12', 'From v0.3.11/v0.3.12', 'README.md is new', 'Since 12/24 and/or 24/7', 'See https://h.com/docs/index.html', 'Is it https://h.com/x?', 'React/Vue.js pages', 'On macOS/iOS.', 'Run /puddle-report',
    'https://github.com/acme/app/releases/tag/v0.3.12', 'https://h.com/how-we-made-the-whole-thing-much-faster-with-less-memory']) assert.equal(note(text), text, text);
  assert.equal(note('see https://h.com/x?token=ghp_abcdefghijklmnop'), 'see https://h.com/x');
  assert.equal(note('see https://h.com/x#abc, then go'), 'see https://h.com/x, then go');
  for (const tag of ['/Users/pat/client/x', 'pat@garden.test', 'ghp_abcdefghijklmnop', '~/x']) assert.ok(!sent('Days card', tag).tag, tag);
  assert.equal(sent('Days card', 'v0.3.12-beta.1').tag, 'v0.3.12-beta.1');
  const r = full(); r.projects[0].about.site = 'https://h.com/ghp_abcdefghijklmnop'; assert.ok(!('site' in sentReport(r).projects[0].about));
});
