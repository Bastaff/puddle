(() => {
  if (globalThis.PuddleColour) return;
  const INK = '#1f1b16', WHITE = '#ffffff';
  const P = {
    pink: ['#e87ba4', '#d55181', 0, 1], red: ['#e34948', '#e66767', 1, 1], coral: ['#fa9a85', '#fa9a85', 0, 0], orange: ['#eb6834', '#d95926', 1, 1],
    apricot: ['#f49752', '#f49752', 0, 0], amber: ['#eda100', '#c98500', 0, 1], yellow: ['#d9bd1c', '#d9bd1c', 0, 0], lime: ['#8bb705', '#8bb705', 0, 0],
    green: ['#008300', '#008300', 1, 1], leaf: ['#65cc66', '#65cc66', 0, 0], jade: ['#1baf7a', '#199e70', 0, 1], aqua: ['#49d0bc', '#49d0bc', 0, 0],
    teal: ['#129390', '#129390', 1, 1], cyan: ['#06b2c6', '#06b2c6', 0, 0], sky: ['#6bc3f4', '#6bc3f4', 0, 0], periwinkle: ['#9bb4fe', '#9bb4fe', 0, 0],
    indigo: ['#4a3aa7', '#9085e9', 1, 1], violet: ['#9255d5', '#9255d5', 1, 1], lilac: ['#cc84e0', '#cc84e0', 0, 0], magenta: ['#c650b4', '#c650b4', 1, 1],
  };
  const PALETTE = Object.keys(P);
  const isColour = (c) => typeof c === 'string' && Object.hasOwn(P, c);
  const hash = (s) => { let h = 0x811c9dc5; for (const ch of String(s ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
  const defaultColour = (key) => PALETTE[hash(key) % PALETTE.length];
  const colourOf = (key, pick) => (isColour(pick) ? pick : defaultColour(key));
  const spread = (keys, picks = new Map()) => {
    const ks = [...new Set((keys || []).filter((k) => k != null && k !== '').map(String))].sort(), out = new Map(), taken = new Set();
    for (const k of ks) { const c = picks.get(k); if (isColour(c)) { out.set(k, c); taken.add(c); } }
    for (const k of ks) {
      if (out.has(k)) continue;
      let j = PALETTE.indexOf(defaultColour(k));
      if (taken.size < PALETTE.length) while (taken.has(PALETTE[j % PALETTE.length])) j++;
      out.set(k, PALETTE[j % PALETTE.length]); taken.add(PALETTE[j % PALETTE.length]);
    }
    return out;
  };
  const hex = (n, dark = false) => (isColour(n) ? P[n][dark ? 1 : 0] : null);
  const inkHex = (n, dark = false) => (isColour(n) && P[n][dark ? 3 : 2] ? WHITE : INK);
  const css = (n) => `var(--pc-${isColour(n) ? n : defaultColour(n)})`;
  const ink = (n) => `var(--pc-${isColour(n) ? n : defaultColour(n)}-on)`;
  const inkFor = (c) => { const m = /^var\(--pc-([a-z]+)\)$/.exec(String(c || '')); return m && isColour(m[1]) ? `var(--pc-${m[1]}-on)` : '#fff'; };
  const api = { PALETTE, isColour, defaultColour, colourOf, spread, hex, inkHex, css, ink, inkFor, INK };
  globalThis.PuddleColour = api;
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const root = document.documentElement, LS = 'puddle-colour';
  const kept = { get() { try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch { return null; } }, set(v) { try { localStorage.setItem(LS, JSON.stringify(v)); } catch {} } };
  let me = (() => { const v = kept.get(); return v && isColour(v.colour) ? v : null; })();
  const keyOf = (p) => p?.user_key ?? p?.key ?? null;
  const isMe = (p) => Boolean(me && (me.solo || (me.key != null && keyOf(p) === me.key)));
  const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search);
  const page = () => document.querySelector('header.bar')?.dataset.page || '';
  const mePage = () => q.get('demo') !== '1' && (page() === 'me' || (page() === 'person' && !q.get('user')));
  const wants = () => ['me', 'person', 'team', 'page', 'settings'].includes(page());
  api.of = (p) => (isMe(p) && (me.picked || me.solo || !isColour(p?.colour)) ? me.colour : isColour(p?.colour) ? p.colour : defaultColour(keyOf(p)));
  api.cssOf = (p) => css(api.of(p));
  api.inkOf = (p) => ink(api.of(p));
  api.mine = () => me?.colour ?? null;
  api.isMe = isMe;
  const OURS = /^\/(?:p|api\/me\/photo)\/[\w./-]+$/, broken = new Set();
  api.photoOf = (p) => { const src = isMe(p) && me.photo !== undefined ? me.photo : p?.photo; return OURS.test(src || '') && !broken.has(src) ? src : null; };
  api.face = (p) => { const src = api.photoOf(p); return src ? `<img class="who-ph" data-face src="${src}" alt="" decoding="sync">` : ''; };
  api.photo = (src) => { if (src !== undefined && me) set({ photo: src }); return me?.photo || null; };
  document.addEventListener('error', (e) => { const x = e.target; if (x.hasAttribute?.('data-face')) { broken.add(x.getAttribute('src') || x.getAttribute('href')); x.remove(); } }, true);
  addEventListener('online', () => broken.clear());
  api.accent = (n) => {
    if (!isColour(n)) { root.style.removeProperty('--you'); root.style.removeProperty('--you-on'); return; }
    root.style.setProperty('--you', css(n)); root.style.setProperty('--you-on', ink(n));
  };
  const initialOf = (name) => globalThis.PuddleFmt?.initial?.(name) || ([...String(name || '').trim()][0] || '?').toUpperCase();
  const button = () => {
    const b = document.getElementById('you-btn'); if (!b) return;
    const s = b.firstElementChild, w = b.parentElement;
    if (s) s.textContent = initialOf(me?.name);
    if (me) { w.style.setProperty('--you', css(me.colour)); w.style.setProperty('--you-on', ink(me.colour)); }
    w.hidden = !me;
  };
  const emit = () => dispatchEvent(new CustomEvent('puddle-colour', { detail: me?.colour ?? null }));
  const set = (v) => {
    const was = me?.colour, had = me?.photo;
    me = { ...(me || {}), ...v };
    kept.set(me);
    if (mePage()) api.accent(me.colour);
    button();
    if (me.colour !== was || (me.photo || null) !== (had || null)) emit();
  };
  let held = 0, loading = null, lastLoad = 0;
  const SAVE_WAIT = 700, SAVE_GAP = 2000;
  const save = { saved: null, pending: null, last: -Infinity, timer: 0 };
  const send = (keepalive = false) => {
    clearTimeout(save.timer); save.timer = 0;
    if (save.pending == null) return;
    const colour = save.pending;
    save.saved = colour; save.pending = null; save.last = performance.now(); held = Date.now();
    fetch('/api/me/colour', { method: 'POST', keepalive, headers: { 'content-type': 'application/json', 'x-puddle': '1' }, body: JSON.stringify({ colour }) }).catch(() => {}).finally(() => { held = Date.now(); });
  };
  const due = () => { const wait = save.last + SAVE_GAP - performance.now(); if (wait > 0) { save.timer = setTimeout(due, wait); return; } send(); };
  const queue = (n) => { held = Date.now(); save.pending = n === save.saved ? null : n; clearTimeout(save.timer); save.timer = save.pending == null ? 0 : setTimeout(due, SAVE_WAIT); };
  const flush = () => { if (save.pending == null) return; clearTimeout(save.timer); due(); };
  api.pick = (colour) => { if (!isColour(colour)) return; set({ colour, picked: true }); queue(colour); };
  api.load = () => {
    if (!wants()) return Promise.resolve(me);
    lastLoad = Date.now();
    return (loading ||= PuddleAsk.get('/api/me/colour', { cache: 'no-store' }).then((r) => (r.ok ? r.data : r.status === 401 ? { out: true } : null)).then((d) => {
      if (d?.out && me) { api.close(false); me = null; kept.set(null); button(); emit(); return me; }
      if (!d || !isColour(d.colour) || save.timer || save.pending != null || Date.now() - held < 4000) return me;
      save.saved = d.picked ? d.colour : null;
      set({ colour: d.colour, picked: Boolean(d.picked), key: d.key ?? null, name: d.name || me?.name || '', solo: Boolean(d.solo), ...('photo' in d ? { photo: d.photo } : {}) });
      return me;
    }, () => me).finally(() => { loading = null; }));
  };

  api.signedIn = () => { if (!me) api.load(); };
  api.refresh = () => (Date.now() - lastLoad > 5000 ? api.load() : Promise.resolve(me));

  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const SQ = 100, GROW = 320, HOLD = 100, FADE = 280, T = SQ + GROW + HOLD + FADE;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.motion === 'off';
  let pk = null, fx = null, popAnim = null;
  const stopFx = () => { if (fx) { for (const a of fx.anims) a.cancel(); fx.el.remove(); fx = null; } };
  function burst(n, from) {
    stopFx();
    const { el: card, av } = pk, c = card.getBoundingClientRect(), r = from.getBoundingClientRect(), a0 = av.getBoundingClientRect();
    const cx = r.left + r.width / 2 - c.left, cy = r.top + r.height / 2 - c.top, w = c.width, h = c.height;
    const R = Math.ceil(Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy))) + 2;
    const ax = a0.left + a0.width / 2 - c.left, ay = a0.top + a0.height / 2 - c.top;
    const el = document.createElement('div');
    el.className = 'fx'; el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--fc', css(n)); el.style.setProperty('--fo', ink(n));
    el.innerHTML = `<i class="fx-fill" style="left:${cx - R}px;top:${cy - R}px;width:${2 * R}px;height:${2 * R}px"></i><i class="fx-ring" style="left:${ax}px;top:${ay}px"></i><i class="fx-ring" style="left:${ax}px;top:${ay}px"></i>`;
    card.prepend(el);
    const [fill, r1, r2] = el.children, dot = Math.min(r.width, r.height) / 2 / R, o = (t) => t / T;
    const anims = [
      fill.animate([{ transform: `scale(${dot})`, opacity: 1, easing: 'ease-in-out' }, { transform: `scale(${dot * 0.75})`, opacity: 1, offset: o(SQ), easing: 'cubic-bezier(.2,.7,.3,1)' }, { transform: 'scale(1)', opacity: 1, offset: o(SQ + GROW) }, { transform: 'scale(1)', opacity: 1, offset: o(SQ + GROW + HOLD), easing: 'ease-in' }, { transform: 'scale(1)', opacity: 0 }], { duration: T, fill: 'forwards' }),
      av.animate([{ transform: 'scale(0.55)', easing: 'cubic-bezier(.3,1.6,.5,1)' }, { transform: 'scale(1)' }], { duration: 480, delay: SQ + 80 }),
      r1.animate([{ transform: 'scale(.8)', opacity: 0.85 }, { transform: 'scale(2.6)', opacity: 0 }], { duration: 520, delay: SQ + 200, easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'forwards' }),
      r2.animate([{ transform: 'scale(.8)', opacity: 0.6 }, { transform: 'scale(3.2)', opacity: 0 }], { duration: 460, delay: SQ + 300, easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'forwards' }),
    ];
    fx = { el, anims };
    Promise.all(anims.map((x) => x.finished)).then(() => { if (fx && fx.el === el) { el.remove(); fx = null; } }, () => {});
  }
  const mark = (n, focus) => { for (const b of pk.sws) { const on = b.dataset.n === n; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); } };
  function choose(n, focus, from) {
    const changed = n !== me?.colour;
    mark(n, focus);
    if (!calm() && changed) burst(n, from);
    api.pick(n);
  }
  const isOpen = () => Boolean(pk) && !pk.el.hidden && pk.el.dataset.state !== 'closing';
  const BACK = '<svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><path d="M7.5 2.5 2.5 8l5 5.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function build(btn) {
    const el = document.createElement('section');
    el.className = 'pk'; el.id = 'you-pk'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Settings');
    el.innerHTML = `<div class="pk-list place-menu gear-menu" role="menu" aria-label="Settings"></div><button class="pk-back" type="button" aria-label="Back" title="Back">${BACK}</button><div class="pk-me"><div class="pk-av" aria-hidden="true"></div><div class="pk-nm"></div></div><div class="pk-grid" role="radiogroup" aria-label="Colour">${PALETTE.map((n) => `<button class="sw" type="button" role="radio" aria-checked="false" aria-label="${cap(n)}" tabindex="-1" data-n="${n}" style="--c:${css(n)};--on:${ink(n)}"><span></span></button>`).join('')}</div>`;
    btn.after(el);
    const grid = el.querySelector('.pk-grid'), sws = [...grid.children], list = el.querySelector('.pk-list');
    pk = { el, btn, sws, list, av: el.querySelector('.pk-av'), nm: el.querySelector('.pk-nm'), saw: false };
    el.querySelector('.pk-back').addEventListener('click', () => view('list', true));
    grid.addEventListener('click', (e) => { const b = e.target.closest('.sw'); if (b) choose(b.dataset.n, false, b); });
    grid.addEventListener('keydown', (e) => {
      const i = sws.indexOf(document.activeElement); if (i < 0) return;
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, Home: -i, End: sws.length - 1 - i }[e.key];
      if (step != null) { e.preventDefault(); const j = (i + step + sws.length) % sws.length; sws.forEach((b, k) => { b.tabIndex = k === j ? 0 : -1; }); sws[j].focus(); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(sws[i].dataset.n, true, sws[i]); }
    });
    list.addEventListener('keydown', (e) => {
      const items = [...list.querySelectorAll('a, button')].filter((x) => x.offsetParent), i = items.indexOf(document.activeElement);
      const j = { ArrowDown: Math.min(items.length - 1, i + 1), ArrowUp: Math.max(0, i - 1), Home: 0, End: items.length - 1 }[e.key];
      if (j != null) { e.preventDefault(); items[j]?.focus(); }
    });
    document.addEventListener('pointerdown', (e) => { if (isOpen() && !el.contains(e.target) && !btn.contains(e.target)) api.close(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) { e.preventDefault(); api.close(); } });
    addEventListener('resize', () => requestAnimationFrame(() => requestAnimationFrame(() => { if (isOpen()) place(); })));
  }
  function place() {
    const r = pk.btn.getBoundingClientRect(), w = pk.el.offsetWidth, cw = root.clientWidth, edge = Math.min(parseFloat(getComputedStyle(root).fontSize), (cw - w) / 2);
    pk.el.style.setProperty('--pk-dx', `${Math.min(cw - edge - r.right, Math.max(0, edge - (r.right - w)))}px`);
  }
  function view(v, focus) {
    pk.el.dataset.view = v;
    if (v === 'colour') {
      pk.saw = true; stopFx();
      const ini = initialOf(me.name), name = String(me.name || '').trim();
      pk.av.textContent = ini; pk.av.insertAdjacentHTML('beforeend', api.face(me)); pk.nm.textContent = name; pk.nm.hidden = !name;
      for (const b of pk.sws) b.firstElementChild.textContent = ini;
      mark(me.colour);
    } else globalThis.PuddleBar?.menu?.(pk.list, { done: (back) => api.close(back), colour: () => view('colour', true) });
    place();
    if (focus) (v === 'colour' ? pk.sws.find((b) => b.tabIndex === 0) || pk.sws[0] : [...pk.list.querySelectorAll('a, button')].find((x) => x.offsetParent))?.focus({ preventScroll: true });
  }
  api.open = (v = 'list') => {
    const btn = document.getElementById('you-btn');
    if (!btn || !me || isOpen()) return;
    if (!pk) build(btn);
    popAnim?.cancel();
    pk.saw = false;
    pk.el.hidden = false; pk.el.dataset.state = 'open'; btn.setAttribute('aria-expanded', 'true');
    view(globalThis.PuddleBar?.menu ? v : 'colour', true);
    if (!calm()) popAnim = pk.el.animate([{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'scale(1.02)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.8,.3,1)' });
  };
  api.close = (back = true) => {
    if (!isOpen()) return;
    const { el, btn } = pk;
    el.dataset.state = 'closing'; btn.setAttribute('aria-expanded', 'false');
    if (me && !me.picked && pk.saw) api.pick(me.colour);
    flush();
    const done = () => { if (el.dataset.state === 'closing') { el.hidden = true; el.dataset.state = ''; stopFx(); } };
    if (back) btn.focus({ preventScroll: true });
    if (calm()) return done();
    popAnim?.cancel();
    popAnim = el.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(0.6)', opacity: 0 }], { duration: 120, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    popAnim.finished.then(() => { done(); popAnim?.cancel(); popAnim = null; }, () => {});
  };
  addEventListener('pagehide', () => send(true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(true); });

  const start = () => {
    if (mePage() && me) api.accent(me.colour);
    const b = document.getElementById('you-btn');
    if (b) {
      b.addEventListener('click', () => (isOpen() ? api.close() : api.open()));
      b.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && !isOpen()) { e.preventDefault(); api.open(); } });
    }
    button();
    if (!wants()) return;
    if (q.get('demo') !== '1' || me) (lastLoad ? Promise.resolve(loading) : api.load()).then(() => { if (mePage() && me && !me.picked && document.getElementById('you-btn')) api.open('colour'); });
    document.addEventListener('visibilitychange', () => { if ((me || q.get('demo') !== '1') && !document.hidden && Date.now() - lastLoad > 10_000) api.load(); });
    setInterval(() => { if ((me || q.get('demo') !== '1') && !document.hidden) api.load(); }, 60_000);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
