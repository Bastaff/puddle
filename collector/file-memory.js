import fs from 'node:fs';

export function fileMemory() {
  const kept = new Map();
  return (file, read = (text) => text) => {
    const s = fs.statSync(file), at = `${s.ino}:${s.size}:${s.mtimeMs}`, was = kept.get(file);
    if (was?.at === at) return was.value;
    const value = read(fs.readFileSync(file, 'utf8'));
    kept.set(file, { at, value });
    return value;
  };
}
