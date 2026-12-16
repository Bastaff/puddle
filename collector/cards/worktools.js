import { grouped } from './count.js';

export const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const text = (v) => (v == null ? null : String(v));

export default {
  name: 'worktools',
  version: 1,
  consumes: ['tool_result'],
  columns: { org: 'TEXT', tool_name: 'TEXT', ck: 'TEXT', ext: 'TEXT', n: 'BIG', ms: 'REAL' },
  fold: grouped((e) => (e.name === 'tool_result' ? { tool_name: e.tool_name ?? null, ck: e.tool_name === 'Bash' ? text(e.a.cmd_kind) : null, ext: EDIT_TOOLS.includes(e.tool_name) ? text(e.a.ext) : null } : null),
    (e) => ({ n: 1, ms: e.duration_ms == null ? null : Number(e.duration_ms) })),
};
