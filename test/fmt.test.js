import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const there = (p) => fs.existsSync(new URL(`../${p}`, import.meta.url));
const ctx = {}; vm.runInNewContext(read('collector/public/fmt.js'), ctx);
const F = ctx.PuddleFmt;

test('one number reads the same on every page', () => {
  assert.deepEqual([0, 999, 9999, 10_000, 12_340, 1_000_000, 1_250_000, 7_000_000_000].map(F.big), ['0', '999', '9,999', '10K', '12.3K', '1M', '1.3M', '7B']);
  assert.deepEqual([0, 5, 151, 600].map(F.clock), ['0:00', '0:05', '2:31', '10:00']);
  assert.deepEqual([12, 60, 126, 1800].map(F.hours), ['12 min', '1 h', '2.1 h', '30 h']);
  assert.deepEqual([12, 60, 125].map(F.span), ['12 min', '1 h', '2 h 5 min']);
  assert.deepEqual([0, 3.5, 1234.4].map(F.usd), ['$0.00', '$3.50', '$1,234']);
  assert.equal(F.esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(F.leaf('github.com/acme/web'), 'web');
  assert.equal(F.leaf('web'), 'web');
});

test('how long ago, in one short unit', () => {
  const now = Date.now();
  assert.deepEqual([now - 5000, now - 90_000, now - 2 * 3600_000, now - 3 * 86400_000, 0].map(F.ago), ['5s', '1m', '2h', '3d', '']);
});

test('every page that runs a script needing the formats loads them first', () => {
  const dirs = ['collector/public', 'companion/public', 'companion/public/me'];
  const files = dirs.flatMap((d) => fs.readdirSync(new URL(`../${d}`, import.meta.url)).filter((n) => /\.(js|html)$/.test(n)).map((n) => `${d}/${n}`));
  const path = (src, from) => (src.startsWith('/me/') || (from.startsWith('companion/public/') && there(`companion/public${src}`)) ? `companion/public${src}` : `collector/public${src}`);
  const needs = (p, g, src) => there(p) && read(p).includes(g) && !read(p).includes(`import '${src}';`);
  for (const shell of [...files.filter((f) => f.endsWith('.html')), ...['service/team-pages.js', 'service/you-page.js'].filter(there)]) {
    const tags = [...read(shell).matchAll(/<script[^>]*\ssrc="(\/[\w/.-]+\.js)"/g)].map((m) => m[1]);
    if (tags.includes('/bar.js')) assert.match(read(shell), /<\/header>\s*<script src="\/bar\.js">/, `${shell}: the bar's script must come right after its header`);
    for (const [g, src] of [['PuddleFmt', '/fmt.js'], ['PuddleLook', '/look.js']]) {
      const first = tags.findIndex((s) => s !== src && needs(path(s, shell), g, src));
      if (first < 0) continue;
      const at = tags.indexOf(src);
      assert.ok(at >= 0 && at < first, `${shell} runs ${tags[first]} before ${src}`);
    }
  }
  for (const f of files.filter((n) => n.endsWith('.js') && !n.endsWith('/fmt.js'))) assert.doesNotMatch(read(f), /const esc = \(s\) => String\(s \?\? ''\)/, `${f} has its own esc`);
  for (const f of files.filter((n) => n.endsWith('.js') && !n.endsWith('/look.js'))) assert.doesNotMatch(read(f), /Gone quiet|all clear<\/span>/, `${f} has its own Needs a look text`);
});

test('Needs a look reads the same on Me and on the team page', () => {
  const c = {}; vm.runInNewContext(read('collector/public/look.js'), c);
  const L = c.PuddleLook;
  assert.equal(L.head(0, 0, 0), '✓<span class="cr-per">all clear</span>');
  assert.equal(L.head(9, 4, 9), '9<span class="cr-per">4 urgent</span>');
  assert.equal(L.head(3, 0, 5), '3<span class="cr-per">to look at</span>');
  assert.equal(L.head(0, 0, 2), '2<span class="cr-per">noted</span>');
  assert.deepEqual(Array.from(L.order([{ k: 1, level: 'info' }, { k: 2, level: 'warn', acknowledged: true }, { k: 3, level: 'warn' }]), (x) => x.k), [3, 1, 2]);
  assert.deepEqual([50, 80, 95].map(L.sev), ['var(--s1)', 'var(--warn)', 'var(--critical)']);
  assert.equal(L.plans({ plan: { stale: true } }).length, 0);
  assert.equal(L.plans({ plan: { agents: [{}, {}] } }).length, 2);
  assert.equal(L.plans({ plan: { week_pct: 5 } }).length, 1);
});
