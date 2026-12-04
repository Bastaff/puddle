import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const bundleOf = (exec = process.execPath) => (String(exec).match(/^(.*?\.app)\/Contents\/MacOS\/[^/]+$/) || [])[1] || null;

const writable = (p) => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch { return false; } };

export function placeKind(bundle, { home = os.homedir(), tmp = os.tmpdir(), exists = fs.existsSync, canWrite = writable } = {}) {
  if (!bundle) return 'source';
  if (bundle.includes('/.Trash/')) return 'trash';
  if (!exists(bundle)) return 'gone';
  const under = (d) => Boolean(d) && bundle.startsWith(d.replace(/\/+$/, '') + '/');
  if (bundle.includes('/AppTranslocation/')) return 'temporary';
  if (under('/Volumes') && !canWrite(path.dirname(bundle))) return 'temporary';
  if (under(path.join(home, 'Downloads')) || under(tmp) || under('/private/var/folders') || under('/var/folders') || under('/private/tmp') || under('/tmp')) return 'temporary';
  return 'permanent';
}

export const realBundle = (bundle) => { try { return fs.realpathSync(bundle); } catch { return bundle; } };
