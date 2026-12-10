import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { watchLocks } from '../collector/lock-watch.js';

const pause = (ms) => { const t = Date.now(); while (Date.now() - t < ms); };

test('a write that holds the database too long is logged with how long and where from; quick ones are not', () => {
  const lines = [], db = watchLocks(new DatabaseSync(':memory:'), { log: (m) => lines.push(m), slowMs: 30, who: 'reader' });
  db.exec('CREATE TABLE t (n INTEGER)');
  db.exec('BEGIN IMMEDIATE'); db.exec('INSERT INTO t VALUES (1)'); db.exec('COMMIT');
  assert.deepEqual(lines, [], 'a quick write says nothing');
  function slowStep() { db.exec('BEGIN IMMEDIATE'); db.exec('INSERT INTO t VALUES (2)'); pause(60); db.exec('COMMIT'); }
  slowStep();
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^reader held the database (\d+) ms after waiting \d+ ms \(.*slowStep/);
  assert.ok(Number(lines[0].match(/held the database (\d+)/)[1]) >= 60);
  db.exec('BEGIN'); pause(60); db.exec('ROLLBACK');
  assert.equal(lines.length, 2, 'a slow write that is undone is logged too');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM t').get().n, 2, 'the writes themselves are untouched');
});

test('the log line holds no SQL and no data, only times and code places', () => {
  const lines = [], db = watchLocks(new DatabaseSync(':memory:'), { log: (m) => lines.push(m), slowMs: 0 });
  db.exec('CREATE TABLE secret_words (w TEXT)');
  db.exec('BEGIN'); db.exec(`INSERT INTO secret_words VALUES ('hunter2')`); pause(5); db.exec('COMMIT');
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /secret_words|hunter2|INSERT|\/Users\//);
});
