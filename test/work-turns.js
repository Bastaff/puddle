import { eventRow } from '../collector/otlp.js';

export const M = 60_000, H = 60 * M;
export const turns = (sid, t0, n, { gap = 7 * M, user = 'u1' } = {}) => Array.from({ length: n }, (_, i) => {
  const who = { 'user.account_uuid': user, 'session.id': sid }, t = t0 + i * gap, p = { ...who, 'prompt.id': `${sid}-${i}` };
  return [eventRow('user_prompt', t, { ...p, prompt_length: 10, 'prompt.source': 'typed' }),
    eventRow('api_request', t + 2 * M, { ...p, model: 'claude-sonnet-5-5', input_tokens: 100, output_tokens: 20 }),
    eventRow('tool_result', t + 4 * M, { ...p, tool_name: 'Bash', success: 'true', duration_ms: 60_000 })];
}).flat();
export const expected = { agent: 12 * 3, you: 5 + 11 * 3 };
