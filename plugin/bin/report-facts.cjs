const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { last } = require('./report.cjs');
const { moment, local } = require('./report-gather.cjs');

const DAY = 86400_000;
const SKIP = /(^|\/)(node_modules|bower_components|vendor|vendors|vendored|third[_-]party|external|Pods|Carthage|DerivedData|site-packages|\.?venv|__pycache__|dist|build|out|target|coverage|\.next|\.nuxt|generated|__generated__|gen)\/|[.-]min\.(js|css)$|\.bundle\.js$|\.(pb|generated|g)\.\w+$|_pb2\.py$/;
const LANG = {
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript', ts: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', tsx: 'TypeScript', py: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', swift: 'Swift', kt: 'Kotlin', kts: 'Kotlin', java: 'Java',
  c: 'C', h: 'C', cc: 'C++', cpp: 'C++', cxx: 'C++', hpp: 'C++', m: 'Objective-C', mm: 'Objective-C++', cs: 'C#', php: 'PHP', scala: 'Scala', dart: 'Dart', ex: 'Elixir', exs: 'Elixir', erl: 'Erlang', hs: 'Haskell', lua: 'Lua', pl: 'Perl', r: 'R', jl: 'Julia', zig: 'Zig',
  sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'Sass', less: 'Less', vue: 'Vue', svelte: 'Svelte', astro: 'Astro', sql: 'SQL', metal: 'Metal', glsl: 'GLSL', tf: 'HCL',
};
const LICENCES = [
  ['AGPL-3.0', /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3/i], ['LGPL-3.0', /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3/i], ['LGPL-2.1', /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 2\.1/i],
  ['GPL-3.0', /GNU GENERAL PUBLIC LICENSE\s+Version 3/i], ['GPL-2.0', /GNU GENERAL PUBLIC LICENSE\s+Version 2/i], ['Apache-2.0', /Apache License\s+Version 2\.0/i], ['MPL-2.0', /Mozilla Public License,? Version 2\.0/i],
  ['MIT', /Permission is hereby granted, free of charge[\s\S]*without restriction/i], ['ISC', /Permission to use, copy, modify, and\/or distribute this software/i], ['BSD-3-Clause', /Redistribution and use in source and binary forms[\s\S]*Neither the name/i],
  ['BSD-2-Clause', /Redistribution and use in source and binary forms/i], ['Unlicense', /This is free and unencumbered software/i], ['CC0-1.0', /CC0 1\.0 Universal/i],
];

const run = (cmd, args, timeout = 20_000) => { try { return execFileSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_OPTIONAL_LOCKS: '0' } }); } catch { return null; } };
const gitIn = (dir) => (...args) => run('git', ['-C', dir, '-c', 'core.fsmonitor=false', ...args]);

function repoOf(folder) {
  const dir = path.resolve(folder), root = run('git', ['-C', dir, 'rev-parse', '--show-toplevel'])?.trim();
  if (root) return { root };
  let inside = []; try { inside = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, '.git'))).map((e) => e.name); } catch {}
  return { error: `${JSON.stringify(folder)} is not a git repository${inside.length ? `; the repositories inside it: ${inside.join(', ')}` : ''}` };
}

function branchOf(git) {
  const has = (r) => git('rev-parse', '--verify', '--quiet', r) != null;
  const name = git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD')?.trim().replace(/^origin\//, '') || ['main', 'master'].find((b) => has(`refs/heads/${b}`) || has(`refs/remotes/origin/${b}`)) || git('symbolic-ref', '--short', 'HEAD')?.trim() || null;
  return { name, refs: name ? [`refs/heads/${name}`, `refs/remotes/origin/${name}`].filter(has) : [] };
}

function languages(git) {
  const by = new Map();
  for (const row of (git('ls-tree', '-r', '-l', '-z', 'HEAD') || '').split('\0')) {
    const m = /^100\d+ blob \S+ +(\d+)\t([\s\S]+)$/.exec(row), name = m && !SKIP.test(m[2]) && LANG[path.extname(m[2]).slice(1).toLowerCase()];
    if (name) by.set(name, (by.get(name) || 0) + Number(m[1]));
  }
  const all = [...by].sort((a, b) => b[1] - a[1]), sum = all.reduce((s, x) => s + x[1], 0);
  if (!sum) return [];
  const top = all.slice(0, 3).map(([name, n]) => ({ name, percent: Math.floor(n / sum * 100) })).filter((l) => l.percent > 0), left = 100 - top.reduce((s, l) => s + l.percent, 0);
  if (all.length <= 3) { if (top.length) top[0].percent += left; return top; }
  return [...top, ...(left ? [{ name: 'Other', percent: left }] : [])];
}

