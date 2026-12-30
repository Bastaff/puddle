import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { chromium } from 'playwright-core';
import { startPersonal } from '../companion/personal.js';
import { freePort } from './port.js';

const read = (f) => fs.readFileSync(new URL(`../collector/public/${f}`, import.meta.url), 'utf8'), plain = (x) => JSON.parse(JSON.stringify(x));
const page = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), document: { readyState: 'loading', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }, URL, URLSearchParams, location: { href: 'http://localhost/', origin: 'http://localhost', search: '' } };
page.globalThis = page; page.window = page;
for (const f of ['colour.js', 'fmt.js', 'faces.js', 'releases.js']) vm.runInNewContext(read(f), page);
const P = page.PuddleReleases;
const layouts = (off = []) => { const c = { PUDDLE_OFF: off }; vm.runInNewContext(read('layout.js'), c); return c.Layout; };
const cells = ([c, r, w, h]) => Array.from({ length: w * h }, (_, i) => `${r + Math.floor(i / w)},${c + (i % w)}`);
const clean = (n) => { const all = n.order.filter((id) => !n.hidden.includes(id)).flatMap((id) => cells(n.pos[id])); assert.equal(new Set(all).size, all.length, 'nothing overlaps'); return all; };

test('a window holds every row that touches it and nothing else', () => {
  const sizes = Array.from({ length: 500 }, (_, i) => 20 + (i * 37) % 60), top = [0]; sizes.forEach((h) => top.push(top.at(-1) + h));
  for (const from of [0, 1, 777, 9000, top.at(-1) - 300]) {
    const [a, b] = P.slice(sizes, from, from + 900), want = sizes.map((_, i) => i).filter((i) => top[i + 1] > from && top[i] < from + 900);
    assert.ok(a <= want[0] && b >= want.at(-1), `from ${from}: covers what is on screen`);
    assert.ok(b - a + 1 <= want.length + 2, `from ${from}: no more than one row spare at each end`);
  }
});

test('the rows a card can take follow its height', () => {
  assert.equal(P.rowsIn(120, 38, 2), 3);
  assert.equal(P.rowsIn(118, 38, 2), 3, 'the last row needs no gap');
  assert.equal(P.rowsIn(117, 38, 2), 2);
  assert.equal(P.rowsIn(0, 38, 2), 0);
});

const now = new Date(2026, 11, 22, 15).getTime();
const ripple = (at, move, rounds, mood = null) => ({ at, move, rounds, mood, text: 'x' });
const data = [
  { name: 'One', color: 1, releases: [{ tag: null, notes: [], ripples: [ripple('2026-12-22T09:00:00', 'design', 1), ripple('2026-12-16T09:00:00', 'design', 7, 'angry')] },
    { tag: 'v2', date: '2026-12-20', notes: [{ kind: 'new', text: 'a' }], ripples: [ripple('2026-12-20T09:00:00', 'plan', 2), ripple('2026-12-15T23:59:00', 'plan', 2)] }] },
  { name: 'Two', color: 2, releases: [{ tag: 'v1', date: '2026-12-20', notes: [], ripples: [ripple('2026-12-20T10:00:00', 'design', 5)] }] },
];
const projects = data.map((p) => ({ name: p.name, colour: p.color, rels: p.releases.map((r) => ({ ...r, by: [] })), by: [] }));

test('the Ripples card counts the picked days only, and splits shipped from unreleased', () => {
  const x = plain(P.pattern(projects, 7, now)), day = (d) => x.slots.find((s) => s.day === d);
  assert.deepEqual([x.n, x.slots.length, x.slots[0].day, x.slots.at(-1).day], [4, 7, '2026-12-16', '2026-12-22']);
  assert.deepEqual(x.moves.map((m) => [m.k, m.n]), [['design', 3], ['plan', 1]]);
  assert.deepEqual(x.rounds, [1, 1, 0, 0, 2]);
  assert.deepEqual(x.moods, [['angry', 1]]);
  assert.equal(x.slots.reduce((a, s) => a + s.by.reduce((b, [, next]) => b + next, 0), 0), 2, 'unreleased');
  assert.deepEqual([day('2026-12-20').n, day('2026-12-20').tags.length], [2, 2]);
  assert.equal(x.slots.reduce((a, s) => a + s.n, 0), x.n, 'the days add up to the headline');
  assert.equal(P.pattern(projects, 30, now).n, 5);
});

