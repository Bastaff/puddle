import fs from 'node:fs';
import path from 'node:path';

const SERVICE = 'exa.language_server_pb.LanguageServerService/GetUserStatus';

export function antigravityService(home) {
  const dir = path.join(home, '.gemini', 'antigravity', 'daemon');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^hub_\d+\.json$/.test(f)).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs); } catch {}
  for (const f of files) {
    try {
      const h = JSON.parse(fs.readFileSync(f, 'utf8'));
      const port = Number(h.httpPort);
      if (port > 0 && port < 65536 && typeof h.csrfToken === 'string' && h.csrfToken) return { port, csrf: h.csrfToken };
    } catch {}
  }
  return null;
}

export async function readAntigravityStatus(svc, { timeout = 5_000, fetchImpl = fetch } = {}) {
  try {
    const r = await fetchImpl(`http://127.0.0.1:${svc.port}/${SERVICE}`, { method: 'POST', headers: { 'content-type': 'application/json', 'connect-protocol-version': '1', 'x-codeium-csrf-token': svc.csrf }, body: '{}', signal: AbortSignal.timeout(timeout) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export function statusToPlan(status, ts = Date.now(), org = null) {
  const configs = status?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
  if (!Array.isArray(configs)) return null;
  const out = { agent: 'antigravity', org, five_pct: null, five_reset: null, week_pct: null, week_reset: null, month_pct: null, month_reset: null, ts };
  for (const c of configs) {
    const q = c?.quotaInfo, left = Number(q?.remainingFraction), reset = Date.parse(q?.resetTime || '');
    if (!q || !Number.isFinite(left) || !Number.isFinite(reset)) continue;
    const ahead = reset - ts, slot = ahead <= 6 * 3600_000 ? 'five' : ahead <= 8 * 864e5 ? 'week' : 'month';
    const used = Math.round(Math.max(0, Math.min(1, 1 - left)) * 1000) / 10;
    if (out[slot + '_pct'] == null || used > out[slot + '_pct']) { out[slot + '_pct'] = used; out[slot + '_reset'] = reset; }
  }
  return out.five_pct == null && out.week_pct == null && out.month_pct == null ? null : out;
}

export function makeAntigravityLimits({ home, record, account = () => null, every = 2 * 60_000, read = readAntigravityStatus, find = antigravityService }) {
  let timer = null, closed = false;
  async function tick() {
    if (closed) return;
    const svc = find(home), org = account();
    if (svc && org) {
      const plan = statusToPlan(await read(svc).catch(() => null), Date.now(), org);
      if (plan) record(plan);
    }
    if (!closed) { timer = setTimeout(tick, every); timer.unref?.(); }
  }
  timer = setTimeout(tick, 5_000); timer.unref?.();
  return { tick, close() { closed = true; clearTimeout(timer); } };
}