const SOFT_N = 5, MANIFESTS = 60, MANIFEST_MAX = 1 << 20;
const SOFT = [
  ['Tauri', 'npm:@tauri-apps/api cargo:tauri file:tauri'], ['Electron', 'npm:electron'], ['React Native', 'npm:react-native'], ['Expo', 'npm:expo'], ['Flutter', 'pub:flutter'],
  ['Next.js', 'npm:next'], ['Nuxt', 'npm:nuxt'], ['Astro', 'npm:astro'], ['Angular', 'npm:@angular/core'], ['Svelte', 'npm:svelte'], ['Vue', 'npm:vue'], ['React', 'npm:react'],
  ['Django', 'py:django'], ['FastAPI', 'py:fastapi'], ['Flask', 'py:flask'], ['Ruby on Rails', 'gem:rails'], ['NestJS', 'npm:@nestjs/core'], ['Express', 'npm:express'], ['Fastify', 'npm:fastify'],
  ['Gin', 'go:github.com/gin-gonic/gin'], ['Axum', 'cargo:axum'], ['Actix', 'cargo:actix-web'], ['Vapor', 'swift:vapor'],
  ['Node.js', 'node:'],
  ['PostgreSQL', 'npm:pg npm:postgres py:psycopg py:psycopg2 py:psycopg2-binary py:asyncpg gem:pg cargo:tokio-postgres go:github.com/lib/pq go:github.com/jackc/pgx'],
  ['MySQL', 'npm:mysql npm:mysql2 py:pymysql py:mysqlclient gem:mysql2 go:github.com/go-sql-driver/mysql'],
  ['SQLite', 'npm:better-sqlite3 npm:sqlite3 npm:expo-sqlite py:aiosqlite gem:sqlite3 cargo:rusqlite go:github.com/mattn/go-sqlite3 go:modernc.org/sqlite pub:sqflite swift:grdb.swift pod:grdb.swift'],
  ['MongoDB', 'npm:mongodb npm:mongoose py:pymongo go:go.mongodb.org/mongo-driver cargo:mongodb'], ['Redis', 'npm:redis npm:ioredis py:redis gem:redis cargo:redis go:github.com/redis/go-redis'],
  ['PGlite', 'npm:@electric-sql/pglite'], ['Firebase', 'npm:firebase npm:firebase-admin npm:@react-native-firebase/app py:firebase-admin pub:firebase_core pod:firebase swift:firebase-ios-sdk'], ['Supabase', 'npm:@supabase/supabase-js py:supabase pub:supabase_flutter swift:supabase-swift'],
  ['GraphQL', 'npm:graphql npm:@apollo/client py:graphene gem:graphql'], ['Skia', 'npm:@shopify/react-native-skia'], ['Three.js', 'npm:three'], ['PyTorch', 'py:torch'], ['TensorFlow', 'py:tensorflow npm:@tensorflow/tfjs'],
  ['Apache Airflow', 'py:apache-airflow'], ['Google BigQuery', 'npm:@google-cloud/bigquery py:google-cloud-bigquery'], ['Google Cloud', 'npm:@google-cloud/* py:google-cloud-* go:cloud.google.com/go/*'], ['Stripe', 'npm:stripe npm:@stripe/stripe-js py:stripe gem:stripe swift:stripe-ios pod:stripe'],
  ['Tailwind CSS', 'npm:tailwindcss'], ['Vite', 'npm:vite'], ['Terraform', 'file:terraform'], ['Docker', 'file:docker'], ['Homebrew', 'file:homebrew'],
].map(([name, keys]) => [name, keys.split(' ')]);
const ASIDE = /(^|\/)(tests?|__tests__|specs?|fixtures|examples?|samples?|demos?|mocks?|templates?|bench|benchmarks?|docs)\//i;

function table(text, wanted) {
  const out = [];
  let on = false;
  for (const line of text.split('\n')) {
    const head = /^\s*\[+\s*([^\]]+?)\s*\]+/.exec(line);
    if (head) { const m = wanted.exec(head[1]); on = Boolean(m) && !m[1]; if (m?.[1]) out.push(m[1]); continue; }
    const key = on && /^\s*["']?([\w.-]+)["']?\s*[.=]/.exec(line);
    if (key) out.push(key[1]);
  }
  return out;
}
const each = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

