import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { estimateCost, costOfRow, sameCost, changedSince, priceAttrs, pricesWere, PRICE_ATTRS, PRICES_NOTE } from './pricing.js';
import zlib from 'node:zlib';
import v8 from 'node:v8';
import { makeFollower, byteAt, eachPiece, lineAt } from './lines.js';
import { makeTurns } from './turns.js';
import { dbStamp } from './other-db.js';
import { makeRollout, watchCodexUnseen } from './codex-backfill.js';
import { parseAntigravityTranscript, antigravitySteps, antigravityIndex, antigravityOwner, watchAntigravityUnseen } from './antigravity-backfill.js';
import { canonicalClient } from './agents.js';
import { commandKind, fileExt } from './kinds.js';
import { SIDE } from './cards/count.js';
import { isAsked } from './cards/prompts.js';
import { ASKS_YOU } from './worktime.js';
import { isLog, listLogs } from './log-watch.js';
import { fileMemory } from './file-memory.js';
import { fits, faultOf } from './otlp.js';

const PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const CODEX = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
const ANTIGRAVITY_HOMES = process.env.ANTIGRAVITY_HOME
  ? [['antigravity-app', path.join(process.env.ANTIGRAVITY_HOME, 'brain')]]
  : [
      ['antigravity-app', path.join(os.homedir(), '.gemini', 'antigravity', 'brain')],
      ['antigravity-cli', path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain')],
      ['antigravity-ide', path.join(os.homedir(), '.gemini', 'antigravity-ide', 'brain')],
    ];
export const LOG_FOLDERS = [PROJECTS, CODEX, ...ANTIGRAVITY_HOMES.map(([, d]) => d)];
const SETTLE_MS = 60_000;
const SENDS_KEPT = 1000;
const OPENED_MOST = 3600_000;
const LISTING_SHARE = 9;
const PLACE_LEAST = 1048576, PLACE_SHARE = 9;

const accountFile = fileMemory();
function account() {
  try {
    const a = accountFile(path.join(os.homedir(), '.claude.json'), (text) => JSON.parse(text).oauthAccount) || {};
    return { email: a.emailAddress || null, account_uuid: a.accountUuid || null, organization_id: a.organizationUuid || null };
  } catch { return { email: null, account_uuid: null, organization_id: null }; }
}

const types = new Map(), titled = new Map();
const agentTitle = (d) => (typeof d === 'string' && d.trim() ? [...d.replace(/\s+/g, ' ').trim()].slice(0, 80).join('').trim() : null);
const agentMeta = (file) => {
  if (!types.has(file)) { let m = {}; try { m = JSON.parse(fs.readFileSync(file.replace(/\.jsonl(\.zst)?$/, '.meta.json'), 'utf8')) || {}; } catch {} const t = m.agentType; types.set(file, { name: typeof t === 'string' && /^[\w:.-]{1,60}$/.test(t) ? t : 'subagent', title: agentTitle(m.description) }); }
  return types.get(file);
};

const stats = (files) => files.map((f) => { let mtimeMs = 0, size = 0; try { ({ mtimeMs, size } = fs.statSync(f)); } catch {} return { f, mtimeMs, size }; }).sort((a, b) => b.mtimeMs - a.mtimeMs);
const newest = (files) => stats(files).map((x) => x.f);
const inside = (dir, files) => files.filter((f) => f.startsWith(dir + path.sep) && isLog(f));
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const labels = (name, input) => (name === 'Bash' ? { cmd_kind: commandKind(input?.command) } : EDITS.has(name) ? { ext: fileExt(input?.file_path || input?.notebook_path) } : {});
const linesOf = (s) => (typeof s === 'string' && s ? s.split('\n') : []);
const realLines = (s) => { const a = linesOf(s); return a.at(-1) === '' ? a.slice(0, -1) : a; };
const diffLines = (from, to) => diffRows(linesOf(from), linesOf(to));
function diffRows(a, b) {
  let start = 0, enda = a.length, endb = b.length;
  while (start < enda && start < endb && a[start] === b[start]) start++;
  while (enda > start && endb > start && a[enda - 1] === b[endb - 1]) { enda--; endb--; }
  const rows = enda - start, cols = endb - start;
  if (!rows || !cols || rows * cols > 4_000_000) return [cols, rows];
  let prev = new Uint32Array(cols + 1), row = new Uint32Array(cols + 1);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) row[j + 1] = a[start + i] === b[start + j] ? prev[j] + 1 : Math.max(prev[j + 1], row[j]);
    [prev, row] = [row, prev];
  }
  return [cols - prev[cols], rows - prev[cols]];
}
const wrote = (name, input) => (name === 'Write' ? [realLines(input?.content).length, 0] : name === 'Edit' ? diffLines(input?.old_string, input?.new_string)
  : name === 'MultiEdit' ? (Array.isArray(input?.edits) ? input.edits : []).map((e) => diffLines(e?.old_string, e?.new_string)).reduce((t, d) => [t[0] + d[0], t[1] + d[1]], [0, 0]) : null);
const patched = (u, asked) => {
  if (!Array.isArray(u.structuredPatch) || (!u.structuredPatch.length && u.type === 'create')) return asked;
  const all = u.structuredPatch.flatMap((h) => (Array.isArray(h?.lines) ? h.lines : [])), n = (sign) => all.filter((l) => String(l).startsWith(sign)).length;
  return [n('+'), n('-')];
};
const HELD_LINES = 20 * 4500;
const lineHash = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0) || 1; };
const hashed = (list) => Uint32Array.from(list, lineHash);
const said = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((b) => (typeof b?.text === 'string' ? b.text : '')).join('') : '');
function wholeFile(text) {
  const out = [];
  for (const l of text.split('\n')) {
    const m = l.match(/^\s*(\d+)[\t→](.*)$/s);
    if (m && Number(m[1]) === out.length + 1) out.push(lineHash(m[2]));
    else if (out.length && (l === '' || l.startsWith('<system-reminder'))) break;
    else return null;
  }
  return out.length ? Uint32Array.from(out) : null;
}
function edited(had, from, to, all) {
  const n = from.length, edge = (h, o, w) => (h === o ? w : o === w ? h : 0), find = (whole, at) => {
    for (let i = at; i + n <= had.length; i++) { let ok = true; for (let j = whole ? 0 : 1; ok && j < (whole ? n : n - 1); j++) ok = had[i + j] === from[j]; if (ok) return i; }
    return -1;
  };
  const out = [];
  let at = 0, i = n ? find(true, 0) : -1;
  if (i < 0 && n > 2 && to.length > 1 && (i = find(false, 0)) >= 0) return Uint32Array.from([...had.subarray(0, i), edge(had[i], from[0], to[0]), ...to.slice(1, -1), edge(had[i + n - 1], from[n - 1], to.at(-1)), ...had.subarray(i + n)]);
  for (; i >= 0; i = all ? find(true, at) : -1) { for (; at < i; at++) out.push(had[at]); for (const h of to) out.push(h); at = i + n; }
  for (; at < had.length; at++) out.push(had[at]);
  return Uint32Array.from(out);
}
function makeHeld() {
  const files = new Map(), pending = new Map();
  let lines = 0;
  const put = (k, rows) => {
    lines -= files.get(k)?.length || 0; files.delete(k);
    if (rows) { files.set(k, rows); lines += rows.length; }
    for (const [old, h] of files) { if (lines <= HELD_LINES) break; files.delete(old); lines -= h.length; }
  };
  return {
    asked(id, name, i) {
      if (typeof i?.file_path !== 'string') return;
      const k = fp(i.file_path);
      if (name === 'Read' && i.offset == null && i.limit == null) pending.set(id, { k, name });
      else if (name === 'Write') pending.set(id, { k, name, rows: hashed(realLines(i.content)) });
      else if (name === 'Edit' || name === 'MultiEdit') pending.set(id, { k, edits: (name === 'Edit' ? [i] : Array.isArray(i.edits) ? i.edits : []).map((e) => [hashed(linesOf(e?.old_string)), hashed(linesOf(e?.new_string)), e?.replace_all === true]) });
    },
    done(id, failed, text) {
      const p = pending.get(id); pending.delete(id);
      if (!p || failed) return null;
      const had = files.get(p.k);
      if (p.name === 'Read') { const rows = wholeFile(text); if (rows) put(p.k, rows); return null; }
      if (p.edits) { if (had) put(p.k, p.edits.reduce((h, [a, b, all]) => edited(h, a, b, all), had)); return null; }
      put(p.k, p.rows);
      if (/^File created successfully/.test(text)) return null;
      return had ? { lines: diffRows(had, p.rows), rebuilt: 1 } : { lines: [p.rows.length, null], removed_unknown: 1 };
    },
    empty: () => !files.size && !pending.size,
  };
}
const shellLines = (d) => {
  if (!d || typeof d !== 'object' || d.unavailable) return null;
  const files = Array.isArray(d.files) ? d.files : [], names = Array.isArray(d.changedFiles) ? d.changedFiles : files;
  const count = (h, sign) => (Array.isArray(h?.lines) ? h.lines : []).filter((l) => String(l).startsWith(sign)).length;
  const list = Array.isArray(d.changedLines) ? d.changedLines : files.map((f) => (Array.isArray(f?.hunks) ? { added: f.hunks.reduce((n, h) => n + count(h, '+'), 0), removed: f.hunks.reduce((n, h) => n + count(h, '-'), 0) } : null));
  const sum = (k) => list.reduce((n, x) => n + (num(x?.[k]) || 0), 0);
  return names.length ? { added: sum('added'), removed: sum('removed'), files: names.length, uncounted: list.filter((x) => !x).length || null } : null;
};
const readLog = (file) => (file.endsWith('.zst') ? zlib.zstdDecompressSync(fs.readFileSync(file)) : fs.readFileSync(file)).toString('utf8');

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  if (content.some((b) => b?.type === 'tool_result')) return null;
  const parts = content.filter((b) => b?.type === 'text' && !String(b.text).startsWith('<system-reminder>')).map((b) => b.text);
  return parts.length ? parts.join('') : null;
};

const SOURCES = { human: 'typed', 'task-notification': 'notification', task_notification: 'notification', peer: 'peer', coordinator: 'coordinator', sdk: 'sdk', scheduled: 'scheduled', host_synthetic: 'host' };
const sourceOf = (r) => SOURCES[r.origin?.kind] || SOURCES[r.turnOrigin] || (r.origin?.kind || r.turnOrigin ? 'other' : null);
const written = (content) => {
  const text = textOf(content), images = Array.isArray(content) ? content.filter((b) => b?.type === 'image').length : 0;
  return { text, length: text == null ? (images ? 0 : null) : text.length, images: images || null };
};
const modelId = (m) => fits('model', m)?.replace(/\[.*\]$/, '') ?? null;
const word = (v) => fits('word', v);
const SHAPES = Object.entries({ sessionId: 'key', uuid: 'key', requestId: 'key', promptId: 'key', agentId: 'key', requestRef: 'key', toolUseId: 'key', id: 'key', effort: 'word', permissionMode: 'word', toolDenialKind: 'word',
  entrypoint: 'app', version: 'app', requestedModel: 'ref', attributionSkill: 'ref', attributionPlugin: 'ref', attributionMcpServer: 'ref' });
