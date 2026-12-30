import fs from 'node:fs';
import path from 'node:path';

export const localKey = (dir) => { try { return fs.readFileSync(path.join(dir, 'local-key'), 'utf8').trim(); } catch { return ''; } };

export const keyed = (dir, ...ports) => (url, o = {}) => {
  const u = new URL(url), ours = u.hostname === '127.0.0.1' && ports.includes(Number(u.port));
  return fetch(url, ours ? { ...o, headers: { ...o.headers, authorization: `Bearer ${localKey(dir)}` } } : o);
};

export const localCookie = (dir, port) => ({ name: `puddle-${port}`, value: localKey(dir), domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Strict' });
