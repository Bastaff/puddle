import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOUND = fs.readFileSync(new URL('../collector/public/sound.js', import.meta.url), 'utf8');

function sound({ state = 'running', resumes = true } = {}) {
  const gains = [], clock = { now: 60_000 }, quiet = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
  const node = (more) => ({ connect: (x) => x, ...more });
  class AudioContext {
    constructor() { this.state = state; this.currentTime = 0; }
    async resume() { if (resumes) this.state = 'running'; }
    createBiquadFilter() { return node({ frequency: {}, Q: {} }); }
    createDynamicsCompressor() { return node({ threshold: {}, ratio: {} }); }
    createOscillator() { return node({ frequency: quiet, start() {}, stop() {} }); }
    createGain() { return node({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime: (v) => { if (v > 0.0001) gains.push(v); } } }); }
  }
  const ctx = { localStorage: { getItem: () => '1', setItem() {} }, performance: { now: () => clock.now }, document: { visibilityState: 'visible' }, AudioContext, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 5)), addEventListener() {}, dispatchEvent() {}, CustomEvent: class {} };
  ctx.window = ctx; vm.runInNewContext(SOUND, ctx);
  const S = ctx.PuddleSound;
  const play = (name, who, after = 700, always = false) => { clock.now += after; gains.length = 0; S.play(name, 0, who, always); return [...gains]; };
  return { S, play, gains, clock };
}
const ready = async (o) => { const s = sound(o); await s.S.unlock(); return s; };
const near = (got, want, say) => { assert.equal(got.length, want.length, say); got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-9, `${say || 'loudness'}: ${got} is not ${want}`)); };
const FALL = [1, 1, 1, 0.6, 0.36, 0.216, 0.1296, 0.12, 0.12];

test('the more one person has just played, the softer the next note, down to a floor', () => {
  near(FALL.map((_, i) => sound().S.loudness(i)), FALL);
});

test('a burst of requests and tools from one person gets softer, and is back at full after 10 quiet seconds', async () => {
  const { play } = await ready(), names = FALL.map((_, i) => (i % 2 ? 'tool' : 'request'));
  const full = { request: 0.014, tool: 0.016 };
  near(names.map((n) => play(n, 0)[0] / full[n]), FALL);
  near(play('request', 0, 8_300).map((g) => g / full.request), [0.6], 'a little over 8 seconds later only the last three still count');
  near(play('request', 0, 10_000), [full.request], '10 quiet seconds');
});

test('one busy person leaves another at full volume', async () => {
  const { play } = await ready();
  const alone = play('request', 1)[0];
  for (let i = 0; i < 8; i++) play('request', 0);
  near(play('request', 1), [alone]);
});

test('prompts, failures and everything else stay at full volume and count for nothing', async () => {
  const { play } = await ready(), names = ['prompt', 'fail', 'recover', 'success', 'remove', 'toggle'];
  const before = names.map((n) => play(n, 0));
  near(play('request', 0), [0.014], 'they did not count');
  for (let i = 0; i < 8; i++) play('request', 0);
  names.forEach((n, i) => near(play(n, 0), before[i], n));
  near(play('request', 0, 700, true), [0.014], 'always');
  for (const who of [null, -1]) near([0, 1, 2, 3].flatMap(() => play('request', who)), [0.014, 0.014, 0.014, 0.014], 'nobody');
});

test('a dropped note does not count', async () => {
  const { play } = await ready();
  near(play('request', 0), [0.014]);
  for (let i = 0; i < 4; i++) near(play('request', 0, 100), [], 'the same voice within 600 ms');
  near(play('tool', 0, 700), [0.016], 'the second note');
  near(play('request', 0, 100), [], 'any note within 140 ms');
  near(play('request', 0, 700), [0.014], 'the third note');
  near(play('tool', 0, 700), [0.016 * 0.6], 'the fourth note');
});

test('notes asked for before the sound is awake count once they play, and not when they never do', async () => {
  const s = sound({ state: 'suspended' });
  near(s.play('request', 0), [], 'not awake yet');
  await new Promise((r) => setTimeout(r, 20));
  near(s.gains, [0.014], 'played on waking');
  near([s.play('request', 0)[0], s.play('request', 0)[0], s.play('request', 0)[0]], [0.014, 0.014, 0.014 * 0.6]);

  const o = sound({ state: 'suspended', resumes: false });
  o.S.on = true;
  for (let i = 0; i < 4; i++) { near(o.play('request', 0), []); await new Promise((r) => setTimeout(r, 20)); }
  near(o.gains, [], 'never woke');
});
