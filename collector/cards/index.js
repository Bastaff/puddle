import { createHash } from 'node:crypto';
import { QUARTER, bucketRuns } from '../rollup.js';
import { workReady } from '../worktable.js';
import tokens from './tokens.js';
import totals from './totals.js';
import models from './models.js';
import features from './features.js';
import clients from './clients.js';
import { time, rhythmCard } from './time.js';
import presence from './presence.js';
import tools from './tools.js';
import errors from './errors.js';
import context from './context.js';
import prompts from './prompts.js';
import lines from './lines.js';
import limits from './limits.js';
import flags from './flags.js';
import peopleCard from './people.js';
import work from './work.js';
import worktools from './worktools.js';
import subagents from './subagents.js';

export const CARDS = [tokens, totals, models, features, clients, presence, tools, errors, context, prompts, lines];
export const WORK_CARDS = [worktools, subagents];
const KEPT = [...CARDS, ...WORK_CARDS];
export const CARD_SIG = createHash('sha1').update(KEPT.map((c) => `${c.name}${c.version}`).join(',')).digest('hex').slice(0, 8);
export const READERS = [...CARDS, time, rhythmCard, limits, flags, peopleCard, work];
export const cardByName = new Map(KEPT.map((c) => [c.name, c]));
const readerByName = new Map(READERS.map((c) => [c.name, c]));

const KEY = { user_key: 'TEXT', session_id: 'TEXT', bucket: 'BIG' };
const TYPE = { sqlite: { BIG: 'INTEGER', REAL: 'REAL', TEXT: 'TEXT' }, pg: { BIG: 'BIGINT', REAL: 'DOUBLE PRECISION', TEXT: 'TEXT' } };
export const tableOf = (card, v = card.version) => `card_${card.name}_v${v}`;
const colsOf = (card) => ({ ...KEY, ...card.columns });

export function cardSchema(dialect, card) {
  const t = tableOf(card), cols = colsOf(card);
  return `CREATE TABLE IF NOT EXISTS ${t} (${Object.entries(cols).map(([k, ty]) => `${k} ${TYPE[dialect][ty]}`).join(', ')});
CREATE INDEX IF NOT EXISTS ${t}_key ON ${t} (session_id, bucket);
CREATE INDEX IF NOT EXISTS ${t}_user ON ${t} (user_key, bucket);${(card.indexes || []).map((c) => `\nCREATE INDEX IF NOT EXISTS ${t}_${c} ON ${t} (${c});`).join('')}`;
}

const STATE = `CREATE TABLE IF NOT EXISTS card_state (name TEXT PRIMARY KEY, version INTEGER, ready INTEGER, cursor BIGINT)`;
const BUILDING = 2;
const ours = (r) => cardByName.get(r.name)?.version === Number(r.version);
const DAY = 86_400_000;

const attrs = (e) => { try { return JSON.parse(e.attrs_json || '{}') || {}; } catch { return {}; } };
const prep = (e) => ({ ...e, ts: Number(e.ts), a: attrs(e) });
const keyOf = (e) => { const b = e.ts - (e.ts % QUARTER); return e.session_id != null ? `s\u0000${e.session_id}\u0000${b}` : `u\u0000${e.user_key ?? ''}\u0000${b}`; };
const kKey = (k) => (k.session_id != null ? `s\u0000${k.session_id}\u0000${k.bucket}` : `u\u0000${k.user_key ?? ''}\u0000${k.bucket}`);

function ownersOf(events, by) {
  const m = new Map();
  for (const e of events) if (e.user_key != null && !m.has(by(e))) m.set(by(e), e.user_key);
  return m;
}

function groupByKey(events) {
  const list = events.map(prep), owner = ownersOf(list, keyOf), m = new Map();
  for (const e of list) {
    const at = keyOf(e), user = e.user_key ?? owner.get(at) ?? null, k = `${at}\u0000${user ?? ''}`;
    const g = m.get(k) || m.set(k, { at, k: { session_id: e.session_id ?? null, user_key: user, bucket: e.ts - (e.ts % QUARTER) }, events: [] }).get(k);
    g.events.push(e);
  }
  return [...m.values()];
}

function rowsFor(card, groups) {
  const out = [];
  for (const { k, events } of groups) {
    if (!events.length) continue;
    const base = { user_key: k.user_key, session_id: k.session_id, bucket: k.bucket };
    for (const r of card.fold(events, base)) out.push({ ...base, ...r });
  }
  return out;
}

async function writeRows(S, card, rows) {
  const t = tableOf(card), cols = Object.keys(colsOf(card)), per = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const part = rows.slice(i, i + per);
    await S.run(`INSERT INTO ${t} (${cols.join(', ')}) VALUES ${part.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')}`, part.flatMap((r) => cols.map((x) => r[x] ?? null)));
  }
}

