import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shareChoices, untickTimes, inMenu, MENU_KEEPS, setShareChoice, pins, suggested, projectsOf, sharePicker, latestReport, reportShown, setReportShown, reportState } from '../collector/share-choices.js';
import { localReports } from '../collector/local-reports.js';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-share-'));
const rip = (at) => ({ at, until: null, rounds: 1, move: 'ask', kind: 'found', mood: null, text: 'x' });
const shipped = { name: 'puddle', about: { icon: '/api/reports/icon/a-1.png' }, releases: [
  { tag: 'v0.1.4', date: '2026-12-10', notes: [{ kind: 'new', text: 'a' }], ripples: [rip('2026-12-09T10:00')] },
  { tag: 'v0.1.5', date: '2026-12-18', notes: [{ kind: 'new', text: 'b' }, { kind: 'fixed', text: 'c' }], ripples: [] },
  { tag: null, date: null, notes: [], ripples: [rip('2026-12-20T10:00')] },
] };
const next = { name: 'admin', releases: [{ tag: null, date: null, notes: [], ripples: [rip('2026-12-20T11:00'), rip('2026-12-20T12:00')] }] };

const old = { name: 'old', releases: [{ tag: 'v1', date: '2025-03-01', notes: [], ripples: [] }] };
const many = (n) => Array.from({ length: n }, (_, i) => ({ name: `p${String(i).padStart(2, '0')}`, releases: [{ tag: 'v1', date: `2026-11-${String(i + 1).padStart(2, '0')}`, notes: [], ripples: [] }] }));

test('with no choices nothing is shared; projects with a tagged release are only suggested, newest first, at most 10', () => {
  assert.deepEqual(pins({}, [next, old, shipped]), []);
  assert.deepEqual(suggested({}, [next, old, shipped]), ['puddle', 'old']);
  assert.deepEqual(suggested({ puddle: 0 }, [next, old, shipped]), [], 'a saved choice ends the suggestion');
  const s = sharePicker([{ projects: [next, old, shipped] }], {});
  assert.deepEqual(s.projects.map((p) => [p.name, p.pin]), [['puddle', 0], ['old', 0], ['admin', 0]]);
  assert.deepEqual(s.suggested, ['puddle', 'old']);
  assert.deepEqual(suggested({}, many(12)), ['p11', 'p10', 'p09', 'p08', 'p07', 'p06', 'p05', 'p04', 'p03', 'p02']);
});

test('the old true/false choices still read: only true is pinned, in current order', () => {
  assert.deepEqual(pins({ puddle: false, admin: true }, [shipped, next, old]), ['admin']);
  assert.deepEqual(pins({ old: true, puddle: true }, [next, old, shipped]), ['puddle', 'old']);
});