test('faces shrink with their count and stop where the rest cue still fits', () => {
  const counts = [38, 30, 21, 20, 17, 17, 13, 12, 9, 4, 2], o = { top: 3.25, least: 1.625, gap: 0.5 };
  for (const width of [12, 16, 24, 34, 60]) {
    const d = P.crowd(counts, width, o), left = counts.length - d.length, used = d.reduce((a, x) => a + x, 0) + 0.5 * (d.length - 1) + (left ? 0.5 + 1.625 * 1.25 : 0);
    assert.ok(used <= width, `${width} rem: everything fits`);
    assert.ok(d.every((x, i) => !i || x <= d[i - 1]) && d.at(-1) >= 1.625);
  }
  assert.equal(P.crowd(counts, 60, o).length, counts.length, 'room for all: no cue');
});

test('one person\'s releases: their notes and ripples only, empty projects gone, colours kept', () => {
  const who = (key) => ({ key, name: key }), at = '2026-12-20T09:00:00';
  const all = P.merge({ people: [who('a'), who('b')], reports: [
    { key: 'a', report: { projects: [{ name: 'One', releases: [{ tag: 'v2', date: '2026-12-20', notes: [{ kind: 'new', text: 'a2' }], ripples: [{ at, text: 'ra' }] }, { tag: 'v1', date: '2026-12-10', notes: [{ kind: 'new', text: 'a1' }], ripples: [] }] }, { name: 'Two', releases: [{ tag: null, notes: [], ripples: [{ at, text: 'r2' }] }] }] } },
    { key: 'b', report: { projects: [{ name: 'One', releases: [{ tag: 'v2', date: '2026-12-20', notes: [{ kind: 'fixed', text: 'b2' }], ripples: [] }] }] } }] });
  const texts = (l) => plain(l.map((pj) => [pj.name, pj.people.map((p) => p.key), pj.rels.map((r) => [r.tag, [...r.notes, ...r.ripples].map((x) => x.text), r.who.map((p) => p.key)])]));
  assert.deepEqual(texts(P.byWho(all, 'b')), [['One', ['b'], [['v2', ['b2'], ['b']]]]]);
  assert.deepEqual(texts(P.byWho(all, 'a')), [['One', ['a'], [['v2', ['a2', 'ra'], ['a']], ['v1', ['a1'], ['a']]]], ['Two', ['a'], [[null, ['r2'], ['a']]]]]);
  assert.deepEqual(texts(P.byWho(all, null)), texts(all)); assert.deepEqual(texts(P.byWho(all, 'nobody')), []);
  assert.deepEqual(plain(P.summary(P.byWho(all, 'a'), false).map((x) => [x.pj.name, x.rel, x.notes, x.rips])), [['One', 2, 2, 1], ['Two', 0, 0, 1]]);
});

const extra = ['ripples', 'releases'], parts = ['projects', 'today', 'when', 'what', 'prompts', 'tokens', 'code', 'models', 'plugins'];
test('Share with Ripples and Releases starts in full rows, whichever cards are shared', () => {
  for (const have of [extra, ['releases'], ['ripples']]) for (let mask = 0; mask < 1 << parts.length; mask++) {
    const n = layouts(parts.filter((_, i) => !(mask & (1 << i)))).normalize({}, 'share', have);
    assert.equal(clean(n).length, 4 * Math.max(...n.order.map((id) => n.pos[id][1] + n.pos[id][3])), `${have} ${mask}`);
  }
});