const isNot = (S) => (S.dialect === 'pg' ? 'IS NOT DISTINCT FROM' : 'IS');

export async function setupCards(S) {
  await S.exec(STATE);
  for (const c of KEPT) for (const stmt of cardSchema(S.dialect, c).split(';').map((x) => x.trim()).filter(Boolean)) await S.exec(stmt);
  const st = new Map((await S.all(`SELECT name, version, ready FROM card_state`)).map((r) => [r.name, r]));
  for (const c of KEPT) {
    const s = st.get(c.name);
    if (!s || Number(s.version) !== c.version) await S.run(`INSERT INTO card_state (name, version, ready, cursor) VALUES (?, ?, ${BUILDING}, 0) ON CONFLICT(name) DO UPDATE SET version = excluded.version, ready = ${BUILDING}, cursor = 0`, [c.name, c.version]);
    else if (Number(s.ready) === 0) await S.run(`UPDATE card_state SET ready = ${BUILDING} WHERE name = ? AND version = ? AND ready = 0`, [c.name, c.version]);
  }
}

export async function refreshCards(S, keys, cards = KEPT, touched = null) {
  for (let i = 0; i < keys.length; i += 200) {
    const part = keys.slice(i, i + 200), want = new Set(part.map(kKey));
    const ses = part.filter((k) => k.session_id != null), usr = part.filter((k) => k.session_id == null);
    const events = [];
    for (const r of bucketRuns(ses)) events.push(...await S.all(`SELECT * FROM events WHERE session_id = ? AND ts >= ? AND ts < ? ORDER BY ts, id`, [r.sid, r.from, r.to]));
    for (const k of usr) events.push(...await S.all(`SELECT * FROM events WHERE session_id IS NULL AND user_key ${isNot(S)} ? AND ts >= ? AND ts < ? ORDER BY ts, id`, [k.user_key, k.bucket, k.bucket + QUARTER]));
    const groups = groupByKey(events).filter((g) => want.has(g.at));
    const del = part.map((k) => (k.session_id != null ? '(session_id = ? AND bucket = ?)' : `(session_id IS NULL AND user_key ${isNot(S)} ? AND bucket = ?)`)).join(' OR ');
    const dp = part.flatMap((k) => [k.session_id ?? k.user_key, k.bucket]);
    for (const c of cards.filter((x) => !x.grain)) {
      await dropRows(S, c, del, dp, touched);
      const rows = rowsFor(c, groups);
      await writeRows(S, c, rows);
      if (touched) for (const r of rows) touched.push([r.user_key, r.bucket]);
    }
    const byPrompt = cards.filter((x) => x.grain === 'prompt');
    if (byPrompt.length) await refreshPrompts(S, [...new Set(events.map((e) => e.prompt_id).filter((x) => x != null))], byPrompt, touched);
  }
}

async function dropRows(S, card, where, params, touched) {
  if (!touched) return S.run(`DELETE FROM ${tableOf(card)} WHERE ${where}`, params);
  for (const r of await S.all(`DELETE FROM ${tableOf(card)} WHERE ${where} RETURNING user_key, bucket`, params)) touched.push([r.user_key, Number(r.bucket)]);
}

export async function refreshPrompts(S, pids, cards, touched = null) {
  for (let i = 0; i < pids.length; i += 300) {
    const part = pids.slice(i, i + 300), ph = part.map(() => '?').join(', ');
    const events = (await S.all(`SELECT * FROM events WHERE prompt_id IN (${ph}) ORDER BY ts, id`, part)).map(prep);
    const owner = ownersOf([...events.filter((e) => e.name === 'user_prompt'), ...events], (e) => e.prompt_id), by = new Map();
    for (const e of events) {
      const user = e.user_key ?? owner.get(e.prompt_id) ?? null, k = JSON.stringify([e.prompt_id, user]);
      (by.get(k) || by.set(k, { pid: e.prompt_id, user, list: [] }).get(k)).list.push(e);
    }
    const sids = [...new Set(events.map((e) => e.session_id).filter((x) => x != null))], asks = new Map();
    for (let j = 0; j < sids.length; j += 300) {
      const sp = sids.slice(j, j + 300);
      for (const r of await S.all(`SELECT session_id, user_key, ts FROM events WHERE session_id IN (${sp.map(() => '?').join(', ')}) AND name = 'user_prompt' ORDER BY ts`, sp)) (asks.get(r.session_id) || asks.set(r.session_id, []).get(r.session_id)).push([Number(r.ts), r.user_key]);
    }
    const prevOf = (sid, user, t) => { let p = null; for (const [x, u] of asks.get(sid) || []) { if (x >= t) break; if (u == null || user == null || u === user) p = x; } return p; };
    for (const c of cards) {
      await dropRows(S, c, `prompt_id IN (${ph})`, part, touched);
      const rows = [];
      for (const { pid, user, list } of by.values()) {
        const up = list.find((e) => e.name === 'user_prompt') || list[0];
        const base = { prompt_id: pid, user_key: user, session_id: up.session_id ?? null, bucket: up.ts - (up.ts % QUARTER) };
        for (const r of c.fold(list, { ...base, prev_ts: up.name === 'user_prompt' ? prevOf(up.session_id, user, up.ts) : null })) rows.push({ ...base, ...r });
      }
      await writeRows(S, c, rows);
      if (touched) for (const r of rows) touched.push([r.user_key, r.bucket]);
    }
  }
}

