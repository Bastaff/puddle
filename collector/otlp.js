import { createHash } from 'node:crypto';
import { fromCodex, isCodexEvent } from './codex.js';
import { agent as agentOf } from './agents.js';

export function anyValue(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('intValue' in v) return Number(v.intValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('boolValue' in v) return Boolean(v.boolValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(anyValue);
  if ('kvlistValue' in v) return attrsToObj(v.kvlistValue.values);
  if ('bytesValue' in v) return v.bytesValue;
  return null;
}

export function attrsToObj(list) {
  const out = {};
  for (const kv of list || []) out[kv.key] = anyValue(kv.value);
  return out;
}

const num = (x) => {
  if (x == null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

const bool = (x) => {
  if (x == null) return null;
  if (typeof x === 'boolean') return x ? 1 : 0;
  const s = String(x).toLowerCase();
  if (s === 'true' || s === '1') return 1;
  if (s === 'false' || s === '0') return 0;
  return null;
};

const nanosToMs = (ns) => {
  if (ns == null || ns === '' || ns === '0' || ns === 0) return null;
  try { const ms = Number(BigInt(ns) / 1000000n); return ms > 0 && ms < 1e14 ? ms : null; } catch { return null; }
};

const timed = (rec) => [rec.timeUnixNano, rec.observedTimeUnixNano].some((ns) => ns != null && ns !== '' && Number(ns) !== 0);

export const NOBODY = 'unknown';
export function identityOf(a) {
  const account_uuid = a['user.account_uuid'] || a['user.account_id'] || null;
  const email = a['user.email'] || null;
  const user_id = a['user.id'] || null;
  const dec = (v) => { if (v == null) return null; try { return decodeURIComponent(String(v)); } catch { return String(v); } };
  return {
    key: account_uuid || email || user_id || NOBODY,
    account_uuid,
    email,
    organization_id: a['organization.id'] || null,
    user_id,
    name: dec(a['user.display_name']),
    country: a['user.country'] ? String(a['user.country']).toUpperCase().slice(0, 2) : null,
    timezone: dec(a['user.timezone']),
  };
}

export function sessionOf(a) {
  return {
    session_id: a['session.id'] || null,
    entrypoint: a['entrypoint'] || a['app.entrypoint'] || null,
    terminal_type: a['terminal.type'] || null,
    app_version: a['app.version'] || a['service.version'] || null,
  };
}

const stripPrefix = (n) => (n ? String(n).replace(/^claude_code\./, '') : n);

export function parseLogs(body) {
  const out = [];
  for (const rl of body?.resourceLogs || []) {
    const res = attrsToObj(rl.resource?.attributes);
    for (const sl of rl.scopeLogs || rl.instrumentationLibraryLogs || []) {
      const history = sl.scope?.name === 'puddle.history';
      for (const rec of sl.logRecords || []) {
        let a = { ...res, ...attrsToObj(rec.attributes) };
        const bodyVal = anyValue(rec.body);
        let name = a['event.name'] || (typeof bodyVal === 'string' && /^(claude_code|codex)\.[a-z_]+$/.test(bodyVal) ? bodyVal : null);
        if (!FITS.event(name)) { out.ignored = (out.ignored || 0) + 1; continue; }
        if (isCodexEvent(name)) {
          const m = fromCodex(name, a);
          if (!m) continue;
          [name, a] = m;
        }
        name = stripPrefix(name);
        if (!name) continue;
        const at =
          (a['event.timestamp'] && Date.parse(a['event.timestamp'])) ||
          nanosToMs(rec.timeUnixNano) ||
          nanosToMs(rec.observedTimeUnixNano);
        const row = eventRow(name, at || Date.now(), a), key = history ? a['puddle.key'] : null;
        if (!at && timed(rec)) row.badTime = true;
        if (typeof key === 'string' && key.length > 0 && key.length <= 500 && !ID_KEY.test(key)) row.key = key;
        out.push(row);
      }
    }
  }
  return out;
}

const kinds = (o) => Object.fromEntries(Object.entries(o).flatMap(([kind, keys]) => keys.map((k) => [k, kind])));
export const ATTRS = kinds({
  id: ['session.id', 'prompt.id', 'prompt_id', 'request_id', 'tool_use_id', 'turn.id', 'agent.id', 'agent_id', 'parent_thread', 'organization.id', 'context.org',
    'user.id', 'user.account_id', 'user.account_uuid'],
  name: ['user.email', 'user.display_name', 'user.timezone', 'app.entrypoint', 'entrypoint', 'terminal.type', 'app.version', 'service.version',
    'agent.name', 'agent.title', 'agent_type', 'skill.name', 'plugin.name', 'mcp_server.name', 'hook_name', 'query_source'],
  model: ['model', 'requested_model'],
  tool: ['tool_name', 'codex.tool'],
  word: ['event.timestamp', 'user.country', 'agent', 'type', 'decision', 'source', 'error_type', 'effort', 'speed', 'service_tier', 'inference_geo', 'trigger', 'permission_mode', 'stop_reason', 'denial', 'mode', 'reason',
    'cmd_kind', 'ext', 'prompt.source', 'prompt.subkind', 'prompt.mode', 'codex.source', 'codex.auth_mode', 'thread_source', 'os.type', 'host.arch', 'start_type', 'language', 'hook_event', 'prompt.kind', 'mcp_server_scope', 'cache_miss', 'outcome'],
  number: ['event.sequence', 'prompt_length', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_creation_tokens', 'cache_1h', 'cost_usd', 'duration_ms', 'ttft_ms', 'thinking_ms', 'thinking_tokens',
    'reasoning_tokens', 'total_tokens', 'context_window', 'num_non_blocking_error', 'status_code', 'attempt', 'retry_in_ms', 'max_retries', 'queued_ms', 'images', 'prompt.images', 'input_stream_ms',
    'tool_ms', 'bg_ms', 'total_ms', 'api_ms', 'api_ms_no_retry', 'added', 'removed', 'total_tool_uses', 'tool_input_size_bytes', 'tool_result_size_bytes', 'pre_tokens', 'post_tokens',
    'cost_usd_micros', 'num_hooks', 'num_success',
    'rebuilt', 'removed_unknown', 'lines_added', 'lines_removed', 'shell_added', 'shell_removed', 'shell_files', 'files', 'files_uncounted', 'web_searches', 'run_start', 'span_from', 'span_to', 'grown_usd', 'logged_usd', 'cache_1h_assumed', 'wait_ms', 'timed_out_ms', 'read_lines', 'read_total', 'read_bytes', 'cache_missed_tokens', 'prompt_index', 'turn_index', 'took_ms', 'precomputed', 'tool_uses', 'exit_code', 'hooks', 'blocks_sent', 'turns_sent', 'dropped_blocks', 'dropped_turns', 'consecutive', 'total'],
  flag: ['success', 'cost_estimated', 'input_fresh', 'aborted', 'background', 'interrupted', 'sandboxed', 'during_tool', 'prompt.queued', 'prompt.command', 'prompt.interrupted', 'is_async', 'is_built_in', 'model_swapped'],
  origin: ['recovered_from'],
  event: ['event.name'],
  error: ['error'],
});
export const CODEX_ATTRS = kinds({
  id: ['conversation.id', 'call_id', 'turn.id', 'user.id', 'user.account_id', 'user.account_uuid'],
  name: ['user.email', 'user.display_name', 'user.timezone', 'originator', 'app.version', 'terminal.type', 'mcp_server', 'tool_namespace'],
  model: ['model'],
  tool: ['tool_name'],
  word: ['event.timestamp', 'event.kind', 'user.country', 'auth_mode', 'model_reasoning_effort', 'reasoning_effort', 'service_tier', 'tool_origin', 'decision', 'source', 'approval_policy', 'sandbox_policy'],
  number: ['prompt_length', 'input_token_count', 'cached_token_count', 'cache_write_token_count', 'output_token_count', 'reasoning_token_count', 'ttft_ms', 'duration_ms', 'http.response.status_code',
    'attempt', 'usage.estimated_usd', 'context_window'],
  flag: ['success'],
  event: ['event.name'],
});
const TOOL_EVENTS = new Set(['tool_result', 'tool_decision']);
const ENUM = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const EVENT = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;
const EVENT_NAME = /^(claude_code|codex)\.[a-z_]+$/;
export const KEPT = { ATTRS, CODEX_ATTRS, events: [EVENT.source, EVENT_NAME.source] };
const scalar = (v) => typeof v === 'string' || typeof v === 'number';
export const FITS = {
  id: (v) => scalar(v) && /^\S{1,500}$/.test(v),
  key: (v) => typeof v === 'string' && /^(?![/.~]*\/)[\w.:+=@|/-]{1,256}$/.test(v),
  name: (v) => scalar(v) && /^\P{Cc}{1,320}$/u.test(v),
  model: (v) => typeof v === 'string' && /^(?![/.]*\/)[\w:./@[\]-]{1,128}$/.test(v),
  tool: (v) => typeof v === 'string' && /^[\w.:-]{1,128}$/.test(v),
  ref: (v) => typeof v === 'string' && /^(?![/.]*\/)[\w:./@-]{1,60}$/.test(v),
  app: (v) => typeof v === 'string' && /^[\w][\w .:@()+-]{0,79}$/.test(v),
  word: (v) => scalar(v) && /^[\w.:+-]{1,64}$/.test(v),
  number: (v) => scalar(v) && num(v) != null,
  flag: (v) => !Array.isArray(v) && bool(v) != null,
  origin: (v) => ['session log', 'codex log', 'antigravity log', 'transcript'].includes(v),
  event: (v) => typeof v === 'string' && EVENT.test(v),
  error: (v, name) => /^api_/.test(name || '') && typeof v === 'string' && ENUM.test(v),
};
export const fits = (kind, v) => (v != null && FITS[kind](v) ? v : null);
const part = (v, none) => { const s = String(v || none); return /^[/.]*\/|^~|\\/.test(s) ? null : s.replace(/[^\w-]/g, '_'); };
export function mcpTool(server, tool) {
  const srv = part(server, 'mcp'), name = part(tool, 'call');
  return srv && name && fits('tool', `mcp__${srv}__${name}`);
}
const OWN = new URL('..', import.meta.url).href, OWN_PATH = decodeURIComponent(new URL(OWN).pathname);
export function faultOf(e) {
  const code = fits('word', e?.code), name = fits('word', e?.name) || 'Error';
  if (e?.syscall || e?.path) return `file ${code || 'error'}`;
  const at = String(e?.stack || '').split('\n').filter((l) => /^ {4}at /.test(l) && (l.includes(OWN) || l.includes(OWN_PATH))).map((l) => l.match(/^ {4}at (?:(?:async )?([\w$.<>]{1,60}) \()?.*\/([\w-]{1,60}\.[cm]?js)(?:\?[^/:)]*)?:(\d+):\d+\)?$/)).find(Boolean);
  const why = typeof e?.errstr === 'string' && /^[a-z ]{1,60}$/i.test(e.errstr) ? e.errstr : null;
  return [name, code, why && `(${why})`, at && `at ${at[1] ? `${at[1]} ` : ''}${at[2]}:${at[3]}`].filter(Boolean).join(' ');
}
const allowed = (k, v, name, list = ATTRS) => Object.hasOwn(list, k) && (v == null || FITS[list[k]](v, name));
const keepAttrs = (a, name) => Object.fromEntries(Object.entries(a).filter(([k, v]) => allowed(k, v, name)));

const SCALARS = ['stringValue', 'intValue', 'doubleValue', 'boolValue'];
function cleanAttrs(list, name = null) {
  const from = isCodexEvent(name) ? CODEX_ATTRS : ATTRS, short = stripPrefix(name);
  return (list || []).flatMap(({ key, value }) => {
    const t = SCALARS.find((x) => value?.[x] != null);
    return t && allowed(key, anyValue({ [t]: value[t] }), short, from) ? [{ key, value: { [t]: value[t] } }] : [];
  });
}
const pickKeys = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] != null).map((k) => [k, o[k]]));
const cleanScope = (s) => (s.scope ? { scope: FITS.word(s.scope.name) ? { name: s.scope.name } : {} } : {});
const cleanResource = (r) => (r.resource ? { resource: { attributes: cleanAttrs(r.resource.attributes) } } : {});

