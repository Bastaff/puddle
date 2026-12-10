import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const PLATFORM = {
  scripts: {
    '/nav.js': 'the website asks its own server for the top bar menu; the app asks the helper (/api/site-nav in me.js)',
    '/me/me.js': 'the app page script: Share live, This Mac and the helper menu',
  },
  options: {
    cards: 'bulk card endpoint only the website has; unused when card is set',
  },
};
const OPEN_GAPS = {
  options: {
    links: 'project and work drill-down pages exist only on the website (/project, /work); the app has no such pages yet',
  },
};

const scripts = (html) => [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
function mountKeys(src) {
  const at = src.indexOf('mountPerson(');
  assert.ok(at >= 0, 'mountPerson call not found');
  const stack = [{ m: 'code', d: 0 }], keys = [];
  let token = '';
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    const c = src[i], top = stack.at(-1);
    if (top.m === 'tpl') {
      if (c === '\\') i++;
      else if (c === '`') stack.pop();
      else if (c === '$' && src[i + 1] === '{') { stack.push({ m: 'code', d: 1, expr: true }); i++; }
      continue;
    }
    if (top.m === 'str') { if (c === '\\') i++; else if (c === top.q) stack.pop(); continue; }
    if (c === '`') { stack.push({ m: 'tpl' }); token = ''; continue; }
    if (c === '"' || c === "'") { stack.push({ m: 'str', q: c }); token = ''; continue; }
    if ('{(['.includes(c)) { top.d++; token = ''; continue; }
    if ('})]'.includes(c)) {
      top.d--; token = '';
      if (top.expr && top.d === 0) stack.pop();
      else if (stack.length === 1 && top.d === 0) break;
      continue;
    }
    if (stack.length === 1 && top.d === 1) {
      if (/[\w$]/.test(c)) token += c;
      else { if (c === ':' && token) keys.push(token); if (!/\s/.test(c)) token = ''; }
    }
  }
  return new Set(keys);
}

test('the app\'s Me loads the same scripts as the website\'s person page, apart from platform needs', () => {
  const app = new Set(scripts(read('companion/public/me/index.html'))), site = new Set(scripts(read('collector/public/person.html')));
  const onlySite = [...site].filter((s) => !app.has(s) && !PLATFORM.scripts[s]);
  const onlyApp = [...app].filter((s) => !site.has(s) && !PLATFORM.scripts[s]);
  assert.deepEqual(onlySite, [], `the website's person page loads these but the app's Me doesn't: ${onlySite.join(', ')}`);
  assert.deepEqual(onlyApp, [], `the app's Me loads these but the website's person page doesn't: ${onlyApp.join(', ')}`);
});

test('the app\'s Me reads its data the same way as the website\'s person page', () => {
  const app = mountKeys(read('companion/public/me/me.js')), site = mountKeys(read('collector/public/person.html'));
  const known = { ...PLATFORM.options, ...OPEN_GAPS.options };
  const onlySite = [...site].filter((k) => !app.has(k) && !known[k]);
  const onlyApp = [...app].filter((k) => !site.has(k) && !known[k]);
  assert.deepEqual(onlySite, [], `options only the website passes: ${onlySite.join(', ')}`);
  assert.deepEqual(onlyApp, [], `options only the app passes: ${onlyApp.join(', ')}`);
  assert.ok(app.has('card') && site.has('card'), 'both must read per card (/api/card/<name>), not the whole-page answer');
});

test('every allowed difference still exists, so the lists never go stale', () => {
  const appS = new Set(scripts(read('companion/public/me/index.html'))), siteS = new Set(scripts(read('collector/public/person.html')));
  for (const s of Object.keys(PLATFORM.scripts)) assert.ok(appS.has(s) !== siteS.has(s), `${s} is listed as a platform difference but both pages now match on it: remove it from the list`);
  const appO = mountKeys(read('companion/public/me/me.js')), siteO = mountKeys(read('collector/public/person.html'));
  for (const k of Object.keys({ ...PLATFORM.options, ...OPEN_GAPS.options })) assert.ok(appO.has(k) !== siteO.has(k), `${k} is listed as a difference but both pages now match on it: remove it from the list`);
});

test('both pages start from the same loading skeleton and the same stylesheets, apart from platform needs', () => {
  const main = (html) => html.match(/<main class="pv" id="pv"[^>]*>([\s\S]*?)<\/main>/)?.[1].replace(/>\s+</g, '><').trim();
  const app = read('companion/public/me/index.html'), site = read('collector/public/person.html');
  assert.ok(main(app)?.includes('data-card='), 'skeleton found');
  assert.equal(main(app), main(site), 'the cards shown while loading are the same, in the same order and sizes');
  const css = (html) => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(css(app).filter((h) => h !== '/me/me.css'), css(site), 'the same stylesheets in the same order; the app adds only its own /me/me.css');
});

test('every page starts the same way: theme before paint, the same background, the same base styles', () => {
  const boot = (html) => html.match(/<script>try \{ const q = new URLSearchParams[\s\S]*?<\/script>/)?.[0];
  const bg = (html) => html.match(/<style>html\{background[\s\S]*?<\/style>/)?.[0];
  const base = (html) => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]).slice(0, 2);
  const site = ['index', 'person', 'project', 'work'].map((n) => read(`collector/public/${n}.html`)), app = ['me/index', 'me/mac'].map((n) => read(`companion/public/${n}.html`));
  for (const group of [site, app]) for (const html of group) {
    assert.ok(boot(html) && bg(html), 'theme and background set in the head');
    assert.equal(boot(html), boot(group[0]));
  }
  for (const html of [...site, ...app]) {
    assert.equal(bg(html), bg(site[0]));
    assert.deepEqual(base(html), ['/tokens.css', '/styles.css']);
  }
  assert.equal(boot(app[0]), boot(site[0]).replace('globalThis.PUDDLE_Q ?? location.search', 'location.search'), 'the app differs only in where it reads the page address');
});
