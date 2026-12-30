import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './port.js';

const MIN = 60_000;

test('the app\'s helper answers the Work tree like the website: tree, series and tools, with projects from this Mac\'s memory', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'puddle-app-work-')), home = path.join(root, 'home');
  for (const [k, d] of [['HOME', 'mac'], ['CLAUDE_CONFIG_DIR', 'claude'], ['CODEX_HOME', 'codex'], ['ANTIGRAVITY_HOME', 'antigravity']]) { process.env[k] = path.join(root, d); fs.mkdirSync(process.env[k], { recursive: true }); }
  const { openDb } = await import('../collector/db.js');
  const { setupCards, buildCards } = await import('../collector/cards/index.js');
  const { eventRow } = await import('../collector/otlp.js');
  const { startPersonal } = await import('../companion/personal.js');
  fs.mkdirSync(home, { recursive: true });
  const now = Date.now(), rows = [];
  const conv = (sid, t0, steps) => {
    const who = { 'user.account_uuid': 'u1', 'session.id': sid, 'prompt.id': `p-${sid}` };
    rows.push(eventRow('user_prompt', t0, { ...who, prompt_length: 5, 'prompt.source': 'typed' }));
    for (let m = 0; m < steps; m++) {
      rows.push(eventRow('api_request', t0 + m * MIN + 1000, { ...who, request_id: `r-${sid}-${m}`, model: 'claude-opus-5-5', input_tokens: 10, output_tokens: 20, cost_usd: 0.1 }));
      rows.push(eventRow('tool_result', t0 + m * MIN + 30_000, { ...who, tool_name: m % 2 ? 'Read' : 'Bash', success: 'true', duration_ms: 6000 }));
    }
    rows.push(eventRow('api_request', t0 + 20_000, { ...who, request_id: `s-${sid}`, model: 'claude-haiku-5-5', input_tokens: 5, output_tokens: 5, cost_usd: 0.05, 'agent.id': 'a1', 'agent.name': 'Explore' }));
  };
  conv('w1', now - 5 * 3600_000, 20);
  conv('w2', now - 3 * 3600_000, 6);
  const seed = openDb(path.join(home, 'personal.db'));
  seed.insertEvents(rows);
  await setupCards(seed.sql); await buildCards(seed.sql);
  seed.close();

  const contexts = { w1: { repo: 'github.com/acme/web', folder: null, title: 'Task w1', branch: 'feature/a' }, w2: { repo: null, folder: 'scratch', title: null, branch: null } };
  const port = await freePort();
  const me = startPersonal({ home, port, listen: true, site: { contexts: () => contexts, nav: async () => ({ status: 200, data: { teams: [] } }), mac: () => ({}) } });
  const base = `http://127.0.0.1:${port}`, span = `from=${now - 864e5}&to=${now + MIN}&tz=0`;
  const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    const people = await get(`/api/work/tree?${span}`);
    assert.equal(people.status, 200);
    assert.equal(people.body.level, 'people');
    assert.deepEqual(people.body.rows.map((p) => p.key), ['u1']);
    assert.ok(people.body.rows[0].minutes > 0 && people.body.rows[0].convs === 2);

    const projects = await get(`/api/work/tree?${span}&person=u1`);
    assert.equal(projects.body.level, 'projects');
    assert.deepEqual(projects.body.rows.map((p) => p.name).sort(), ['github.com/acme/web', 'scratch'], 'projects come from the helper\'s memory, not "Other"');
    assert.deepEqual(Object.keys(projects.body.rest).sort(), ['count', 'minutes', 'tokens']);
    assert.equal(people.body.rows[0].tokens, 26 * 30 + 2 * 10, 'tokens: every api request, subagents included');
    assert.equal(projects.body.rows.reduce((a, p) => a + p.tokens, 0), people.body.rows[0].tokens, 'tokens: projects add up to the person');

    const convs = await get(`/api/work/tree?${span}&person=u1&project=${encodeURIComponent('github.com/acme/web')}`);
    assert.equal(convs.body.level, 'convs');
    assert.deepEqual(convs.body.rows.map((c) => [c.session, c.title, c.branch, c.subs]), [['w1', 'Task w1', 'feature/a', 1]]);
    const opened = await get(`/api/work/tree?${span}&person=u1&open=1`);
    assert.deepEqual(opened.body.rows, projects.body.rows, 'open=1: the same projects');
    assert.deepEqual(opened.body.open['github.com/acme/web'], convs.body, 'open=1: each project\'s conversations, as asked alone');

    const parts = await get(`/api/work/tree?${span}&person=u1&project=${encodeURIComponent('github.com/acme/web')}&session=w1&all=1`);
    assert.equal(parts.body.level, 'parts');
    assert.deepEqual(parts.body.rows.map((x) => x.id), ['a1']);

    const series = await get(`/api/work/series?${span}&person=u1`);
    assert.equal(series.status, 200);
    for (const k of ['slices', 'start', 'step']) assert.equal(typeof series.body[k], 'number', k);
    for (const k of ['a', 'y', 'p', 't', 'c', 'x', 'l', 'r']) assert.equal(series.body[k].length, series.body.slices, k);
    assert.equal(series.body.p.reduce((a, b) => a + b, 0), 2, 'both prompts counted');
    const sub = await get(`/api/work/series?${span}&person=u1&project=${encodeURIComponent('github.com/acme/web')}&session=w1&sub=a1`);
    assert.equal(sub.body.p, null);

    const tools = await get(`/api/work/tools?${span}&person=u1&project=scratch`);
    assert.equal(tools.status, 200);
    assert.deepEqual(tools.body.map((t) => t.name).sort(), ['commands', 'read']);
    for (const t of tools.body) assert.deepEqual(Object.keys(t).sort(), ['minutes', 'n', 'name']);

    assert.equal((await get(`/api/work/tree?${span}&person=someone-else`)).status, 404, 'nobody else\'s work');
    assert.deepEqual((await get(`/api/work/tree?${span}&person=me&open=1`)).body, opened.body, 'person=me: this Mac\'s person');
    const day = `from=${now - 60_000}&to=${now + MIN}`, whole = await get(`/api/work/open?${day}&tz=0&range=1d&wider=7d:${now - 864e5}-${now + MIN}&project=scratch`);
    assert.deepEqual([whole.status, whole.body.range, whole.body.found, whole.body.keys], [200, '7d', true, ['u1']], 'a page opens on the first period that has the project');
    assert.deepEqual(whole.body.answers.map(([what, q]) => [what, Boolean(q.all), Boolean(q.open)]), [['tree', false, false], ['series', false, false], ['tools', false, false], ['tree', false, true], ['tree', true, true]]);
    assert.deepEqual(whole.body.answers[2][2], tools.body, 'the same answer as asked alone');
    const page = await fetch(`${base}/work?person=u1&range=7d`);
    assert.equal(page.status, 200);
    const html = await page.text();
    for (const s of [/src="\/all\/[^"]*\+worktree[^"]*\.js\?v=/, /PuddleWorkSite = /, /src="\/work\.js\?v=/]) assert.match(html, s);
  } finally { me.close(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(root, { recursive: true, force: true }); }
});
