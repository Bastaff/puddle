import os from 'node:os';

export const LOG_LINES = 300, LOG_WIDTH = 300, SAID = 200, LINE_MOST = 4000;
export const KEY = /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA)[A-Z0-9]{12,}|\b(?:sk|glpat|xox[a-z])-[A-Za-z0-9_-]{16,}|\bgithub_pat_\w{8,}|\bAIza[\w-]{30,}/;
export const FILE = /(?<![\w.@+-])(?:[\w.@+-]+\/)+[\w@+-]*(?:\.[\w@+-]+)*\.[A-Za-z][A-Za-z0-9]{0,9}(?![\w-])/;
const START = String.raw`(?:file:\/\/)?(?:~[^\s/]*|\.{1,2}|(?=\/[^\s/][^/]*\/))\/`;
const PART = String.raw`(?:(?!:(?:\s|\d|$)|[\s(]~?\/(?=\S))[^\t<>])`;
const QUOTED = new RegExp(String.raw`(['"\x60])${START}.*\1`, 'g'), INSIDE = /(['"`])[^'"`\s<>][^'"`<>]*\/[^'"`<>]*\1/g;
const PATH = new RegExp(String.raw`(?<![\w.~/])${START}(?:${PART}*\/)?(?:${PART}*\.[a-z][a-z0-9]{0,9}(?!\w)|${PART}*)`, 'g');
const everywhere = (re) => new RegExp(re.source, 'g');
const KEYS = everywhere(KEY), FILES = everywhere(FILE);
export function scrubLine(line, home = os.homedir()) {
  let s = String(line).slice(0, LINE_MOST).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  if (home) s = s.split(home).join('~');
  s = s.replace(/\bhttps?:\/\/([A-Za-z0-9.-]+)(:\d+)?[^\s"'<>)]*/g, (_, host, port) => `<url ${host}${port || ''}>`)
    .replace(QUOTED, '$1<path>$1').replace(INSIDE, '$1<path>$1').replace(PATH, '<path>').replace(FILES, '<path>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/(?:~|\/)(?:[^\s"'<>:,()]+\/)+[^\s"'<>:,()]*/g, '<path>')
    .replace(KEYS, '<key>')
    .replace(/\b(jl|sk|pk|ghp|gho|xox[abp])_[A-Za-z0-9_-]{8,}/g, '<key>')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '<key>')
    .replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, '<key>');
  return s.slice(0, LOG_WIDTH);
}
export const said = (text, home) => scrubLine(String(text ?? '').trim().split(/\s*\n\s*/).join(' · '), home).slice(0, SAID);
