import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localIndex, localReports, reportFiles } from '../collector/local-reports.js';

const rel = (tag, n, at) => ({ tag, date: tag && at, notes: Array.from({ length: n }, (_, i) => ({ kind: ['new', 'better', 'fixed'][i % 3], text: `${tag} ${i}` })), ripples: Array.from({ length: n * 2 }, (_, i) => ({ at: `${at}T10:${String(i).padStart(2, '0')}`, move: 'plan', kind: 'found', rounds: 1, text: `r${i}` })) });

test('report files are read once, and again only when one changes; the pages join up to the whole', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-reports-')), at = (f) => path.join(dir, 'reports', f); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(at('')); fs.writeFileSync(at('a.png'), 'x');
  const write = (id, releases) => fs.writeFileSync(at(`${id}.json`), JSON.stringify({ range: { from: '2026-12-01', to: '2026-12-20' }, projects: [{ name: 'one', about: { what: 'It', icon: 'a.png' }, releases }] }));
  write('20261210T100000Z', [rel('v1', 2, '2026-12-02'), rel('v2', 3, '2026-12-05')]); write('20261220T100000Z', [rel('v3', 4, '2026-12-12'), rel(null, 5, '2026-12-19')]);
  const read = t.mock.method(fs, 'readFileSync'), reads = () => read.mock.calls.filter((c) => String(c.arguments[0]).endsWith('Z.json')).length;
  const a = localReports(dir); assert.equal(reads(), 2);
  assert.deepEqual(localReports(dir), a); reportFiles(dir); localIndex(dir).index(); assert.equal(reads(), 2);
  write('20261210T100000Z', [rel('v1', 2, '2026-12-02'), rel('v2', 3, '2026-12-05'), rel('v0', 1, '2026-12-01')]);
  assert.deepEqual([localReports(dir).projects[0].releases.length, reads()], [5, 3], 'only the changed one');

  const x = localIndex(dir, (f, v) => `/i/${v ? 'v' : ''}/${f}`), d = x.index({ first: 2 }), [p] = d.projects;
  assert.deepEqual([p.about, p.all, p.rel, p.n, p.r, p.most, p.latest, p.first, p.last], [{ what: 'It', icon: '/i/v/a.png' }, 5, 4, [7, 5, 3], 30, 15, ['v3', '2026-12-12'], '2026-12-01', '2026-12-19']);
  const tags = p.rels.map((r) => r.tag); for (let next = p.next; next;) { const l = x.list({ project: 'one', after: next, limit: 2 }); tags.push(...l.rels.map((r) => r.tag)); next = l.next; }
  assert.deepEqual(tags, [null, 'v3', 'v2', 'v1', 'v0']);
  const [e] = x.entries({ project: 'one', tags: [''], limit: 4 }).rels, got = [...e.ripples]; assert.equal(e.notes.length, 5);
  for (let next = e.next; next;) { const [m] = x.entries({ project: 'one', tags: [''], after: next, limit: 4 }).rels; assert.deepEqual(m.notes, []); got.push(...m.ripples); next = m.next; }
  assert.deepEqual(got.map((y) => y.text), Array.from({ length: 10 }, (_, i) => `r${i}`));
  fs.rmSync(at('20261220T100000Z.json')); assert.equal(localReports(dir).projects[0].releases.length, 3, 'a deleted one goes');
});