test('a Share layout saved before these cards takes them under Projects and keeps everything else', () => {
  const L = layouts(), saved = { v: 1, order: ['today', 'when', 'what', 'projects', 'prompts', 'tokens', 'code', 'models', 'plugins'], size: {}, hidden: [],
    pos: { today: [2, 1, 1, 1], when: [1, 2, 1, 1], what: [0, 1, 1, 2], projects: [0, 0, 3, 1], prompts: [0, 3, 1, 1], tokens: [0, 5, 1, 1], code: [1, 4, 2, 1], models: [2, 5, 2, 1], plugins: [0, 6, 2, 1] } };
  const before = plain(L.normalize(saved, 'share')), after = plain(L.normalize(saved, 'share', extra));
  clean(after);
  assert.deepEqual([after.pos.projects, after.pos.ripples, after.pos.releases], [[0, 0, 3, 1], [0, 1, 2, 1], [2, 1, 2, 1]]);
  for (const id of parts.filter((x) => x !== 'projects')) assert.deepEqual(after.pos[id], before.pos[id].map((v, i) => (i === 1 ? v + 1 : v)), id);
  assert.equal(clean(after).length, clean(before).length + 4, 'no new hole');
  const kept = plain(L.whole(after, L.look(L.normalize({}, 'share', extra))));
  assert.deepEqual(plain(L.normalize(kept, 'share', extra)).pos, after.pos, 'and comes back the same');
});

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
test('no report yet: the person\'s own page shows the command to copy, nobody else\'s does', { skip: fs.existsSync(CHROME) ? false : 'Chrome not found', timeout: 120_000 }, async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-howto-')), port = await freePort(), command = { text: '/puddle-report-dev', agents: ['claude-code', 'antigravity'] };
  const me = startPersonal({ home, port, command: () => command }), browser = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(async () => { await browser.close(); me.close(); fs.rmSync(home, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`, context = await browser.newContext({ viewport: { width: 420, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] }), p = await context.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const blank = { person: { user_key: 'u1', name: 'Jonas', flags: [], today: {}, now: {}, mix: {} }, rhythm: {}, tools: [], recent: [], projects: [], projectTime: [], promptTraits: null, tokenMix: null, when: null, daily: [], codeLines: [] };
  await p.route((u) => u.pathname === '/api/person' || u.pathname.startsWith('/api/card/'), (r) => r.fulfill({ json: blank }));
  await p.route('**/api/site-nav', (r) => r.fulfill({ json: { teams: [] } }));
  await p.goto(`${base}/`);
  const card = p.locator('#pv > [data-card="releases"]'), chip = card.locator('.rl-cmd');
  await chip.waitFor();
  assert.equal(await card.innerText().then((x) => x.trim().split(/\s+/).join(' ').toLowerCase()), 'releases /puddle-report-dev', 'its name and the command, nothing else');
  assert.deepEqual(await card.locator('.rl-in i').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label'))), ['Claude Code', 'Antigravity']);
  await chip.click();
  await card.locator('.rl-cmd.done').waitFor();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), '/puddle-report-dev');

  const states = await p.evaluate(async () => {
    const out = {};
    for (const [who, own] of [['own', true], ['other', false]]) for (const id of ['releases', 'ripples']) {
      const sec = Object.assign(document.createElement('section'), { className: 'card cr' }); sec.dataset.card = id; document.body.append(sec);
      if (id === 'releases') PuddleReleases.card(sec, '/api/reports/card', { own }); else PuddleReleases.moves(sec, '/api/reports/card', { own });
      await new Promise((ok) => setTimeout(ok, 300));
      out[`${who} ${id}`] = [sec.hidden, sec.querySelector('.rl-cmd b')?.textContent ?? null, sec.querySelectorAll('h2, .cr-nodata, .cr-big').length]; sec._rl?.stop(); sec.remove();
    }
    return out;
  });
  assert.deepEqual(states, { 'own releases': [false, '/puddle-report-dev', 1], 'own ripples': [false, '/puddle-report-dev', 1], 'other releases': [true, null, 0], 'other ripples': [true, null, 0] });

  fs.mkdirSync(path.join(home, 'reports'), { recursive: true });
  fs.writeFileSync(path.join(home, 'reports', '20261222T100000Z.json'), JSON.stringify({ range: { from: '2026-12-15', to: '2026-12-22' }, projects: [{ name: 'one', releases: [{ tag: 'v1', date: '2026-12-20', notes: [{ kind: 'new', text: 'First' }], ripples: [] }] }] }));
  await p.evaluate(() => dispatchEvent(new Event('focus')));
  await card.locator('.rl-row').waitFor();
  assert.equal(await chip.count(), 0, 'the report takes its place without a reload');
  await card.locator('.rl-row .rl-nm b').click();
  await p.waitForURL((u) => u.pathname === '/releases');
  assert.equal(p.url(), `${base}/releases#p=one`, 'a project opens on the Releases page');
  await p.locator('.rl-page .rl-tree').waitFor();
  assert.equal((await p.locator('.rlp-hero').evaluate((e) => [e.querySelector('.rlp-big').textContent, e.querySelector('.rlp-per').textContent].join(' '))), '1release 8D');
  assert.deepEqual([await p.locator('.rl-page .rl-e > p').allInnerTexts(), await p.locator('.rl-ppl').count()], [['First'], 0]);
  await p.goto(`${base}/`); await card.locator('.cr-go').click();
  await p.waitForURL(`${base}/releases`);
  fs.rmSync(path.join(home, 'reports'), { recursive: true, force: true });
  await p.reload(); await p.locator('.rl-page > .cr-nodata').waitFor();
  assert.equal(await p.locator('main').innerText(), 'No data yet');
  assert.ok((await (await fetch(`${base}/releases`)).text()).includes('src="/releases-page.js?v='), 'releases.html from the app');
  assert.deepEqual(errors, []);
});
