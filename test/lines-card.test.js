import { test } from 'node:test';
import assert from 'node:assert/strict';
import linesCard from '../collector/cards/lines.js';

const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('lines per project: what is inside Other comes along, and nothing is lost', async () => {
  const rows = many(9, (i) => ({ user_key: i % 2 ? 'a' : 'b', d: 20_000, session_id: `s${i}`, added: 100 - i, removed: i }));
  let asked = 0;
  const S = { all: async () => { asked++; return rows; } };
  const { codeLines, people } = await linesCard.read(S, { tableOf: () => 't', where: () => ({ sql: '1 = 1', params: [] }), projectOf: (s) => (s === 's8' ? null : `p-${s}`), tz: 0 });
  assert.equal(codeLines.length, 6);
  const other = codeLines.at(-1);
  assert.deepEqual(other.rest.map((x) => x.name), ['p-s5', 'p-s6', 'p-s7', 'Other']);
  assert.equal(other.rest.reduce((a, x) => a + x.added, 0), other.added);
  for (const k of ['added', 'removed']) assert.equal(people.reduce((a, p) => a + p.output[k], 0), codeLines.reduce((a, p) => a + p[k], 0), `${k}: people and projects add up to the same`);
  assert.equal(asked, 1, 'one read gives projects and people');
});

test('lines without a project alone are not a list to open', async () => {
  const S = { all: async () => ([{ user_key: 'a', d: 20_000, session_id: 'a', added: 5, removed: 1 }]) };
  const { codeLines } = await linesCard.read(S, { tableOf: () => 't', where: () => ({ sql: '1 = 1', params: [] }), projectOf: () => null, tz: 0 });
  assert.deepEqual([codeLines[0].name, 'rest' in codeLines[0]], ['Other', false]);
});
