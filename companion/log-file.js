import fs from 'node:fs';

const DAYS = 14, DAY_BYTES = 220_000, TAIL = 256 * 1024;
export const LOG_MOST = DAYS * DAY_BYTES;

export function keepShort(file, { most = LOG_MOST, tail = TAIL } = {}) {
  try {
    const { size } = fs.statSync(file);
    if (size < most) return false;
    const rest = Buffer.alloc(Math.min(tail, size)), fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, rest, 0, rest.length, size - rest.length); } finally { fs.closeSync(fd); }
    fs.rmSync(`${file}.1`, { force: true });
    fs.copyFileSync(file, `${file}.1`, fs.constants.COPYFILE_FICLONE);
    fs.truncateSync(file, 0);
    fs.appendFileSync(file, rest.subarray(rest.indexOf(10) + 1));
    return true;
  } catch { return false; }
}
