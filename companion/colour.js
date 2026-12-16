import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../collector/public/colour.js';

const { isColour, defaultColour } = globalThis.PuddleColour;
const CHECK_MS = 60_000;

export function makeColour({ dir, cloud = () => null, name = () => null, log = () => {}, onChange = () => {}, every = 5 * 60_000 } = {}) {
  const file = path.join(dir, 'colour.json');
  const read = () => { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return isColour(v?.colour) && Number.isFinite(v.at) ? v : null; } catch { return null; } };
  const write = (v) => { try { fs.writeFileSync(file, JSON.stringify(v), { mode: 0o600 }); } catch (e) { log(`colour: ${e.message}`); } };
  let site = null, checked = 0, busy = null;
  const linked = () => { const c = cloud(); return c && c.connected() ? c : null; };
  async function sync() {
    const c = linked(); if (!c) return;
    const r = await c.colour().catch(() => null);
    if (r?.status !== 200 || !isColour(r.data?.colour)) return;
    site = r.data;
    const mine = read();
    if (site.picked && (!mine || Number(site.at) > mine.at)) {
      write({ colour: site.colour, at: Number(site.at) || Date.now(), sent: true });
      if (mine?.colour !== site.colour) onChange(site.colour);
      return;
    }
    if (mine && (!mine.sent || !site.picked || mine.at > Number(site.at))) {
      const s = await c.setColour({ colour: mine.colour, at: mine.at }).catch(() => null);
      if (s?.status === 200) { const now = read(); if (now && now.at === mine.at) write({ ...now, sent: true }); site = s.data || site; }
    }
  }
  const soon = () => (busy ||= sync().catch((e) => log(`colour: ${e.message}`)).finally(() => { busy = null; }));
  const timer = every ? setInterval(() => soon(), every) : null;
  timer?.unref?.();
  const who = () => { const n = site?.name || name(); if (n) return n; try { return os.userInfo().username || ''; } catch { return ''; } };
  return {
    async get() {
      if (Date.now() - checked > CHECK_MS) { checked = Date.now(); await Promise.race([soon(), new Promise((r) => setTimeout(r, 1500).unref?.())]); }
      const mine = read();
      return { colour: mine?.colour || (isColour(site?.colour) ? site.colour : defaultColour(who())), picked: Boolean(mine), at: mine?.at || 0, solo: true, name: who() };
    },
    async set(colour) {
      if (!isColour(colour)) return null;
      const v = { colour, at: Date.now(), sent: false };
      write(v);
      onChange(colour);
      checked = Date.now();
      soon();
      return this.get();
    },
    sync: soon,
    stop: () => clearInterval(timer),
    file,
  };
}