const olderTables = async (S) => (await S.all(S.dialect === 'pg' ? `SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema()` : `SELECT name FROM sqlite_master WHERE type = 'table'`)).flatMap(({ name: table }) => {
  const [, name, v] = /^card_([a-z]+)_v(\d+)$/.exec(table) || [];
  return Number(v) < cardByName.get(name)?.version ? [{ table, name }] : [];
});
export async function dropOldCards(S, { drop = (t) => S.exec(`DROP TABLE IF EXISTS ${t}`), log = () => {} } = {}) {
  const old = await olderTables(S);
  if (!old.length) return 0;
  const ready = await cardsReady(S), gone = [];
  for (const { table, name } of old) if (ready[name] && await drop(table) !== false) gone.push(table);
  if (gone.length) log(`old card tables dropped: ${gone.join(', ')}`);
  return old.length - gone.length;
}
export async function retireOldCards(S, { keepMs, now = Date.now(), drop, log }) {
  const old = await olderTables(S);
  if (!old.length) return 0;
  await S.exec(`CREATE TABLE IF NOT EXISTS card_retired (name TEXT PRIMARY KEY, since BIGINT NOT NULL)`);
  const ready = await cardsReady(S);
  for (const { table, name } of old) await S.run(ready[name] ? `INSERT INTO card_retired (name, since) VALUES (?, ?) ON CONFLICT (name) DO NOTHING` : `DELETE FROM card_retired WHERE name = ? AND since <= ?`, [table, now]);
  const due = new Set((await S.all(`SELECT name FROM card_retired WHERE since <= ?`, [now - keepMs])).map((r) => r.name));
  return dropOldCards(S, { log, drop: async (t) => { if (!due.has(t) || await drop(t) === false) return false; await S.run(`DELETE FROM card_retired WHERE name = ?`, [t]); return true; } });
}

export async function buildCards(S, { busy = null, tx = (fn) => fn(S), log = () => {}, most = 5000 } = {}) {
  const todo = (await S.all(`SELECT name, version, cursor FROM card_state WHERE ready <> 1`)).filter(ours);
  const tidy = () => (S.dialect === 'pg' ? 0 : dropOldCards(S, { log, drop: async (t) => { if (busy) await busy(); await tx((T) => T.exec(`DROP TABLE IF EXISTS ${t}`)); } }).catch((e) => log(`old card tables: ${e.message}`)));
  if (!todo.length) { await tidy(); return 0; }
  const first = Number((await S.one(`SELECT MIN(ts) ts FROM events`))?.ts);
  const began = Date.now();
  if (!Number.isFinite(first)) { for (const r of todo) await S.run(`UPDATE card_state SET ready = 1 WHERE name = ? AND version = ?`, [r.name, Number(r.version)]); await tidy(); return todo.length; }
  let d = Math.min(...todo.map((r) => Number(r.cursor) || 0).map((c) => Math.max(c, first - (first % DAY))));
  const cards = todo.map((r) => cardByName.get(r.name));
  while (d <= Date.now() + DAY) {
    if (busy) await busy();
    const at = d, cut = Number((await S.one(`SELECT ts FROM events WHERE ts >= ? ORDER BY ts LIMIT 1 OFFSET ?`, [at, most]))?.ts);
    const end = Number.isFinite(cut) ? Math.max(at + QUARTER, cut - (cut % QUARTER)) : Math.max(at + DAY, Date.now() + DAY);
    await tx(async (T) => {
      const events = await T.all(`SELECT * FROM events WHERE ts >= ? AND ts < ? ORDER BY ts, id`, [at, end]);
      const groups = groupByKey(events);
      for (const c of cards.filter((x) => !x.grain)) {
        await T.run(`DELETE FROM ${tableOf(c)} WHERE bucket >= ? AND bucket < ?`, [at, end]);
        await writeRows(T, c, rowsFor(c, groups));
      }
      const byPrompt = cards.filter((x) => x.grain === 'prompt');
      if (byPrompt.length) await refreshPrompts(T, [...new Set(events.map((e) => e.prompt_id).filter((x) => x != null))], byPrompt);
      for (const c of cards) await T.run(`UPDATE card_state SET cursor = ? WHERE name = ? AND version = ?`, [end, c.name, c.version]);
    });
    d = end;
  }
  for (const c of cards) await S.run(`UPDATE card_state SET ready = 1 WHERE name = ? AND version = ?`, [c.name, c.version]);
  log(`card tables built: ${cards.map((c) => c.name).join(', ')} in ${Date.now() - began} ms`);
  await tidy();
  return cards.length;
}

