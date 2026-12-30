import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../collector/public/layout.js', import.meta.url), 'utf8');
const load = (off = []) => { const c = { PUDDLE_OFF: off }; vm.runInNewContext(source, c); return c.Layout; };
const Layout = load(), plain = (x) => JSON.parse(JSON.stringify(x));
const cells = ([c, r, w, h]) => { const out = []; for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) out.push(`${y},${x}`); return out; };
const clean = (n) => { const all = n.order.filter((id) => !n.hidden.includes(id)).flatMap((id) => cells(n.pos[id])); assert.equal(new Set(all).size, all.length, 'nothing overlaps'); return all; };

test('resizing on a phone changes only the side that was pulled', () => {
  assert.deepEqual(plain(Layout.resize([1, 0, 3, 1], [2, 1], [2, 2], 2)), [1, 0, 3, 2], 'taller: the desktop width stays');
  assert.deepEqual(plain(Layout.resize([1, 0, 3, 1], [2, 1], [1, 1], 2)), [1, 0, 1, 1], 'narrower: the height stays');
  assert.deepEqual(plain(Layout.resize([3, 4, 1, 1], [1, 1], [2, 1], 2)), [2, 4, 2, 1], 'wider at the right edge moves in, never past the page');
  assert.deepEqual(plain(Layout.resize([0, 0, 4, 1], [1, 1], [2, 1], 2)), [0, 0, 4, 1], 'back to the full phone width keeps a wider desktop card');
});

test('a layout like the starting one is kept as nothing', () => {
  for (const page of ['team', 'person', 'share']) {
    const base = Layout.normalize({}, page), text = Layout.look(base);
    assert.deepEqual(plain(Layout.whole(base, text)), {}, page);
    const moved = Layout.normalize({}, page); moved.hidden.push(moved.order[0]);
    const kept = plain(Layout.whole(moved, text));
    assert.deepEqual(kept.hidden, [moved.order[0]], `${page}: a change is kept`);
    assert.equal(Layout.look(Layout.normalize(kept, page)), Layout.look(moved), `${page}: and comes back the same`);
  }
});

test('cards a page does not have keep their place, size and hidden state through a save', () => {
  const site = plain(Layout.normalize({}, 'person', ['releases']));
  site.hidden = ['releases', 'week']; site.pos.releases = [0, 9, 4, 2]; site.size.releases = 'm';
  const text = Layout.look(Layout.normalize({}, 'person')), app = Layout.normalize(site, 'person');
  assert.ok(!app.order.includes('releases') && !('releases' in app.pos), 'the app shows no such card');
  app.hidden = ['when'];
  const kept = plain(Layout.whole(app, text));
  assert.deepEqual([kept.pos.releases, kept.size.releases, [...kept.hidden].sort()], [[0, 9, 4, 2], 'm', ['releases', 'when']]);
  assert.equal(kept.order.indexOf('releases'), kept.order.indexOf('what') + 1, 'and its place in the order');
  const back = plain(Layout.normalize(kept, 'person', ['releases']));
  assert.deepEqual([back.pos.releases, back.hidden], [[0, 9, 4, 2], ['when', 'releases']]);
  assert.deepEqual(plain(Layout.whole({ ...Layout.normalize({}, 'person'), rest: { order: [], size: {}, pos: {}, hidden: ['releases'] } }, text)), { v: 6, hidden: ['releases'] }, 'after Reset only what is hidden stays');
});