function cleanRecord(rec) {
  const b = rec.body?.stringValue, named = typeof b === 'string' && EVENT_NAME.test(b);
  const name = (rec.attributes || []).find((kv) => kv.key === 'event.name')?.value?.stringValue || (named ? b : null);
  return { ...pickKeys(rec, ['timeUnixNano', 'observedTimeUnixNano']), ...(rec.body ? { body: { stringValue: named ? b : '<scrubbed>' } } : {}), attributes: cleanAttrs(rec.attributes, name) };
}

export function scrubPayload(body) {
  if (!body?.resourceLogs) return body;
  return { resourceLogs: body.resourceLogs.map((rl) => ({ ...cleanResource(rl),
    scopeLogs: (rl.scopeLogs || rl.instrumentationLibraryLogs || []).map((sl) => ({ ...cleanScope(sl), logRecords: (sl.logRecords || []).map(cleanRecord) })) })) };
}

const cleanPoint = (dp) => ({ ...pickKeys(dp, ['startTimeUnixNano', 'timeUnixNano', 'asDouble', 'asInt']), attributes: cleanAttrs(dp.attributes) });
function cleanMetric(m) {
  const kind = m.sum ? 'sum' : m.gauge ? 'gauge' : null;
  if (!kind || !FITS.event(m.name)) return [];
  return [{ name: m.name, ...(FITS.word(m.unit) ? { unit: m.unit } : {}), [kind]: { ...pickKeys(m[kind], ['aggregationTemporality', 'isMonotonic']), dataPoints: (m[kind].dataPoints || []).map(cleanPoint) } }];
}