const shaped = (r) => { for (const [k, kind] of SHAPES) if (r[k] != null) r[k] = fits(kind, r[k]); };
const decisionOf = (d) => { const x = d && typeof d === 'object' ? { decision: word(d.decision), source: word(d.source) } : null; return x && (x.decision || x.source) ? x : null; };
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const INTERRUPT = /^\[Request interrupted by user( for tool use)?\]/;
const COMMAND = /^\s*<command-(name|message)>/;
const kindOf = (t) => (COMMAND.test(t) || /^\s*<bash-input>/.test(t) ? 'command' : /^\s*<(local-command|bash)-/.test(t) ? 'output' : /^\s*<task-notification>/.test(t) ? 'notification' : 'other');
const USED = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];
const usageOf = (u) => {
  if (USED.some((k) => u[k]) || !Array.isArray(u.iterations) || !u.iterations.length) return u;
  const sum = (f) => u.iterations.reduce((n, x) => n + (num(f(x)) || 0), 0), hour = (k) => sum((x) => x?.cache_creation?.[k]);
  return { ...u, ...Object.fromEntries(USED.map((k) => [k, sum((x) => x?.[k])])), ...(u.iterations.some((x) => x?.cache_creation) ? { cache_creation: { ephemeral_1h_input_tokens: hour('ephemeral_1h_input_tokens'), ephemeral_5m_input_tokens: hour('ephemeral_5m_input_tokens') } } : {}) };
};
const COUNTED = Object.entries({ input_tokens: 'number', output_tokens: 'number', cache_read_input_tokens: 'number', cache_creation_input_tokens: 'number', speed: 'word', service_tier: 'word', inference_geo: 'word', web_searches: 'number' });
const counted = (u) => {
  const x = usageOf(u), out = {}, cw = x.cache_creation, thinking = x.output_tokens_details?.thinking_tokens;
  for (const [k, kind] of COUNTED) { const v = fits(kind, x[k]); if (v != null) out[k] = v; }
  if (cw) out.cache_creation = { ephemeral_1h_input_tokens: fits('number', cw.ephemeral_1h_input_tokens) ?? undefined, ephemeral_5m_input_tokens: fits('number', cw.ephemeral_5m_input_tokens) ?? undefined };
  if (fits('number', thinking) != null) out.output_tokens_details = { thinking_tokens: thinking };
  return out;
};
const HOOKS = { hook_success: 'success', hook_non_blocking_error: 'error', hook_cancelled: 'cancelled', async_hook_response: 'background' };
function signalOf(r) {
  const a = r.attachment, c = r.compactMetadata, d = a?.newlyDropped;
  if (r.type === 'system' && r.subtype === 'compact_boundary' && c) return ['context_compact', 'cb', { pre_tokens: num(c.preTokens), post_tokens: num(c.postTokens), took_ms: num(c.durationMs), trigger: word(c.trigger), precomputed: c.precomputed === true ? 1 : null }];
  if (r.type === 'system' && r.subtype === 'stop_hook_summary') return ['stop_hooks', 'sh', { hooks: num(r.hookCount) }];
  if (r.type !== 'attachment' || !a) return null;
  if (a.type === 'queued_command' && a.usage) return ['task_usage', 'tu', { total_tokens: num(a.usage.totalTokens), tool_uses: num(a.usage.toolUses), took_ms: num(a.usage.durationMs) }];
  if (Object.hasOwn(HOOKS, a.type)) return ['hook_run', 'hk', { hook_event: word(a.hookEvent), outcome: HOOKS[a.type], took_ms: num(a.durationMs), exit_code: num(a.exitCode) }];
  if (a.type === 'thinking_drop') return ['thinking_drop', 'dr', { blocks_sent: num(a.thinkingBlocksSent), turns_sent: num(a.thinkingTurnsSent), dropped_blocks: num(d?.blockCount), dropped_turns: num(d?.turnCount) }];
  return null;
}
const bgId = (r) => fits('key', r.toolUseResult?.backgroundTaskId);
const fp = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 16);
const keyOf = (file) => createHash('sha256').update(file).digest('hex').slice(0, 24);
function everyLog(dir, out) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) {
    try { return e.code === 'ENOENT' && !fs.lstatSync(dir, { throwIfNoEntry: false }); } catch { return false; }
  }
  let whole = true;
  for (const e of ents) { const p = path.join(dir, e.name); if (e.isDirectory()) whole = everyLog(p, out) && whole; else if (isLog(e.name)) out.push(p); }
  return whole;
}

const KNOWN_TYPES = new Set(['agent-name', 'api-request', 'api-request-blob', 'api-request-shape', 'artifact-autoreact-ledger', 'artifact-comment-monitor', 'assistant', 'atis-latch', 'attachment', 'cost-state', 'custom-title', 'denial-counts', 'file-history-delta', 'file-history-snapshot', 'frame-link', 'isolation-latch', 'last-prompt', 'mode', 'queue-operation', 'relocated', 'system', 'tools-used', 'user', 'summary', 'call-started', 'api-request-route', 'session-owner', 'started', 'result', 'launched']);
const KNOWN_SUBTYPES = new Set(['api_error', 'compact_boundary', 'informational', 'local_command', 'model_refusal_no_fallback', 'stop_hook_summary', 'subagent_file_changes']);
const KNOWN_KEYS = new Set(['toolUseId', 'name', 'input', 'promptUuid', 'lastRowUuid', 'provider', 'credential', 'bashEditDiff', 'heldToConnectors', 'hostSaysNotTyped', 'account', 'accountUuid', 'advisorModel', 'agentId', 'agentName', 'apiBlockIndex', 'apiError', 'apiErrorParams', 'apiErrorStatus', 'apiErrorType', 'apiRefusalCategory', 'apiRefusalExplanation', 'artifactCount', 'artifacts', 'atis', 'attachment', 'attributionAgent', 'attributionMcpServer', 'attributionMcpTool', 'attributionPlugin', 'attributionSkill', 'backup', 'base', 'cacheControl', 'classifierBoundary', 'clientPlatform', 'commandOutcome', 'commandRun', 'commandUuid', 'compactMetadata', 'consecutive', 'content', 'customTitle', 'cwd', 'deliveryId', 'echoWireToolInputs', 'effort', 'entrypoint', 'error', 'failedHookErrorIndexes', 'failedResponseHadNoToolCall', 'frameUrl', 'gitBranch', 'hasOutput', 'hasUnknownModelCost', 'hash', 'holdsPersonsWords', 'hookAdditionalContext', 'hookCount', 'hookErrors', 'hookInfos', 'id', 'imagePasteIds', 'isAbortedMidStream', 'isApiErrorMessage', 'isCompactSummary', 'isMeta', 'isSidechain', 'isSnapshotUpdate', 'isVisibleInTranscriptOnly', 'keep', 'lastPrompt', 'leafUuid', 'level', 'logicalParentUuid', 'madeBy', 'maxRetries', 'mcpCallNotReadOnly', 'mcpMeta', 'message', 'messageId', 'mode', 'modelUsage', 'namesPlanFile', 'operation', 'origin', 'originalModel', 'params', 'parentUuid', 'path', 'perTurnEffort', 'permissionDecision', 'permissionMode', 'preventedContinuation', 'promptCacheRequested', 'promptId', 'promptSource', 'querySource', 'queueSkipAttachments', 'queueSkipSlashCommands', 'queueTranscriptOnly', 'quotaLimits', 'reason', 'refusedMessageId', 'refusedUserMessageUuid', 'relocatedCwd', 'rendered', 'renderedBesideToolResult', 'renderedInHumanTurn', 'renderedRole', 'requestDigest', 'requestId', 'requestRef', 'requestSessionId', 'requestedModel', 'retryAttempt', 'retryInMs', 'rowSource', 'sandboxed', 'sentAtMs', 'serverClassifierContext', 'serverClassifierRequest', 'sessionId', 'shape', 'shapeHash', 'side', 'slug', 'snapshot', 'snapshotMessageId', 'source', 'sourceToolAssistantUUID', 'sourceToolUseID', 'startTime', 'staysIfReplyIsCut', 'stopReason', 'streamCutCause', 'subtype', 'summarizedTurnPromptUuids', 'tag', 'tail', 'thinkingDisplay', 'thinkingDurationMs', 'thread', 'timestamp', 'title', 'toolDenialBeforeRun', 'toolDenialKind', 'toolDenialUnanswered', 'toolEndsTurn', 'toolInputStreamMs', 'toolResultFileRefusal', 'toolResultRemedy', 'toolResultScreened', 'toolUseID', 'toolUseResult', 'tools', 'total', 'totalAPIDuration', 'totalAPIDurationWithoutRetries', 'totalCostUSD', 'totalDuration', 'totalLinesAdded', 'totalLinesRemoved', 'totalToolDuration', 'trackingPath', 'turnAttributionKey', 'turnCompanion', 'turnOrigin', 'turnPosition', 'turnPromptId', 'type', 'userType', 'uuid', 'v', 'version', 'wakeupSource', 'wakeupText', 'wireIngestContext', 'wireToolInputs', 'summary']);
const unseen = new Map();
export const noteUnseen = (what) => { if (typeof what !== 'string' || !/^[\w-]{1,40}( [\w-]{1,40}){2}$/.test(what)) return; if (unseen.has(what)) unseen.set(what, unseen.get(what) + 1); else if (unseen.size < 100) unseen.set(what, 1); };
watchCodexUnseen((w) => noteUnseen(w));
watchAntigravityUnseen((w) => noteUnseen(w));
export const unseenNames = () => Object.fromEntries([...unseen].sort((a, b) => b[1] - a[1]).slice(0, 30));
const inspect = (r) => {
  if (!KNOWN_TYPES.has(r.type)) noteUnseen(`claude type ${r.type}`);
  else if (r.type === 'system' && r.subtype && !KNOWN_SUBTYPES.has(r.subtype)) noteUnseen(`claude system ${r.subtype}`);
  for (const k of Object.keys(r)) if (!KNOWN_KEYS.has(k)) noteUnseen(`claude key ${k}`);
  if (r.origin?.kind && !SOURCES[r.origin.kind]) noteUnseen(`claude origin ${r.origin.kind}`);
};

const PARSED = () => ({ reqs: new Map(), uses: new Map(), background: new Map(), prompts: new Map(), meta: new Map(), current: new Map(), copied: new Set(), heard: new Map(), states: new Map(), stateOf: new Map(),
  began: new Map(), orphans: new Map(), unsure: new Set(), totals: new Map(), bgDone: new Map(), modes: new Map(), starts: new Map(), sends: new Map(), latest: new Map(), ended: { reqs: new Set(), uses: new Set() } });
