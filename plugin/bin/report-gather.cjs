const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { last } = require('./report.cjs');

const DAY = 86400_000, PER_DAY = 44_500, DAYS_MIN = 2, TYPED_MAX = 3_876, REPLY_MIN = 200, LABEL = 32, PAGE = 29_000;
const HIDDEN = /<(system-reminder|artifact-view-context|comment-anchor-context|side-sessions-event|task-notification|agent-message|bash-input|bash-stdout|bash-stderr|local-command-caveat|local-command-stdout|local-command-stderr|ide_opened_file|ide_selection|ide_diagnostics|user-prompt-submit-hook)(?: [^>]*)?>[\s\S]*?<\/\1>/g;
const PASTED = /<pasted_content(?: [^>]*)?>([\s\S]*?)<\/pasted_content(?: [^>]*)?>/g;
const pad = (n) => String(n).padStart(2, '0');
const local = (t, seconds) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}${seconds ? `:${pad(d.getSeconds())}` : ''}`; };
const slug = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };

function moment(v, end) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(v);
  if (!m) return NaN;
  return m[4] == null ? new Date(+m[1], m[2] - 1, +m[3] + (end ? 1 : 0)).getTime() : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
}

function* lines(file) {
  const fd = fs.openSync(file, 'r'), buf = Buffer.alloc(1 << 22);
  let rest = [];
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null));) {
      const now = buf.subarray(0, n);
      let i = 0;
      for (let j; (j = now.indexOf(10, i)) >= 0; i = j + 1) {
        yield rest.length ? Buffer.concat([...rest, now.subarray(i, j)]) : now.subarray(i, j);
        rest = [];
      }
      if (i < n) rest.push(Buffer.from(now.subarray(i)));
    }
    if (rest.length) yield Buffer.concat(rest);
  } finally { fs.closeSync(fd); }
}

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n') : '');

function typed(r) {
  if (r.isMeta || r.isSidechain || r.isCompactSummary || r.isVisibleInTranscriptOnly || r.hostSaysNotTyped) return '';
  const q = r.type === 'attachment' ? r.attachment : null;
  if (q && (q.type !== 'queued_command' || q.isMeta || (q.commandMode && q.commandMode !== 'prompt'))) return '';
  const kind = q ? q.origin?.kind : r.origin?.kind || r.turnOrigin;
  if (kind ? kind !== 'human' : /^sdk/.test(r.entrypoint || '') || r.promptSource === 'system') return '';
  const t = textOf(q ? q.prompt : r.message?.content), name = t.match(/<command-name>([\s\S]*?)<\/command-name>/);
  if (name) { const args = t.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1].trim(); return kind && args ? `${name[1].trim()} ${args}` : ''; }
  const s = t.replace(HIDDEN, '').trim();
  return /^\[Request interrupted/.test(s) || (!kind && s.startsWith('<') && !s.startsWith('<pasted_content')) ? '' : s;
}

function pieces(s) {
  const out = [];
  let i = 0;
  for (const m of s.matchAll(PASTED)) {
    if (s.slice(i, m.index).trim()) out.push({ who: 'user', text: s.slice(i, m.index).trim() });
    if (m[1].trim()) out.push({ who: 'pasted', text: m[1].trim() });
    i = m.index + m[0].length;
  }
  if (s.slice(i).trim()) out.push({ who: 'user', text: s.slice(i).trim() });
  return out;
}

function mainFolder(cwd) {
  const cut = cwd.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0];
  try {
    const own = execFileSync('git', ['-C', cwd, 'rev-parse', '--absolute-git-dir'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return own.match(/^(.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/)?.[1] || cut;
  } catch { return cut; }
}

function openedIn(home, env) {
  const base = process.platform === 'darwin' ? path.join(home, 'Library/Application Support/Claude') : process.platform === 'win32' ? path.join(env.APPDATA || path.join(home, 'AppData/Roaming'), 'Claude') : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude');
  const root = path.join(base, 'claude-code-sessions'), out = new Map();
  for (const a of ls(root)) for (const o of ls(path.join(root, a))) for (const f of ls(path.join(root, a, o))) {
    if (!/^local_.*\.json$/.test(f)) continue;
    try { const r = JSON.parse(fs.readFileSync(path.join(root, a, o, f), 'utf8')); if (r.cliSessionId && r.originCwd) out.set(r.cliSessionId, String(r.originCwd)); } catch {}
  }
  return out;
}

function gather({ home = os.homedir(), env = process.env, from, to }) {
  const root = path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects'), talks = new Map(), seen = new Set();
  let read = 0;
  for (const dir of ls(root)) for (const f of ls(path.join(root, dir))) {
    if (!f.endsWith('.jsonl')) continue;
    const file = path.join(root, dir, f);
    let st; try { st = fs.statSync(file); } catch { continue; }
    if (!st.isFile() || st.mtimeMs < from) continue;
    read += st.size;
    for (const line of lines(file)) {
      const says = line.includes('"type":"assistant"') && line.includes('"type":"text"');
      if (!says && (line.includes('"type":"tool_result"') || !(line.includes('"type":"user"') || line.includes('"queued_command"')))) continue;
      let r; try { r = JSON.parse(line.toString('utf8')); } catch { continue; }
      const t = Date.parse(r.timestamp), id = r.sessionId || f.slice(0, -6);
      if (!t || r.isSidechain || !['user', 'assistant', 'attachment'].includes(r.type)) continue;
      if (!talks.has(id)) talks.set(id, { id, dir, cwds: [], rows: [] });
      const c = talks.get(id);
      if (id === f.slice(0, -6)) c.dir = dir;
      if (r.cwd && !c.cwds.includes(r.cwd)) c.cwds.push(r.cwd);
      if (t >= to || (r.uuid && seen.has(r.uuid))) continue;
      if (r.uuid) seen.add(r.uuid);
      if (r.type === 'assistant') { const s = r.isApiErrorMessage || r.message?.model === '<synthetic>' ? '' : textOf(r.message?.content).trim(); if (s) c.rows.push({ t, who: 'reply', text: s, end: r.message.stop_reason !== 'tool_use' }); continue; }
      const s = typed(r);
      if (s) for (const p of pieces(s)) c.rows.push({ t, ...p });
    }
  }
  const opened = talks.size ? openedIn(home, env) : new Map(), out = [];
  for (const c of talks.values()) {
    c.rows.sort((a, b) => a.t - b.t);
    const rows = [];
    let reply = null;
    for (const r of c.rows) {
      if (r.who === 'reply') { if (r.end || !reply?.end) reply = r; continue; }
      if (r.t < from) { reply = null; continue; }
      if (reply) rows.push(reply.t < from || !rows.length ? { ...reply, who: 'earlier' } : reply);
      reply = null;
      rows.push(r);
    }
    if (!rows.length) continue;
    if (reply) rows.push(reply);
    const cwd = opened.get(c.id) || c.cwds.find((x) => slug(x) === c.dir) || c.cwds[0];
    out.push({ folder: cwd ? mainFolder(cwd) : '', rows });
  }
  out.sort((a, b) => a.folder.localeCompare(b.folder) || a.rows[0].t - b.rows[0].t);
  return { read, talks: out };
}

function longest(sizes, budget) {
  const s = [...sizes].sort((a, b) => a - b);
  let left = budget;
  for (let i = 0; i < s.length; i++) { const each = Math.floor(left / (s.length - i)); if (s[i] > each) return each; left -= s[i]; }
  return Infinity;
}

const size = (s) => [...s].length;
function cut(s, max) {
  const a = [...s];
  if (a.length <= max) return s;
  const head = Math.ceil(max / 2);
  return `${a.slice(0, head).join('').trimEnd()} … [${a.length - max} characters left out] … ${a.slice(a.length - (max - head)).join('').trimStart()}`;
}

function trim(talks, days) {
  const rows = talks.flatMap((c) => c.rows), whole = rows.filter((r) => r.who === 'user'), rest = rows.filter((r) => r.who !== 'user');
  const left = PER_DAY * Math.max(DAYS_MIN, days) - rows.length * LABEL - whole.reduce((n, r) => n + Math.min(TYPED_MAX, size(r.text)), 0);
  const max = Math.max(REPLY_MIN, longest(rest.map((r) => size(r.text)), left));
  return { max, talks: talks.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r, text: cut(r.text, r.who === 'user' ? TYPED_MAX : max) })) })) };
}

const NAME = { user: 'user', pasted: 'user pasted', reply: 'reply', earlier: 'reply before that' };
function pages(talks) {
  const out = [];
  let page = '';
  talks.forEach((c, i) => {
    const head = `\n== ${c.folder || 'no folder'} · conversation ${i + 1}\n`;
    c.rows.forEach((r, k) => {
      const row = `${r.who === 'user' || r.who === 'pasted' ? `[${local(r.t)}] ` : ''}${NAME[r.who]}: ${r.text}\n`;
      if (page && Buffer.byteLength(page + head + row) > PAGE) { out.push(page); page = head + row; } else page += (k ? '' : head) + row;
    });
  });
  if (page) out.push(page);
  return out;
}

function main(argv) {
  const [dir, ...rest] = argv, opt = {};
  for (let i = 0; i < rest.length; i += 2) {
    const k = /^--(from|to|page)$/.exec(rest[i])?.[1];
    if (!k || rest[i + 1] == null) { process.stderr.write('usage: puddle report-gather [--from <time>] [--to <time>] [--page <n>]\n'); return 2; }
    opt[k] = rest[i + 1];
  }
  const now = Math.floor(Date.now() / 1000) * 1000, start = opt.from || last(dir);
  const from = start ? moment(start) : now - 7 * DAY, asked = opt.to ? moment(opt.to, true) : now;
  if (Number.isNaN(from)) { process.stderr.write(`puddle: --from: needs YYYY-MM-DD or YYYY-MM-DDTHH:MM, got ${JSON.stringify(start)}\n`); return 1; }
  if (Number.isNaN(asked)) { process.stderr.write(`puddle: --to: needs YYYY-MM-DD or YYYY-MM-DDTHH:MM, got ${JSON.stringify(opt.to)}\n`); return 1; }
  const to = Math.min(asked, now), page = Number(opt.page || 1);
  if (from >= to) { process.stderr.write(`puddle: --from: needs a time before ${local(to, true)}, got ${local(from, true)}\n`); return 1; }
  const until = local(asked <= now && opt.to && !opt.to.includes('T') ? to - 1000 : to, true), range = { from: local(from).slice(0, 10), to: until.slice(0, 10), until };
  const found = gather({ from, to }), { max, talks } = trim(found.talks, (to - from) / DAY), list = pages(talks);
  if (!Number.isInteger(page) || page < 1 || page > Math.max(1, list.length)) { process.stderr.write(`puddle: --page: needs 1 to ${Math.max(1, list.length)}, got ${JSON.stringify(opt.page)}\n`); return 1; }
  const n = talks.reduce((s, c) => s + c.rows.filter((r) => r.who === 'user').length, 0);
  process.stdout.write(`Claude Code · ${local(from, true)} to ${until} · ${talks.length} conversations · ${n} messages · page ${page} of ${Math.max(1, list.length)}\nrange: ${JSON.stringify(range)}\n`
    + (list.length ? `Messages are whole up to ${TYPED_MAX} characters, replies and pasted text up to ${max}, start and end kept.\n${list[page - 1]}` : 'Nothing typed in this range.\n')
    + (page < list.length ? `\nNext page: report-gather --from ${local(from, true)} --to ${opt.to && asked <= now ? opt.to : local(to, true)} --page ${page + 1}\n` : ''));
  return 0;
}

module.exports = { gather, trim, pages, cut, longest, moment, local, main };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
