import { createHash } from 'node:crypto';
import readline from 'node:readline';

const MARK = '\u0001puddle ';

export function makeSigner({ enabled = process.env.PUDDLE_SIGNER === 'pipe', out = process.stdout, input = process.stdin, timeout = 3000 } = {}) {
  if (!enabled) return { enabled: false, sign: async () => null, device: async () => null, attest: async () => null, log: async () => null, nonce: () => {} };
  const waiting = new Map();
  let next = 1, nonce = '';
  readline.createInterface({ input }).on('line', (line) => {
    let r; try { r = JSON.parse(line); } catch { return; }
    const w = waiting.get(r.id); if (!w) return;
    waiting.delete(r.id); clearTimeout(w.timer); w.resolve(r);
  });
  input.on?.('end', () => { if (process.env.PUDDLE_SIGNER === 'pipe') process.exit(0); });
  out.on?.('error', () => { if (process.env.PUDDLE_SIGNER === 'pipe') process.exit(0); });
  input.unref?.();
  const ask = (req, ms = timeout) => new Promise((resolve) => {
    const id = next++;
    const timer = setTimeout(() => { waiting.delete(id); resolve(null); }, ms); timer.unref?.();
    waiting.set(id, { resolve, timer });
    out.write(`${MARK}${JSON.stringify({ ...req, id })}\n`);
  });
  return {
    enabled: true,
    nonce(n) { if (typeof n === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(n)) nonce = n; },
    async sign(method, path, body) {
      const h = createHash('sha256').update(body || '').digest('hex');
      return (await ask({ op: 'sign', m: method, p: path, h, nonce }))?.header || null;
    },
    device: () => ask({ op: 'device' }),
    log: async () => (await ask({ op: 'log' }))?.log || null,
    attest: (challenge) => ask({ op: 'attest', c: challenge }, 70_000),
  };
}

let shared = null;
export const theSigner = () => (shared ||= makeSigner());