export function scrubMetrics(body) {
  if (!body?.resourceMetrics) return body;
  return { resourceMetrics: body.resourceMetrics.map((rm) => ({ ...cleanResource(rm),
    scopeMetrics: (rm.scopeMetrics || rm.instrumentationLibraryMetrics || []).map((sm) => ({ ...cleanScope(sm), metrics: (sm.metrics || []).flatMap(cleanMetric) })) })) };
}

export const ID_KEY = /^(api|tr|td|up):/;
export function dedupeKey(name, a) {
  if (name === 'api_request' && a.request_id) return 'api:' + a.request_id;
  if (name === 'tool_result' && a.tool_use_id) return 'tr:' + a.tool_use_id;
  if (name === 'tool_decision' && a.tool_use_id) return 'td:' + a.tool_use_id;
  if (name === 'user_prompt' && a['prompt.id']) return 'up:' + a['prompt.id'];
  return null;
}

export function eventRow(name, ts, raw) {
  const rawPrompt = [raw.prompt, raw.prompt_text].find((v) => typeof v === 'string' && v !== '<REDACTED>');
  const a = keepAttrs(raw, name);
  const id = identityOf(a);
  const s = sessionOf(a);
  const promptLen = num(a.prompt_length) ?? (rawPrompt ? rawPrompt.length : null);
  const seq = a['event.sequence'] ?? null;
  const dedupe = dedupeKey(name, a) || createHash('sha1')
    .update([s.session_id, seq, name, ts, a.prompt_id ?? a['prompt.id'] ?? '', a.tool_use_id ?? ''].join('|'))
    .digest('hex');
  return {
    dedupe,
    ts,
    name,
    identity: id,
    session: s,
    prompt_id: a['prompt.id'] || a.prompt_id || null,
    tool_name: a.tool_name || null,
    success: bool(a.success),
    duration_ms: num(a.duration_ms),
    model: a.model || null,
    input_tokens: num(a.input_tokens),
    output_tokens: num(a.output_tokens),
    cache_read: num(a.cache_read_tokens),
    cache_creation: num(a.cache_creation_tokens),
    cost_usd: num(a.cost_usd),
    prompt_length: promptLen,
    decision: a.decision || null,
    error: TOOL_EVENTS.has(name) ? (a.error_type || null) : a.error || null,
    agent: a.agent && !agentOf(a.agent).unknown ? agentOf(a.agent).id : 'claude-code',
    attrs: a,
  };
}