export async function cardsReady(S) {
  const rows = await S.all(`SELECT name, version, ready FROM card_state`).catch(() => []);
  return Object.fromEntries(rows.map((r) => [r.name, ours(r) && Number(r.ready) === 1]));
}

function scopeParts(q, alias, ts, org) {
  const c = [], p = [];
  for (const m of q.scope || []) {
    if (m.all) { if (Number(m.since) > q.from) { c.push(`NOT (${alias}.user_key = ? AND ${alias}.${ts} < ?)`); p.push(m.account_id, Math.floor(m.since)); } continue; }
    const s = q.scopeClause([m], alias, { ts, org });
    c.push(`(${alias}.user_key <> ? OR ${s.sql})`); p.push(m.account_id, ...s.params);
  }
  return { c, p };
}

export function cardWhere(q, alias = 'c') {
  const c = [`${alias}.bucket >= ?`, `${alias}.bucket < ?`], p = [Math.floor(q.from / QUARTER) * QUARTER, Math.ceil(q.to / QUARTER) * QUARTER];
  if (q.user) { c.push(`${alias}.user_key = ?`); p.push(q.user); }
  const members = q.members || (q.scope ? q.scope.map((m) => m.account_id) : null);
  if (members) { if (!members.length) c.push('1 = 0'); else { c.push(`${alias}.user_key IN (${members.map(() => '?').join(', ')})`); p.push(...members); } }
  if (q.excluded !== false) c.push(`NOT EXISTS (SELECT 1 FROM excluded_sessions xs WHERE xs.session_id = ${alias}.session_id)`);
  const sc = scopeParts(q, alias, 'bucket', `${alias}.org`); c.push(...sc.c); p.push(...sc.p);
  return { sql: c.join(' AND '), params: p };
}

export function eventWhere(q, alias = 'e') {
  const c = [`${alias}.ts >= ?`, `${alias}.ts < ?`], p = [Math.floor(q.from), Math.ceil(q.to)];
  if (q.user) { c.push(`${alias}.user_key = ?`); p.push(q.user); }
  const members = q.members || (q.scope ? q.scope.map((m) => m.account_id) : null);
  if (members) { if (!members.length) c.push('1 = 0'); else { c.push(`${alias}.user_key IN (${members.map(() => '?').join(', ')})`); p.push(...members); } }
  if (q.excluded !== false) c.push(`NOT EXISTS (SELECT 1 FROM excluded_sessions xs WHERE xs.session_id = ${alias}.session_id)`);
  const sc = scopeParts(q, alias, 'ts', null); c.push(...sc.c); p.push(...sc.p);
  return { sql: c.join(' AND '), params: p };
}

const EVERY = CARDS.map((c) => c.name), WORK_TABLES = new Set(['work_q', 'work_qu']);
export function needsOf(card, seen = new Set()) {
  if (!card?.uses) return EVERY;
  seen.add(card.name);
  const own = card.columns ? [card.name] : [];
  return [...new Set([...own, ...card.uses.flatMap((n) => (WORK_TABLES.has(n) ? [n] : seen.has(n) ? [] : needsOf(readerByName.get(n), seen)))])];
}

const readyAt = new WeakMap();
export async function tablesReady(S, names) {
  const k = S.raw || S, was = readyAt.get(k) || readyAt.set(k, new Set()).get(k), all = () => names.every((n) => was.has(n));
  if (all()) return true;
  for (const [n, ok] of Object.entries(await cardsReady(S))) if (ok) was.add(n);
  return all();
}
async function canRead(S, card) {
  const needs = needsOf(card), tables = needs.filter((n) => !WORK_TABLES.has(n));
  if (!(await tablesReady(S, tables))) return false;
  return tables.length === needs.length || await tablesReady(S, EVERY) || workReady(S);
}

export async function readCard(S, name, q) {
  const card = readerByName.get(name);
  if (!card) return null;
  if (!q.nested && !(await canRead(S, card))) return { building: true };
  const own = !card.segments && !card.reader;
  return card.read(S, { ...q, table: own ? tableOf(card) : null, tableOf: (n) => tableOf(cardByName.get(n)), where: (alias) => cardWhere(q, alias), whereFor: (qq, alias) => cardWhere(qq, alias), whereEvents: (alias) => eventWhere(q, alias) },
    (n, qq) => readCard(S, n, { ...qq, nested: true }));
}