const waitKey = (sid, content) => sid + '\0' + fp(content);
export function makeTranscriptParser(had = null) {
  const kept = had?.kept || PARSED();
  const { reqs, uses, background, prompts, meta, current, copied, heard, states, stateOf, began, orphans, unsure, totals, bgDone, modes, starts, sends, latest, ended } = kept;
  let lastTs = had?.lastTs || 0, origins = had?.origins || false;
  const limits = [], asked = new Set(), aside = new Map(), metaOnly = new Set(), mains = new Set(), held = makeHeld(), queued = new Map(had?.queued || []);
  const open = (later) => {
    const wait = new Set([...later?.results || []].map((x) => x.id)), asks = new Set(later?.reqs), last = new Set([...[...stateOf.values()].map((x) => x.key), ...later?.states || []]);
    const finished = (id) => bgDone.has(id) && background.has(id) && !wait.has(background.get(id).id), running = new Set([...background].filter(([id]) => !finished(id)).map(([, x]) => x.id));
    const req = (id) => !ended.reqs.has(id) || asks.has(id), use = (id) => !ended.uses.has(id) || wait.has(id) || running.has(id), task = (id) => !finished(id);
    const some = (m, keeps) => new Map([...m].filter(([k]) => keeps(k))), of = (set, keeps) => new Set([...set].filter(keeps));
    return { ...kept, reqs: some(reqs, req), uses: some(uses, use), began: some(began, use), copied: of(copied, (id) => !ended.uses.has(id)), background: some(background, task), bgDone: some(bgDone, task),
      states: some(states, (k) => last.has(k)), ended: { reqs: of(ended.reqs, (id) => asks.has(id)), uses: of(ended.uses, use) } };
  };
  const keep = (later) => (held.empty() ? { kept: open(later), lastTs, origins, queued: [...queued.values()] } : null);
  function feed(text, from = 0) {
    const changed = { reqs: new Set(), results: [], prompts: new Set(), lines: [], interrupts: [], retries: [], totals: new Set(), bgDone: [], starts: [], states: new Set(), changes: [], signals: [], orphans: new Set() };
    const signal = (r, ts, [name, kind, attrs], id = r.uuid) => { if (!id) return; const x = { key: `${kind}:${id}`, ts, session_id: r.sessionId, agent: r.isSidechain && r.agentId ? String(r.agentId) : null, name, attrs }; changed.signals.push(x); };
    const bytes = byteAt(text, from);
    let next = 0;
    for (const line of text.split('\n')) {
      const at = next; next += line.length + 1;
      if (!line.trim()) continue;
      let r; try { r = JSON.parse(line); } catch { continue; }
      if (!r || typeof r !== 'object') continue;
      inspect(r); shaped(r);
      if (r.type === 'cost-state' && r.sessionId) {
        const start = num(r.startTime);
        if (start != null && (lastTs || start)) {
          const key = `st:${r.sessionId}:${start}`;
          totals.set(key, { key, ts: lastTs || start, session_id: r.sessionId, total_ms: num(r.totalDuration), api_ms: num(r.totalAPIDuration), api_ms_no_retry: num(r.totalAPIDurationWithoutRetries),
            tool_ms: num(r.totalToolDuration), cost: num(r.totalCostUSD), lines_added: num(r.totalLinesAdded), lines_removed: num(r.totalLinesRemoved) });
          changed.totals.add(key);
          const at = lastTs || start, id = `cs:${r.sessionId}:${start}:${at}`, was = stateOf.get(start), mine = heard.get(r.sessionId), others = [...heard].filter(([sid]) => sid !== r.sessionId).map(([, h]) => h.last);
          const from = was ? (was.session_id === r.sessionId || others.every((t) => t <= was.ts) ? was.ts : null) : mine && !mine.copied && !others.length && mine.first - start <= OPENED_MOST ? start : null;
          const models = new Map();
          for (const [m, u] of Object.entries(r.modelUsage && typeof r.modelUsage === 'object' ? r.modelUsage : {})) {
            const model = modelId(m); if (!model || !u) continue;
            const x = models.get(model) || models.set(model, { input: 0, output: 0, read: 0, write: 0, hour: 0, cost: 0, searches: 0, hourSaid: true }).get(model);
            if (num(u.cacheCreationEphemeral1hInputTokens) == null) x.hourSaid = false;
            for (const [k, name] of [['input', 'inputTokens'], ['output', 'outputTokens'], ['read', 'cacheReadInputTokens'], ['write', 'cacheCreationInputTokens'], ['hour', 'cacheCreationEphemeral1hInputTokens'], ['cost', 'costUSD'], ['searches', 'webSearchRequests']]) x[k] += num(u[name]) || 0;
          }
          const state = { ...totals.get(key), key: id, start, from, prev: from != null && was ? was.key : null, ...(states.has(id) ? { from: states.get(id).from, prev: states.get(id).prev } : {}), models };
          states.set(id, state); stateOf.set(start, state); changed.states.add(id);
        }
        continue;
      }
      if (r.type === 'queue-operation' && r.sessionId) {
        const t = Date.parse(r.timestamp), c = typeof r.content === 'string' ? r.content : null;
        if (r.operation === 'enqueue' && t && c) { const k = waitKey(r.sessionId, c); if (!queued.has(k)) queued.set(k, { t, at: bytes(at) }); }
        continue;
      }
      if (r.type === 'denial-counts' && r.sessionId && lastTs) { signal(r, lastTs, ['denials', 'dc', { consecutive: num(r.consecutive), total: num(r.total) }], `${r.sessionId}:${lastTs}`); continue; }
      const ts = Date.parse(r.timestamp);
      if (!ts || !r.sessionId) continue;
      if (r.type === 'call-started') { if (r.toolUseId) began.set(r.toolUseId, ts); continue; }
      if (!origins && (r.origin || r.turnOrigin || r.attachment?.origin)) {
        origins = true;
        for (const id of unsure) { Object.assign(prompts.get(id), { source: 'other', said: false }); changed.prompts.add(id); }
        unsure.clear();
      }
      if (r.type === 'assistant' && r.requestSessionId && r.requestSessionId !== r.sessionId) {
        for (const b of Array.isArray(r.message?.content) ? r.message.content : []) if (b?.type === 'tool_use' && fits('key', b.id)) copied.add(b.id);
        const u = r.message?.usage;
        if (r.requestId && u && fits('key', r.requestSessionId) && r.message.model && r.message.model !== '<synthetic>') { orphans.set(r.requestId, { ts, model: fits('model', r.message.model), usage: counted(u), session_id: r.requestSessionId, agent: r.isSidechain && r.agentId ? String(r.agentId) : null }); changed.orphans.add(r.requestId); }
        heard.set(r.sessionId, { first: ts, last: ts, ...heard.get(r.sessionId), copied: true });
        continue;
      }
      if (!r.isSidechain) mains.add(r.sessionId);
      const before = lastTs, h = heard.get(r.sessionId);
      lastTs = ts;
      if (h) h.last = Math.max(h.last, ts); else heard.set(r.sessionId, { first: ts, last: ts });
      if (r.type === 'system' && r.subtype === 'subagent_file_changes' && r.uuid) { const c = shellLines(r.bashEditDiff); if (c) { const x = { key: `sc:${r.uuid}`, ts, session_id: r.sessionId, ...c }; changed.changes.push(x); } }
      const sign = signalOf(r); if (sign) signal(r, ts, sign);
      if (r.type === 'api-request' && r.id) { sends.set(r.id, ts); if (sends.size > SENDS_KEPT) sends.delete(sends.keys().next().value); }
      if (r.type === 'user' && r.permissionMode) modes.set(r.sessionId, r.permissionMode);
      if (r.type === 'system' && r.subtype === 'api_error' && r.uuid) {
        const x = { key: `ar:${r.uuid}`, ts, session_id: r.sessionId, status: num(r.error?.status ?? r.apiErrorStatus), attempt: num(r.retryAttempt), wait_ms: num(r.retryInMs), max: num(r.maxRetries) };
        changed.retries.push(x);
      }
      if (r.isApiErrorMessage && (r.apiError === 'usage_limit_reached' || r.error === 'rate_limit')) {
        const q = r.quotaLimits || r.apiErrorParams?.rate_limit_info || {}, kind = String(q.rateLimitType || ''), reset = Number(q.resetsAt);
        if (kind === 'five_hour' || kind === 'seven_day') limits.push({ ts, kind, resets: reset ? reset * (reset < 1e12 ? 1000 : 1) : null });
      }
      if (!meta.has(r.sessionId) || r.version) { const was = meta.get(r.sessionId); meta.set(r.sessionId, { entrypoint: r.entrypoint || was?.entrypoint || null, version: r.version || was?.version || null }); }
      const ahead = r.type === 'attachment' && r.attachment?.type === 'queued_command' && r.attachment.commandMode === 'prompt' && r.attachment.origin?.kind === 'human' ? r.attachment : null;
      const sentAhead = ahead ? written(ahead.prompt) : null;
      if (sentAhead?.length != null && r.uuid && !r.isSidechain) {
        if (!prompts.has(r.uuid)) {
          const at = Date.parse(ahead.timestamp);
          prompts.set(r.uuid, { ts, length: sentAhead.length, session_id: r.sessionId, source: SOURCES.human, said: true, subkind: null, mode: modes.get(r.sessionId) || null,
            queued_ms: at && at < ts && ts - at < 86400_000 ? ts - at : null, images: sentAhead.images, queued: 1 });
          changed.prompts.add(r.uuid);
        }
        continue;
      }
      const m = r.message;
      if (r.type === 'assistant' && m && r.requestId && m.usage && m.model && m.model !== '<synthetic>') {
        const prev = reqs.get(r.requestId), sent = sends.get(r.requestRef);
        const thread = `${r.sessionId}\0${(r.isSidechain && r.agentId) || ''}`, was = latest.get(thread);
        if (was && was !== r.requestId) ended.reqs.add(was);
        latest.set(thread, r.requestId); ended.reqs.delete(r.requestId);
        sends.delete(r.requestRef);
        reqs.set(r.requestId, { ts: Math.max(prev?.ts || 0, ts), model: fits('model', m.model), usage: counted(m.usage), session_id: r.sessionId, prompt_id: r.promptId || prev?.prompt_id || current.get(r.sessionId) || null,
          effort: r.effort || prev?.effort || null, agent: r.isSidechain && r.agentId ? String(r.agentId) : prev?.agent || null,
          start: sent ?? (prev ? prev.start : before && before <= ts ? before : null),
          thinking_ms: (prev?.thinking_ms || 0) + (num(r.thinkingDurationMs) || 0) || null, stop_reason: word(m.stop_reason) || prev?.stop_reason || null,
          aborted: r.isAbortedMidStream === true || prev?.aborted || null, requested_model: r.requestedModel || prev?.requested_model || null,
          skill: r.attributionSkill || prev?.skill || null, plugin: r.attributionPlugin || prev?.plugin || null, mcp: r.attributionMcpServer || prev?.mcp || null,
          missed: num(m.diagnostics?.cache_miss_reason?.cache_missed_input_tokens) ?? prev?.missed ?? null, miss: word(m.diagnostics?.cache_miss_reason?.type) || prev?.miss || null });
        changed.reqs.add(r.requestId);
        const stream = num(r.toolInputStreamMs);
        for (const b of Array.isArray(m.content) ? m.content : []) if (b?.type === 'tool_use' && fits('key', b.id)) { if (r.isSidechain) held.asked(b.id, b.name, b.input); ended.uses.delete(b.id); uses.set(b.id, { name: fits('tool', b.name), ts, session_id: r.sessionId, ...labels(b.name, b.input), title: b.name === 'Agent' || b.name === 'Task' ? agentTitle(b.input?.description) : null,
          background: b.input?.run_in_background === true || null, input_stream_ms: stream, wrote: wrote(b.name, b.input) }); }
      } else if (r.type === 'user' && m) {
        const t = textOf(m.content);
        if (t != null && INTERRUPT.test(t)) {
          const x = { key: `in:${r.uuid || r.sessionId + ':' + ts}`, ts, session_id: r.sessionId, prompt_id: r.promptId || current.get(r.sessionId) || null, during_tool: t.includes('for tool use') };
          changed.interrupts.push(x);
          continue;
        }
        if (r.origin?.kind === 'task-notification' && t) {
          const id = t.match(/<task-id>([^<]{1,80})<\/task-id>/)?.[1];
          if (id && !bgDone.has(id)) { bgDone.set(id, ts); changed.bgDone.push(id); }
        }
        if (r.promptId && !r.isCompactSummary && !(Array.isArray(m.content) && m.content.some((b) => b?.type === 'tool_result'))) {
          if (r.isSidechain) { if (t != null && !r.isMeta) (aside.get(r.promptId) || aside.set(r.promptId, []).get(r.promptId)).push([ts, t.length]); }
          else if (r.isMeta) metaOnly.add(r.promptId); else asked.add(r.promptId);
        }
        if (r.promptId && !r.isMeta && !r.isCompactSummary) current.set(r.sessionId, r.promptId);
        if (Array.isArray(m.content) && m.content.some((b) => b?.type === 'tool_result')) {
          for (const b of m.content) {
            if (b?.type !== 'tool_result' || !fits('key', b.tool_use_id)) continue;
            ended.uses.add(b.tool_use_id);
            if (copied.has(b.tool_use_id)) continue;
            const u = r.toolUseResult && typeof r.toolUseResult === 'object' ? r.toolUseResult : {};
            const x = { id: b.tool_use_id, is_error: !!b.is_error, ts, session_id: r.sessionId, decision: decisionOf(r.permissionDecision), prompt_id: r.promptId || null,
              interrupted: u.interrupted === true || null, denial: r.toolDenialKind || null, sandboxed: typeof r.sandboxed === 'boolean' ? r.sandboxed : null,
              tool_ms: num(u.durationMs ?? u.totalDurationMs), bg: bgId(r), shell: shellLines(u.bashEditDiff),
              timed_out_ms: num(u.timedOutAfterMs), read_lines: num(u.file?.numLines), read_total: num(u.file?.totalLines), read_bytes: num(u.file?.originalSize) };
            if (x.bg && !background.has(x.bg)) background.set(x.bg, x);
            changed.results.push(x);
            const given = !b.is_error && uses.get(b.tool_use_id)?.wrote, over = r.isSidechain ? held.done(b.tool_use_id, b.is_error, said(b.content)) : null;
            if (given && over && !Array.isArray(u.structuredPatch)) { const [added, removed] = over.lines, l = { key: `cl:${b.tool_use_id}`, ts, session_id: r.sessionId, added, removed, rebuilt: over.rebuilt, removed_unknown: over.removed_unknown }; changed.lines.push(l); }
            else if (given) { const [added, removed] = patched(u, given); if (added || removed) { const l = { key: `cl:${b.tool_use_id}`, ts, session_id: r.sessionId, added, removed }; changed.lines.push(l); } }
            const title = fits('key', u.agentId) && uses.get(b.tool_use_id)?.title; if (title && starts.get(String(u.agentId))?.title !== title) { starts.set(String(u.agentId), { title, session_id: r.sessionId }); changed.starts.push(String(u.agentId)); }
          }
        } else if (r.promptId && !r.isSidechain && !r.isMeta && !r.isCompactSummary) {
          const { length, images } = written(m.content), guess = !origins && length != null && (t == null || kindOf(t) === 'other'), typed = sourceOf(r) === SOURCES.human || guess, had = prompts.get(r.promptId);
          if ((!had || (typed && !had.said)) && (t != null || (length != null && typed))) {
            if (guess) unsure.add(r.promptId);
            const key = t == null ? null : waitKey(r.sessionId, t), q = queued.get(key)?.t ?? null; if (q != null) queued.delete(key);
            const sent = num(r.sentAtMs);
            const at = Math.min(...[q, sent].filter((v) => v != null && v <= ts && ts - v < 86400_000), ts);
            prompts.set(r.promptId, { ts, length, session_id: r.sessionId, source: sourceOf(r) || (guess ? SOURCES.human : kindOf(t || '')), said: typed || sourceOf(r) != null, prompt_index: num(r.turnPosition?.promptIndex), turn_index: num(r.turnPosition?.turnIndex), subkind: word(r.origin?.subkind), mode: modes.get(r.sessionId) || null,
              queued_ms: at < ts ? ts - at : null, images, command: t != null && COMMAND.test(t) ? 1 : null });
            changed.prompts.add(r.promptId);
          }
        }
      }
    }
    return changed;
  }
  return { feed, keep, reqs, uses, background, prompts, meta, limits, totals, bgDone, starts, asked, aside, metaOnly, mains, states, began, orphans };
}