test('Share: a card that is off keeps its size, and the page closes the hole it leaves', () => {
  const saved = plain(Layout.normalize({}, 'share'));
  saved.pos.tokens = [0, 4, 3, 1]; saved.pos.models = [3, 4, 1, 1];
  const off = load(['tokens', 'code']), n = off.normalize(saved, 'share'), all = clean(n);
  assert.equal(all.length, 4 * Math.max(...n.order.map((id) => n.pos[id][1] + n.pos[id][3])), 'every row is full');
  n.hidden.push('plugins');
  const kept = plain(off.whole(n, off.look(off.normalize({}, 'share'))));
  assert.deepEqual([kept.pos.tokens, kept.pos.code], [[0, 4, 3, 1], saved.pos.code], 'sizes of the cards that are off are kept');
  const on = plain(Layout.normalize(saved, 'share'));
  assert.deepEqual(on.pos, saved.pos, 'with every card on, the owner\'s layout is untouched');
  const gap = plain(saved); gap.pos.models = [3, 6, 1, 1];
  assert.deepEqual(plain(Layout.normalize(gap, 'share')).pos, gap.pos, 'and so are the spaces they left themselves');
  const parts = ['projects', 'today', 'when', 'what', 'prompts', 'tokens', 'code', 'models', 'plugins'];
  for (let mask = 1; mask < 1 << parts.length; mask++) {
    const L = load(parts.filter((_, i) => !(mask & (1 << i)))), m = L.normalize(saved, 'share');
    assert.equal(clean(m).length, 4 * Math.max(...m.order.map((id) => m.pos[id][1] + m.pos[id][3])), `cards ${mask}: every row is full`);
  }
});

test('a saved size the card cannot take becomes the nearest it can', () => {
  const pos = plain(Layout.normalize({}, 'team')).pos;
  const n = Layout.normalize({ v: 8, pos: { ...pos, people: [3, 0, 1, 1], map: [0, 9, 2, 2] } }, 'team');
  assert.deepEqual(plain(n.pos.people), [2, 0, 2, 1]);
  assert.ok(n.pos.map[2] === 1 || n.pos.map[3] === 1, 'Where has no L');
  clean(n);
});

test('old project slots become a card at least one row wide', () => {
  const base = plain(Layout.normalize({}, 'share')), { projects, ...pos } = base.pos;
  const one = Layout.normalize({ v: 1, order: ['pja', ...base.order.filter((x) => x !== 'projects')], pos: { ...pos, pja: [2, 0, 1, 1] } }, 'share');
  assert.deepEqual(plain(one.pos.projects), [0, 0, 4, 1]);
  const block = { pja: [0, 0, 2, 1], pjb: [2, 0, 2, 1], pjc: [0, 1, 4, 1] };
  const all = Layout.normalize({ v: 1, order: Object.keys(block), pos: { ...Object.fromEntries(Object.entries(pos).map(([k, p]) => [k, [p[0], p[1] + 1, p[2], p[3]]])), ...block } }, 'share');
  assert.deepEqual(plain(all.pos.projects), [0, 0, 4, 2], 'a full block keeps its size');
  clean(one); clean(all);
});

test('undo goes back one step at a time, in order, to where arranging began', () => {
  const s = Layout.steps(), a = { pos: { x: [0, 0, 1, 1] } };
  s.add(a); a.pos.x[0] = 3; s.add(a); a.pos.x[0] = 1;
  assert.equal(s.length, 2);
  assert.deepEqual(plain([s.back(), s.back(), s.back()]), [{ pos: { x: [3, 0, 1, 1] } }, { pos: { x: [0, 0, 1, 1] } }, null], 'each step as it was, whatever changed after');
  s.add(a); s.map((x) => ({ ...x, seen: true })); assert.equal(s.back().seen, true);
  s.add(a); s.clear(); assert.equal(s.length, 0);
});

test('a card shown shorter than it was saved gets its height back, pushing the ones below down', () => {
  const pos = { a: [0, 0, 2, 1], b: [0, 1, 2, 1], c: [2, 0, 2, 2] };
  assert.deepEqual(plain(Layout.grown(pos, ['a', 'b', 'c'], { a: 2 })), { a: [0, 0, 2, 2], b: [0, 2, 2, 1], c: [2, 0, 2, 2] });
  assert.deepEqual(plain(Layout.grown(pos, ['b', 'c'], { a: 2 })).b, [0, 1, 2, 1], 'a hidden card pushes nothing');
});

test('scrolling at an edge starts slowly and is fastest at the edge itself', () => {
  assert.equal(Layout.pull(400, 50, 800, 64), 0);
  assert.deepEqual([Layout.pull(50, 50, 800, 64), Layout.pull(800, 50, 800, 64), Layout.pull(900, 50, 800, 64)], [-1, 1, 1]);
  assert.ok(Layout.pull(790, 50, 800, 64) > Layout.pull(760, 50, 800, 64) && Layout.pull(760, 50, 800, 64) > 0);
});
