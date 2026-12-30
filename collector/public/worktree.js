(() => {
  const { esc, clock, big, ago, initial, go } = globalThis.PuddleFmt, leaf = globalThis.PuddleFmt.leaf || ((n) => n);
  const hmm = (m) => `${clock(m)} h`, DAY_MIN = 1440, C = 'var(--s1)', STEP = 160, HOLD = 2600, RANGES = [1, 7, 30, 90], LIVE_MS = 10 * 60_000, BUSY_MS = 60_000 / 2;
  const dur = (m) => (m >= 60 ? hmm(m) : m >= 1 ? `${Math.round(m)} m` : `${Math.round(m * 60)} s`);
  const P = {
    clock: '<circle cx="8" cy="8" r="6" fill="none" stroke-width="1.6"/><path d="M8 4.600V8l2.400 1.600" fill="none" stroke-width="1.6"/>',
    coin: '<circle cx="8" cy="8" r="6" fill="none" stroke-width="1.6"/><path d="M10 6.300c-.4-.7-1.100-1.100-2-1.100-1.200 0-2 .6-2 1.400 0 1.900 4 .9 4 2.800 0 .8-.8 1.400-2 1.400-.9 0-1.600-.4-2.100-1.100M8 4v8" fill="none" stroke-width="1.2"/>',
    code: '<path d="M5.600 4.200 2 8l3.600 3.800M10.400 4.200 14 8l-3.600 3.800" fill="none" stroke-width="1.8"/>',
    token: '<rect x="3" y="1.400" width="11" height="3.800" rx="1.900"/><rect x="1.500" y="6.100" width="11" height="3.800" rx="1.900" opacity=".7"/><rect x="3" y="10.800" width="11" height="3.800" rx="1.900" opacity=".45"/>',
    human: '<circle cx="8" cy="4.9" r="3.3"/><path d="M1.9 14.6a6.1 6.1 0 0 1 12.2 0z"/>',
    project: '<path d="M1.4 4.1c0-.9.7-1.6 1.6-1.6h3.1l1.7 1.9H13c.9 0 1.6.7 1.6 1.6v6c0 .9-.7 1.6-1.6 1.6H3c-.9 0-1.6-.7-1.6-1.6z"/>',
    conv: '<path d="M2.7 2.4h10.6c.8 0 1.5.7 1.5 1.5v6.4c0 .8-.7 1.5-1.5 1.5H8.3l-3.5 2.9v-2.9H2.7c-.8 0-1.5-.7-1.5-1.5V3.900c0-.8.7-1.5 1.5-1.5z"/>',
    sub: '<g transform="scale(1.3333)" stroke-width=".45"><path fill-rule="evenodd" d="M6 .4a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM5.5 2.2h1v1.2h-1zM3.5 3.2h5a2 2 0 0 1 2 2v3.8a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V5.2a2 2 0 0 1 2-2zM4.4 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM7.6 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM.3 6h1v2.2h-1zM10.7 6h1v2.2h-1z"/></g>',
    claude: '<path fill="#d97757" d="M8 .9 9.1 6 13 2.6 10.4 7.1l5.1.4-5 1.3 3.8 3.5-4.7-2.2.3 5.2L8 10.6l-1.9 4.7.3-5.2-4.7 2.2 3.8-3.5-5-1.3 5.1-.4L3 2.6 6.9 6z"/>',
    codex: '<path d="M8 .8 14.3 4.4v7.2L8 15.2 1.7 11.6V4.4z" opacity=".22"/><path d="M8 2.6 12.7 5.3v5.4L8 13.4 3.3 10.7V5.3z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m5.8 6.4 1.9 1.6-1.9 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="8.4" y="9.1" width="2.4" height="1.4" rx=".7"/>',
    antigravity: '<path fill="#4285f4" d="M8 .8C8.9 5 11 7.1 15.2 8 11 8.9 8.9 11 8 15.2 7.1 11 5 8.9.8 8 5 7.1 7.1 5 8 .8z"/>',
    commands: '<rect x="1.2" y="2.2" width="13.6" height="11.6" rx="2.2" opacity=".4"/><path d="m4.200 6 2.400 2-2.400 2" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/><rect x="8" y="9.300" width="4" height="1.500" rx=".75"/>',
    test: '<circle cx="8" cy="8" r="6.800" opacity=".4"/><path d="m4.900 8.300 2.100 2.100 4.100-4.500" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"/>',
    build: '<rect x="1.500" y="9" width="6" height="5.500" rx="1.200"/><rect x="8.500" y="9" width="6" height="5.500" rx="1.200" opacity=".6"/><rect x="5" y="2" width="6" height="5.500" rx="1.200" opacity=".4"/>',
    deploy: '<path d="M4.300 12.900a3.600 3.600 0 0 1-.5-7.100 4.500 4.500 0 0 1 8.600 1 3.100 3.100 0 0 1-.4 6.100z" opacity=".4"/><path d="M8 13.500V7.600M5.700 9.700 8 7.400l2.300 2.300" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/>',
    commit: '<rect x="1" y="7.100" width="14" height="1.800" rx=".9" opacity=".45"/><circle cx="8" cy="8" r="3.400"/>',
    push: '<rect x="2" y="12.200" width="12" height="2" rx="1" opacity=".45"/><path d="M8 10.600V2.800M4.700 5.900 8 2.600l3.300 3.300" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    edit: '<path d="M10.900 1.900a1.700 1.700 0 0 1 2.400 0l.8.800a1.700 1.700 0 0 1 0 2.400l-7.700 7.700-3.900.9.900-3.900z"/>',
    read: '<path d="M3.500 1.500h6.200l3.300 3.400v8c0 .9-.700 1.600-1.600 1.600H3.500c-.9 0-1.600-.7-1.600-1.600V3.100c0-.9.700-1.600 1.600-1.600z" opacity=".4"/><rect x="4.200" y="7" width="6.600" height="1.500" rx=".75"/><rect x="4.200" y="10" width="4.400" height="1.500" rx=".75"/>',
    browser: '<rect x="1.200" y="2.200" width="13.600" height="11.600" rx="2.200" opacity=".4"/><rect x="1.200" y="2.200" width="13.600" height="3.400" rx="1.700"/>',
    web: '<circle cx="8" cy="8" r="6.800" opacity=".4"/><path d="M1.500 8h13M8 1.400c2.300 2 2.300 11.200 0 13.200M8 1.400c-2.300 2-2.300 11.200 0 13.200" fill="none" stroke="currentColor" stroke-width="1.400"/>',
    simulator: '<rect x="4" y="1.200" width="8" height="13.600" rx="2" opacity=".4"/><rect x="6.500" y="11.600" width="3" height="1.400" rx=".7"/>',
  };
  const AG = { 'claude-code': 'claude', 'claude code': 'claude', claude: 'claude', codex: 'codex', antigravity: 'antigravity' };
  const TINT = { claude: '#d97757', codex: 'var(--ink)', antigravity: '#4285f4' };
  const ANAME = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
  const agOf = (a) => AG[String(globalThis.PuddleAgents?.agent(a)?.id ?? a ?? '').toLowerCase()] || '';
  const agName = (a) => ANAME[agOf(a)] || (a ? String(a) : '');
  const tint = (a) => TINT[agOf(a)] || 'var(--ink-2)';
  const ic = (k) => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${P[k] || P[String(k).split(' ')[0]] || P.commands}</svg>`;
  const tt = (title, [lead, ...rest] = []) => { const sw = (c) => (c ? `<i style="background:${c}"></i>` : '');
    return `<div class="tt"><p class="tt-h">${esc(title)}</p>${lead ? `<p class="tt-big">${esc(lead[1])}</p><p class="tt-l">${sw(lead[2])}${esc(lead[0])}</p>` : ''}${rest.length ? `<div class="tt-rs">${rest.map(([k, v, c]) => `<div class="tt-r"><span>${sw(c)}${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : ''}</div>`; };
  const tr = (t) => (t.length ? `<span class="tr">${t.map((c) => `<span class="${c}"></span>`).join('')}</span>` : '');
  const digits = (t) => [...String(t)].map((ch) => `<span class="dg"><span>${esc(ch)}</span></span>`).join('');
  const days = (r) => parseInt(String(r), 10) || 7;
  const rkey = (r) => `${days(r)}d`;
  const kk = (tag, ...parts) => [tag, ...parts.filter((p) => p != null).map((p) => encodeURIComponent(p))].join('|');
  const sumMin = (xs) => xs.reduce((a, x) => a + (x.minutes || 0), 0);
  const MET = [['a', 'Agents', 'color-mix(in srgb, var(--c) 50%, transparent)'], ['y', 'Human', 'var(--c)'], ['p', 'Prompts', 'var(--ink)'], ['t', 'Tool calls', 'var(--s7)'], ['c', 'Cost', 'var(--gold-2)'], ['x', 'Context', 'var(--s6)'], ['l', 'Added', 'var(--s3)'], ['r', 'Removed', 'var(--removed, #f06c66)']];
  const PRE = { time: ['Time', 'clock', ['y', 'a'], 'bars'], activity: ['Activity', 'conv', ['p', 't'], 'line'], cost: ['Cost', 'coin', ['c', 'x'], 'line'], code: ['Code', 'code', ['l', 'r'], 'mirror'] };
  const metVal = (k, v) => (k === 'a' || k === 'y' ? hmm(v) : k === 'c' ? `$${v >= 10 ? Math.round(v).toLocaleString() : v.toFixed(2)}` : k === 'x' ? big(Math.round(v)) : k === 'l' ? `+${big(Math.round(v))}` : k === 'r' ? `−${big(Math.round(v))}` : Math.round(v).toLocaleString());
  const textW = (() => { let g; return (t, fs) => { g ||= document.createElement('canvas').getContext('2d'); g.font = `900 ${fs}px Outfit, system-ui, sans-serif`; return g.measureText(t.toUpperCase()).width + t.length * 0.08 * fs; }; })();
  const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const DYN = ['vis', 'hit', 'roll', 'stuck', 'fold', 'wait'];
  const DYN_STYLE = ['--t1', '--t2', '--k', '--kn', 'margin-bottom'];
  const tpl = document.createElement('template');
  const frag = (html) => { tpl.innerHTML = html; return tpl.content.firstElementChild; };

  function morph(a, b, S) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (b.hasAttribute('data-n') && a.hasAttribute('data-n')) { rollTo(a, b, S); return; }
    for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of b.attributes) {
      if (at.name === 'tabindex' && a.hasAttribute('tabindex')) continue;
      const v = at.name === 'class' ? [at.value, ...DYN.filter((c) => a.classList.contains(c))].join(' ') : at.value;
      if (at.name === 'style') { if (a.getAttribute('style') !== v) { const keep = DYN_STYLE.map((p) => [p, a.style.getPropertyValue(p)]).filter((x) => x[1]); a.setAttribute('style', v); for (const [p, x] of keep) a.style.setProperty(p, x); } continue; }
      if (a.getAttribute(at.name) !== v) a.setAttribute(at.name, v);
    }
    const ac = [...a.childNodes].filter((n) => !n.classList?.contains('tbs')), bc = [...b.childNodes];
    bc.forEach((n, i) => {
      const o = ac[i];
      if (!o) a.append(n);
      else if (o.nodeType === n.nodeType && o.nodeName === n.nodeName) morph(o, n, S);
      else a.replaceChild(n, o);
    });
    for (const o of ac.slice(bc.length)) o.remove();
  }

  function rollTo(a, b, S) {
    const was = a.dataset.n, now = b.dataset.n;
    if (was === now) return;
    a.dataset.n = now;
    const old = [...a.querySelectorAll(':scope > .dg')], fresh = [...b.querySelectorAll(':scope > .dg')];
    if (old.length === fresh.length) old.forEach((d, n) => { const t = fresh[n].textContent; if (d.firstChild.textContent !== t) { d.firstChild.textContent = t; spin(d, was[n], S); } });
    else {
      for (const d of old) d.remove();
      a.append(...fresh);
      fresh.forEach((d, n) => { const w = was[was.length - fresh.length + n]; if (w != null && w !== d.textContent) spin(d, w, S); });
    }
  }
  function spin(d, w, S) {
    if (!S.tick || !S.run) return;
    d.firstChild.dataset.o = w;
    if (d.classList.contains('roll')) { d.classList.remove('roll'); void d.offsetWidth; }
    d.classList.add('roll');
  }

  function patchList(box, items, S) {
    const old = new Map();
    for (const n of [...box.children]) { if (n.dataset.k != null) old.set(n.dataset.k, n); else n.remove(); }
    let cur = box.firstElementChild;
    for (const [k, html] of items) {
      let n = old.get(k);
      if (n) { old.delete(k); if (S.html.get(k) !== html) { morph(n, frag(html), S); S.html.set(k, html); } }
      else { n = frag(html); S.html.set(k, html); }
      if (n !== cur) box.insertBefore(n, cur); else cur = cur.nextElementSibling;
    }
    for (const [k, n] of old) { n.remove(); S.html.delete(k); }
  }

  const TIP = { mx: -1, my: -1, mine: false, all: new Set(), on: false };
  const owner = new WeakMap();
  const focusTip = () => { const a = document.activeElement; return a && a !== document.body && a.matches(':focus-visible') ? a.closest('.wtree [data-tip]') : null; };
  function tipAt(noMouse) {
    const hov = noMouse || TIP.mx < 0 ? null : document.elementFromPoint(TIP.mx, TIP.my)?.closest?.('.wtree [data-tip]'), f = hov ? null : focusTip(), el = hov || f;
    const S = el && owner.get(el.closest('.wtree')), html = S?.tips.get(el.dataset.tip);
    const T = globalThis.PuddleTips;
    if (!html || !T) { if (TIP.mine) { T.hideTip(); TIP.mine = false; } return; }
    const q = f?.getBoundingClientRect(), at = q ? { left: q.left, right: q.right, top: q.top + 10, bottom: q.bottom - 10 } : { left: TIP.mx, right: TIP.mx, top: TIP.my, bottom: TIP.my };
    TIP.mine = true; T.place(html, at, getComputedStyle(el).getPropertyValue('--c') || C);
  }
  const L = {
    move: (e) => { TIP.mx = e.clientX; TIP.my = e.clientY; tipAt(); },
    leave: () => { TIP.mx = -1; tipAt(); },
    scroll: () => { tipAt(true); for (const S of TIP.all) if (S.mode === 'person') stick(S); },
    focusin: () => tipAt(true),
    focusout: () => setTimeout(() => tipAt(true)),
    vis: () => { for (const S of TIP.all) { motion(S); if (!document.hidden && S.owed) paint(S); } },
  };
  function listen(on) {
    if (on === TIP.on) return;
    TIP.on = on;
    if (on && !globalThis.PuddleTips) import('/tips.js').catch(() => {});
    const f = on ? 'addEventListener' : 'removeEventListener';
    document[f]('mousemove', L.move); document[f]('mouseleave', L.leave); document[f]('focusin', L.focusin); document[f]('focusout', L.focusout);
    document[f]('visibilitychange', L.vis); reduce[f]('change', L.vis);
    globalThis[f]('scroll', L.scroll, { passive: true, capture: true });
  }
  const motionMO = new MutationObserver(L.vis);

  function motion(S) {
    const run = !document.hidden && !reduce.matches && document.documentElement.dataset.motion !== 'off';
    if (run !== S.run) { S.run = run; S.el.classList.toggle('run', run); if (run) for (const n of S.el.querySelectorAll('.vis')) stamp(n); }
  }
  const stamp = (n) => { const t = performance.now(); n.style.setProperty('--t1', `-${Math.round(t % 1200)}ms`); n.style.setProperty('--t2', `-${Math.round(t % 1600)}ms`); };
  function watchLive(S) {
    const now = new Set(S.el.querySelectorAll('.row.live, .lvn'));
    for (const n of S.seen) if (!now.has(n) || !n.isConnected) { S.io.unobserve(n); S.seen.delete(n); n.classList.remove('vis'); }
    for (const n of now) if (!S.seen.has(n)) { S.seen.add(n); S.io.observe(n); }
  }

  const idOf = (r) => globalThis.PuddleWhen?.id?.(r) ?? r;
  const cid = (S, q, id = S.id) => `${id}|${kk('n', q.person, q.project, q.session)}|${q.all ? 1 : 0}`;
  const sideKey = (id, kind, q) => `${id}|${kind}|${JSON.stringify(q)}`;
  function get(S, q) {
    const id = cid(S, q);
    let e = S.cache.get(id);
    if (!e) { e = { q, id: S.id, data: null, p: null }; S.cache.set(id, e); load(S, e); }
    else if (!e.p && !e.due && (!e.data || S.old.has(e.data)) && !held(S, q)) load(S, e, undefined, opens(q) && !q.all);
    e.used = S.seq;
    return e.data;
  }
  const opens = (q) => q.person != null && q.project == null && q.session == null;
  const held = (S, q) => { if (q.project == null || q.session != null || q.all) return false; const pe = S.cache.get(cid(S, { person: q.person })); return Boolean(pe?.p && pe.wide); };
  function load(S, e, beat, wide = !e.data && !beat) {
    const r = S.range, asked = Date.now(), open = wide && opens(e.q);
    let raw = null;
    e.wide = open;
    undue(e);
    e.p = Promise.resolve().then(() => S.o.provider.tree({ range: r, ...e.q, tries: e.fails, ...(open ? { open: true } : {}), ...(beat ? { beat } : {}) })).then((d) => { e.failed = false; raw = d; d ||= { rows: [] }; S.atOf.set(d, asked); e.at = asked; return d; }, (why) => { e.failed = why || true; return e.data; }).then((d) => {
      e.p = null;
      if (!S.alive) return;
      const was = S.old.has(e.data);
      if (d?.open) { seed(S, e.id, e.q.person, d.open, asked); const { open: _, ...rest } = d; S.atOf.set(rest, asked); d = rest; }
      e.data = d;
      landed(S, e, raw, () => load(S, e, undefined, open), was);
    });
    return e.p;
  }
  const undue = (e) => { e.due?.(); e.due = null; };
  function landed(S, e, raw, fn, was) {
    if (e.failed) {
      e.fails = (e.fails || 0) + 1;
      if (e.id === S.id) e.due = PuddleAsk.later(() => { e.due = null; if (S.alive && !e.p && e.id === S.id && e.used === S.seq) fn(); }, PuddleAsk.wait(e.fails - 1));
    } else { e.fails = 0; S.dirty = true; again(S, e, raw, fn); }
    if (e.id !== S.id) return;
    S.o.onAnswer?.(e.failed);
    if (!S.batch) { S.tick = was && !S.old.has(e.data); paint(S); S.tick = false; }
  }
  function again(S, e, raw, fn) {
    clearTimeout(e.stale);
    if (!S.o.provider.stale?.(raw)) { e.tries = 0; return; }
    if ((e.tries || 0) >= 4) return;
    e.tries = (e.tries || 0) + 1;
    e.stale = setTimeout(() => { S.timers.delete(e.stale); if (S.alive && !e.p && S.id === e.id) fn(); }, 2500 * e.tries); S.timers.add(e.stale);
  }
  function seed(S, period, person, open, asked) {
    for (const [project, d] of Object.entries(open)) {
      const q = { person, project }, id = cid(S, q, period), e = S.cache.get(id);
      if (!d || e?.p || (e?.data && (e.at || 0) >= asked)) continue;
      if (e) undue(e);
      S.atOf.set(d, asked);
      S.cache.set(id, { ...e, q, id: period, data: d, p: null, at: asked, failed: false, fails: 0, used: e?.used ?? S.seq });
    }
  }
  function side(S, kind) {
    const pk = S.pick || {}, q = { range: S.range, person: S.o.person, project: pk.project, session: pk.session };
    if (kind === 'series') q.sub = pk.sub;
    const id = sideKey(S.id, kind, q), e = S.side.get(id) || S.side.set(id, { q, id: S.id, kind, data: null, p: null }).get(id);
    e.used = S.seq;
    if ((!e.data || S.old.has(e.data)) && !e.p && !e.due) fetchSide(S, e, kind);
    return e.data;
  }
  function fetchSide(S, e, kind, beat) {
    const fn = S.o.provider[kind], asked = Date.now();
    let raw = null;
    undue(e);
    e.p = Promise.resolve().then(() => (fn ? fn.call(S.o.provider, { ...e.q, tries: e.fails, ...(beat ? { beat } : {}) }) : null)).then((d) => { e.at = asked; e.failed = false; raw = d; return d || (kind === 'tools' ? [] : { slices: 0 }); }, (why) => { e.failed = why || true; return e.data; }).then((d) => {
      e.p = null;
      if (!S.alive) return;
      const was = S.old.has(e.data);
      e.data = d;
      landed(S, e, raw, () => fetchSide(S, e, kind), was);
    });
    return e.p;
  }

  const tok = (v) => (v > 0 ? `<span class="tk">${ic('token')}${esc(big(Math.round(v)))}</span>` : '');
  const frac = (S, m) => Math.min(1, (m || 0) / (DAY_MIN * days(S.range))).toFixed(4);
  function row(S, o) {
    const tag = o.btn ? 'button' : 'div', txt = o.txt || hmm(o.min);
    const name = `<span class="nm"${o.go ? ` data-go="${esc(JSON.stringify(o.go))}"` : ''}>${esc(o.name)}</span>${o.mark || ''}${o.side ? `<small>${esc(o.side)}</small>` : ''}`;
    const hum = o.hum != null ? hmm(o.hum) : null, say = [o.name, ...(o.say || []), `${txt} agents`, hum ? `${hum} human` : '', o.tok > 0 ? `${big(Math.round(o.tok))} tokens` : ''].filter(Boolean).join(', ');
    const body = `<span class="rb"><i style="--w:${frac(S, o.min)}"></i>${o.av || ''}${name}<span class="ts"></span>${tok(o.tok)}<b><span class="ag" data-n="${esc(txt)}">${ic('sub')}${digits(txt)}</span>${hum ? `<span class="hm" data-n="${esc(hum)}">${ic('human')}${digits(hum)}</span>` : ''}</b></span>`;
    return [o.k, `<${tag} class="row ${o.cls}${o.live ? ' live' : ''}${o.pick && o.pick === S.pickKey ? ' picked' : ''}"${o.pick ? ` data-pick="${esc(o.pick)}"` : ''} style="--c:${o.c || C};--on:${globalThis.PuddleColour?.inkFor(o.c) || '#fff'}" data-k="${esc(o.k)}" aria-label="${esc(say)}"${o.btn ? ` type="button" tabindex="-1"${o.attrs || ''}` : ' role="group"'}>${tr(o.tree || [])}${o.lead || ''}${body}</${tag}>`];
  }
  const track = (k, cls, c, tree, lead = '<span class="nd"></span>') => [k, `<div class="row skr ${cls}" style="--c:${c || 'var(--muted)'}" data-k="${esc(k)}" aria-hidden="true">${tr(tree)}${lead}<span class="rb"></span></div>`];
  const tracks = (k, n, cls, c, pre) => { const m = Math.max(1, Math.min(n || 1, 8)); return Array.from({ length: m }, (_, i) => track(`${k}|sk${i}`, cls, c, pre ? [...pre, i === m - 1 ? 'l' : 't'] : [])); };
  const blank = (cls, c) => [['p|no', `<div class="row skr no ${cls}" style="--c:${c}" data-k="p|no"><span class="rb"><span class="nm">No data yet</span></span></div>`]];
  const nowc = (label, more) => `<span class="nowc">${ic('conv')}<span>${esc(label)}</span>${more > 0 ? `<em>+${more}</em>` : ''}</span>`;
  const lastOf = (c) => (c.live ? 'now' : c.last ? `${ago(c.last)} ago` : '');
  const pickOf = (S, a) => (S.mode === 'person' ? JSON.stringify(a) : '');
  const nameOf = (S, x) => S.o.nameOf?.(x.key) || x.name || '';
  const colorOf = (S, x) => S.o.colorOf?.(x.key, x) || globalThis.PuddleColour?.cssOf(x) || C;
  const faceOf = (S, x) => (S.o.faceOf ? S.o.faceOf(x) : globalThis.PuddleColour?.face?.(x)) || '';
  const logo = (S, a) => { const k = agOf(a); return !k ? ic('sub') : S.o.logos?.[k] ? `<span class="lg ${k}"></span>` : `<svg class="ico lg ${k}" viewBox="0 0 16 16" aria-hidden="true">${P[k]}</svg>`; };
  const level = (S, q) => { const all = S.all.has(kk('m', q.person, q.project, q.session)), full = all ? get(S, { ...q, all: true }) : null, top = all && !S.cache.has(cid(S, q)) && (full || held(S, q)) ? null : get(S, q); return { d: full || top, all, wait: all && !full && top }; };

  function partRows(S, x, p, c, pre, col) {
    const out = [], q = { person: x.key, project: p.name, session: c.session }, { d, wait } = level(S, q), ck = kk('c', x.key, p.name, c.session);
    if (!d) return tracks(`${ck}|s`, c.subs, 'part sub', col, pre);
    const rows = d.rows || [], rest = !wait && d.rest?.count ? d.rest : null, ag = agName(c.agent);
    rows.forEach((s, j) => {
      const nm = s.title || s.type || 'Subagent';
      const pick = pickOf(S, [p.name, c.session, s.id]);
      out.push(row(S, { c: col, cls: 'part sub', tree: [...pre, j === rows.length - 1 && !rest && !wait ? 'l' : 't'], k: kk('s', x.key, p.name, c.session, s.id), pick, btn: Boolean(pick), say: [s.title ? s.type : '', s.model, ag], lead: `<span class="nd" style="color:${tint(c.agent)}">${ic('sub')}</span>`, name: nm, min: s.minutes, tok: s.tokens }));
    });
    if (wait) out.push(...tracks(`${ck}|sw`, (d.rest?.count || 1), 'part sub', col, pre));
    if (rest) out.push(row(S, { c: col, cls: 'more sub', btn: true, attrs: ` data-more="${esc(kk('m', x.key, p.name, c.session))}"`, k: kk('m', x.key, p.name, c.session), tree: [...pre, 'l'], name: `+${rest.count.toLocaleString()} more`, min: rest.minutes, tok: rest.tokens }));
    return out;
  }

  const whyOn = (S, pick) => Boolean(S.mode === 'person' && pick && S.pickKey === pick && globalThis.PuddleWorkWhy && S.o.provider.why && S.o.provider.mine?.(S.o.person));
  function why(S) {
    const el = S.box.querySelector('[data-why]');
    if (S.why && S.why.el !== el) { S.why.v.destroy(); S.why = null; }
    if (!el) return;
    if (!S.why) { const session = el.dataset.why, range = S.range; S.why = { el, v: globalThis.PuddleWorkWhy.mount(el, { range, ask: (q) => S.o.provider.why({ range, person: S.o.person, session, ...q }) }) }; }
    else if (S.tick) S.why.v.refresh();
  }

  function convRows(S, x, p, pre, col) {
    const out = [], q = { person: x.key, project: p.name }, { d, wait } = level(S, q), pk = kk('j', x.key, p.name);
    if (!d) return tracks(`${pk}|c`, Math.min(p.convs || 1, 5), 'conv', col, pre);
    const rows = d.rows || [], rest = !wait && d.rest?.count ? d.rest : null, n = rows.length + (rest || wait ? 1 : 0);
    rows.forEach((c, i) => {
      const last = i === n - 1, ck = kk('c', x.key, p.name, c.session), on = S.conv.has(ck), ns = c.subs || 0, ag = agName(c.agent), title = c.title || 'Untitled', t = tint(c.agent);
      const pick = pickOf(S, [p.name, c.session]), go = S.mode === 'card' && S.o.onPerson ? { person: x.key, project: p.name, session: c.session } : null;
      const cr = rateConv(S, c, d), cm = grow(S, ck, d, c.minutes, cr);
      out.push(row(S, { c: col, cls: 'conv', k: ck, pick, go, live: isLive(S, convAt(S, c, d)), say: [ag, ns ? `${ns} subagents` : '', c.branch, lastOf(c), c.days ? `${c.days} ${c.days === 1 ? 'day' : 'days'}` : ''], btn: Boolean(ns || pick || go), attrs: ns ? ` data-conv="${esc(ck)}" aria-expanded="${on}"` : pick ? '' : ' data-kgo', tree: [...pre, last ? 'l' : 't'], lead: `<span class="nd k3${on ? ' on' : ''}">${ns ? `<span class="cb">${ic('conv')}<span class="rbt" style="color:${t}">${ic('sub')}${ic('sub')}<i></i>${ic('sub')}</span></span>` : ic('conv')}</span>`, name: title, mark: logo(S, c.agent) + (ns ? `<span class="sc" style="color:${t}"><em>×${ns}</em></span>` : ''), side: lastOf(c), min: cm, hum: c.human, tok: c.tokens }));
      if (whyOn(S, pick)) out.push([kk('w', c.session, S.id), `<div class="whyr" data-k="${esc(kk('w', c.session, S.id))}" style="--c:${col}">${tr([...pre, last ? '' : 'v'])}<div class="why" data-why="${esc(c.session)}"></div></div>`]);
      if (on && ns) out.push(...partRows(S, x, p, c, [...pre, last ? '' : 'v'], col));
    });
    if (wait) out.push(...tracks(`${pk}|cw`, 1, 'conv', col, pre));
    if (rest) out.push(row(S, { c: col, cls: 'more', btn: true, attrs: ` data-more="${esc(kk('m', x.key, p.name))}"`, k: kk('m', x.key, p.name), tree: [...pre, 'l'], name: `+${rest.count.toLocaleString()} more`, min: rest.minutes, hum: rest.human, tok: rest.tokens }));
    return out;
  }

  function personRows(S, x, force) {
    const col = colorOf(S, x), nm = nameOf(S, x), open = force || S.open.has(x.key), on = isLive(S, personAt(S, x)), lv = on ? labelOf(S, x) : null, xr = ratePerson(S, x), am = grow(S, kk('p', x.key), look(S, {}), x.minutes, [Math.min(1, xr[0]), xr[1]]);
    const out = [row(S, { c: col, cls: 'ppl', k: kk('p', x.key), live: on, say: [`${x.projects} projects`, `${x.convs} conversations`], btn: true, attrs: ` data-person="${esc(x.key)}"${S.mode === 'card' ? ` aria-expanded="${open}"` : ''}`, lead: '<span class="nd on k1"></span>', av: `<span class="pav" aria-hidden="true">${esc(initial(nm))}${faceOf(S, x)}</span>`, go: S.mode === 'card' && S.o.onPerson ? { person: x.key } : null, name: nm, mark: open || !lv ? '' : nowc(`${leaf(lv.project ?? '')} › ${lv.title || 'Untitled'}`, (lv.n || 1) - 1), min: am, hum: x.human || 0, tok: x.tokens })];
    if (!open) return out;
    const q = { person: x.key }, { d, wait } = level(S, q);
    if (!d) return out.concat(tracks(`${kk('p', x.key)}|j`, x.projects, 'project', col, []));
    const ps = d.rows || [], rest = !wait && d.rest?.count ? d.rest : null;
    ps.forEach((p, j) => {
      const last = j === ps.length - 1 && !rest && !wait, fk = kk('j', x.key, p.name), shut = !S.unroll.has(fk), pon = isLive(S, projectAt(S, x.key, p, d)), plv = pon ? p.live : null, jr = rateProj(S, x.key, p, d), pm = grow(S, fk, d, p.minutes, [Math.min(1, jr[0]), jr[1]]);
      out.push(row(S, { c: col, cls: 'project', k: fk, pick: pickOf(S, [p.name]), go: S.mode === 'card' && S.o.onPerson ? { person: x.key, project: p.name } : null, live: pon, say: [`${p.convs ?? 0} conversations`], btn: true, attrs: ` data-proj="${esc(fk)}" aria-expanded="${!shut}"`, tree: [last ? 'l' : 't'], lead: `<span class="nd${shut ? '' : ' on'} k2">${ic('project')}</span>`, name: leaf(p.name), mark: shut && plv ? nowc(plv.title || 'Untitled', (plv.n || 1) - 1) : '', side: shut ? `×${p.convs ?? 0}` : '', min: pm, hum: p.human, tok: p.tokens }));
      if (!shut) out.push(...convRows(S, x, p, [last ? '' : 'v'], col));
    });
    if (wait) out.push(...tracks(`${kk('p', x.key)}|jw`, 1, 'project', col, []));
    if (rest) out.push(row(S, { c: col, cls: 'more', btn: true, attrs: ` data-more="${esc(kk('m', x.key))}"`, k: kk('m', x.key), tree: ['l'], name: `+${rest.count.toLocaleString()} more`, min: rest.minutes, hum: rest.human, tok: rest.tokens }));
    return out;
  }

  const per = (S) => (S.o.onRange || S.mode === 'person' ? RANGES.map((n) => `<button type="button" class="wt-pd" data-range="${n}" aria-pressed="${n === days(S.range)}">${n}D</button>`).join('') : `<b class="wt-pd" aria-pressed="true">${days(S.range)}D</b>`);
  const perHtml = (S) => `<span class="wt-per" role="group" aria-label="Range">${per(S)}</span>`;

  function chart(S, ser, name, live) {
    const n = Math.max(1, ser?.slices || days(S.range)), step = ser?.step || (n === 24 ? 36e5 : 864e5), start = ser?.start ?? (Date.now() - n * step), hourly = step < 864e5 / 2;
    const pts = Object.fromEntries(MET.map(([k]) => { const a = Array.isArray(ser?.[k]) ? ser[k] : null; return [k, Array.from({ length: n }, (_, i) => Number(a?.[i]) || 0)]; }));
    const ln = Object.fromEntries(MET.map(([k]) => { let a = 0; return [k, pts[k].map((v) => (a = k === 'x' ? (v || a) : a + v))]; }));
    const sumOf = (k) => (k === 'x' ? Math.max(0, ...pts[k]) : pts[k].reduce((a, v) => a + v, 0));
    const [, , keys, kind] = PRE[S.preset], mets = keys.map((k) => MET.find((m) => m[0] === k)), shown = mets.filter(([k]) => !S.hid.has(k) && sumOf(k) > 0);
    const top = Math.max(1, ...shown.map(([k]) => Math.max(...pts[k])));
    const tip = (id, html) => { S.tips.set(id, html); return ` data-tip="${id}"`; };
    const nowI = Math.floor((Date.now() - start) / step), end = Math.max(0, Math.min(n - 1, nowI));
    const marks = shown.map(([k, , c], j) => {
      if (kind === 'line') {
        const mx = Math.max(...ln[k]) || 1, y = (v) => (86 - v / mx * 80).toFixed(1); let d = '', first = -1;
        ln[k].forEach((v, i) => { if ((k === 'x' && !v) || i > end) return; d += first >= 0 ? `C${i - 0.5},${y(ln[k][i - 1])} ${i - 0.5},${y(v)} ${i},${y(v)}` : `M${i},${y(v)}`; if (first < 0) first = i; });
        return `<g class="mg m-${k}"><path class="ar" d="${d}L${end},100L${first},100Z" style="fill:${c}"/><path d="${d}" style="stroke:${c}"/></g>`;
      }
      return '';
    }).join('');
    const at = (i) => { if (hourly) return new Date(start + i * step); const t = new Date(start + 432e5); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + Math.round(i * step / 864e5)); return t; };
    const hh = (i) => at(i).getHours();
    const label = (i) => (hourly ? `${at(i).toLocaleDateString([], { weekday: 'short' })} ${String(hh(i)).padStart(2, '0')}:00` : at(i).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }));
    const val = kind === 'line' ? ln : pts;
    const span = kind === 'line' ? Math.max(1, n - 1) : n, ticks = [], rem = remPx(), W = Math.max(1, (S.dcard?.clientWidth || S.el.clientWidth) - 0.5 * rem);
    const tick = (pos, text, mo) => { const left = pos / span * 100, x = left / 100 * W, w = textW(text, 0.6875 * rem) + (left ? 0.5 : 1) * rem; if (left > 94 || x + w > W || ticks.some((t) => Math.abs(t.left - left) < (mo || t.mo ? 7 : 5) || (x < t.x + t.w && t.x < x + w))) return; ticks.push({ left, text, mo, x, w }); };
    const mon = (t) => t.toLocaleDateString([], { month: 'short' });
    if (hourly) { for (let i = 0; i < n; i++) if (hh(i) === 0) tick(i, at(i).toLocaleDateString([], { weekday: 'short' }), true); for (let i = 0; i < n; i++) if (hh(i) % 3 === 0) tick(i, `${String(hh(i)).padStart(2, '0')}:00`); }
    else if (n <= 7) for (let i = 0; i < n; i++) { const t = at(i); tick(i, t.toLocaleDateString([], { weekday: 'short' }) + (i === 0 || t.getDate() === 1 ? ` ${t.getDate()} ${mon(t)}` : ''), i === 0 || t.getDate() === 1); }
    else { for (let i = 0; i < n; i++) { const t = at(i); if (i === 0 || t.getDate() === 1) tick(i, i === 0 && t.getDate() !== 1 ? `${t.getDate()} ${mon(t)}` : mon(t), true); } for (let i = 0; i < n; i++) { const t = at(i); if (n <= 31 ? t.getDate() % 5 === 0 : t.getDate() === 15) tick(i, String(t.getDate())); } }
    const net = (() => { let a = 0; return pts.l.map((v, i) => (a += v - pts.r[i])); })(), nlo = Math.min(0, ...net), nhi = Math.max(1, ...net);
    const ny = (v) => (8 + (1 - (v - nlo) / (nhi - nlo || 1)) * 84).toFixed(2);
    const netPath = net.map((v, i) => (i ? `C${i},${ny(net[i - 1])} ${i},${ny(v)} ${i + 0.5},${ny(v)}` : `M0,${ny(v)}L0.5,${ny(v)}`)).join('') + `L${n},${ny(net[n - 1])}`;
    const sg = (v) => `${v < 0 ? '−' : '+'}${big(Math.abs(Math.round(v)))}`;
    const netLine = kind === 'mirror' && (sumOf('l') || sumOf('r')) ? `<svg class="nl" viewBox="0 0 ${n} 100" preserveAspectRatio="none" aria-hidden="true"><path d="${netPath}"/></svg><span class="nv" style="top:${ny(net[n - 1])}%">${sg(net[n - 1])}</span>` : '';
    const few = n <= 7, short = (k, v) => (k === 'a' || k === 'y' ? (v >= 60 ? `${(v / 60).toFixed(v >= 600 ? 0 : 1)}h` : v >= 1 ? `${Math.round(v)}m` : '') : v ? metVal(k, v) : '');
    const at$ = (from, i) => shown.map(([k, l, c]) => [l, from[k][i] ? metVal(k, from[k][i]) : '–', c]);
    const hit = kind === 'line' ? pts.p.map((_, i) => `<span${tip(`h|${i}`, tt(label(i), at$(val, i)))}></span>`).join('') : '';
    const bars = kind === 'line' ? '' : `<div class="bx ${few ? 'few' : n <= 24 ? 'mid' : 'many'}">${pts.p.map((_, i) => `<div class="bd${i === nowI ? ' on' : i > nowI ? ' fut' : ''}"${tip(`b|${i}`, tt(label(i), [...at$(pts, i), ...(netLine ? [['Net so far', sg(net[i]), 'var(--ink)']] : [])]))}>${few ? `<p class="bn">${shown.map(([k], j) => (j ? `<small>${esc(short(k, pts[k][i]))}</small>` : `<b>${esc(short(k, pts[k][i]))}</b>`)).join('')}</p>` : ''}<div class="bp${kind === 'mirror' ? ' mr' : ''}">${shown.map(([k, , c]) => `<div>${pts[k][i] ? `<i class="m-${k}" style="--f:${(pts[k][i] / top).toFixed(3)};background:${c}"></i>` : ''}</div>`).join('')}</div>${few ? `<span class="bl">${esc(at(i).toLocaleDateString([], { weekday: 'short' }))}</span>` : ''}</div>`).join('')}${netLine}</div>`;
    const np = (Date.now() - start) / step / (kind === 'line' ? Math.max(1, n - 1) : n), nowMark = hourly && np >= 0 && np <= 1 ? `<span class="nw" style="left:${(np * 100).toFixed(2)}%"></span>` : '';
    const tabs = Object.entries(PRE).map(([key, [l, icon]]) => `<button type="button" data-pre="${key}" aria-pressed="${key === S.preset}" aria-label="${l}"${key === S.preset ? '' : tip(`pre|${key}`, tt(l))}>${ic(icon)}${key === S.preset ? `<span>${l}</span>` : ''}</button>`).join('');
    const chips = mets.map(([k, l, c]) => { const ok = ser?.[k] != null, v = ok ? sumOf(k) : 0, txt = v ? metVal(k, v) : '–', who = k === 'y' ? 'human' : k === 'a' ? 'sub' : ''; return `<button type="button" class="lc${k === 'a' && live ? ' live' : ''}${who ? ' lcw' : ''}" data-met="${k}" aria-pressed="${!S.hid.has(k)}"${v ? '' : ' disabled'} aria-label="${l} ${txt}"><i style="${who ? `color:${c}` : `background:${c}`}">${who ? ic(who) : ''}</i><b data-n="${esc(txt)}">${digits(txt)}</b><span>${l}</span></button>`; }).join('');
    return `<div class="wt-chart"><div class="lk"><div class="pt" role="group">${tabs}</div>${chips}</div><div class="lw">${kind === 'line' ? `<svg viewBox="0 0 ${n - 1} 100" preserveAspectRatio="none" aria-hidden="true">${marks}</svg>` : bars}${nowMark}${name ? `<span class="lpk">${ic(name.ic)}<span>${esc(name.text)}</span></span>` : ''}<div class="la"${kind !== 'line' && few ? ' hidden' : ''}>${ticks.map((t) => `<em${t.mo ? ' class="mo"' : ''} style="left:${t.left.toFixed(2)}%">${esc(t.text)}</em>`).join('')}</div>${kind === 'line' ? `<div class="lh">${hit}</div>` : ''}</div></div>`;
  }

  function stick(S, fresh) {
    const c = S.dcard;
    if (!c?.isConnected || !c.offsetParent) return;
    if (fresh || !S.full) { for (const v of ['--k', '--kn', 'margin-bottom']) c.style.removeProperty(v); c.classList.remove('fold'); S.full = c.getBoundingClientRect().height; }
    const sc = S.scroller, base = (sc ? sc.getBoundingClientRect().top : 0) + (parseFloat(getComputedStyle(c).top) || 0);
    const s = Math.max(0, base - S.el.getBoundingClientRect().top), rem = remPx(), vh = sc ? sc.clientHeight : innerHeight;
    const want = Math.min(s, Math.max(0, S.full - 0.3 * vh)), k = Math.min(want, 7 * rem);
    c.style.setProperty('--k', `${k.toFixed(1)}px`); c.style.setProperty('--kn', `${((want - k) / 0.95).toFixed(1)}px`); c.classList.toggle('fold', k > 3.5 * rem); c.classList.toggle('stuck', s > 0);
    c.style.marginBottom = `${Math.max(0, S.full - c.getBoundingClientRect().height).toFixed(1)}px`;
  }
  const scrollerOf = (el) => { for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if (o === 'auto' || o === 'scroll') return n; } return null; };

  function keepFocus(S, fn) {
    const a = document.activeElement, inside = a && S.el.contains(a), id = inside && ['k', 'pre', 'range', 'met', 'back'].find((n) => a.dataset[n] != null), v = id && a.dataset[id], sec = inside && a.closest('section, .wtree'), i = inside ? [...S.el.querySelectorAll('button')].indexOf(a) : -1;
    fn();
    if (!inside || a.isConnected) return;
    const n = (id && [...S.el.querySelectorAll(`[data-${id}]`)].find((x) => x.dataset[id] === v && (!sec?.isConnected || sec.contains(x)))) || S.el.querySelectorAll('button')[i];
    n?.focus({ preventScroll: true });
  }

  function paint(S) {
    if (!S.alive) return;
    if (document.hidden && S.box) { S.owed = true; return; }
    if (S.drew && S.drew !== S.id && (S.batch || !get(S, {}))) { S.el.classList.add('wait'); return; }
    if (S.cache.get(cid(S, {}))?.data) { S.drew = S.id; S.el.classList.remove('wait'); }
    S.owed = false; S.next = Infinity;
    S.seq++;
    S.tips.clear();
    keepFocus(S, () => (S.mode === 'card' ? paintCard(S) : paintPerson(S)));
    if (S.box && !S.box.querySelector(':scope > button.row[tabindex="0"]')) { const f = S.box.querySelector(':scope > button.row.picked') || S.box.querySelector(':scope > button.row'); if (f) f.tabIndex = 0; }
    watchLive(S);
    tipAt();
    canScroll(S);
    drawnAt(S);
    if (S.dirty && ![...S.cache.values(), ...S.side.values()].some((e) => e.p)) save(S);
    clearTimeout(S.exp);
    if (S.next < Infinity) S.exp = setTimeout(() => { S.tick = true; paint(S); S.tick = false; }, Math.max(0, S.next - Date.now()) + 1);
  }

  function canScroll(S) {
    if (S.fitF || !S.box) return;
    S.fitF = requestAnimationFrame(() => {
      S.fitF = 0;
      const b = S.box; if (!b || !S.alive) return;
      if (!S.fitRO || S.fitBox !== b) { S.fitRO?.disconnect(); S.fitBox = b; S.fitRO = new ResizeObserver(() => canScroll(S)); S.fitRO.observe(b); }
      b.classList.toggle('can', b.scrollHeight > b.clientHeight + 1);
    });
  }

  const DRAWN = new Set();
  function drawnAt(S) {
    if (S.fresh === 2 || !S.cache.get(cid(S, {}))?.data) return;
    const stamp = (what) => { const k = `work ${S.mode} ${what}`; if (DRAWN.has(k)) return; DRAWN.add(k); try { performance.mark(`puddle:${k}`); } catch {} globalThis.PuddlePerf?.card(k); };
    const es = [...S.cache.values(), ...S.side.values()], shown = es.filter((e) => e.used === S.seq);
    if (!S.drawn) { S.drawn = 1; stamp('first'); }
    if (S.drawn === 1 && !es.some((e) => e.p && !e.data)) { S.drawn = 2; stamp('all'); }
    if (!S.fresh && shown.some((e) => e.data && !S.old.has(e.data))) { S.fresh = 1; stamp('fresh first'); }
    if (S.fresh === 1 && !es.some((e) => e.p) && !shown.some((e) => S.old.has(e.data))) { S.fresh = 2; stamp('fresh all'); }
  }

  const KEEP = 'puddle-work:', KEEP_MAX = 24;
  const calm = ({ live, at: _, ...x }) => ({ ...x, live: typeof live === 'object' ? null : false });
  const idle = (d) => (Array.isArray(d?.rows) ? { ...d, rows: d.rows.map((x) => (x.live ? calm(x) : x)) } : d);
  const keyOf = (S, k) => `${k.key}|${S.mode}|${S.o.person ?? ''}|${globalThis.PuddleWhen?.key?.(S.range) ?? S.range}`;
  function restore(S) {
    const k = S.o.provider.keep;
    if (!k) return;
    try {
      const v = JSON.parse(k.store.getItem(keyOf(S, k)) || 'null');
      if (!v || !(Date.now() - v.at < k.ttl) || (S.range === '1d' && v.id !== S.id)) return;
      for (const [q, d] of v.c || []) {
        if (!q || !d || typeof d !== 'object' || (q.all && !S.all.has(kk('m', q.person, q.project, q.session)))) continue;
        const x = idle(d); S.old.add(x); S.cache.set(cid(S, q), { q, id: S.id, data: x, p: null });
      }
      for (const [kind, q, d] of v.s || []) {
        if (!q || q.range !== S.range || !d || typeof d !== 'object') continue;
        S.old.add(d); S.side.set(sideKey(S.id, kind, q), { q, id: S.id, kind, data: d, p: null });
      }
    } catch {}
  }
  function save(S) {
    const k = S.o.provider.keep;
    if (!k) {
      if (S.o.provider.keep !== undefined && !S.later && (S.tries = (S.tries || 0) + 1) <= 3) { S.later = setTimeout(() => { S.timers.delete(S.later); S.later = 0; if (S.alive && S.dirty) save(S); }, 2000); S.timers.add(S.later); }
      return;
    }
    S.dirty = false;
    const c = [], s = [];
    for (const e of S.cache.values()) if (e.used === S.seq && e.q && e.data && !S.old.has(e.data)) c.push([e.q, e.data]);
    for (const e of S.side.values()) if (e.used === S.seq && e.id === S.id && e.data && typeof e.data === 'object' && !S.old.has(e.data)) s.push([e.kind, e.q, e.data]);
    if (!c.some(([q]) => q.person == null)) return;
    const key = keyOf(S, k), st = k.store;
    try {
      st.setItem(key, JSON.stringify({ at: Date.now(), id: S.id, c, s }));
      const keys = Object.keys(st).filter((x) => x.startsWith(KEEP));
      if (keys.length > KEEP_MAX) for (const x of keys.sort((a, b) => (JSON.parse(st.getItem(a)).at - JSON.parse(st.getItem(b)).at)).slice(0, keys.length - KEEP_MAX)) st.removeItem(x);
    } catch {}
  }

  function paintCard(S) {
    const top = get(S, {}), empty = Boolean(top && !(top.rows || []).length);
    for (const k of S.open) get(S, { person: k });
    if (!S.box) { S.el.innerHTML = `<p class="wt-big">${go(S.o.href?.(S.range), 'Work')}${perHtml(S)}</p><div class="tree"></div>`; S.box = S.el.querySelector('.tree'); S.perEl = S.el.querySelector('.wt-per'); S.goEl = S.el.querySelector('.cr-go'); S.html.clear(); }
    if (S.goEl) { const to = S.o.href(S.range); if (S.goEl.getAttribute('href') !== to) S.goEl.setAttribute('href', to); }
    morph(S.perEl, frag(perHtml(S)), S);
    S.el.toggleAttribute('data-empty', empty);
    if (empty) { patchList(S.box, blank('ppl', 'var(--muted)'), S); return; }
    if (!top) { if (!S.box.childElementCount) patchList(S.box, tracks('p|sk', 4, 'ppl', 'var(--muted)', null), S); return; }
    const ppl = [...top.rows].sort((a, b) => nameOf(S, a).localeCompare(nameOf(S, b)));
    patchList(S.box, ppl.flatMap((x) => personRows(S, x)), S);
  }

  function paintPerson(S) {
    const top = get(S, {}), x = top?.rows?.find((p) => p.key === S.o.person), col = x ? colorOf(S, x) : S.o.colorOf?.(S.o.person) || globalThis.PuddleColour?.cssOf({ key: S.o.person }) || C;
    const nm = x ? nameOf(S, x) : S.o.nameOf?.(S.o.person) || S.named || S.o.name || '';
    if (x && nm !== S.named) { S.named = nm; S.o.onName?.(nm); }
    if (!S.dcard) {
      S.el.innerHTML = `<section class="card dcard"><p class="dh"></p><div class="wt-chart"></div></section><section class="card wt-card"><p class="wt-big">Work<span class="wt-per"></span></p><div class="tree"></div></section><section class="card wt-card wt-tools" hidden><p class="wt-big">Tools<span class="wt-per"></span></p><div class="tree tls"></div></section>`;
      [S.dcard, S.work, S.toolsEl] = S.el.children;
      S.box = S.work.querySelector('.tree'); S.tls = S.toolsEl.querySelector('.tls');
      S.scroller = scrollerOf(S.el);
    }
    S.el.style.setProperty('--c', col);
    const pk = S.pick, pr = pk ? x && level(S, { person: x.key }).d : null, pj = pk ? (pr?.rows || []).find((p) => p.name === pk.project) : null;
    const cl = pk?.session != null && x ? level(S, { person: x.key, project: pk.project }).d?.rows?.find((c) => c.session === pk.session) : null;
    const sb = pk?.sub != null && x ? level(S, { person: x.key, project: pk.project, session: pk.session }).d?.rows?.find((s) => s.id === pk.sub) : null;
    const live = pk ? (pk.session != null ? Boolean(cl) && isLive(S, convAt(S, cl, level(S, { person: x.key, project: pk.project }).d)) : Boolean(pj) && isLive(S, projectAt(S, x.key, pj, pr))) : Boolean(x) && isLive(S, personAt(S, x));
    const name = pk ? { ic: pk.sub != null ? 'sub' : pk.session != null ? 'conv' : 'project', text: pk.sub != null ? (sb?.title || sb?.type || 'Subagent') : pk.session != null ? (cl?.title || 'Untitled') : leaf(pk.project) } : null;
    const dh = `<p class="dh">${S.o.onBack ? '<button type="button" class="dbk" data-back aria-label="Back">‹</button>' : ''}<i class="prj-av" style="background:${col};color:${globalThis.PuddleColour?.inkFor(col) || '#fff'}">${esc(initial(nm))}${faceOf(S, x || { key: S.o.person })}</i><span class="dn">${esc(nm)}</span>${live ? '<span class="lvn">now</span>' : ''}${perHtml(S)}</p>`;
    S.dcard.style.setProperty('--c', col);
    morph(S.dcard.firstElementChild, frag(dh), S);
    const ser = side(S, 'series'), plot = S.dcard.lastElementChild;
    if (ser || !S.plotted) morph(plot, frag(chart(S, ser, name, live)), S);
    if (ser) S.plotted = true;
    plot.classList.toggle('wait', Boolean(S.plotted && !ser));
    for (const sec of [S.work, S.toolsEl]) morph(sec.querySelector('.wt-per'), frag(perHtml(S)), S);
    if (x) { patchList(S.box, personRows(S, x, true), S); why(S); }
    else if (top) patchList(S.box, blank('project', col), S);
    else if (!S.box.childElementCount) patchList(S.box, tracks('p|sk', 4, 'project', col, []), S);
    const tools = side(S, 'tools');
    S.tls.classList.toggle('wait', !tools);
    if (tools) {
      const list = [...tools].sort((a, b) => (b.minutes || 0) - (a.minutes || 0) || (b.n || 0) - (a.n || 0));
      S.toolsEl.hidden = !list.length;
      S.toolsEl.style.setProperty('--c', col);
      patchList(S.tls, list.map((t) => { const v = (t.minutes || 0) >= 1 ? hmm(t.minutes) : dur(t.minutes || 0); return [kk('t', t.name), `<div class="tl" data-k="${esc(kk('t', t.name))}" data-tool="${esc(t.name)}"><i style="--w:${frac(S, t.minutes)}"></i>${ic(t.name)}<span>${esc(t.name)}</span><small>×${t.n || 0}</small><b data-n="${esc(v)}">${digits(v)}</b></div>`]; }), S);
    }
    stick(S, true);
    if (S.seek) seek(S);
  }

  function seek(S) {
    const r = [...S.box.querySelectorAll(':scope > [data-pick]')].find((n) => n.dataset.pick === S.seek);
    if (!r) return;
    if (r.tabIndex !== 0) { for (const n of S.box.querySelectorAll(':scope > button.row[tabindex="0"]')) n.tabIndex = -1; r.tabIndex = 0; }
    r.scrollIntoView({ block: 'center' });
    if (![...S.cache.values(), ...S.side.values()].some((e) => e.p)) S.seek = null;
  }

  async function refresh(S, tick, beat, since = Infinity) {
    if (idOf(S.range) !== S.id) { await switchRange(S, S.range); return 0; }
    const seq = S.seq, r = S.id, ps = [], due = (e) => e.failed || !e.at || touched(S, e.q, e.data) > e.at || (!S.fed && e.at < since);
    S.batch = true;
    const todo = [...S.cache.values()].filter((e) => e.used === seq && !e.p && e.q && e.id === r && (e.data || e.failed) && due(e) && !held(S, e.q));
    const wide = new Map(todo.filter((e) => opens(e.q) && !e.q.all).map((e) => [e.q.person, new Set((e.data?.rows || []).map((p) => p.name))]));
    for (const e of todo) if (!(e.q.project != null && e.q.session == null && !e.q.all && wide.get(e.q.person)?.has(e.q.project))) ps.push(load(S, e, beat, wide.has(e.q.person) && !e.q.all));
    for (const e of S.side.values()) if (e.used === seq && !e.p && e.id === r && due(e)) ps.push(fetchSide(S, e, e.kind, beat));
    await Promise.allSettled(ps);
    S.batch = false;
    if (!S.alive || r !== S.id) return ps.length;
    S.tick = tick; paint(S); S.tick = false;
    return ps.length;
  }

  const isLive = (S, at) => { if (!at) return false; const end = at + LIVE_MS; if (end <= Date.now()) return false; if (end < S.next) S.next = end; return true; };
  const atOf = (S, d) => (d && S.atOf.get(d)) || 0;
  const look = (S, q) => (S.all.has(kk('m', q.person, q.project, q.session)) ? S.cache.get(cid(S, { ...q, all: true }))?.data : null) || S.cache.get(cid(S, q))?.data || null;
  const seen = (S, sid) => (sid != null && S.fs.get(sid)?.ts) || 0;
  function personAt(S, x) {
    let at = Math.max(x.live ? x.live.at ?? atOf(S, look(S, {})) : 0, S.fp.get(x.key)?.ts || 0);
    const pd = look(S, { person: x.key });
    for (const p of pd?.rows || []) if (p.live) at = Math.max(at, p.live.at ?? atOf(S, pd));
    return at;
  }
  function labelOf(S, x) {
    const top = look(S, {}), pd = look(S, { person: x.key }), best = (pd?.rows || []).filter((p) => p.live).sort((a, b) => Math.max(b.live.at || 0, seen(S, b.live.session)) - Math.max(a.live.at || 0, seen(S, a.live.session)))[0];
    const fromPd = best && { project: best.name, title: best.live.title, session: best.live.session, n: pd.rows.reduce((a, p) => a + (p.live?.n || 0), 0) };
    return (fromPd && (!x.live || atOf(S, pd) >= atOf(S, top)) ? fromPd : x.live) || null;
  }
  function projectAt(S, person, p, d) {
    let at = p.live ? p.live.at ?? atOf(S, d) : 0;
    at = Math.max(at, seen(S, p.live?.session));
    const cd = look(S, { person, project: p.name });
    for (const c of cd?.rows || []) at = Math.max(at, seen(S, c.session), c.live ? c.at ?? atOf(S, cd) : 0);
    return at;
  }
  const convAt = (S, c, d) => Math.max(c.live ? c.at ?? atOf(S, d) : 0, seen(S, c.session));
  const busy = (S, at) => { const e = at ? at + BUSY_MS : 0; if (e <= Date.now()) return 0; if (e < S.next) S.next = e; return e; };
  const rateConv = (S, c, d) => { const e = busy(S, convAt(S, c, d)); return [e ? 1 : 0, e]; };
  const sumRates = (rs, fall) => { const on = rs.filter((r) => r[0]); if (on.length) return [on.reduce((a, r) => a + r[0], 0), Math.max(...on.map((r) => r[1]))]; const e = fall(); return [e ? 1 : 0, e]; };
  function rateProj(S, person, p, d) {
    const cd = look(S, { person, project: p.name });
    return sumRates(cd ? (cd.rows || []).map((c) => rateConv(S, c, cd)) : [], () => busy(S, projectAt(S, person, p, d)));
  }
  function ratePerson(S, x) {
    const pd = look(S, { person: x.key });
    return sumRates(pd ? (pd.rows || []).map((p) => rateProj(S, x.key, p, pd)) : [], () => busy(S, personAt(S, x)));
  }
  function grow(S, k, d, min, [r, end]) {
    const now = Date.now();
    let g = S.grow.get(k);
    if (!g || g.d !== d) { g = { d, add: 0, t: now, r, end }; S.grow.set(k, g); }
    if (g.r) g.add += g.r * Math.max(0, Math.min(now, g.end) - g.t) / 60_000;
    Object.assign(g, { t: now, r, end });
    const v = (min || 0) + g.add;
    if (r && end > now) S.next = Math.min(S.next, end, now + (Math.floor(v + 0.5) + 0.5 - v) / r * 60_000);
    return v;
  }
  const cached = (S) => [...S.cache.values()].filter((e) => e.data && e.q);
  function projectOf(S, person, sid) {
    for (const e of cached(S)) {
      if (e.q.person !== person) continue;
      if (e.q.project != null && !e.q.session && (e.data.rows || []).some((c) => c.session === sid)) return e.q.project;
      if (e.q.project == null && (e.data.rows || []).some((p) => p.live?.session === sid)) return (e.data.rows || []).find((p) => p.live?.session === sid).name;
    }
    const top = cached(S).find((e) => e.q.person == null)?.data;
    return (top?.rows || []).find((x) => x.key === person && x.live?.session === sid)?.live.project ?? null;
  }
  function touched(S, q, d) {
    if (q.person == null) return S.any;
    if (q.session != null) return S.fs.get(q.session)?.got || 0;
    if (q.project != null) { let t = S.fu.get(q.person) || 0; for (const c of d?.rows || []) t = Math.max(t, S.fs.get(c.session)?.got || 0); for (const [sid, v] of S.fs) if (v.person === q.person && v.project === q.project) t = Math.max(t, v.got); return t; }
    return S.fp.get(q.person)?.got || 0;
  }
  function onLive(S, rows) {
    if (!S.alive) return;
    S.fed = true;
    const got = Date.now(), want = new Map();
    for (const r of rows) {
      const sid = r.session_id, who = r.user_key, ts = Math.min(got, Number(r.ts) || got);
      if (sid == null || who == null) continue;
      S.any = got;
      const fp = S.fp.get(who); if (!fp || fp.ts < ts) S.fp.set(who, { ts, got }); else fp.got = got;
      const had = S.fs.get(sid), project = had?.project ?? projectOf(S, who, sid);
      S.fs.set(sid, { ts: Math.max(ts, had?.ts || 0), got, person: who, project });
      if (project == null) { S.fu.set(who, got); if (!S.asked.has(sid)) { S.asked.add(sid); want.set(who, r.id); } }
    }
    for (const [who, id] of want) {
      const top = get(S, {}), x = (top?.rows || []).find((y) => y.key === who), shown = S.mode === 'person' ? String(S.o.person) === String(who) : S.open.has(who);
      if (shown || (S.mode === 'card' && (!x?.live || (x.live.at || 0) + LIVE_MS < got))) fetchLevel(S, { person: who, ...(S.all.has(kk('m', who)) ? { all: true } : {}) }, id);
    }
    paint(S);
  }
  function fetchLevel(S, q, id) {
    const gap = S.o.gap || 0, beat = gap >= 60_000 && id ? `${Math.round(gap)}.c${id}` : null, k = cid(S, q);
    let e = S.cache.get(k);
    if (!e) { e = { q, id: S.id, data: null, p: null, used: S.seq }; S.cache.set(k, e); load(S, e, beat); return; }
    if (e.p || e.later) return;
    const wait = (e.at || 0) + gap - Date.now();
    if (wait <= 0) { load(S, e, beat); return; }
    e.later = setTimeout(() => { S.timers.delete(e.later); e.later = 0; if (S.alive && !e.p && e.id === S.id) load(S, e, beat); }, wait); S.timers.add(e.later);
  }

  async function switchRange(S, r) {
    const next = rkey(r), id = idOf(next);
    if (id === S.id) return;
    const all = [...S.cache.values(), ...S.side.values()], used = all.filter((e) => e.used === S.seq), turn = S.turn = (S.turn || 0) + 1;
    for (const e of all) {
      undue(e);
      if (e.id !== id && e.id.split('|')[0] === next) { if (e.kind) S.side.delete(sideKey(e.id, e.kind, e.q)); else S.cache.delete(cid(S, e.q, e.id)); }
    }
    S.range = next; S.id = id;
    S.el.classList.add('wait');
    S.batch = true;
    const asked = Date.now(), ps = [];
    for (const { q, kind } of used) {
      let e;
      if (kind) {
        const nq = { ...q, range: next }, k = sideKey(id, kind, nq);
        e = S.side.get(k) || S.side.set(k, { q: nq, id, kind, data: null, p: null }).get(k); e.used = S.seq;
        if (!e.data && !e.p) fetchSide(S, e, kind);
      } else { get(S, q); e = S.cache.get(cid(S, q)); }
      if (e?.p) ps.push(e.p);
    }
    const whole = Promise.allSettled(ps), top = S.cache.get(cid(S, {}))?.p;
    const grace = () => new Promise((done) => { const t = setTimeout(done, Math.max(1000, 2 * (Date.now() - asked))); S.timers.add(t); });
    await (top ? Promise.race([whole, top.then(grace)]) : Promise.race([whole, grace()]));
    if (!S.alive || S.turn !== turn) return;
    S.batch = false;
    paint(S);
  }

  function blipGroup(S, r) {
    const k = r.dataset.k, b = r.querySelector('.rb > .ts');
    let g = S.groups.get(k);
    if (g && !g.leaving && g.el.isConnected) return g;
    if (g) g.el.dataset.gone = '1';
    const el = document.createElement('span'); el.className = 'tbs'; el.innerHTML = '<span></span>'; b.prepend(el);
    g = { k, el, b, box: el.firstChild, next: 0, timer: 0, max: 4 }; S.groups.set(k, g); fit(g); return g;
  }
  const fit = (g) => { g.max = Math.max(0, Math.floor((g.b.getBoundingClientRect().width / remPx() - 0.25) / 1.25)); while (g.box.children.length > g.max) g.box.lastElementChild.remove(); };
  function leave(S, g) {
    g.leaving = true;
    const icons = [...g.box.children];
    icons.forEach((d, k) => S.timers.add(setTimeout(() => d.classList.add('out'), k * STEP)));
    S.timers.add(setTimeout(() => { g.el.remove(); if (S.groups.get(g.k) === g) S.groups.delete(g.k); }, icons.length * STEP + 520));
  }
  function onTool(S, ev) {
    if (!S.alive || !S.run || !ev) return;
    const rows = [...S.el.querySelectorAll('.row.conv.live')].filter((r) => { const d = decodeKey(r.dataset.k); return d[1] === String(ev.person) && d[3] === String(ev.session) && r.offsetParent; });
    const shut = [...S.el.querySelectorAll('.row.live[aria-expanded="false"]')].filter((r) => decodeKey(r.dataset.k)[1] === String(ev.person) && r.offsetParent);
    const now = performance.now();
    for (const r of rows.length ? rows : shut) {
      const g = blipGroup(S, r), at = Math.max(now, g.next);
      g.next = at + STEP;
      S.timers.add(setTimeout(() => { if (!g.el.isConnected) return; fit(g); if (!g.max) return; while (g.box.children.length >= g.max) g.box.lastElementChild.remove(); g.box.insertAdjacentHTML('beforeend', ic(ev.tool)); }, at - now));
      clearTimeout(g.timer); g.timer = setTimeout(() => leave(S, g), g.next - now + HOLD); S.timers.add(g.timer);
    }
    if (S.mode === 'person' && String(S.o.person) === String(ev.person)) for (const t of S.el.querySelectorAll('.tl[data-tool]')) if (t.dataset.tool === ev.tool) { t.classList.remove('hit'); void t.offsetWidth; t.classList.add('hit'); }
  }
  const decodeKey = (k) => String(k).split('|').map((p, i) => (i ? decodeURIComponent(p) : p));

  function click(S, e) {
    const t = e.target, o = S.o;
    S.seek = null;
    const go = t.closest('[data-go]') || (e.detail === 0 && t.matches?.('[data-kgo]') ? t.querySelector('[data-go]') : null);
    if (go && S.mode === 'card') { const g = JSON.parse(go.dataset.go); o.onPerson?.(g.person, g.project != null ? { project: g.project, session: g.session } : null); return; }
    if (t.closest('[data-back]')) { o.onBack?.(); return; }
    const pr = t.closest('[data-pre]');
    if (pr) { S.preset = pr.dataset.pre; paint(S); return; }
    const mt = t.closest('[data-met]');
    if (mt) { const k = mt.dataset.met; S.hid.has(k) ? S.hid.delete(k) : S.hid.add(k); paint(S); return; }
    const rg = t.closest('[data-range]');
    if (rg) { const r = rkey(rg.dataset.range); o.onRange?.(r); switchRange(S, r); return; }
    const more = t.closest('[data-more]');
    if (more) { S.all.add(more.dataset.more); paint(S); return; }
    const pk = t.closest('[data-pick]');
    if (pk && S.mode === 'person') {
      const on = S.pickKey === pk.dataset.pick, a = JSON.parse(pk.dataset.pick), ck = pk.dataset.conv;
      S.pick = on ? null : { project: a[0], session: a[1], sub: a[2] }; S.pickKey = on ? null : pk.dataset.pick;
      if (ck) on ? S.conv.delete(ck) : S.conv.add(ck);
      if (pk.dataset.proj) on ? S.unroll.delete(pk.dataset.proj) : S.unroll.add(pk.dataset.proj);
      paint(S); return;
    }
    if (S.mode === 'person' && t.closest('[data-person]')) { S.pick = null; S.pickKey = null; paint(S); return; }
    const pj = t.closest('[data-proj]'), q = t.closest('[data-person]'), c = t.closest('[data-conv]');
    if (pj) { const k = pj.dataset.proj; S.unroll.has(k) ? S.unroll.delete(k) : S.unroll.add(k); }
    else if (q) { const k = q.dataset.person; S.open.has(k) ? S.open.delete(k) : S.open.add(k); }
    else if (c) { const k = c.dataset.conv; S.conv.has(k) ? S.conv.delete(k) : S.conv.add(k); }
    else return;
    paint(S);
  }

  const depth = (n) => n.querySelector(':scope > .tr')?.childElementCount || 0;
  function key(S, e) {
    const r = e.target.closest?.('.tree > button.row');
    if (!r || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const rows = [...r.parentElement.children].filter((n) => n.tagName === 'BUTTON' && n.classList.contains('row')), i = rows.indexOf(r), ex = r.getAttribute('aria-expanded');
    let to = null;
    if (e.key === 'ArrowDown') to = rows[i + 1];
    else if (e.key === 'ArrowUp') to = rows[i - 1];
    else if (e.key === 'Home') to = rows[0];
    else if (e.key === 'End') to = rows.at(-1);
    else if (e.key === 'ArrowRight') { if (ex === 'false') r.click(); else if (rows[i + 1] && depth(rows[i + 1]) > depth(r)) to = rows[i + 1]; }
    else if (e.key === 'ArrowLeft') { if (ex === 'true') r.click(); else { const d = depth(r); to = rows.slice(0, i).reverse().find((n) => depth(n) < d); } }
    else return;
    e.preventDefault();
    to?.focus();
  }
  function rove(S, e) {
    const r = e.target.closest?.('.tree > button.row');
    if (!r || r.tabIndex === 0) return;
    for (const n of r.parentElement.querySelectorAll(':scope > button.row[tabindex="0"]')) n.tabIndex = -1;
    r.tabIndex = 0;
  }

  function make(el, o, mode) {
    const S = { el, o, mode, range: rkey(o.range), id: idOf(rkey(o.range)), cache: new Map(), side: new Map(), open: new Set(o.open || []), unroll: new Set(), conv: new Set(), all: new Set(), tips: new Map(), html: new Map(), groups: new Map(), timers: new Set(), seen: new Set(), pick: null, pickKey: null, preset: 'time', hid: new Set(), seq: 0, alive: true, run: false, tick: false, batch: false, atOf: new WeakMap(), grow: new Map(), fp: new Map(), fs: new Map(), fu: new Map(), asked: new Set(), any: 0, fed: false, next: Infinity, exp: 0, owed: false, old: new WeakSet(), dirty: false, fresh: 0 };
    if (mode === 'person' && o.pick?.project != null) {
      S.all.add(kk('m', o.person)); S.unroll.add(kk('j', o.person, o.pick.project)); if (o.pick.session != null) S.all.add(kk('m', o.person, o.pick.project));
      if (o.pick.sub != null) { S.all.add(kk('m', o.person, o.pick.project, o.pick.session)); S.conv.add(kk('c', o.person, o.pick.project, o.pick.session)); }
      S.pick = { project: o.pick.project, session: o.pick.session, sub: o.pick.sub }; S.pickKey = JSON.stringify(o.pick.sub != null ? [o.pick.project, o.pick.session, o.pick.sub] : o.pick.session != null ? [o.pick.project, o.pick.session] : [o.pick.project]); S.seek = S.pickKey;
      const stop = () => { S.seek = null; };
      for (const ev of ['wheel', 'touchstart']) addEventListener(ev, stop, { once: true, passive: true }); }
    el.classList.add('wtree', mode === 'card' ? 'wt-card' : 'wt-person');
    owner.set(el, S);
    for (const [k, u] of Object.entries(o.logos || {})) el.style.setProperty(`--wt-lg-${k}`, `url("${u}")`);
    S.io = new IntersectionObserver((es) => { for (const x of es) { x.target.classList.toggle('vis', x.isIntersecting); if (x.isIntersecting) stamp(x.target); } });
    S.onClick = (e) => click(S, e);
    S.onKey = (e) => key(S, e);
    S.onFocus = (e) => rove(S, e);
    el.addEventListener('keydown', S.onKey);
    el.addEventListener('focusin', S.onFocus);
    S.onEnd = (e) => { const d = e.target.parentElement; if (d?.classList.contains('roll')) d.classList.remove('roll'); if (e.target.classList?.contains('hit')) e.target.classList.remove('hit'); };
    el.addEventListener('click', S.onClick);
    el.addEventListener('animationend', S.onEnd);
    if (mode === 'person') { S.ro = new ResizeObserver(() => { if (S.w !== el.clientWidth) { S.w = el.clientWidth; paint(S); } }); S.ro.observe(el); }
    const un = o.provider.onTool?.((ev) => onTool(S, ev)), unLive = o.provider.onLive?.((rows) => onLive(S, rows));
    TIP.all.add(S); listen(true);
    if (TIP.all.size === 1) motionMO.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    motion(S);
    S.onColour = () => { if (S.alive) paint(S); };
    addEventListener('puddle-colour', S.onColour); addEventListener('puddle-nav', S.onColour);
    restore(S);
    paint(S);
    return {
      update: (u) => refresh(S, true, u?.beat, u?.since),
      setRange: (r) => switchRange(S, r),
      destroy() {
        S.alive = false;
        removeEventListener('puddle-colour', S.onColour); removeEventListener('puddle-nav', S.onColour); S.why?.v.destroy();
        for (const t of S.timers) clearTimeout(t);
        for (const e of [...S.cache.values(), ...S.side.values()]) undue(e);
        clearTimeout(S.exp);
        if (typeof unLive === 'function') unLive();
        S.io.disconnect(); S.ro?.disconnect(); S.fitRO?.disconnect(); cancelAnimationFrame(S.fitF);
        if (typeof un === 'function') un();
        el.removeEventListener('click', S.onClick); el.removeEventListener('animationend', S.onEnd); el.removeEventListener('keydown', S.onKey); el.removeEventListener('focusin', S.onFocus);
        TIP.all.delete(S);
        if (!TIP.all.size) { listen(false); motionMO.disconnect(); }
        if (TIP.mine) { globalThis.PuddleTips?.hideTip(); TIP.mine = false; }
        el.classList.remove('wtree', 'wt-card', 'wt-person', 'run', 'wait');
        el.removeAttribute('data-empty');
        el.innerHTML = '';
      },
    };
  }

  globalThis.PuddleWorkTree = {
    card: (el, o) => make(el, o, 'card'),
    person: (el, o) => make(el, o, 'person'),
  };
})();