const READ = [
  [/(^|\/)package\.json$/, (t) => {
    const j = JSON.parse(t), keys = (o) => (o && typeof o === 'object' ? Object.keys(o) : []), runs = Object.values(j.scripts && typeof j.scripts === 'object' ? j.scripts : {});
    return [...['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap((k) => keys(j[k])).map((k) => `npm:${k}`), ...(j.engines?.node || runs.some((s) => /(^|&&\s*)node\s/.test(String(s))) ? ['node:'] : [])];
  }],
  [/(^|\/)Cargo\.toml$/, (t) => table(t, /^(?:target\..+\.|workspace\.)?(?:dev-|build-)?dependencies(?:\.([\w-]+))?$/).map((k) => `cargo:${k}`)],
  [/(^|\/)pyproject\.toml$/, (t) => [...table(t, /^tool\.poetry\.(?:group\.[\w-]+\.)?dependencies$/), ...each(t, /^\s*dependencies\s*=\s*\[([\s\S]*?)\]\s*$/gm).flatMap((l) => each(l, /["']([\w.-]+)[^"'\n]*["']/g))].map((k) => `py:${k.toLowerCase().replace(/[_.]/g, '-')}`)],
  [/(^|\/)requirements[\w.-]*\.txt$/, (t) => each(t, /^([A-Za-z][\w.-]*)/gm).map((k) => `py:${k.toLowerCase().replace(/[_.]/g, '-')}`)],
  [/(^|\/)go\.mod$/, (t) => each(t, /^\s*(?:require\s+)?([\w.-]+\.[\w-]+\/\S+)\s+v\S+(?!.*\/\/ indirect).*$/gm).map((k) => `go:${k.replace(/\/v\d+$/, '')}`)],
  [/(^|\/)Gemfile$/, (t) => each(t, /^\s*gem\s+["']([\w-]+)["']/gm).map((k) => `gem:${k}`)],
  [/(^|\/)Podfile$/, (t) => each(t, /^\s*pod\s+["']([\w.+-]+)/gm).map((k) => `pod:${k.toLowerCase()}`)],
  [/(^|\/)Package\.swift$/, (t) => each(t, /\.package\([^)]*url:\s*"[^"]*\/([\w.-]+?)(?:\.git)?"/g).map((k) => `swift:${k.toLowerCase()}`)],
  [/(^|\/)pubspec\.yaml$/, (t) => each(t.split(/^dependencies:\s*$/m)[1]?.split(/^\S/m)[0] || '', /^ {2}([\w-]+):/gm).map((k) => `pub:${k}`)],
  [/(^|\/)Dockerfile$/, (t) => ['file:docker', ...(/^FROM\s+(?:--\S+\s+)*(?:\S+\/)?node[:@\s]/im.test(t) ? ['node:'] : [])]],
];

function software(git) {
  const files = (git('ls-tree', '-r', '-l', '-z', 'HEAD') || '').split('\0').flatMap((row) => { const m = /^100\d+ blob \S+ +(\d+)\t([\s\S]+)$/.exec(row); return m && Number(m[1]) <= MANIFEST_MAX && !SKIP.test(m[2]) && !ASIDE.test(m[2]) ? [m[2]] : []; });
  const has = new Set(), some = (re, key) => { if (files.some((f) => re.test(f))) has.add(key); };
  some(/(^|\/)tauri\.conf\.json5?$/, 'file:tauri'); some(/\.tf$/, 'file:terraform'); some(/^(Formula|Casks)\/.+\.rb$/, 'file:homebrew');
  const found = files.flatMap((f) => { const r = READ.find(([re]) => re.test(f)); return r ? [[f, r[1]]] : []; }).sort((a, b) => a[0].split('/').length - b[0].split('/').length);
  for (const [f, read] of found.slice(0, MANIFESTS)) { try { for (const k of read(git('cat-file', 'blob', `HEAD:${f}`) || '')) has.add(k); } catch {} }
  if (git('grep', '-l', '-E', "(from|require\\(|import\\()[[:space:]]*['\"]node:sqlite['\"]", 'HEAD', '--', '*.js', '*.mjs', '*.cjs', '*.ts')) has.add('npm:sqlite3');
  const all = [...has], names = SOFT.filter(([, keys]) => keys.some((k) => (k.endsWith('*') ? all.some((x) => x.startsWith(k.slice(0, -1))) : has.has(k)))).map(([name]) => name);
  return names.filter((n) => !(n === 'React' && names.includes('React Native')));
}

function licenceOf(root, git) {
  const file = (git('ls-tree', '--name-only', '-z', 'HEAD') || '').split('\0').find((f) => /^(licen[cs]e|copying|unlicense)([.-].*)?$/i.test(f));
  const read = (f) => { try { return fs.lstatSync(path.join(root, f)).isFile() ? fs.readFileSync(path.join(root, f), 'utf8') : ''; } catch { return ''; } };
  const known = file && LICENCES.find(([, re]) => re.test(read(file)))?.[0];
  let named = null; try { const l = JSON.parse(read('package.json')).license; if (typeof l === 'string' && !/^(UNLICENSED|SEE )/i.test(l)) named = l; } catch {}
  return { name: known || named, file: file || null };
}

function originOf(git) {
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/i.exec(git('remote', 'get-url', 'origin')?.trim() || ''), parts = m ? m[2].split('/').filter(Boolean) : [];
  return parts.length > 1 ? { host: m[1].toLowerCase(), owner: parts.slice(0, -1).join('/'), repo: parts.at(-1) } : null;
}

function onGitHub({ owner, repo }) {
  let r; try { r = JSON.parse(run('gh', ['api', `repos/${owner}/${repo}`])); } catch { return null; }
  if (typeof r?.private !== 'boolean') return null;
  const [o, n] = String(r.full_name || '').split('/'), out = { github: { owner: o || owner, repo: n || repo, stars: r.stargazers_count, private: r.private } };
  if (r.description) out.what = r.description;
  if (/^https?:\/\//.test(r.homepage || '')) out.site = r.homepage;
  if (r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION') out.licence = r.license.spdx_id;
  const list = run('gh', ['api', '--paginate', `repos/${owner}/${repo}/releases?per_page=100`, '--jq', '.[] | select(.draft | not) | [.assets[].download_count] | add // 0']);
  if (list != null) { const n = list.split('\n').filter(Boolean).map(Number); out.github.releases = n.length; out.github.downloads = n.reduce((s, x) => s + x, 0); }
  return out;
}

function facts(folder, { from, to, now = Date.now(), gh = onGitHub }) {
  const { root, error } = repoOf(folder);
  if (error) return { error };
  const git = gitIn(root), branch = branchOf(git), origin = originOf(git), licence = licenceOf(root, git), year = new Date(now); year.setFullYear(year.getFullYear() - 1);
  const commits = branch.refs.length ? git('rev-list', '--count', `--since=${Math.floor(from / 1000)} +0000`, `--until=${Math.floor(to / 1000)} +0000`, ...branch.refs) : null;
  const tags = (git('for-each-ref', 'refs/tags', '--sort=-creatordate', '--format=%(creatordate:unix)%09%(refname:short)') || '').split('\n').filter(Boolean).map((l) => { const [t, ...n] = l.split('\t'); return { t: Number(t) * 1000, tag: n.join('\t') }; }).filter((x) => x.t && x.t >= year.getTime());
  const web = origin?.host === 'github.com' ? gh(origin) : null;
  return {
    folder: root, branch: branch.name, range: { from: local(from, true), to: local(to, true) }, commits: commits == null ? null : Number(commits),
    tags: tags.map((x) => ({ tag: x.tag, date: local(x.t).slice(0, 10), inRange: x.t >= from && x.t <= to })),
    ...(web?.what ? { what: web.what } : {}), ...(web?.site ? { site: web.site } : {}),
    licence: licence.name || web?.licence || null, licenceFile: licence.file, langs: languages(git), soft: software(git).slice(0, SOFT_N), origin, ...(web ? { github: web.github } : {}),
  };
}

function main(argv) {
  const [dir, folder, ...rest] = argv, opt = {}, usage = () => { process.stderr.write('usage: puddle report-facts <folder> [--from <time>] [--to <time>]\n'); return 2; };
  if (!folder || folder.startsWith('--')) return usage();
  for (let i = 0; i < rest.length; i += 2) { const k = /^--(from|to)$/.exec(rest[i])?.[1]; if (!k || rest[i + 1] == null) return usage(); opt[k] = rest[i + 1]; }
  const now = Date.now(), start = opt.from || last(dir), from = start ? moment(start) : now - 7 * DAY, to = opt.to ? moment(opt.to, true) - (opt.to.includes('T') ? 0 : 1000) : now;
  for (const [k, v] of [['from', from], ['to', to]]) if (Number.isNaN(v)) { process.stderr.write(`puddle: --${k}: needs YYYY-MM-DD or YYYY-MM-DDTHH:MM, got ${JSON.stringify(k === 'from' ? start : opt.to)}\n`); return 1; }
  if (from > to) { process.stderr.write(`puddle: --from: needs a time before ${local(to, true)}, got ${local(from, true)}\n`); return 1; }
  const out = facts(folder, { from, to, now });
  if (out.error) { process.stderr.write(`puddle: ${out.error}\n`); return 1; }
  process.stdout.write(JSON.stringify(out, null, 1) + '\n');
  return 0;
}

module.exports = { facts, software, SOFT, repoOf, gitIn, SKIP, run, main };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
