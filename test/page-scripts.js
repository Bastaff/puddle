import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const there = (p) => fs.existsSync(new URL(`../${p}`, import.meta.url));

export function scriptsInOrder(shells) {
  const path = (src, from) => (src.startsWith('/me/') || (from.startsWith('companion/public/') && there(`companion/public${src}`)) ? `companion/public${src}` : `collector/public${src}`);
  const needs = (p, g, src) => there(p) && read(p).includes(g) && !read(p).includes(`import '${src}';`);
  for (const shell of shells) {
    const tags = [...read(shell).matchAll(/<script[^>]*\ssrc="(\/[\w/.-]+\.js)"/g)].map((m) => m[1]);
    if (tags.includes('/bar.js')) assert.match(read(shell), /<\/header>\s*<script src="\/bar\.js">/, `${shell}: the bar's script must come right after its header`);
    for (const [g, src] of [['PuddleFmt', '/fmt.js'], ['PuddleLook', '/look.js']]) {
      const first = tags.findIndex((s) => s !== src && needs(path(s, shell), g, src));
      if (first < 0) continue;
      const at = tags.indexOf(src);
      assert.ok(at >= 0 && at < first, `${shell} runs ${tags[first]} before ${src}`);
    }
  }
}