const DELTA = 1;
const CUMULATIVE = 2;
function temporality(t) {
  if (t === CUMULATIVE || t === 'AGGREGATION_TEMPORALITY_CUMULATIVE') return CUMULATIVE;
  return DELTA;
}

export function parseMetrics(body) {
  const out = [];
  for (const rm of body?.resourceMetrics || []) {
    const res = attrsToObj(rm.resource?.attributes);
    for (const sm of rm.scopeMetrics || rm.instrumentationLibraryMetrics || []) {
      for (const m of sm.metrics || []) {
        const data = m.sum || m.gauge;
        if (!data || !FITS.event(m.name)) continue;
        const temp = m.sum ? temporality(data.aggregationTemporality) : DELTA;
        for (const dp of data.dataPoints || []) {
          const all = { ...res, ...attrsToObj(dp.attributes) }, a = keepAttrs(all);
          const value = num(dp.asDouble ?? dp.asInt);
          if (value == null) continue;
          const attrsForKey = Object.keys(all).sort().map((k) => `${k}=${all[k]}`).join(',');
          out.push({
            name: stripPrefix(m.name),
            unit: FITS.word(m.unit) ? m.unit : null,
            cumulative: temp === CUMULATIVE,
            start_ns: dp.startTimeUnixNano ? String(dp.startTimeUnixNano) : null,
            ts: nanosToMs(dp.timeUnixNano) || Date.now(),
            ...(!nanosToMs(dp.timeUnixNano) && timed(dp) ? { badTime: true } : {}),
            value,
            series_key: createHash('sha1').update(`${m.name}|${attrsForKey}`).digest('hex'),
            identity: identityOf(a),
            session: sessionOf(a),
            model: a.model || null,
            type: a.type || a.decision || null,
            attrs: a,
          });
        }
      }
    }
  }
  return out;
}

export function cumulativeDelta(prev, point) {
  if (!point.cumulative) return point.value;
  if (!prev) return point.value;
  if (prev.start_ns !== point.start_ns || point.value < prev.value) return point.value;
  return point.value - prev.value;
}
