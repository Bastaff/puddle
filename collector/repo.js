const NET = /^(?:https?|ftps?|git|ssh|git\+ssh|ssh\+git|git\+https?):\/\//i, HTTP = /^(?:git\+)?https?:/i, AT_HOST = /^(?![a-z][\w+.-]*:\/\/)[^/]*:/i;
const HOME = /^(?:users|home|volumes|private|root)\//i, KEYED = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s/]+\/\S+$/i;

export function canonicalRepo(url, { key = false } = {}) {
  const given = String(url ?? '').trim(), net = NET.test(given), bare = given.replace(NET, '').replace(/[?#].*$/s, ''), at = bare.lastIndexOf('@');
  if (!net && !AT_HOST.test(bare) && !(key && KEYED.test(bare))) return null;
  const m = bare.slice(at + 1).match(/^([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)(?::\d+)?[:/](\S+?)(?:\.git)?\/*$/i);
  if (!m || (net ? /^file$/i.test(m[1]) : at < 1 && !m[1].includes('.'))) return null;
  const parts = m[2].split('/').filter(Boolean);
  if (parts.length < 2 || parts.some((p) => /^(?:~|\.\.?)$/.test(p))) return null;
  if (!HTTP.test(given) && (net || m[2].startsWith('/')) && HOME.test(parts.join('/'))) return null;
  return `${m[1].toLowerCase()}/${parts.join('/').toLowerCase()}`;
}

export function repoParts(key) {
  if (!key) return null;
  const parts = key.split('/');
  if (parts.length < 3) return null;
  return { host: parts[0], owner: parts.slice(1, -1).join('/'), name: parts.at(-1), group: parts.slice(0, -1).join('/') };
}
