import os from 'node:os';

export const LOG_LINES = 300, LOG_WIDTH = 300;
export function scrubLine(line, home = os.homedir()) {
  let s = String(line).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  if (home) s = s.split(home).join('~');
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\bhttps?:\/\/([A-Za-z0-9.-]+)(:\d+)?[^\s"'<>)]*/g, (_, host, port) => `<url ${host}${port || ''}>`)
    .replace(/(?:~|\/)(?:[^\s"'<>:,()]+\/)+[^\s"'<>:,()]*/g, '<path>')
    .replace(/\b(jl|sk|pk|ghp|gho|xox[abp])_[A-Za-z0-9_-]{8,}/g, '<key>')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '<key>')
    .replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, '<key>');
  return s.slice(0, LOG_WIDTH);
}