export function parseTranscript(text) {
  const p = makeTranscriptParser(), { results, lines, interrupts, retries, changes, signals } = p.feed(text);
  return { ...p, results, lines, interrupts, retries, changes, signals };
}

export function makeBackfill(db, { home, notify, log, progress = () => {}, chunk }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS backfill_files (path TEXT PRIMARY KEY, size INTEGER, mtime_ms REAL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY, down_from INTEGER, down_to INTEGER, reason TEXT, recovered INTEGER DEFAULT 0);
  `);
  const getMeta = (k) => db.prepare('SELECT value FROM meta WHERE key = ?').get(k)?.value ?? null;
  const setMeta = (k, v) => db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));

  const differs = (cols) => cols.map((c) => `events.${c} IS NOT excluded.${c}`).join(' OR ');
  const ins = db.prepare(`
    INSERT INTO events (dedupe, ts, name, user_key, session_id, prompt_id, tool_name, success, duration_ms, model,
      input_tokens, output_tokens, cache_read, cache_creation, cost_usd, prompt_length, decision, error, attrs_json, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'transcript')
    ON CONFLICT(dedupe) DO UPDATE SET
      ts = excluded.ts, model = excluded.model, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
      cache_read = excluded.cache_read, cache_creation = excluded.cache_creation, cost_usd = excluded.cost_usd,
      success = excluded.success, prompt_length = excluded.prompt_length, decision = excluded.decision, attrs_json = excluded.attrs_json,
      prompt_id = COALESCE(excluded.prompt_id, events.prompt_id)
    WHERE events.source = 'transcript' AND (${differs(['ts', 'model', 'input_tokens', 'output_tokens', 'cache_read', 'cache_creation', 'cost_usd', 'success', 'prompt_length', 'decision', 'attrs_json'])}
      OR events.prompt_id IS NOT COALESCE(excluded.prompt_id, events.prompt_id))`);
  const kept = [...['ts', 'model', 'input_tokens', 'output_tokens', 'cache_read', 'cache_creation', 'cost_usd', 'success', 'prompt_length', 'agent', 'prompt_id'].map((c) => [c, `COALESCE(excluded.${c}, events.${c})`]),
    ['attrs_json', "json_patch(COALESCE(events.attrs_json, '{}'), excluded.attrs_json)"]];
  const insCodex = db.prepare(`
    INSERT INTO events (dedupe, ts, name, user_key, session_id, prompt_id, tool_name, success, duration_ms, model,
      input_tokens, output_tokens, cache_read, cache_creation, cost_usd, prompt_length, decision, error, attrs_json, source, agent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'transcript', ?)
    ON CONFLICT(dedupe) DO UPDATE SET
      ${kept.map(([c, v]) => `${c} = ${v}`).join(', ')}
    WHERE events.source = 'transcript' AND (${kept.map(([c, v]) => `events.${c} IS NOT ${v}`).join(' OR ')})`);
  const labelRow = db.prepare("UPDATE events SET attrs_json = json_set(COALESCE(attrs_json, '{}'), '$.cmd_kind', ?, '$.ext', ?) WHERE dedupe = ? AND (json_extract(attrs_json, '$.cmd_kind') IS NOT ? OR json_extract(attrs_json, '$.ext') IS NOT ?)");
  const label = { run: (kind, ext, key) => labelRow.run(kind, ext, key, kind, ext) };
  const agentRows = db.prepare("SELECT dedupe, json_extract(attrs_json, '$.\"agent.title\"') title FROM events WHERE session_id = ? AND json_extract(attrs_json, '$.\"agent.id\"') = ?");
  const setTitle = db.prepare("UPDATE events SET attrs_json = json_set(attrs_json, '$.\"agent.title\"', ?) WHERE dedupe = ?");
  const keptTitle = (ex) => { try { return JSON.parse(ex?.attrs_json || '{}')['agent.title'] || null; } catch { return null; } };
  const timedRow = db.prepare("UPDATE events SET duration_ms = ? WHERE dedupe = ? AND source = 'transcript' AND duration_ms IS NOT ?");
  db.exec('CREATE TABLE IF NOT EXISTS mirror_again (id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT NOT NULL)');
  const patch = db.prepare("UPDATE events SET attrs_json = json_patch(?, COALESCE(attrs_json, '{}')) WHERE dedupe = ? AND source <> 'transcript' AND json_patch(?, COALESCE(attrs_json, '{}')) <> COALESCE(attrs_json, '{}')");
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'mirror_again_dedupe'").get()) {
    db.exec('DELETE FROM mirror_again WHERE id NOT IN (SELECT MAX(id) FROM mirror_again GROUP BY dedupe); CREATE UNIQUE INDEX IF NOT EXISTS mirror_again_dedupe ON mirror_again (dedupe)');
  }
  const sent = () => { try { const m = JSON.parse(fs.readFileSync(path.join(home, 'mirror.json'), 'utf8')); return { last: Number(m.last) || 0, redo: Number(m.redo) || 0 }; } catch { return { last: 0, redo: 0 }; } };
  { const m = sent(); db.prepare('DELETE FROM mirror_again WHERE id <= ? OR NOT EXISTS (SELECT 1 FROM events e WHERE e.dedupe = mirror_again.dedupe AND e.id <= ?)').run(m.redo, m.last); }
  const againRow = db.prepare('INSERT OR REPLACE INTO mirror_again (dedupe) SELECT dedupe FROM events WHERE dedupe = ? AND id <= ?');
  let signedIn = false, stored = 0;
  const newestRow = db.prepare('SELECT MAX(id) m FROM events');
  const again = { run: (key) => { if (signedIn) againRow.run(key, stored); } };
  const { begin, end, back, breathe } = makeTurns(db, { onBegin: () => { stored = Number(newestRow.get().m) || 0; } });
  db.exec('DELETE FROM mirror_again WHERE id < (SELECT MAX(id) - 200000 FROM mirror_again)');
  db.exec('CREATE TABLE IF NOT EXISTS mirror_gone (id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT NOT NULL, session_id TEXT, ts INTEGER)');
  db.exec('DELETE FROM mirror_gone WHERE id < (SELECT MAX(id) - 200000 FROM mirror_gone)');
  const dropRow = db.prepare("DELETE FROM events WHERE dedupe = ? AND source = 'transcript' RETURNING dedupe, session_id, ts");
  const gone = db.prepare('INSERT INTO mirror_gone (dedupe, session_id, ts) VALUES (?, ?, ?)');
  const forget = (key) => { for (const r of dropRow.all(key)) gone.run(r.dedupe, r.session_id, r.ts); };
  const totalRows = db.prepare("SELECT dedupe FROM events WHERE dedupe >= ? AND dedupe < ? AND name = 'code_lines' AND source = 'transcript'");
  const forgetTotals = (sid) => { const at = `cl:${sid}:`; for (const r of totalRows.all(at, `cl:${sid};`)) if (/^\d+$/.test(r.dedupe.slice(at.length))) forget(r.dedupe); };
  if (getMeta('resent_thinking') !== '1') {
    db.prepare("INSERT OR REPLACE INTO mirror_again (dedupe) SELECT dedupe FROM events WHERE id <= ? AND (json_extract(attrs_json, '$.thinking_tokens') > 0 OR json_extract(attrs_json, '$.reasoning_tokens') > 0)").run(sent().last);
    setMeta('resent_thinking', 1);
  }
  if (getMeta('resent_kinds') !== '1') {
    db.prepare("INSERT OR REPLACE INTO mirror_again (dedupe) SELECT dedupe FROM events WHERE id <= ? AND (json_extract(attrs_json, '$.cmd_kind') IS NOT NULL OR json_extract(attrs_json, '$.ext') IS NOT NULL)").run(sent().last);
    setMeta('resent_kinds', 1);
  }
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
  const timed = { run: (ms, key) => { if (Number(timedRow.run(ms, key, ms).changes)) again.run(key); } };
  const fill = (key, extra) => { const j = JSON.stringify(clean(extra)); if (j === '{}') return; if (Number(patch.run(j, key, j).changes)) again.run(key); };
  const dropSession = db.prepare("DELETE FROM events WHERE session_id = ? AND source = 'transcript'");
  const askedBefore = db.prepare("SELECT prompt_id FROM events WHERE session_id = ? AND name = 'user_prompt' AND prompt_id IS NOT NULL AND ts <= ? ORDER BY ts DESC LIMIT 1");
  const adopt = db.prepare("UPDATE events SET prompt_id = ? WHERE dedupe = ? AND source = 'transcript' AND prompt_id IS NULL");
  const writtenAt = db.prepare('SELECT 1 FROM events WHERE dedupe = ? AND ts = ?');
  const ownerRow = db.prepare(`SELECT session_id, json_extract(attrs_json, '$."agent.name"') name FROM events WHERE dedupe >= ? AND dedupe < ? AND json_extract(attrs_json, '$."agent.id"') = ? LIMIT 1`);
  const existing = db.prepare('SELECT ts, duration_ms, source, prompt_id, input_tokens, output_tokens, cache_read, cache_creation, cost_usd, prompt_length, attrs_json FROM events WHERE dedupe = ?');
  const resend = (key, ex, r) => { if (ex && Number(r.changes)) again.run(key); };
  const upUser = db.prepare(`INSERT INTO users (user_key, email, account_uuid, organization_id, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_key) DO UPDATE SET email = COALESCE(users.email, excluded.email), first_seen = MIN(users.first_seen, excluded.first_seen), last_seen = MAX(users.last_seen, excluded.last_seen)`);
  const upSession = db.prepare(`INSERT INTO sessions (session_id, user_key, entrypoint, app_version, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET user_key = COALESCE(sessions.user_key, excluded.user_key), entrypoint = COALESCE(sessions.entrypoint, excluded.entrypoint),
      app_version = COALESCE(sessions.app_version, excluded.app_version), first_seen = MIN(sessions.first_seen, excluded.first_seen), last_seen = MAX(sessions.last_seen, excluded.last_seen)`);
  const fcols = db.prepare('PRAGMA table_info(backfill_files)').all().map((c) => c.name);
  for (const c of ['head', 'tail']) if (!fcols.includes(c)) db.exec(`ALTER TABLE backfill_files ADD COLUMN ${c} TEXT`);
  const fileAt = db.prepare('SELECT size, mtime_ms, head, tail FROM backfill_files WHERE path = ?'), fileRow = { get: (file) => fileAt.get(keyOf(file)) };
  const setFileAt = db.prepare('INSERT INTO backfill_files (path, size, mtime_ms, head, tail) VALUES (?, ?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms, head = excluded.head, tail = excluded.tail'), setFileRow = { run: (file, ...row) => setFileAt.run(keyOf(file), ...row) };
  const bytesAt = (file, from, to) => { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(Math.max(0, to - from)); fs.readSync(fd, b, 0, b.length, from); return b; } finally { fs.closeSync(fd); } };
  const marks = (file, size) => { try { const h = (b) => createHash('sha256').update(b).digest('hex').slice(0, 24); return { head: h(bytesAt(file, 0, Math.min(size, 65536))), tail: h(bytesAt(file, Math.max(0, size - 4096), size)) }; } catch { return { head: null, tail: null }; } };
  const setFile = { run: (file, size, mtime) => { const m = marks(file, size); setFileRow.run(file, size, mtime, m.head, m.tail); } };
  const rewritten = (file, seen, st) => {
    if (!seen?.head) return false;
    if (st.size < seen.size) return true;
    const m = marks(file, Number(seen.size));
    return m.head !== seen.head || m.tail !== seen.tail;
  };
  const noted = new Map();
  const noteRewritten = (file, seen) => {
    const k = `${seen.size}:${seen.head}`; if (noted.get(file) === k) return false; noted.set(file, k);
    setMeta('history_edited', (Number(getMeta('history_edited')) || 0) + 1); setMeta('history_edited_at', Date.now());
    return true;
  };

  const nothing = () => ({ reqs: new Set(), results: new Set(), prompts: new Set(), lines: new Set(), interrupts: new Set(), retries: new Set(), totals: new Set(), bgDone: new Set(), starts: new Set(), states: new Set(), changes: new Set(), signals: new Set(), orphans: new Set() });
  const setBg = db.prepare("UPDATE events SET attrs_json = json_set(COALESCE(attrs_json, '{}'), '$.bg_ms', ?) WHERE dedupe = ? AND source = 'transcript' AND json_extract(attrs_json, '$.bg_ms') IS NOT ?");
  const reqExtra = (q) => ({ thinking_ms: q.thinking_ms, stop_reason: q.stop_reason, aborted: q.aborted, requested_model: q.requested_model !== q.model ? q.requested_model : null,
    'skill.name': q.skill, 'plugin.name': q.plugin, 'mcp_server.name': q.mcp, cache_missed_tokens: q.missed, cache_miss: q.miss });
  const promptExtra = (pr) => ({ 'prompt.source': pr.source, 'prompt.subkind': pr.subkind, permission_mode: pr.mode, queued_ms: pr.queued_ms, images: pr.images, 'prompt.queued': pr.queued, 'prompt.command': pr.command, prompt_index: pr.prompt_index, turn_index: pr.turn_index });
  const VERSION = 16, PLACE = `${VERSION}.2`;
  db.exec('CREATE TABLE IF NOT EXISTS backfill_places (path TEXT PRIMARY KEY, v TEXT, ino INTEGER, offset INTEGER, head TEXT, tail TEXT, state BLOB)');
  const placeRow = db.prepare('SELECT ino, offset, head, tail, state FROM backfill_places WHERE path = ? AND v = ?');
  const setPlaceRow = db.prepare('INSERT INTO backfill_places (path, v, ino, offset, head, tail, state) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET v = excluded.v, ino = excluded.ino, offset = excluded.offset, head = excluded.head, tail = excluded.tail, state = excluded.state');
  const plainPaths = db.prepare("SELECT path FROM backfill_files WHERE length(path) <> 24 OR path GLOB '*[^0-9a-f]*'"), oldPlaces = db.prepare('SELECT 1 FROM backfill_places WHERE v IS NOT ? LIMIT 1');
  if (plainPaths.get() || oldPlaces.get(PLACE)) {
    db.exec('PRAGMA secure_delete = ON');
    begin();
    try {
      const rekey = db.prepare('UPDATE OR REPLACE backfill_files SET path = ? WHERE path = ?');
      for (const { path: f } of plainPaths.all()) rekey.run(keyOf(f), f);
      db.prepare('DELETE FROM backfill_places WHERE v IS NOT ?').run(PLACE);
      end();
    } catch (e) { back(); throw e; } finally { db.exec('PRAGMA secure_delete = OFF'); }
  }
  if (getMeta('freed_cleared') !== '1') {
    try {
      const file = db.prepare('PRAGMA database_list').get()?.file, t = Date.now();
      if (file && db.prepare('PRAGMA freelist_count').get().freelist_count) {
        const { bavail, bsize } = fs.statfsSync(path.dirname(file));
        if (bavail * bsize < 3 * fs.statSync(file).size) throw Object.assign(new Error('disk'), { code: 'ENOSPC', syscall: 'statfs' });
        db.exec('VACUUM'); db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        log?.(`freed pages cleared in ${Date.now() - t} ms`);
      }
      setMeta('freed_cleared', 1);
    } catch (e) { log?.(`freed pages: ${faultOf(e)}`); }
  }
  const ownDb = (dir, file) => path.join(path.dirname(dir), 'conversations', `${path.relative(dir, file).split(path.sep)[0]}.db`);
  const dropLost = () => {
    const logs = [];
    if (LOG_FOLDERS.map((dir) => everyLog(dir, logs)).includes(false)) return;
    const there = new Set(logs.map(keyOf));
    for (const [, dir] of ANTIGRAVITY_HOMES) for (const f of inside(dir, logs)) there.add(keyOf(ownDb(dir, f)));
    const lost = ['backfill_files', 'backfill_places'].map((t) => [t, db.prepare(`SELECT path FROM ${t}`).all().filter((r) => !there.has(r.path))]);
    if (!lost.some(([, list]) => list.length)) return;
    begin();
    try { for (const [t, list] of lost) { const drop = db.prepare(`DELETE FROM ${t} WHERE path = ?`); for (const r of list) { breathe(); drop.run(r.path); } } end(); } catch (e) { back(); throw e; }
  };
  const savePlace = (file, s, keep, more = false) => {
    if (s.unsaved < Math.max(PLACE_LEAST, PLACE_SHARE * (s.placed || 0)) || (more && s.readMs < PLACE_SHARE * (s.placeMs || 0))) return;
    const t0 = performance.now(), kept = keep(s, s.later), m = kept && marks(file, s.offset);
    if (!m?.head) return;
    const state = zlib.zstdCompressSync(v8.serialize({ kept, later: s.later }));
    setPlaceRow.run(keyOf(file), PLACE, s.ino, s.offset, m.head, m.tail, state);
    s.unsaved = 0; s.placed = state.length; s.readMs = 0; s.placeMs = performance.now() - t0;
  };
  const placeOf = (file, st, open) => {
    const r = file && placeRow.get(keyOf(file), PLACE);
    if (!r || Number(r.ino) !== st.ino || st.size < r.offset) return null;
    const m = marks(file, Number(r.offset));
    if (m.head !== r.head || m.tail !== r.tail) return null;
    try { const { kept, later } = v8.deserialize(zlib.zstdDecompressSync(r.state)); return { ...open(kept, later), offset: Number(r.offset), placed: r.state.length }; } catch { return null; }
  };
  const waiting = (file, list) => list.map(({ t, at }) => { const r = JSON.parse(lineAt(file, at)); if (Date.parse(r.timestamp) !== t) throw new Error('moved'); return [waitKey(r.sessionId, r.content), { t, at }]; });
  const followed = makeFollower((file, st) => ({ unsaved: 0, ...(placeOf(file, st, (kept, later) => {
    const parser = makeTranscriptParser({ ...kept, queued: waiting(file, kept.queued) });
    for (const [id, x] of parser.starts) titled.set(id, x.title);
    for (const rid of parser.orphans.keys()) later.orphans.add(rid);
    return { parser, later };
  }) || { parser: makeTranscriptParser(), later: nothing() }) }), chunk);
  const unput = () => ({ prompts: new Set(), reqs: new Set(), steps: new Set(), lines: new Set(), compactions: new Set(), turns: new Set(), aborts: new Set() });
  const rollouts = makeFollower((file, st) => ({ unsaved: 0, ...(placeOf(file, st, (kept, later) => ({ log: makeRollout(kept), later })) || { log: makeRollout(), later: unput() }) }), Infinity);
  const IDLE_MS = 2 * 3600_000;
  const codexRead = new Map(), CODEX_EVERY_MS = 30_000, AG_EVERY_MS = 3_000;

  const status = { running: false, lastRun: null, lastDurationMs: null, filesScanned: 0, bytesRead: 0, historyBytes: 0, settlesAt: null, lastRecovered: {}, check: null, error: null };

  function floor() {
    let since = 0;
    try { since = Date.parse(JSON.parse(fs.readFileSync(path.join(home, 'state.json'), 'utf8')).since) || 0; } catch {}
    return Math.max(since, Number(getMeta('reset_at')) || 0);
  }

  const notAsked = db.prepare(`UPDATE events SET attrs_json = json_set(COALESCE(attrs_json, '{}'), '$."prompt.source"', 'subagent')
    WHERE dedupe = ? AND source = 'transcript' AND name = 'user_prompt' AND ts = ? AND prompt_length = ? AND json_extract(attrs_json, '$."prompt.source"') IS NULL`);
  const tell = () => ({ asked: new Set(), aside: new Map(), metaOnly: new Set() });
  const markAsides = ({ asked, aside, metaOnly }) => {
    let n = 0;
    begin();
    try {
      for (const [pid, list] of aside) {
        if (asked.has(pid) || !metaOnly.has(pid)) continue;
        breathe();
        for (const [ts, length] of list) if (Number(notAsked.run('up:' + pid, ts, length).changes)) { again.run('up:' + pid); n++; }
      }
      end();
    } catch (e) { back(); throw e; }
    return n;
  };
  const priced = db.prepare(`SELECT id, dedupe, agent, model, ts, input_tokens, output_tokens, cache_read, cache_creation, cost_usd, ${PRICE_ATTRS.map((k) => `json_extract(attrs_json, '$.${k}') ${k}`).join(', ')} FROM events
    WHERE id > ? AND name = 'api_request' AND model IS NOT NULL AND (source = 'transcript' OR agent = 'codex') ORDER BY id LIMIT 500`);
  const setCost = db.prepare('UPDATE events SET cost_usd = ? WHERE id = ?');
  function priceAgain() {
    const note = getMeta('prices');
    if (note === PRICES_NOTE) return;
    const t0 = Date.now(), was = pricesWere(note), moved = note ? changedSince(was) : () => true;
    let n = 0;
    for (let after = 0; after != null;) {
      begin();
      try {
        const rows = priced.all(after);
        for (const r of rows) { if (!moved(r.model, r.ts)) continue; breathe(); const cost = costOfRow(r, was); if (!sameCost(cost, r.cost_usd)) { setCost.run(cost, r.id); again.run(r.dedupe); n++; } }
        after = rows.at(-1)?.id ?? null;
        if (after == null) setMeta('prices', PRICES_NOTE);
        end();
      } catch (e) { back(); throw e; }
    }
    if (n) { notify(); log(`prices: ${n} model calls priced again in ${Date.now() - t0} ms`); }
  }
  const statesOf = db.prepare("SELECT dedupe, ts, attrs_json FROM events WHERE dedupe >= ? AND dedupe < ? AND +session_id = ? AND +name = 'cost_state' AND model IS NULL ORDER BY ts");
  const usageAt = db.prepare(`SELECT model, input_tokens input, output_tokens output, cache_read "read", cache_creation "write", cost_usd cost, json_extract(attrs_json, '$.cache_1h') hour, json_extract(attrs_json, '$.web_searches') searches FROM events WHERE dedupe > ? AND dedupe < ? AND name = 'cost_state'`);
  const answered = db.prepare(`SELECT model, SUM(input_tokens) input, SUM(output_tokens) output, SUM(cache_read) "read", SUM(cache_creation) "write", SUM(cost_usd) cost, SUM(COALESCE(json_extract(attrs_json, '$.cache_1h'), 0)) hour,
    MAX(CASE WHEN json_extract(attrs_json, '$."agent.id"') IS NULL THEN ts END) main, MAX(ts) latest FROM events
    WHERE session_id = ? AND name = 'api_request' AND ts > ? AND ts <= ? AND COALESCE(json_extract(attrs_json, '$.query_source'), '') <> '${SIDE}' GROUP BY model`);
  const sideOf = db.prepare('SELECT dedupe FROM events WHERE dedupe > ? AND dedupe < ?');
  const KINDS = ['input', 'output', 'read', 'write', 'hour'], ALL = [...KINDS, 'cost'];
  const toClose = new Map(), toKeep = new Map();
  function keepOrphans(lo, hi, userKey) {
    if (!toKeep.size) return;
    begin();
    try {
      for (const [rid, q] of toKeep) {
        if (q.ts > hi) continue;
        breathe();
        toKeep.delete(rid);
        const u = q.usage, tok = USED.map((k) => num(u[k]) || 0), key = 'api:' + rid;
        if (q.ts < lo || !tok.some(Boolean) || existing.get(key)) continue;
        const attrs = clean({ request_id: rid, recovered_from: 'session log', cost_estimated: true, speed: u.speed || null, ...priceAttrs(u), 'session.id': q.session_id, 'agent.id': q.agent });
        upSession.run(q.session_id, userKey, null, null, q.ts, q.ts);
        ins.run(key, q.ts, 'api_request', userKey, q.session_id, null, null, null, q.model, ...tok, estimateCost(q.model, u, q.ts), null, null, JSON.stringify(attrs));
        reopen(q.session_id, q.ts);
      }
      end();
    } catch (e) { back(); throw e; }
  }
  let closeAll = true;
  const reopen = (sid, ts) => toClose.set(sid, Math.min(toClose.get(sid) ?? Infinity, ts));
  function closeSpans(lo, userKey) {
    if (closeAll) for (const { sid } of db.prepare("SELECT DISTINCT session_id sid FROM events WHERE name = 'cost_state'").all()) toClose.set(sid, -Infinity);
    if (!toClose.size) { closeAll = false; return; }
    let n = 0;
    const rows = [], over = [];
    for (const [sid, since] of toClose) for (const s of statesOf.all(`cs:${sid}:`, `cs:${sid};`, sid)) {
      const a = JSON.parse(s.attrs_json), from = a.span_from, at = Number(s.ts);
      if (from == null || from < lo || at < since) continue;
      const usage = (key) => new Map(key ? usageAt.all(`${key}:`, `${key};`).map((u) => [u.model, u]) : []);
      const now = usage(s.dedupe), was = usage(a.prev), had = new Map();
      let main = null, latest = null;
      for (const x of answered.all(sid, from, at)) {
        const id = modelId(x.model) || x.model, o = had.get(id) || had.set(id, Object.fromEntries(ALL.map((k) => [k, 0]))).get(id);
        for (const k of ALL) o[k] += Number(x[k]) || 0;
        main = Math.max(main ?? 0, Number(x.main) || 0) || null; latest = Math.max(latest ?? 0, Number(x.latest) || 0) || null;
      }
      const key = `sr:${s.dedupe.slice(3)}`, keep = new Set();
      for (const [model, u] of now) {
        const grown = (k) => (Number(u[k]) || 0) - (Number(was.get(model)?.[k]) || 0), left = Object.fromEntries(KINDS.map((k) => [k, Math.max(0, grown(k) - (had.get(model)?.[k] || 0))]));
        const searches = Math.max(0, grown('searches'));
        if (!left.input && !left.output && !left.read && !left.write && !searches) continue;
        const id = `${key}:${model}`, ex = existing.get(id), ts = main ?? latest ?? at, before = was.get(model), told = u.hour != null && (!before?.write || before.hour != null), mine = had.get(model);
        const hour = left.write ? (told ? Math.min(left.write, left.hour) : left.write) : null;
        keep.add(id);
        const attrs = clean({ query_source: SIDE, recovered_from: 'session log', cost_estimated: true, 'session.id': sid, 'app.entrypoint': a['app.entrypoint'], run_start: a.run_start, span_from: from, span_to: at,
          grown_usd: grown('cost'), logged_usd: mine?.cost || 0,
          web_searches: searches || null, cache_1h: hour, cache_1h_assumed: hour != null && !told ? 1 : null });
        const cost = costOfRow({ model, ts, input_tokens: left.input, output_tokens: left.output, cache_read: left.read, cache_creation: left.write, ...attrs });
        rows.push([Boolean(ex), id, ts, 'api_request', userKey, sid, null, null, null, model, left.input, left.output, left.read, left.write, cost, null, null, JSON.stringify(attrs)]);
      }
      for (const { dedupe } of sideOf.all(`${key}:`, `${key};`)) if (!keep.has(dedupe)) over.push(dedupe);
    }
    begin();
    try {
      for (const [had, id, ...row] of rows) {
        breathe();
        const r = ins.run(id, ...row), timedNow = Number(timedRow.run(0, id, 0).changes);
        if (Number(r.changes) || timedNow) { n++; if (had) again.run(id); }
      }
      for (const key of over) { breathe(); forget(key); n++; }
      end();
    } catch (e) { back(); throw e; }
    toClose.clear(); closeAll = false;
    if (n) notify();
  }
  let pass = null, listed = false, history = 0;
  const waits = new Map(), sizes = new Map(), agKnown = new Map();
  const hold = (file, at) => waits.set(file, Math.min(waits.get(file) ?? Infinity, at));
  const sized = (file, size) => { history += size - (sizes.get(file) || 0); sizes.set(file, size); };
  const due = () => [...waits].filter(([, at]) => at <= Date.now()).map(([f]) => f);
  function run({ full = false, budgetMs = 0, only = null } = {}) {
    if (status.running) return status;
    signedIn = sent().last > 0 || fs.existsSync(path.join(home, 'token'));
    const upgrading = (Number(getMeta('backfill_version')) || 1) < VERSION;
    if (upgrading) full = true;
    if (pass?.full) full = true;
    if (full || !listed) only = null;
    if (!pass || pass.full !== full || (pass.named && !only)) pass = { full, named: only && [...new Set([...only, ...due()])], queue: null, listedAt: 0, listMs: 0, total: null, read: 0, done: new Set(), begun: new Set(), opened: new Set(), told: tell() };
    status.running = true;
    const t0 = Date.now(), deadline = budgetMs ? t0 + budgetMs : Infinity, { named, done, begun, told, opened, read: readBefore } = pass;
    let more = false, at = null, counted = 0, worked = false;
    const stop = () => {
      if (files > counted) { counted = files; if (!opened.has(at)) { opened.add(at); worked = true; } }
      if (worked && Date.now() > deadline) more = true;
      return more;
    };
    const already = (file) => { at = file; if (!full) return false; if (done.has(file)) return true; done.add(file); return false; };
    const recovered = { api_request: 0, tool_result: 0, tool_decision: 0, user_prompt: 0, code_lines: 0 };
    const check = { requests: 0, tokenMismatch: 0, costMismatch: 0, costUnknown: 0, prompts: 0, promptMismatch: 0, examples: [] };
    let files = 0, bytesRead = 0;
    try {
      const prices = getMeta('prices');
      priceAgain();
      if (getMeta('prices') !== prices) closeAll = true;
      const lo = floor();
      const hi = Date.now() - SETTLE_MS;
      const me = account();
      const userKey = me.account_uuid || me.email || 'unknown';
      const isAg = (f) => path.basename(f) === 'transcript.jsonl' && f.endsWith(path.join('.system_generated', 'logs', 'transcript.jsonl'));
      const pending = () => { let t = 0; const add = (f) => { let st; try { st = fs.statSync(f); } catch { return; } if (st.mtimeMs < lo) return; const seen = fileRow.get(f); if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs) return; t += Math.max(0, st.size - (!full && seen && seen.size < st.size ? seen.size : 0)); };
        for (const f of pass.queue) add(f); for (const f of listLogs(CODEX).filter((x) => path.basename(x).startsWith('rollout-'))) add(f); for (const [, d] of ANTIGRAVITY_HOMES) for (const f of listLogs(d).filter(isAg)) add(f); return t; };
      if (named) pass.queue ??= newest(inside(PROJECTS, named));
      else if (!pass.queue || Date.now() - pass.listedAt > LISTING_SHARE * pass.listMs) {
        const began = Date.now(), logs = stats(listLogs(PROJECTS)).filter((x) => x.mtimeMs >= lo);
        if (!pass.listedAt) { sizes.clear(); history = 0; dropLost(); }
        pass.queue = logs.map((x) => x.f).filter((f) => !done.has(f));
        for (const x of logs) sized(x.f, x.size);
        pass.listedAt = Date.now(); pass.listMs = pass.listedAt - began;
      }
      const total = pass.total ??= !status.lastRun || full ? pending() : 0;
      let shown = 0;
      const prog = () => { if (total && Date.now() - shown > 500) { shown = Date.now(); progress({ done: Math.min(readBefore + bytesRead, total), total }); } };
      while (pass.queue.length) {
        if (stop()) break;
        const file = pass.queue.shift();
        if (already(file)) continue;
        waits.delete(file);
        let st; try { st = fs.statSync(file); } catch { continue; }
        if (st.mtimeMs < lo) continue;
        sized(file, st.size);
        const seen = fileRow.get(file);
        if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs) { if (st.mtimeMs < Date.now() - IDLE_MS) followed.logs.delete(file); continue; }
        const edited = seen && rewritten(file, seen, st) && noteRewritten(file, seen);
        files++;
        const from = performance.now(), { s, bytes, more } = followed.read(file, st, (text, s, from) => { const got = s.parser.feed(text, from); for (const k of Object.keys(s.later)) for (const x of got[k]) s.later[k].add(x); }, { again: edited || (full && !begun.has(file)) });
        begun.add(file); s.unsaved += bytes; s.readMs = (s.readMs || 0) + performance.now() - from;
        if (more) { done.delete(file); opened.delete(file); pass.queue.push(file); }
        const todo = s.later;
        for (const h of s.parser.limits.splice(0)) {
          const was = JSON.parse(getMeta(`limit_${h.kind}`) || 'null');
          if (!was || h.ts > was.ts) setMeta(`limit_${h.kind}`, JSON.stringify(h));
        }
        bytesRead += bytes; prog();
        const p = s.parser, later = nothing();
        if (full && !more) {
          for (const id of p.asked) told.asked.add(id);
          for (const id of p.metaOnly) told.metaOnly.add(id);
          for (const [id, list] of p.aside) told.aside.set(id, [...(told.aside.get(id) || []), ...list]);
        }
        const inWindow = (ts) => ts >= lo && ts <= hi;
        const retitled = [];
        for (const id of todo.starts) { const x = p.starts.get(id); titled.set(id, x.title); for (const r of agentRows.iterate(x.session_id, id)) if (r.title !== x.title) retitled.push([x.title, r.dedupe]); }

        begin();
        try {
          const touched = new Set();
          const ep = (sid) => p.meta.get(sid)?.entrypoint || null;
          const touch = (sid, ts) => {
            const m = p.meta.get(sid) || {};
            upSession.run(sid, userKey, m.entrypoint, m.version, ts, ts);
            if (!touched.has(sid)) { upUser.run(userKey, me.email, me.account_uuid, me.organization_id, ts, ts); touched.add(sid); }
          };
          for (const [title, key] of retitled) { breathe(); if (Number(setTitle.run(title, key).changes)) again.run(key); }
          for (const rid of todo.reqs) {
            breathe();
            const q = p.reqs.get(rid);
            if (q.ts > hi) { later.reqs.add(rid); hold(file, q.ts + SETTLE_MS); }
            if (!inWindow(q.ts)) continue;
            const u = q.usage;
            const tok = [u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0];
            const cost = estimateCost(q.model, u, q.ts);
            const ex = existing.get('api:' + rid);
            if (ex && ex.source !== 'transcript') {
              check.requests++;
              const got = [ex.input_tokens, ex.output_tokens, ex.cache_read, ex.cache_creation];
              if (got.some((v, i) => v !== tok[i])) {
                check.tokenMismatch++;
                if (check.examples.length < 10) check.examples.push({ kind: 'tokens', request_id: rid, model: q.model, log: tok, telemetry: got });
              } else if (cost == null) check.costUnknown++;
              else if (Math.abs((ex.cost_usd || 0) - cost) > 1e-6) {
                check.costMismatch++;
                if (check.examples.length < 10) check.examples.push({ kind: 'cost', request_id: rid, model: q.model, log: +cost.toFixed(7), telemetry: ex.cost_usd });
              }
              fill('api:' + rid, { ...reqExtra(q), ...priceAttrs(u), 'agent.title': q.agent ? agentMeta(file).title || titled.get(q.agent) : null });
              continue;
            }
            touch(q.session_id, q.ts);
            const attrs = { request_id: rid, recovered_from: 'session log', cost_estimated: true, speed: u.speed || null, ...priceAttrs(u), 'session.id': q.session_id,
              effort: q.effort, thinking_tokens: u.output_tokens_details?.thinking_tokens ?? null, 'app.entrypoint': ep(q.session_id),
              ...(q.agent ? clean({ 'agent.id': q.agent, 'agent.name': agentMeta(file).name, 'agent.title': agentMeta(file).title || titled.get(q.agent) || keptTitle(ex) }) : {}), ...clean(reqExtra(q)) };
            const r = ins.run('api:' + rid, q.ts, 'api_request', userKey, q.session_id, q.prompt_id, null, null, q.model,
              tok[0], tok[1], tok[2], tok[3], cost, null, null, JSON.stringify(attrs));
            const ms = q.start != null && q.ts >= q.start ? q.ts - q.start : null;
            const took = ms != null && Number(timedRow.run(ms, 'api:' + rid, ms).changes);
            if (took || (ex && Number(r.changes))) again.run('api:' + rid);
            if (Number(r.changes)) reopen(q.session_id, q.ts);
            if (!ex && Number(r.changes)) recovered.api_request++;
          }
          for (const res of todo.results) {
            breathe();
            if (res.ts > hi) { later.results.add(res); hold(file, res.ts + SETTLE_MS); }
            if (!inWindow(res.ts)) continue;
            const use = p.uses.get(res.id) || {};
            const params = null, start = p.began.get(res.id), ran = start != null && use.ts && start >= use.ts && start <= res.ts ? start : null, from = ran == null || ASKS_YOU.has(use.name) ? use.ts : ran;
            const done = res.bg ? p.bgDone.get(res.bg) : null;
            const toolExtra = { background: use.background, input_stream_ms: use.input_stream_ms, interrupted: res.interrupted, denial: res.denial, sandboxed: res.sandboxed, tool_ms: res.tool_ms,
              bg_ms: done != null && from && done >= from ? done - from : null, wait_ms: ran != null ? ran - use.ts : null,
              timed_out_ms: res.timed_out_ms, read_lines: use.name === 'Read' ? res.read_lines : null, read_total: use.name === 'Read' ? res.read_total : null, read_bytes: use.name === 'Read' ? res.read_bytes : null,
              shell_added: res.shell?.added, shell_removed: res.shell?.removed, shell_files: res.shell?.files, files_uncounted: res.shell?.uncounted };
            for (const [name, key, decision] of [['tool_result', 'tr:', null], ['tool_decision', 'td:', res.decision?.decision || null]]) {
              if (name === 'tool_decision' && !decision) continue;
              const ex = existing.get(key + res.id);
              const extra = name === 'tool_result' ? toolExtra : { denial: res.denial };
              if (ex && ex.source !== 'transcript') { if (use.cmd_kind || use.ext) label.run(use.cmd_kind || null, use.ext || null, key + res.id); fill(key + res.id, extra); continue; }
              touch(res.session_id, res.ts);
              const attrs = { tool_use_id: res.id, tool_parameters: params, cmd_kind: use.cmd_kind, ext: use.ext, source: res.decision?.source || null, recovered_from: 'session log', 'session.id': res.session_id, 'app.entrypoint': ep(res.session_id), ...clean(extra) };
              const r = ins.run(key + res.id, name === 'tool_decision' && ran != null ? ran : res.ts, name, userKey, res.session_id, res.prompt_id, use.name || null,
                name === 'tool_result' ? (res.is_error ? 0 : 1) : null, null, null, null, null, null, null, null, decision, JSON.stringify(attrs));
              resend(key + res.id, ex, r);
              if (!ex && Number(r.changes)) recovered[name]++;
              if (name === 'tool_result' && from && res.ts >= from) timed.run(res.ts - from, key + res.id);
            }
          }
          for (const pid of todo.prompts) {
            breathe();
            const pr = p.prompts.get(pid);
            if (pr.ts > hi) { later.prompts.add(pid); hold(file, pr.ts + SETTLE_MS); }
            if (!inWindow(pr.ts)) continue;
            const ex = existing.get('up:' + pid);
            if (ex && ex.source !== 'transcript') {
              if (isAsked(pr.source)) check.prompts++;
              if (isAsked(pr.source) && ex.prompt_length !== pr.length) {
                check.promptMismatch++;
                if (check.examples.length < 10) check.examples.push({ kind: 'prompt length', prompt_id: pid, log: pr.length, telemetry: ex.prompt_length });
              }
              fill('up:' + pid, promptExtra(pr));
              continue;
            }
            touch(pr.session_id, pr.ts);
            const attrs = { 'prompt.id': pid, prompt_length: pr.length, recovered_from: 'session log', 'session.id': pr.session_id, 'app.entrypoint': ep(pr.session_id), ...clean(promptExtra(pr)) };
            const r = ins.run('up:' + pid, pr.ts, 'user_prompt', userKey, pr.session_id, pid, null, null, null, null, null, null, null, null, pr.length, null, JSON.stringify(attrs));
            resend('up:' + pid, ex, r);
            if (!ex && Number(r.changes)) recovered.user_prompt++;
          }
          if (full && !more) for (const sid of p.mains) forgetTotals(sid);
          for (const l of todo.lines) {
            breathe();
            if (l.ts > hi) { later.lines.add(l); hold(file, l.ts + SETTLE_MS); }
            if (!inWindow(l.ts)) continue;
            const ex = existing.get(l.key);
            if (ex && ex.source !== 'transcript') continue;
            if (!l.added && !l.removed) { if (ex) forget(l.key); continue; }
            touch(l.session_id, l.ts);
            const attrs = { added: l.added, removed: l.removed ?? undefined, recovered_from: 'session log', 'session.id': l.session_id, 'app.entrypoint': ep(l.session_id), ...clean({ rebuilt: l.rebuilt, removed_unknown: l.removed_unknown }) };
            const r = ins.run(l.key, l.ts, 'code_lines', userKey, l.session_id, null, null, null, null, null, null, null, null, null, null, null, JSON.stringify(attrs));
            resend(l.key, ex, r);
            if (!ex && Number(r.changes)) recovered.code_lines++;
          }
          const own = (x, name, a, extra = {}) => {
            breathe();
            if (x.ts > hi) { later[name].add(extra.later ?? x); hold(file, x.ts + SETTLE_MS); }
            if (!inWindow(x.ts)) return;
            const ex = existing.get(x.key);
            if (ex && ex.source !== 'transcript') return;
            touch(x.session_id, x.ts);
            const title = x.agent ? titled.get(x.agent) || keptTitle(ex) : null;
            const attrs = { ...clean(a), recovered_from: 'session log', 'session.id': x.session_id, 'app.entrypoint': ep(x.session_id), ...(title ? { 'agent.title': title } : {}) };
            resend(x.key, ex, ins.run(x.key, x.ts, extra.name, userKey, x.session_id, x.prompt_id ?? null, null, null, null, null, null, null, null, extra.cost ?? null, null, null, JSON.stringify(attrs)));
          };
          for (const x of todo.interrupts) own(x, 'interrupts', { during_tool: x.during_tool }, { name: 'interrupt' });
          for (const x of todo.retries) own(x, 'retries', { status_code: x.status, attempt: x.attempt, retry_in_ms: x.wait_ms, max_retries: x.max }, { name: 'api_retry' });
          for (const k of todo.totals) { const x = p.totals.get(k); own(x, 'totals', { total_ms: x.total_ms, api_ms: x.api_ms, api_ms_no_retry: x.api_ms_no_retry, tool_ms: x.tool_ms, lines_added: x.lines_added, lines_removed: x.lines_removed }, { name: 'session_totals', cost: x.cost, later: k }); }
          for (const x of todo.changes) own(x, 'changes', { added: x.added, removed: x.removed, files: x.files, files_uncounted: x.uncounted }, { name: 'subagent_changes' });
          for (const x of todo.signals) own(x, 'signals', { ...x.attrs, 'agent.id': x.agent }, { name: x.name });
          for (const rid of todo.orphans) toKeep.set(rid, p.orphans.get(rid));
          for (const k of todo.states) {
            breathe();
            const x = p.states.get(k), about = { recovered_from: 'session log', 'session.id': x.session_id, 'app.entrypoint': ep(x.session_id), run_start: x.start };
            own(x, 'states', { run_start: x.start, span_from: x.from, prev: x.prev, total_ms: x.total_ms, api_ms: x.api_ms, api_ms_no_retry: x.api_ms_no_retry, tool_ms: x.tool_ms, lines_added: x.lines_added, lines_removed: x.lines_removed }, { name: 'cost_state', cost: x.cost, later: k });
            if (!inWindow(x.ts)) continue;
            for (const [model, u] of x.models) {
              const key = `${k}:${model}`;
              resend(key, existing.get(key), ins.run(key, x.ts, 'cost_state', userKey, x.session_id, null, null, null, model, u.input, u.output, u.read, u.write, u.cost, null, null, JSON.stringify(clean({ ...about, cache_1h: u.write && u.hourSaid ? u.hour : null, web_searches: u.searches || null }))));
            }
            reopen(x.session_id, x.ts);
          }
          for (const id of todo.bgDone) {
            breathe();
            const res = p.background.get(id); if (!res) continue;
            const use = p.uses.get(res.id) || {}, done = p.bgDone.get(id), start = p.began.get(res.id), from = start >= use.ts && start <= res.ts ? start : use.ts;
            if (!from || done < from) continue;
            const ms = done - from, key = 'tr:' + res.id, ex = existing.get(key);
            if (ex && ex.source !== 'transcript') fill(key, { bg_ms: ms });
            else if (ex && Number(setBg.run(ms, key, ms).changes)) again.run(key);
          }
          s.later = later;
          const settled = !more && !Object.values(later).some((x) => x.size);
          if (settled) setFile.run(file, st.size, st.mtimeMs);
          savePlace(file, s, (x, later) => x.parser.keep(later), more);
          end();
          if (settled && st.mtimeMs < Date.now() - IDLE_MS) followed.logs.delete(file);
        } catch (e) { back(); followed.logs.delete(file); throw e; }
      }
      for (const file of newest((named ? inside(CODEX, named) : listLogs(CODEX)).filter((f) => path.basename(f).startsWith('rollout-')))) {
        if (stop()) break;
        if (already(file)) continue;
        waits.delete(file);
        let st; try { st = fs.statSync(file); } catch { continue; }
        if (st.mtimeMs < lo) continue;
        sized(file, st.size);
        const seen = fileRow.get(file);
        if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs) { codexRead.delete(file); if (st.mtimeMs < Date.now() - IDLE_MS) rollouts.logs.delete(file); continue; }
        const edited = seen && rewritten(file, seen, st) && noteRewritten(file, seen), packed = file.endsWith('.zst');
        const at = codexRead.get(file) || 0;
        if (packed && !full && Date.now() - at < CODEX_EVERY_MS) { hold(file, at + CODEX_EVERY_MS); continue; }
        codexRead.set(file, Date.now());
        files++;
        const gone = [], stale = [], take = (text, s) => { const got = s.log.feed(text); gone.push(...got.gone); stale.push(...got.stale); for (const k of Object.keys(s.later)) for (const q of got[k]) s.later[k].add(q); };
        let s, bytes = st.size;
        try {
          if (packed) { s = { log: makeRollout(), later: unput() }; eachPiece(zlib.zstdDecompressSync(fs.readFileSync(file)), (text) => take(text, s)); }
          else ({ s, bytes } = rollouts.read(file, st, take, { again: edited || (full && !begun.has(file)) }));
        } catch { rollouts.logs.delete(file); setFile.run(file, st.size, st.mtimeMs); continue; }
        begun.add(file); s.unsaved += bytes; bytesRead += bytes; prog();
        const x = s.later, session = s.log.session(), later = unput();
        if (!session?.id) { setFile.run(file, st.size, st.mtimeMs); continue; }
        if (session.background) { dropSession.run(session.id); s.later = later; setFile.run(file, st.size, st.mtimeMs); continue; }
        const sid = session.id, entry = canonicalClient(session.entrypoint) || null;
        const sx = Object.fromEntries(Object.entries({ 'codex.source': session.source, thread_source: session.thread_source, parent_thread: session.parent, 'agent.id': session.agent?.id, 'agent.name': session.agent?.name }).filter(([, v]) => v != null));
        const attrs = (o) => JSON.stringify(clean({ ...o, ...sx, recovered_from: 'codex log', 'session.id': sid, 'app.entrypoint': entry }));
        const put = (kind, q, name, row, a) => {
          const { key, ts } = q;
          breathe();
          if (ts > hi) { later[kind].add(q); hold(file, ts + SETTLE_MS); return; }
          if (ts < lo) return;
          const ex = existing.get(key);
          if (ex && ex.source !== 'transcript') return;
          upSession.run(sid, userKey, entry, session.version, ts, ts);
          upUser.run(userKey, me.email, me.account_uuid, me.organization_id, ts, ts);
          const r = insCodex.run(key, ts, name, userKey, sid, row.prompt_id ?? null, row.tool ?? null, row.success ?? null, row.model ?? null,
            row.input ?? null, row.output ?? null, row.cacheRead ?? null, row.cacheCreation ?? null, row.cost ?? null, row.length ?? null, null, attrs(a), 'codex');
          resend(key, ex, r);
          if (!ex && Number(r.changes)) recovered[name] = (recovered[name] || 0) + 1;
        };
        begin();
        try {
          for (const k of gone) forget(k);
          for (const [k, ts] of stale) if (writtenAt.get(k, ts)) forget(k);
          const sub = ['subagent', 'memory_consolidation'].includes(session.thread_source);
          for (const q of x.prompts) if (!s.log.replaced(q)) put('prompts', q, 'user_prompt', { length: q.length, prompt_id: q.id }, { prompt_length: q.length, 'prompt.source': sub ? 'subagent' : 'typed' });
          for (const q of x.reqs) put('reqs', q, 'api_request', { model: q.model, input: q.input, output: q.output, cacheRead: q.cached, cacheCreation: q.cacheWrite, prompt_id: q.prompt_id,
            cost: estimateCost(q.model, { agent: 'codex', input_fresh: q.input_fresh, input_tokens: q.input, cache_read_input_tokens: q.cached, cache_creation_input_tokens: q.cacheWrite, output_tokens: q.output, service_tier: q.service_tier }, q.ts) },
            { effort: q.effort, thinking_tokens: q.thinking, context_window: q.window, service_tier: q.service_tier, input_fresh: q.input_fresh });
          for (const q of x.steps) put('steps', q, 'tool_result', { tool: q.tool, success: q.ok ? 1 : 0 }, { duration_ms: q.ms, cmd_kind: q.cmd_kind, ext: q.ext });
          for (const q of x.lines) put('lines', q, 'code_lines', {}, { added: q.added, removed: q.removed });
          for (const q of x.compactions) put('compactions', q, 'compaction', {}, { trigger: 'auto' });
          for (const q of x.turns) put('turns', q, 'turn', {}, { duration_ms: q.ms, ttft_ms: q.ttft, mode: q.mode });
          for (const q of x.aborts) put('aborts', q, 'interrupt', {}, { reason: q.reason });
          for (const q of [...x.steps, ...x.turns]) if (q.ms != null) timed.run(q.ms, q.key);
          s.later = later;
          if (!Object.values(later).some((v) => v.size)) setFile.run(file, st.size, st.mtimeMs);
          if (!packed) savePlace(file, s, (v) => v.log.keep());
          end();
        } catch (e) { back(); rollouts.logs.delete(file); throw e; }
      }
      const orphans = [];
      for (const [surface, dir] of ANTIGRAVITY_HOMES) {
        let index = null;
        const known = named ? [...new Set([...agKnown.get(dir) || [], ...inside(dir, named).filter(isAg)])] : listLogs(dir).filter(isAg);
        agKnown.set(dir, known);
        for (const file of known) {
          if (stop()) break;
          if (already(file)) continue;
          waits.delete(file);
          let st; try { st = fs.statSync(file); } catch { continue; }
          if (st.mtimeMs < lo) continue;
          sized(file, st.size);
          const seen = fileRow.get(file), own = ownDb(dir, file), ownSeen = fileRow.get(own);
          if (!full && seen && seen.size === st.size && seen.mtime_ms === st.mtimeMs && (ownSeen?.head || '') === dbStamp(own)) { codexRead.delete(file); continue; }
          if (seen && rewritten(file, seen, st)) noteRewritten(file, seen);
          const at = codexRead.get(file) || 0;
          if (!full && Date.now() - at < AG_EVERY_MS) { hold(file, at + AG_EVERY_MS); continue; }
          index ||= antigravityIndex(path.dirname(dir));
          if (index.state === 'busy' && st.mtimeMs > hi) { hold(file, Date.now() + AG_EVERY_MS); continue; }
          codexRead.set(file, Date.now());
          files++; bytesRead += st.size; prog();
          const rel = path.relative(dir, file);
          const sid = rel.split(path.sep)[0];
          if (!sid) { setFile.run(file, st.size, st.mtimeMs); continue; }
          let text, fullText = null;
          try {
            text = readLog(file);
            if (text.includes('"truncated_fields"')) {
              const ff = path.join(path.dirname(file), 'transcript_full.jsonl');
              if (fs.existsSync(ff)) fullText = readLog(ff);
            }
          } catch { setFile.run(file, st.size, st.mtimeMs); continue; }
          const details = antigravitySteps(own), wasRead = ownSeen?.tail === 'read';
          const x = parseAntigravityTranscript(text, { sessionId: sid, entrypoint: surface, fullText, details });
          const entry = canonicalClient(surface) || null;
          const { convs } = index, was = convs.has(sid) ? null : ownerRow.get(`ag:${sid}:`, `ag:${sid};`, sid);
          const owner = was?.session_id || antigravityOwner(convs, sid);
          const sub = owner !== sid ? { 'agent.id': sid, 'agent.name': convs.get(sid)?.agentName || was?.name || 'subagent' } : {};
          const attrs = (o) => JSON.stringify(clean({ ...o, ...sub, recovered_from: 'antigravity log', 'session.id': owner, 'app.entrypoint': entry }));
          let complete = true;
          const put = (q, name, row, a) => {
            breathe();
            const { key } = q, ex = existing.get(key), keep = ex && q.weak && wasRead, ts = keep ? ex.ts : q.ts;
            if (q.open && ts > hi) { complete = false; hold(file, ts + SETTLE_MS); return; }
            if (ts < lo || (ex && (q.short || ex.source !== 'transcript'))) return;
            upSession.run(owner, userKey, entry, null, ts, ts);
            upUser.run(userKey, me.email, me.account_uuid, me.organization_id, ts, ts);
            const r = insCodex.run(key, ts, name, userKey, owner, row.prompt_id ?? null, row.tool ?? null, row.success ?? null, row.model ?? null,
              row.input ?? null, row.output ?? null, row.cacheRead ?? null, row.cacheCreation ?? null, row.cost ?? null, row.length ?? null, null, attrs(keep && ex.duration_ms != null ? { ...a, duration_ms: null } : a), 'antigravity');
            resend(key, ex, r);
            if (q.ms != null && !(keep && ex.duration_ms != null)) timed.run(q.ms, key);
            if (!ex && Number(r.changes)) recovered[name] = (recovered[name] || 0) + 1;
          };
          begin();
          try {
            for (const k of x.gone) forget(k);
            for (const q of x.prompts) put(q, 'user_prompt', { length: q.length, prompt_id: q.id }, { prompt_length: q.length, 'prompt.source': q.source });
            for (const q of x.reqs) put(q, 'api_request', { model: q.model, input: q.input, output: q.output, cacheRead: q.cached, cacheCreation: q.cacheWrite, prompt_id: q.prompt_id,
              cost: estimateCost(q.model, { input_tokens: q.input, cache_read_input_tokens: q.cached, cache_creation_input_tokens: 0, output_tokens: q.output }, q.ts) },
              { effort: q.effort, thinking_tokens: q.thinking ?? undefined, cost_estimated: true });
            if (owner !== sid) for (const q of x.reqs) if (!q.prompt_id) orphans.push([q.key, owner, q.ts]);
            for (const q of x.steps) put(q, 'tool_result', { tool: q.tool, success: q.ok ? 1 : 0 }, { duration_ms: q.ms, cmd_kind: q.cmd_kind, ext: q.ext, interrupted: q.interrupted || undefined });
            for (const q of x.errors) put(q, 'agent_error', {}, {});
            for (const q of x.interrupts) put(q, 'interrupt', {}, {});
            for (const q of x.lines) put(q, 'code_lines', {}, { added: q.added, removed: q.removed });
            if (complete) { setFile.run(file, st.size, st.mtimeMs); setFileRow.run(own, 0, 0, details.stamp, wasRead || details.state === 'read' ? 'read' : null); }
            end();
          } catch (e) { back(); throw e; }
        }
      }
      if (orphans.length) {
        begin();
        try {
          for (const [key, owner, ts] of orphans) { const pid = askedBefore.get(owner, ts)?.prompt_id; if (pid && Number(adopt.run(pid, key).changes)) again.run(key); }
          end();
        } catch (e) { back(); throw e; }
      }
      status.error = null;
      status.total = total;
      if (!more) { keepOrphans(lo, hi, userKey); closeSpans(lo, userKey); listed ||= !named; }
      if (full && !more) { const n = markAsides(told); if (n) { notify(); log(`backfill: ${n} prompts were another agent's, not the person's`); } }
      if (upgrading && !more) setMeta('backfill_version', VERSION);
      if (total && !more) progress(null);
    } catch (e) {
      status.error = faultOf(e);
      listed = false;
      log(`backfill error: ${status.error}`);
    } finally {
      pass.read = readBefore + bytesRead;
      if (!more) pass = null;
      status.more = more;
      status.running = false;
      status.lastRun = Date.now();
      status.lastDurationMs = Date.now() - t0;
      status.filesScanned = files;
      status.bytesRead = bytesRead;
      status.historyBytes = history;
      const settles = Math.min(...waits.values(), ...[...toKeep.values()].map((q) => q.ts + SETTLE_MS));
      status.settlesAt = Number.isFinite(settles) ? settles : null;
      status.lastRecovered = recovered;
      status.unseen = unseenNames();
      if (files) status.check = check;
      const n = Object.values(recovered).reduce((a, b) => a + b, 0);
      if (n) {
        log(`backfill recovered ${JSON.stringify(recovered)} from ${files} session logs`);
        setMeta('recovered_total', (Number(getMeta('recovered_total')) || 0) + n);
        const inc = db.prepare('SELECT id FROM incidents ORDER BY id DESC LIMIT 1').get();
        if (inc) db.prepare('UPDATE incidents SET recovered = recovered + ? WHERE id = ?').run(n, inc.id);
        notify();
      }
    }
    return status;
  }

  const HEARTBEAT_MS = 15_000;
  let beat = null;
  function startup() {
    const last = Number(getMeta('heartbeat')) || 0;
    const reason = getMeta('shutdown') === 'clean' ? 'stopped' : 'crashed or killed';
    if (last && Date.now() - last > HEARTBEAT_MS * 3) {
      db.prepare('INSERT INTO incidents (down_from, down_to, reason) VALUES (?, ?, ?)').run(last, Date.now(), reason);
      log(`collector was down for ${Math.round((Date.now() - last) / 1000)}s (${reason}); recovering from session logs`);
    }
    setMeta('started_at', Date.now());
    setMeta('shutdown', 'running');
    setMeta('heartbeat', Date.now());
    clearInterval(beat);
    beat = setInterval(() => { try { setMeta('heartbeat', Date.now()); } catch (e) { if (!/locked|busy/i.test(`${e.message} ${e.errstr || ''}`)) log(`heartbeat: ${e.code || e.message}${e.errstr ? ` (${e.errstr})` : ''}`); } }, HEARTBEAT_MS); beat.unref();
  }

  return {
    run,
    startup,
    stop() { clearInterval(beat); beat = null; },
    markCleanShutdown() { clearInterval(beat); beat = null; setMeta('shutdown', 'clean'); setMeta('heartbeat', Date.now()); },
    markReset() {
      setMeta('reset_at', Date.now());
      setMeta('recovered_total', 0);
      db.exec('DELETE FROM incidents; DELETE FROM backfill_files; DELETE FROM backfill_places;');
    },
    status() {
      return {
        ...status,
        startedAt: Number(getMeta('started_at')) || null,
        recoveredTotal: Number(getMeta('recovered_total')) || 0,
        limitHits: ['five_hour', 'seven_day'].map((k) => JSON.parse(getMeta(`limit_${k}`) || 'null')).filter(Boolean),
        historyEdited: Number(getMeta('history_edited')) || 0, historyEditedAt: Number(getMeta('history_edited_at')) || null,
        floor: floor(),
        incidents: db.prepare('SELECT * FROM incidents ORDER BY id DESC LIMIT 10').all(),
      };
    },
  };
}