test('pins are numbers: next number on pin, later numbers move up on unpin, none past 10', () => {
  const dir = temp(), f = path.join(dir, 'reports', 'share.json'), ps = [shipped, next, old];
  try {
    assert.deepEqual(shareChoices(dir), {});
    fs.mkdirSync(path.join(dir, 'reports'));
    fs.writeFileSync(f, '{"admin":false}');
    assert.deepEqual(setShareChoice(dir, 'puddle', true, ps), { puddle: 1, old: 0, admin: 0 }, 'the first choice shares that project only');
    setShareChoice(dir, 'old', true, ps);
    assert.deepEqual(setShareChoice(dir, 'admin', true, ps), { puddle: 1, old: 2, admin: 3 });
    assert.equal(fs.statSync(f).mode & 0o777, 0o600);
    assert.deepEqual(setShareChoice(dir, 'puddle', false, ps), { puddle: 0, old: 1, admin: 2 });
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { puddle: 0, old: 1, admin: 2 });
    assert.deepEqual(setShareChoice(dir, 'puddle', true, ps), { puddle: 3, old: 1, admin: 2 });
    assert.deepEqual(setShareChoice(dir, 'nobody', true, ps), { puddle: 3, old: 1, admin: 2 });
    for (const n of ['old', 'admin', 'puddle']) setShareChoice(dir, n, false, ps);
    assert.deepEqual(pins(shareChoices(dir), ps), [], 'all unpinned stays unpinned, no default comes back');
    const ten = many(11);
    for (const p of ten) setShareChoice(dir, p.name, true, ten);
    assert.deepEqual(pins(shareChoices(dir), ten), ten.slice(0, 10).map((p) => p.name));
    assert.equal(shareChoices(dir).p10, 0, 'the 11th is not pinned');
    setShareChoice(dir, 'p03', false, ten);
    setShareChoice(dir, 'p10', true, ten);
    assert.deepEqual(Object.values(shareChoices(dir)).filter(Boolean).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(shareChoices(dir).p10, 10);
    fs.writeFileSync(f, '{"puddle":"yes","admin":2,"old":-1}');
    assert.deepEqual(shareChoices(dir), { admin: 2 });
    fs.writeFileSync(f, '{broken');
    assert.deepEqual(shareChoices(dir), {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the picker merges reports: pinned first in pin order, then newest release or work', () => {
  const s = sharePicker([{ projects: [shipped, next] }, { projects: [{ ...shipped, about: null }, old] }], { admin: 1, puddle: 0, old: 0 });
  assert.deepEqual(s.projects, [
    { name: 'admin', icon: null, tag: null, releases: 0, notes: 0, ripples: 2, pin: 1, menu: true },
    { name: 'puddle', icon: '/api/reports/icon/a-1.png', tag: 'v0.1.5', releases: 2, notes: 3, ripples: 2, pin: 0, menu: false },
    { name: 'old', icon: null, tag: 'v1', releases: 1, notes: 0, ripples: 0, pin: 0, menu: false },
  ]);
  assert.deepEqual(s.totals, { releases: 3, notes: 3, ripples: 4 });
  assert.equal(s.max, 10);
  assert.deepEqual(projectsOf([{ projects: [shipped] }, { projects: [shipped, next] }]).map((p) => [p.name, p.releases.length]), [['puddle', 6], ['admin', 1]]);
});

test('the menu keeps an unpinned project for 72 hours after its first report or its untick; a pinned one always', () => {
  const now = Date.parse('2026-12-27T12:00:00Z'), H = 3600_000;
  assert.equal(MENU_KEEPS, 72 * H);
  assert.equal(inMenu({ pin: 0, reported: now - 72 * H + 1 }, now), true);
  assert.equal(inMenu({ pin: 0, reported: now - 72 * H - 1 }, now), false);
  assert.equal(inMenu({ pin: 0, reported: 0, unticked: now - 72 * H + 1 }, now), true);
  assert.equal(inMenu({ pin: 0, reported: 0, unticked: now - 72 * H - 1 }, now), false);
  assert.equal(inMenu({ pin: 0, reported: now + 90 * H }, now), false, 'a time far ahead does not keep it forever');
  assert.equal(inMenu({ pin: 3 }, now), true);
  const reports = [{ id: '20261224T120001Z-2', projects: [next] }, { id: '20261224T115959Z', projects: [shipped] }, { id: '20261224T130000Z', projects: [shipped] }, { id: '20261201T000000Z', projects: [old, { name: 'pinned', releases: [] }] }, { id: 'by-hand', projects: [{ name: 'hand', releases: [] }] }];
  const at = (choices, unticked) => { const s = sharePicker(reports, choices, unticked, now); assert.equal(s.projects.length, 5); assert.deepEqual(s.totals, { releases: 3, notes: 3, ripples: 4 }); return s.projects.filter((p) => p.menu).map((p) => p.name); };
  assert.deepEqual(at({ pinned: 1 }, {}), ['pinned', 'admin'], 'the first report that names it counts; a later one does not bring it back');
  assert.deepEqual(at({ pinned: true, puddle: false }, {}), ['pinned', 'admin'], 'the older choices');
  assert.deepEqual(at({}, { old: now - H }), ['old', 'admin']);
});

test('unticking keeps its time on this Mac; ticking again clears it', () => {
  const dir = temp(), f = path.join(dir, 'reports', 'unticked'), ps = [shipped, next, old, { name: 'My-App', releases: [] }];
  try {
    assert.deepEqual(untickTimes(dir), {});
    setShareChoice(dir, 'puddle', false, ps, 5);
    assert.equal(fs.existsSync(f), false, 'nothing was ticked');
    fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'reports', 'share.json'), '{"puddle":true,"admin":true,"My-App":true}');
    setShareChoice(dir, 'puddle', false, ps, 10);
    setShareChoice(dir, 'My-App', false, ps, 20);
    setShareChoice(dir, 'puddle', false, ps, 30);
    assert.deepEqual(untickTimes(dir), { puddle: 10, 'my app': 20 }, 'only an untick sets it');
    assert.equal(fs.statSync(f).mode & 0o777, 0o600);
    assert.deepEqual(shareChoices(dir), { puddle: 0, admin: 1, old: 0, 'My-App': 0 }, 'the choices keep their shape');
    assert.equal(sharePicker([{ id: '20200101T000000Z', projects: ps }], shareChoices(dir), untickTimes(dir), 20 + MENU_KEEPS).projects.find((p) => p.name === 'My-App').menu, true);
    setShareChoice(dir, 'puddle', true, ps, 40);
    assert.deepEqual(untickTimes(dir), { 'my app': 20 });
    for (const bad of ['{broken', '[1]', 'null', '{"puddle":"yes"}']) { fs.writeFileSync(f, bad); assert.deepEqual(untickTimes(dir), {}); }
    assert.deepEqual(fs.readdirSync(path.join(dir, 'reports')).sort(), ['share.json', 'unticked']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the newest report is found by its time, and stays new until shown', () => {
  const dir = temp(), folder = path.join(dir, 'reports');
  try {
    assert.equal(latestReport(dir), null);
    fs.mkdirSync(folder);
    for (const f of ['20261220T100000Z.json', '20261221T110111Z.json', '20261221T110111Z-2.json', '20261221T110111Z-1.png', 'share.json']) fs.writeFileSync(path.join(folder, f), '{}');
    assert.equal(latestReport(dir), '20261221T110111Z-2');
    assert.deepEqual(reportState(dir), { latest: '20261221T110111Z-2', shown: null, fresh: true });
    setReportShown(dir, '20261221T110111Z-2');
    assert.equal(reportShown(dir), '20261221T110111Z-2');
    assert.equal(reportState(dir).fresh, false);
    fs.rmSync(path.join(folder, '20261221T110111Z-2.json'));
    assert.deepEqual(reportState(dir), { latest: '20261221T110111Z', shown: '20261221T110111Z-2', fresh: false }, 'a deleted report never brings back an older one');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the Share page gets only pinned projects in pin order; other pages get all', () => {
  const dir = temp(), folder = path.join(dir, 'reports');
  try {
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, '20261220T100000Z.json'), JSON.stringify({ range: { from: '2026-12-01', to: '2026-12-20' }, projects: [{ ...shipped, about: null }, next, old] }));
    assert.deepEqual(localReports(dir).projects.map((p) => p.name), ['puddle', 'admin', 'old']);
    assert.deepEqual(localReports(dir, undefined, { share: true }).projects.map((p) => p.name), []);
    const ps = projectsOf([JSON.parse(fs.readFileSync(path.join(folder, '20261220T100000Z.json'), 'utf8'))]);
    setShareChoice(dir, 'old', true, ps);
    setShareChoice(dir, 'admin', true, ps);
    setShareChoice(dir, 'puddle', true, ps);
    assert.deepEqual(localReports(dir, undefined, { share: true }).projects.map((p) => p.name), ['old', 'admin', 'puddle']);
    assert.deepEqual(localReports(dir).projects.map((p) => p.name), ['puddle', 'admin', 'old']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
