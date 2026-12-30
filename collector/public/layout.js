(() => {
  const SIZES = ['s', 'm', 'l', 'full'], LABEL = { s: 'S', m: 'M', l: 'L', full: 'Full' };
  const PAGES = {
    team: [
      { id: 'people', title: 'Team', sizes: ['m', 'l'], size: 'l', at: [0, 0, 4, 2] },
      { id: 'what', title: 'Work', sizes: ['s', 'm', 'l'], size: 'l', at: [0, 2, 2, 2] },
      { id: 'when', title: 'When', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 2, 2, 1] },
      { id: 'issues', title: 'Needs a look', sizes: ['s', 'm', 'l'], size: 's', at: [2, 3, 1, 1] },
      { id: 'map', title: 'Where', sizes: ['s', 'm'], size: 's', at: [3, 3, 1, 1] },
      { id: 'prompts', title: 'Prompts', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 4, 2, 1] },
      { id: 'code', title: 'Code', sizes: ['s', 'm', 'l'], size: 'l', at: [2, 4, 2, 2] },
      { id: 'tokens', title: 'Tokens', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 5, 2, 1] },
      { id: 'models', title: 'Models', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 6, 2, 1] },
      { id: 'plugins', title: 'Plugins', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 6, 2, 1] },
    ],
    person: [
      { id: 'limits', title: 'Limits', sizes: ['s', 'm', 'l'], size: 's', narrow: 10, at: [0, 0, 1, 1] },
      { id: 'flags', title: 'Needs a look', sizes: ['s', 'm', 'l'], size: 'm', narrow: 10, at: [1, 0, 3, 1] },
      { id: 'today', title: 'Today', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 1, 2, 1] },
      { id: 'when', title: 'When', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 1, 2, 1] },
      { id: 'what', title: 'Work', sizes: ['s', 'm', 'l'], size: 'l', at: [0, 2, 2, 2] },
      { id: 'prompts', title: 'Prompting', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 2, 2, 1] },
      { id: 'friction', title: 'Friction', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 3, 2, 1] },
      { id: 'steps', title: 'Agent steps', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 4, 2, 1] },
      { id: 'code', title: 'Code', sizes: ['s', 'm', 'l'], size: 'l', at: [2, 4, 2, 2] },
      { id: 'tokens', title: 'Tokens', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 5, 2, 1] },
      { id: 'week', title: 'Days', sizes: ['s', 'm', 'l'], size: 'l', at: [0, 6, 2, 2] },
      { id: 'models', title: 'Models', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 6, 2, 1] },
      { id: 'plugins', title: 'Plugins', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 7, 2, 1] },
    ],
    share: [
      { id: 'projects', title: 'Projects', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 0, 4, 1] },
      { id: 'what', title: 'Work', sizes: ['s', 'm', 'l'], size: 's', at: [0, 1, 1, 2] },
      { id: 'today', title: 'Today', sizes: ['s', 'm', 'l'], size: 'm', at: [1, 1, 3, 1] },
      { id: 'when', title: 'When', sizes: ['s', 'm', 'l'], size: 'm', at: [1, 2, 2, 1] },
      { id: 'prompts', title: 'Prompting', sizes: ['s', 'm', 'l'], size: 's', at: [3, 2, 1, 2] },
      { id: 'code', title: 'Code', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 3, 3, 1] },
      { id: 'tokens', title: 'Tokens', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 4, 2, 1] },
      { id: 'models', title: 'Models', sizes: ['s', 'm', 'l'], size: 'm', at: [2, 4, 2, 1] },
      { id: 'plugins', title: 'Plugins', sizes: ['s', 'm', 'l'], size: 'm', at: [0, 5, 4, 1] },
    ],
  };
  const EXTRA = {
    team: [{ id: 'releases', title: 'Releases', sizes: ['s', 'm', 'l'], size: 'l', after: 'what', at: [2, 2, 2, 2],
      moves: { when: [0, 4, 2, 1], issues: [2, 4, 1, 1], map: [3, 4, 1, 1], prompts: [0, 5, 2, 1], code: [2, 5, 2, 2], tokens: [0, 6, 2, 1], models: [0, 7, 2, 1], plugins: [2, 7, 2, 1] } }],
    person: [{ id: 'releases', title: 'Releases', sizes: ['s', 'm', 'l'], size: 'l', after: 'what', at: [2, 2, 2, 2],
      moves: { prompts: [0, 4, 2, 1], friction: [0, 5, 2, 1], steps: [0, 6, 2, 1], tokens: [0, 7, 2, 1], models: [0, 8, 2, 1], code: [2, 4, 2, 2], week: [2, 6, 2, 2], plugins: [2, 8, 2, 1] } }],
    share: [{ id: 'ripples', title: 'Ripples', sizes: ['s', 'm', 'l'], size: 'm', after: 'projects', band: true, at: [0, 1, 2, 1], moves: { what: [0, 2, 1, 2], today: [1, 2, 3, 1], when: [1, 3, 2, 1], prompts: [3, 3, 1, 2], code: [0, 4, 3, 1], tokens: [0, 5, 2, 1], models: [2, 5, 2, 1], plugins: [0, 6, 4, 1] } },
      { id: 'releases', title: 'Releases', sizes: ['s', 'm', 'l'], size: 'm', after: 'ripples', band: true, at: [2, 1, 2, 1] }],
  };
  const OFF = new Set(Array.isArray(globalThis.PUDDLE_OFF) ? globalThis.PUDDLE_OFF : []);
  for (const k of Object.keys(PAGES)) PAGES[k] = PAGES[k].filter((c) => !OFF.has(c.id));
  const TILES = { person: true, team: true, share: true }, FIT = { share: true };
  const MERGE = { share: { into: 'projects', from: /^pj[a-j]$/ } };
  function merged(s, page) {
    const m = MERGE[page], ids = (a) => (Array.isArray(a) ? a : []);
    if (!m || ![...ids(s.order), ...Object.keys(s.pos || {}), ...Object.keys(s.size || {})].some((id) => m.from.test(id))) return s;
    const old = (id) => m.from.test(id), hid = ids(s.hidden), slots = Object.keys(s.pos || {}).filter(old).sort();
    const shown = slots.filter((id) => !hid.includes(id) && okPos(s.pos[id])), first = shown[0] || slots[0];
    const box = shown.length && [Math.min(...shown.map((id) => s.pos[id][0])), Math.min(...shown.map((id) => s.pos[id][1]))];
    const span = box && [Math.max(...shown.map((id) => s.pos[id][0] + s.pos[id][2])) - box[0], Math.max(...shown.map((id) => s.pos[id][1] + s.pos[id][3])) - box[1]];
    const solid = span && span[0] * span[1] >= COLS && span[1] <= MAXH && new Set(shown.flatMap((id) => cells(s.pos[id]))).size === span[0] * span[1] && shown.reduce((a, id) => a + s.pos[id][2] * s.pos[id][3], 0) === span[0] * span[1];
    const order = ids(s.order).map((id) => (old(id) ? m.into : id)), size = { ...s.size }, pos = { ...s.pos };
    for (const id of Object.keys(size)) if (old(id)) delete size[id];
    for (const id of Object.keys(pos)) if (old(id)) delete pos[id];
    if (first) { pos[m.into] = solid ? [...box, ...span] : [0, okPos(s.pos[first]) ? s.pos[first][1] : 0, COLS, 1]; size[m.into] = kind(pos[m.into][2], pos[m.into][3]); }
    else if (s.size?.pja) size[m.into] = s.size.pja;
    const all = [...ids(s.order), ...Object.keys(s.pos || {})].filter(old);
    return { ...s, order, size, pos, hidden: [...hid.filter((id) => !old(id)), ...(all.length && all.every((id) => hid.includes(id)) ? [m.into] : [])] };
  }
  function fit(items, cols = COLS) {
    const list = [...items].sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0]), occ = new Set(), now = {};
    let best = null, cost = Infinity, steps = 0;
    const room = (r, c) => { let n = 0; while (c + n < cols && !occ.has(`${r},${c + n}`)) n++; return n; };
    const go = (left, sum) => {
      if (sum >= cost || ++steps > 20000) return;
      const rows = Math.max(0, ...Object.values(now).map((p) => p[1] + p[3]));
      if (!left.length) { if (occ.size === rows * cols) { cost = sum; best = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.slice()])); } return; }
      let r = 0, c = 0; for (; ; r++) { c = [...Array(cols).keys()].find((x) => !occ.has(`${r},${x}`)); if (c != null) break; }
      const n = room(r, c);
      left.slice(0, 3).forEach((x, i) => {
        const [, , w0, h0] = x.at, opts = [];
        for (let w = 1; w <= n; w++) for (let h = 1; h <= MAXH; h++) if (x.sizes.includes(kind(w, h)) && cells([c, r, w, h]).every((k) => !occ.has(k))) opts.push([w, h, 2 * Math.abs(h - h0) + Math.max(w - w0, 2 * (w0 - w))]);
        for (const [w, h, d] of opts.sort((a, b) => a[2] - b[2] || b[0] - a[0])) {
          const k = cells([c, r, w, h]); k.forEach((y) => occ.add(y)); now[x.id] = [c, r, w, h];
          go(left.filter((y) => y !== x), sum + d + 3 * i + Math.abs(c - x.at[0]) * 0.1);
          k.forEach((y) => occ.delete(y)); delete now[x.id];
        }
      });
    };
    go(list, 0);
    return best || Object.fromEntries(Object.entries(place(list.map((x) => ({ id: x.id, size: kind(x.at[2], x.at[3]) })), cols)).map(([k, p]) => [k, [p.c, p.r, p.w, p.h]]));
  }
  function pageCards(page, extra = []) {
    const add = (EXTRA[page] || []).filter((x) => extra.includes(x.id) && !OFF.has(x.id)), list = PAGES[page] || [];
    if (!add.length) return list;
    const out = list.map((c) => ({ ...c, at: add.reduce((a, x) => x.moves?.[c.id] || a, c.at) }));
    for (const x of add) out.splice(out.findIndex((c) => c.id === x.after) + 1, 0, x);
    return out;
  }

  const VERSION = { person: 6, team: 8, share: 1 };
  function normalize(saved, page, extra = []) {
    const cards = pageCards(page, extra), ids = cards.map((c) => c.id), byId = new Map(cards.map((c) => [c.id, c]));
    const v = VERSION[page] || 1, raw = saved && typeof saved === 'object' ? saved : {};
    const s = merged((raw.v || 1) < v ? { hidden: raw.hidden } : raw, page);
    const list = (a) => [...new Set((Array.isArray(a) ? a : []).filter((id) => typeof id === 'string'))], wide = list(s.order);
    const order = wide.filter((id) => byId.has(id)), rest = unknown(s, wide, list(s.hidden), byId);
    ids.forEach((id, i) => { if (order.includes(id)) return; const before = ids.slice(0, i).reverse().find((x) => order.includes(x)); order.splice(before ? order.indexOf(before) + 1 : 0, 0, id); });
    const size = {};
    for (const c of cards) { const want = s.size?.[c.id]; size[c.id] = c.sizes.includes(want) ? want : c.size; }
    const hidden = list(s.hidden).filter((id) => byId.has(id));
    if (!TILES[page]) return { v, order, size, hidden, ...(rest && { rest }) };
    const pos = {};
    for (const id of order) if (okPos(s.pos?.[id])) pos[id] = allowed(byId.get(id).sizes, s.pos[id]);
    if (!Object.keys(pos).length && FIT[page] && cards.every((c) => okPos(c.at))) Object.assign(pos, fit(order.filter((id) => !hidden.includes(id)).map((id) => byId.get(id))));
    if (!Object.keys(pos).length && !s.size && !OFF.size && cards.every((c) => okPos(c.at))) for (const id of order) pos[id] = byId.get(id).at.slice();
    if (!Object.keys(pos).length) { const p = place(order.map((id) => ({ id, size: size[id] })), COLS); for (const id of order) if (p[id]) pos[id] = [p[id].c, p[id].r, p[id].w, p[id].h]; }
    band(pos, order.filter((id) => !pos[id] && byId.get(id).band), hidden);
    for (const id of order) if (!pos[id]) {
      const [w, h] = UNIT[size[id]] || UNIT.s, after = byId.get(id).after, a = pos[after];
      if (!a) { pos[id] = [...spot(taken(pos, order.filter((x) => pos[x])), w, h), w, h]; continue; }
      const p = a[0] + a[2] + w <= COLS ? [a[0] + a[2], a[1], w, h] : [Math.min(a[0], COLS - w), a[1] + a[3], w, h];
      for (const x of order) if (x !== after && pos[x] && pos[x][1] + pos[x][3] > p[1] && pos[x][0] < p[0] + w && p[0] < pos[x][0] + pos[x][2]) pos[x][1] += h;
      pos[id] = p;
    }
    const shown = order.filter((id) => !hidden.includes(id));
    settle(pos, shown);
    if (FIT[page] && rest && Object.keys(rest.pos).some((id) => (OFF.has(id) || (EXTRA[page] || []).some((x) => x.id === id)) && !rest.hidden.includes(id))) {
      const up = lift(Object.fromEntries(shown.map((id) => [id, pos[id].slice()])), shown);
      const full = taken(up, shown).size === COLS * Math.max(0, ...shown.map((id) => up[id][1] + up[id][3]));
      Object.assign(pos, full ? up : fit(shown.map((id) => ({ ...byId.get(id), at: up[id] }))));
    }
    return { v, order, size, hidden, pos, ...(rest && { rest }) };
  }
  function band(pos, ids, hidden) {
    if (!ids.length) return;
    const shown = Object.keys(pos).filter((id) => !hidden.includes(id)), top = pos.projects && !hidden.includes('projects') ? pos.projects : null;
    let r = top ? top[1] + top[3] : 0;
    for (let x; (x = shown.find((id) => pos[id][1] < r && pos[id][1] + pos[id][3] > r)); ) r = pos[x][1] + pos[x][3];
    for (const id of Object.keys(pos)) if (pos[id][1] >= r) pos[id][1] += 1;
    const w = COLS / ids.length;
    ids.forEach((id, i) => { pos[id] = [i * w, r, w, 1]; });
  }
  function allowed(sizes, [c, r, w, h]) {
    const [x, y] = sizes.includes(kind(w, h)) ? [w, h] : snap(sizes, w, h, COLS, MAXH);
    return [Math.min(c, COLS - x), r, x, y];
  }
  function unknown(s, order, hidden, byId) {
    const out = (id) => !byId.has(id), of = (o, ok) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([id, v]) => out(id) && ok(v)));
    const rest = { order: order.map((id, i) => [id, order[i - 1] ?? null]).filter(([id]) => out(id)), size: of(s.size, (v) => SIZES.includes(v)), hidden: hidden.filter(out), pos: of(s.pos, okPos) };
    return [rest.order, rest.hidden, Object.keys(rest.size), Object.keys(rest.pos)].some((x) => x.length) ? rest : null;
  }
  const look = (s) => JSON.stringify([s.order, s.order.map((id) => s.size[id]), [...s.hidden].sort(), s.order.map((id) => s.pos?.[id])]);
  function whole(s, plain) {
    const r = s.rest;
    if (look(s) === plain && !Object.keys(r?.pos || {}).length && !Object.keys(r?.size || {}).length) return r?.hidden.length ? { v: s.v, hidden: [...r.hidden] } : {};
    const order = [...s.order];
    for (const [id, before] of r?.order || []) order.splice(order.indexOf(before) + 1, 0, id);
    return { v: s.v, order, size: { ...s.size, ...r?.size }, hidden: [...s.hidden, ...(r?.hidden || [])], ...(s.pos && { pos: { ...Object.fromEntries(s.order.filter((id) => s.pos[id]).map((id) => [id, s.pos[id]])), ...r?.pos } }) };
  }

  const WANT = { 12: { s: 4, m: 6, l: 8, full: 12 }, 6: { s: 3, m: 3, l: 6, full: 6 } };
  function pack(items, cols) {
    const out = {}, rows = [];
    let row = [], used = 0;
    for (const { id, size } of items) {
      const w = Math.min(cols, WANT[cols]?.[size] || cols);
      if (used + w > cols && row.length) { rows.push(row); row = []; used = 0; }
      row.push({ id, w }); used += w;
    }
    if (row.length) rows.push(row);
    for (const r of rows) {
      const sum = r.reduce((a, x) => a + x.w, 0);
      const exact = r.map((x) => (x.w * cols) / sum), span = exact.map(Math.floor);
      let left = cols - span.reduce((a, b) => a + b, 0);
      for (const i of exact.map((v, i) => i).sort((a, b) => (exact[b] - span[b]) - (exact[a] - span[a]) || r[b].w - r[a].w)) { if (!left) break; span[i]++; left--; }
      r.forEach((x, i) => { out[x.id] = span[i]; });
    }
    return out;
  }

  const UNIT = { s: [1, 1], m: [2, 1], l: [2, 2] };
  function place(items, cols) {
    const out = {}, used = [], at = (r, c) => used[r]?.[c], take = (r, c) => { (used[r] ||= [])[c] = true; };
    const fits = (r, c, w, h) => { if (c + w > cols) return false; for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (at(y, x)) return false; return true; };
    for (const { id, size } of items) {
      const [w0, h] = UNIT[size] || UNIT.s, w = Math.min(cols, w0);
      let r = 0, c = 0;
      for (;; r++) { c = [...Array(cols).keys()].find((x) => fits(r, x, w, h)); if (c != null) break; }
      out[id] = { r, c, w, h };
      for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) take(y, x);
    }
    const free = (t, x) => x >= 0 && x < cols && [...Array(t.h).keys()].every((y) => !at(t.r + y, x));
    const grab = (t, x) => { for (let y = 0; y < t.h; y++) take(t.r + y, x); };
    for (const t of Object.values(out).reverse()) {
      while (free(t, t.c + t.w)) { grab(t, t.c + t.w); t.w++; }
      while (free(t, t.c - 1)) { t.c--; grab(t, t.c); t.w++; }
    }
    const rows = used.length, below = (t) => t.r + t.h < rows && [...Array(t.w).keys()].every((x) => !at(t.r + t.h, t.c + x));
    for (const t of Object.values(out)) while (below(t)) { for (let x = 0; x < t.w; x++) take(t.r + t.h, t.c + x); t.h++; }
    return out;
  }

  const COLS = 4, MAXH = 2, COL = 16, STICK = 0.65;
  const kind = (w, h) => (w <= 1 ? 's' : h >= 2 ? 'l' : 'm');
  const okPos = (p) => Array.isArray(p) && p.length === 4 && p.every(Number.isInteger) && p[0] >= 0 && p[2] >= 1 && p[0] + p[2] <= COLS && p[1] >= 0 && p[1] < 60 && p[3] >= 1 && p[3] <= MAXH;
  function rise(at) {
    const taken = new Set(), out = {};
    for (const [id, p] of Object.entries(at).sort(([, a], [, b]) => a.r - b.r || a.c - b.c)) {
      let r = p.r;
      while (r > 0 && !cells([p.c, r - 1, p.w, p.h]).some((k) => taken.has(k))) r--;
      out[id] = { ...p, r };
      for (const k of cells([p.c, r, p.w, p.h])) taken.add(k);
    }
    return out;
  }
  const cells = ([c, r, w, h]) => { const out = []; for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) out.push(`${y},${x}`); return out; };
  const taken = (pos, ids) => new Set(ids.flatMap((id) => cells(pos[id])));
  function spot(occ, w, h, from = 0) {
    for (let r = from; ; r++) for (let c = 0; c + w <= COLS; c++) if (cells([c, r, w, h]).every((k) => !occ.has(k))) return [c, r];
  }
  function settle(pos, ids, fixed = null) {
    const occ = new Set(fixed ? cells(pos[fixed]) : []);
    for (const id of ids.filter((x) => x !== fixed).sort((a, b) => pos[a][1] - pos[b][1] || pos[a][0] - pos[b][0])) {
      const p = pos[id];
      if (cells(p).some((k) => occ.has(k))) pos[id] = [...spot(occ, p[2], p[3], p[1]), p[2], p[3]];
      for (const k of cells(pos[id])) occ.add(k);
    }
    return pos;
  }
  const hits = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  function lift(pos, ids) {
    const at = rise(Object.fromEntries(ids.map((id) => [id, { c: pos[id][0], r: pos[id][1], w: pos[id][2], h: pos[id][3] }])));
    for (const id of ids) pos[id] = [at[id].c, at[id].r, at[id].w, at[id].h];
    return pos;
  }
  function arrange(base, ids, id, spot) {
    const pos = Object.fromEntries(ids.filter((x) => base[x]).map((x) => [x, base[x].slice()])), was = base[id], p = spot.slice();
    pos[id] = p;
    const rest = ids.filter((x) => x !== id && pos[x]).sort((a, b) => pos[a][1] - pos[b][1] || pos[a][0] - pos[b][0]);
    if (was) for (const x of rest) {
      if (!hits(pos[x], p)) continue;
      const [, , w, h] = pos[x];
      swap: for (let r = was[1]; r + h <= was[1] + was[3]; r++) for (let c = was[0]; c + w <= was[0] + was[2]; c++) {
        const q = [c, r, w, h];
        if (!hits(q, p) && rest.every((y) => y === x || !hits(q, pos[y]))) { pos[x] = q; break swap; }
      }
    }
    if (was && p[1] > was[1]) for (const x of rest) {
      if (!hits(pos[x], p)) continue;
      const q = [pos[x][0], was[1], pos[x][2], pos[x][3]];
      if (q[1] < pos[x][1] && rest.every((y) => y === x || !hits(q, pos[y]))) { pos[x] = q; p[1] = Math.max(p[1], q[1] + q[3]); }
    }
    const done = [id];
    for (const x of rest.sort((a, b) => pos[a][1] - pos[b][1] || pos[a][0] - pos[b][0])) {
      for (let hit; (hit = done.filter((y) => hits(pos[x], pos[y]))).length; ) pos[x][1] = Math.max(...hit.map((y) => pos[y][1] + pos[y][3]));
      done.push(x);
    }
    return lift(pos, Object.keys(pos));
  }
  function resize([c, r, w, h], [w1, h1], [w2, h2], cols) {
    const x = w2 === w1 || (w2 === cols && w >= cols) ? w : w2;
    return [Math.min(c, COLS - x), r, x, h2 === h1 ? h : h2];
  }
  function grown(pos, ids, tall) {
    let out = { ...pos };
    for (const [id, h] of Object.entries(tall)) {
      const [c, r, w] = out[id];
      if (ids.includes(id)) out = { ...out, ...arrange(out, ids, id, [c, r, w, h]) }; else out[id] = [c, r, w, h];
    }
    return out;
  }
  function below(at, h) {
    const out = {}, done = [], foot = (p) => p.r + p.h;
    for (const [id, p] of Object.entries(at).sort(([, a], [, b]) => a.r - b.r || a.c - b.c)) {
      const over = done.filter((x) => at[x].c < p.c + p.w && p.c < at[x].c + at[x].w), was = Math.max(0, ...over.map((x) => foot(at[x]))), low = Math.max(0, ...over.map((x) => foot(out[x])));
      out[id] = { ...p, h: h[id] ?? p.h, r: Math.max(low, Math.min(p.r, low + p.r - was)) }; done.push(id);
    }
    return out;
  }
  function steps() {
    let past = [];
    return { add: (s) => { past.push(JSON.stringify(s)); }, back: () => (past.length ? JSON.parse(past.pop()) : null), map: (f) => { past = past.map((s) => JSON.stringify(f(JSON.parse(s)))); }, clear: () => { past = []; }, get length() { return past.length; } };
  }
  const pull = (y, top, bottom, zone) => { const d = y < top + zone ? -Math.min(1, (top + zone - y) / zone) : y > bottom - zone ? Math.min(1, (y - bottom + zone) / zone) : 0; return d * Math.abs(d); };
  function snap(sizes, w, h, maxW, maxH, minW = 1) {
    let best = null, d = Infinity;
    for (let x = Math.min(minW, maxW); x <= maxW; x++) for (let y = 1; y <= maxH; y++) {
      if (!sizes.includes(kind(x, y))) continue;
      const e = (x - w) ** 2 + (y - h) ** 2;
      if (e < d) { d = e; best = [x, y]; }
    }
    return best;
  }
  function flow(list, cols) {
    const out = {}, occ = new Set(), gaps = new Set();
    const queue = list.map((x) => { const min = Math.min(cols, x.min || 1); return { ...x, min, w: Math.min(cols, Math.max(x.w, min)) }; });
    const open = (k) => !occ.has(k) && !gaps.has(k);
    const put = (x, c, r, w) => { out[x.id] = { c, r, w, h: x.h }; for (const k of cells([c, r, w, x.h])) occ.add(k); };
    for (let r = 0; queue.length; ) {
      const c = [...Array(cols).keys()].find((x) => open(`${r},${x}`));
      if (c == null) { r++; continue; }
      const span = (h) => { let n = 0; while (c + n < cols && cells([c + n, r, 1, h]).every(open)) n++; return n; };
      const same = (x) => span(x.h) >= Math.min(x.w, 2), i = same(queue[0]) ? 0 : [queue.findIndex(same), queue.findIndex((x) => span(x.h) >= x.min)].find((n) => n >= 0) ?? -1;
      if (i < 0) { for (let x = c; x < cols && open(`${r},${x}`); x++) gaps.add(`${r},${x}`); continue; }
      const [x] = queue.splice(i, 1);
      put(x, c, r, Math.min(x.w, span(x.h)));
    }
    const empty = (c, r, w, h) => c >= 0 && c + w <= cols && cells([c, r, w, h]).every((k) => !occ.has(k));
    const grow = (p, c, r, w, h) => { Object.assign(p, { c, r, w, h }); for (const k of cells([c, r, w, h])) occ.add(k); };
    const rows = Math.max(0, ...Object.values(out).map((p) => p.r + p.h));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (occ.has(`${r},${c}`)) continue;
      let n = 0; while (c + n < cols && !occ.has(`${r},${c + n}`)) n++;
      const ps = Object.values(out);
      const left = ps.find((p) => p.c + p.w === c && p.r <= r && r < p.r + p.h && empty(c, p.r, n, p.h));
      const right = !left && ps.find((p) => p.c === c + n && p.r <= r && r < p.r + p.h && empty(c, p.r, n, p.h));
      const above = !left && !right && ps.find((p) => p.r + p.h === r && p.c === c && p.w === n && p.h < MAXH);
      if (left) grow(left, left.c, left.r, left.w + n, left.h);
      else if (right) grow(right, c, right.r, right.w + n, right.h);
      else if (above) grow(above, above.c, above.r, above.w, above.h + 1);
      c += n - 1;
    }
    return out;
  }

  const KEY = 'joule-layout';
  const local = { read: () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } },
    write: (all) => { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {} } };
  const motion = () => typeof Motion === 'undefined' || Motion.any();
  const ease = (name, fallback) => (globalThis.Motion ? Motion.ease(name) : fallback);
  const EYE = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="currentColor" opacity=".3"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M4 20 20 4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const UNDO = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 5 4 9.5 8.5 14"/><path d="M4.5 9.5H14a5 5 0 0 1 0 10h-3"/></svg>';
  const HOLD = 500, SLOP = 10, RETRY = 1000;
  const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  const GRID_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="11" height="8" rx="2.4"/><rect x="16" y="3" width="5" height="8" rx="2" opacity=".55"/><rect x="3" y="13" width="5" height="8" rx="2" opacity=".55"/><rect x="10" y="13" width="11" height="8" rx="2.4"/></svg>';

  function mount(page, grid, { before = null, save = null, load = null, saved, onShow = () => {}, onChange = () => {}, onDone = () => {}, onResize = () => {}, extra = [] } = {}) {
    let cards = pageCards(page, extra), byId = new Map(cards.map((c) => [c.id, c]));
    const norm = (s) => normalize(s, page, extra);
    for (const c of grid.querySelectorAll(':scope > [data-card]')) if (OFF.has(c.dataset.card)) c.remove();
    const pinQ = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search), pinList = pinQ.has('embed') && pinQ.get('show');
    const pinned = pinList && pinList.split(',').map((x) => { const [id, rest = ''] = x.split(':'), [s, at] = rest.split('@'); return [id, s || undefined, at && /^\d+\.\d+$/.test(at) ? at.split('.').map(Number) : null]; }).filter(([id]) => byId.has(id));
    if (pinned) { load = null; save = null; }
    const packed = (list) => { const p = place(list.map(([id, s]) => ({ id, size: UNIT[s] ? s : byId.get(id).size })), COLS); return Object.fromEntries(list.map(([id]) => [id, [p[id].c, p[id].r, p[id].w, p[id].h]])); };
    let state = pinned ? norm({ v: VERSION[page], order: pinned.map(([id]) => id), size: Object.fromEntries(pinned.filter(([, s]) => s)), pos: pinned.every(([, , at]) => !at) ? packed(pinned) : Object.fromEntries(pinned.filter(([id]) => byId.get(id).at).map(([id, s, at]) => { const a = byId.get(id).at; return [id, [...(at || a.slice(0, 2)), ...(UNIT[s] || a.slice(2))]]; })), hidden: cards.map((c) => c.id).filter((id) => !pinned.some(([x]) => x === id)) })
      : norm(saved !== undefined ? saved : local.read()[page]), arranging = false, edited = false;
    const tiles = Boolean(TILES[page]);
    grid.classList.add('lgrid'); grid.classList.toggle('tgrid', tiles);

    let btn = document.getElementById('arrange-btn');
    if (!btn) {
      btn = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-btn lay-btn', innerHTML: `${GRID_ICON}<span class="lay-n" hidden></span>` });
      btn.dataset.learn = 'bar:arrange'; btn.setAttribute('aria-pressed', 'false'); btn.title = 'Arrange the page: move, resize and hide cards';
      if (before?.parentNode) before.parentNode.insertBefore(btn, before);
    }
    const done = Object.assign(document.createElement('button'), { type: 'button', className: 'pill lay-done', textContent: 'Done' });
    const undo = Object.assign(document.createElement('button'), { type: 'button', className: 'pill lay-undo', innerHTML: UNDO, title: 'Undo' }); undo.setAttribute('aria-label', 'Undo');
    const past = steps(), origin = new Map(), full = (s) => look(s) + JSON.stringify(s.rest || null);
    const snapshot = () => JSON.parse(JSON.stringify(state));
    let BASE = look(norm({})), began = null, showing = false;
    const reset = Object.assign(document.createElement('button'), { type: 'button', className: 'pill lay-reset', textContent: 'Reset', title: 'Back to the layout Puddle starts with' });
    reset.onclick = () => {
      const rest = state.rest?.hidden.length ? { rest: { order: [], size: {}, pos: {}, hidden: state.rest.hidden } } : {};
      past.add(state); restore(fitted({ ...norm({}), ...rest }));
    };
    undo.onclick = () => { const s = past.back(); if (s) restore(s); if (undo.hidden) done.focus({ preventScroll: true }); };
    function restore(next) {
      const was = kinds(), hid = state.hidden;
      flip(() => { state = next; if (!tiles) for (const c of els()) for (const x of c.querySelectorAll(':scope > .lay-ctl')) x.remove(); });
      keep(); resized(was);
      if (hid.join() === state.hidden.join()) return;
      onChange();
      for (const id of hid) if (visible(id)) fresh(id);
    }
    function fitted(s) {
      const n = JSON.parse(JSON.stringify(s)), tall = {};
      if (!tiles) return n;
      const ids = els().filter((c) => n.pos[c.dataset.card] && !n.hidden.includes(c.dataset.card) && !c.hidden).map((c) => c.dataset.card);
      for (const id of ids) if (auto[id] < n.pos[id][3]) { tall[id] = n.pos[id][3]; n.pos[id][3] = auto[id]; }
      lift(n.pos, ids);
      if (Object.keys(tall).length) n.tall = tall;
      origin.set(full(n), s);
      return n;
    }
    const settled = (s = state) => {
      const from = origin.get(full(s)); if (from) return from;
      if (!s.tall) return s;
      const { tall, ...n } = s;
      return { ...n, pos: grown(n.pos, live().filter((id) => !n.hidden.includes(id)), tall) };
    };
    const freed = (id) => { if (!state.tall?.[id]) return; const { [id]: _, ...tall } = state.tall; state.tall = tall; };
    const fresh = (id) => { showing = true; try { onShow(id); } finally { showing = false; } };
    const tray = Object.assign(document.createElement('div'), { className: `lay-tray${tiles ? ' top' : ''}` }); tray.hidden = true; tray.setAttribute('role', 'region'); tray.setAttribute('aria-label', 'Arrange');
    const chips = Object.assign(document.createElement('span'), { className: 'lay-chips' }), acts = Object.assign(document.createElement('span'), { className: 'lay-acts' });
    acts.append(undo, reset, done); tray.append(chips, acts);
    if (tiles) grid.before(tray); else document.body.append(tray);
    let flowed = {}, drawn = {}, opened = null;
    const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    let sized = null;
    const room = () => { if (sized) return sized; const cs = getComputedStyle(grid); return (sized = { w: grid.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), gap: parseFloat(cs.columnGap) || 0, row: (parseFloat(cs.gridAutoRows) || 0) + (parseFloat(cs.rowGap) || 0), rem: rem() }); };
    const colPx = (n) => { const { w, gap } = room(); return (w - (n - 1) * gap) / n; };
    const minW = (id) => { const c = byId.get(id); return (c?.sizes || ['s']).includes('s') && colPx(cols) >= (c?.narrow ?? COL) * room().rem ? 1 : 2; };
    const size = (id) => (tiles && flowed[id] ? kind(flowed[id].w, flowed[id].h) : tiles && state.pos?.[id] ? kind(state.pos[id][2], state.tall?.[id] || state.pos[id][3]) : state.size[id]);
    const SPECIAL = ['lay-ghost', 'lay-slot', 'lay-target'];
    const head = (c) => !c.dataset.card && !SPECIAL.some((k) => c.classList.contains(k)) && !c.hidden;
    btn.onclick = () => (arranging ? stop() : start());
    done.onclick = () => stop();
    let gesture = null;
    document.addEventListener('keydown', (e) => {
      if (!arranging || e.defaultPrevented) return;
      if (e.key === 'Escape') { if (gesture) gesture(); else { restore(began); stop(); } }
      else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !e.target.closest?.('input, textarea, [contenteditable]')) { e.preventDefault(); if (gesture) gesture(); else if (past.length) undo.onclick(); }
    });

    const els = () => [...grid.querySelectorAll(':scope > [data-card]')];
    const el = (id) => grid.querySelector(`:scope > [data-card="${id}"]`);
    const visible = (id) => !OFF.has(id) && !state.hidden.includes(id);

    function paintTray() {
      const list = state.order.filter((id) => !visible(id));
      const still = !arranging && tray.hidden, top = still ? 0 : grid.getBoundingClientRect().top;
      if (chips.dataset.ids !== list.join()) {
        chips.dataset.ids = list.join(); chips.hidden = !list.length;
        chips.innerHTML = `<span class="lay-tray-h">Hidden</span>${list.map((id) => `<button type="button" class="lay-chip" data-id="${id}">${GRID_ICON}<span>${byId.get(id).title}</span></button>`).join('')}`;
        for (const c of chips.querySelectorAll('.lay-chip')) chipDrag(c);
      }
      undo.hidden = !past.length;
      reset.hidden = arranging && look(settled()) === BASE;
      const n = btn.querySelector('.lay-n'); n.hidden = !list.length; n.textContent = list.length;
      tray.hidden = !arranging;
      const by = still ? 0 : grid.getBoundingClientRect().top - top;
      if (by) scrollBy({ top: by, behavior: 'instant' });
    }

    function apply() {
      for (const c of grid.children) if (head(c)) c.style.order = -1;
      for (const c of els()) {
        const id = c.dataset.card;
        if (!byId.has(id)) continue;
        c.style.order = state.order.indexOf(id);
        c.dataset.size = size(id);
        c.toggleAttribute('data-off', !visible(id));
        if (arranging) controls(c); else bare(c);
      }
      fill();
      paintTray();
    }
    let cols = 0;
    const count = () => {
      if (tiles) { let n = COLS; while (n > 2 && colPx(n) < COL * room().rem) n--; return n; }
      return getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    };
    function fill() {
      cols = count();
      if (tiles && grid.style.getPropertyValue('--cols') !== String(cols)) grid.style.setProperty('--cols', String(cols));
      const shown = els().filter((c) => byId.has(c.dataset.card) && visible(c.dataset.card) && !c.hidden).sort((a, b) => state.order.indexOf(a.dataset.card) - state.order.indexOf(b.dataset.card));
      if (tiles) return tile(shown);
      const spans = pack(shown.map((c) => ({ id: c.dataset.card, size: state.size[c.dataset.card] })), cols);
      for (const c of els()) {
        const want = spans[c.dataset.card] ? `span ${spans[c.dataset.card]}` : '';
        if (c.style.gridColumn !== want) c.style.gridColumn = want;
        if (c.style.gridRowEnd) c.style.gridRowEnd = '';
      }
      const rows = [];
      let used = cols;
      for (const c of shown) { const s = spans[c.dataset.card]; if (used + s > cols) { rows.push([]); used = 0; } rows.at(-1).push(c); used += s; }
      const list = (c) => c.querySelector(LIST);
      for (const c of els()) if (!shown.includes(c)) c.removeAttribute('data-fit');
      for (const r of rows) {
        const fit = r.some((c) => !list(c));
        for (const c of r) {
          const l = fit && list(c), body = l && [...c.children].find((x) => x.contains(l));
          c.toggleAttribute('data-fit', Boolean(body));
          for (const x of c.querySelectorAll(':scope > .fit-body')) if (x !== body) x.classList.remove('fit-body', 'fit-more');
          if (body && !body.classList.contains('fit-body')) { body.classList.add('fit-body'); body.addEventListener('scroll', () => more(body), { passive: true }); }
        }
      }
      soon();
    }
    const isWide = () => cols >= COLS;
    const FIT = 'puddle-fit', auto = (() => { try { return JSON.parse(localStorage.getItem(FIT) || '{}')[page] || {}; } catch { return {}; } })();
    const keepFit = () => { try { const all = JSON.parse(localStorage.getItem(FIT) || '{}'); all[page] = auto; localStorage.setItem(FIT, JSON.stringify(all)); } catch {} };
    const rest = { ...auto }, sure = new Set();
    const known = (id) => { const c = el(id); return c && !grid.classList.contains('switching') && !c.hasAttribute('data-wait') && !c.querySelector('.skr:not(.no)'); };
    const loosen = () => { for (const id of [...sure]) if (auto[id] === rest[id]) sure.delete(id); };
    function fitTo(id, h) {
      const held = sure.has(id), was = rest[id];
      if (!held) { rest[id] = h; if (known(id)) sure.add(id); }
      if (auto[id] === h) { if (rest[id] !== was) apply(); return; }
      const set = () => { auto[id] = h; keepFit(); };
      if (held) flip(set); else { set(); apply(); }
    }
    for (const k of ['pointerdown', 'click', 'keydown']) grid.addEventListener(k, () => { for (const id of live()) sure.add(id); }, true);
    new MutationObserver(() => { if (grid.classList.contains('switching')) loosen(); }).observe(grid, { attributes: true, attributeFilter: ['class'] });
    function drawnAt(P, list) {
      if (arranging) return laid(P, list, () => MAXH);
      const at = laid(P, list, (id) => rest[id] || MAXH), h = {};
      for (const id of list) { const now = Math.min(P[id][3], auto[id] || MAXH), was = Math.min(P[id][3], rest[id] || MAXH); h[id] = now > was ? Math.max(at[id].h, now) : at[id].h + now - was; }
      return below(at, h);
    }
    function laid(P, list, most) {
      const hOf = (id) => Math.min(P[id][3], most(id));
      if (isWide()) return rise(Object.fromEntries(list.map((id) => [id, { c: P[id][0], r: P[id][1], w: P[id][2], h: hOf(id) }])));
      const up = lift(copy(arranging && state.tall ? grown(P, list, state.tall) : P), list);
      return flow([...list].sort((a, b) => up[a][1] - up[b][1] || up[a][0] - up[b][0]).map((id) => ({ id, w: P[id][2], h: hOf(id), min: minW(id) })), cols);
    }
    function acting(id, { c, r, w, h }, d) {
      const has = (x, y) => byId.get(id).sizes.includes(kind(x, y)), wide = isWide(), top = d.includes('n'), left = d.includes('w');
      if (!wide && (top || left)) return false;
      const maxW = !wide ? cols : left ? c + w : COLS - c, maxH = top ? Math.min(MAXH, r + h) : MAXH;
      const across = /[ew]/.test(d) && [...Array(maxW).keys()].some((i) => i + 1 >= minW(id) && i + 1 !== w && has(i + 1, h));
      return across || (/[ns]/.test(d) && [...Array(maxH).keys()].some((i) => i + 1 !== h && has(w, i + 1)));
    }
    function tile(shown) {
      const heads = [...grid.children].filter(head);
      heads.forEach((c, i) => { c.style.gridColumn = '1 / -1'; c.style.gridRow = String(i + 1); });
      const ids = shown.map((c) => c.dataset.card), lay = (list) => drawnAt(state.pos, list);
      let at = lay(ids);
      const open = !arranging && ids.includes(opened) ? opened : null;
      let tracks = heads.length ? `repeat(${heads.length}, auto)` : '';
      if (open) {
        const { [open]: me, ...rows } = at;
        let r = me.r; at = rows;
        for (let again = true; again;) { again = false; for (const p of Object.values(at)) if (p.r < r && p.r + p.h > r) { r = p.r + p.h; again = true; } }
        for (let y = me.r + me.h - 1; y >= r; y--) if (Object.values(at).every((p) => p.r > y || p.r + p.h <= y)) for (const p of Object.values(at)) if (p.r > y) p.r -= 1;
        for (const p of Object.values(at)) if (p.r >= r) p.r += 1;
        at[open] = { c: 0, r, w: cols, h: 1 };
        tracks = `${tracks}${r ? ` repeat(${r}, ${getComputedStyle(grid).gridAutoRows})` : ''} auto`.trim();
      }
      grid.style.gridTemplateRows = tracks;
      const was = Object.fromEntries(ids.map((id) => [id, size(id)]));
      flowed = isWide() ? {} : at; drawn = at;
      const resized = ids.filter((id) => size(id) !== was[id]);
      for (const c of els()) {
        const p = at[c.dataset.card];
        const col = p ? `${p.c + 1} / span ${p.w}` : '', row = p ? `${p.r + 1 + heads.length} / span ${p.h}` : '';
        if (c.style.gridColumn !== col) c.style.gridColumn = col;
        if (c.style.gridRow !== row) c.style.gridRow = row;
        if (p) { c.dataset.w = p.w; c.dataset.h = p.h; c.dataset.size = size(c.dataset.card); }
        if (p && arranging) for (const g of c.querySelectorAll(':scope > .lay-h')) g.toggleAttribute('data-off', !acting(c.dataset.card, p, g.dataset.e));
        const l = p && c.querySelector(LIST), body = l && [...c.children].find((x) => x.contains(l));
        c.toggleAttribute('data-fit', Boolean(body));
        if (body && !body.classList.contains('fit-body')) { body.classList.add('fit-body'); body.addEventListener('scroll', () => more(body), { passive: true }); }
      }
      const occ = new Set(Object.values(at).flatMap((p) => cells([p.c, p.r, p.w, p.h]))), rows = Math.max(0, ...Object.values(at).map((p) => p.r + p.h)) + (arranging ? 1 : 0);
      const want = arranging && isWide() ? [...Array(rows * cols).keys()].map((i) => [i % cols, Math.floor(i / cols)]).filter(([c, r]) => !occ.has(`${r},${c}`)) : [];
      const sig = want.map((x) => x.join(',')).join(' ') + '|' + heads.length;
      if (grid.dataset.slots !== sig) {
        grid.dataset.slots = sig;
        for (const x of grid.querySelectorAll(':scope > .lay-slot')) x.remove();
        for (const [c, r] of want) { const d = document.createElement('div'); d.className = 'lay-slot'; d.style.gridArea = `${r + 1 + heads.length} / ${c + 1} / span 1 / span 1`; grid.append(d); }
      }
      for (const id of resized) onResize(id);
      soon();
    }
    function cellAt(x, y, w = 1, h = 1) {
      const G = grid.getBoundingClientRect(), st = getComputedStyle(grid), gap = parseFloat(st.columnGap) || 0, rgap = parseFloat(st.rowGap) || 0;
      const left = G.left + parseFloat(st.paddingLeft), right = G.right - parseFloat(st.paddingRight), cw = (right - left - gap * (cols - 1)) / cols, rh = parseFloat(st.gridAutoRows) || 236;
      const last = [...grid.children].filter(head).at(-1), top = last ? last.getBoundingClientRect().bottom + rgap : G.top + parseFloat(st.paddingTop);
      const fc = (x - left) / (cw + gap), fr = (y - top) / (rh + rgap);
      return { c: Math.max(0, Math.min(cols - w, Math.round(fc))), r: Math.max(0, Math.min(58, Math.round(fr))), fc, fr, w, h, cw, rh, gap, rgap };
    }
    let target = null;
    function mark(p) {
      if (!p) { target?.remove(); target = null; return; }
      if (!target) { target = Object.assign(document.createElement('div'), { className: 'lay-target' }); grid.append(target); }
      const heads = [...grid.children].filter(head).length;
      target.style.gridArea = `${p.r + 1 + heads} / ${p.c + 1} / span ${p.h} / span ${p.w}`;
    }
    const live = () => els().filter((c) => byId.has(c.dataset.card) && visible(c.dataset.card) && !c.hidden).map((c) => c.dataset.card);
    const kinds = () => Object.fromEntries(state.order.map((x) => [x, size(x)]));
    const resized = (was) => { for (const x of state.order) if (was[x] !== size(x)) onResize(x); };
    const copy = (pos) => Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, v.slice()]));
    function layoutAt(base, id, p) {
      const ids = [...new Set([...live(), id])];
      return { ...base, ...arrange(base, ids, id, p) };
    }
    function commit(mutate) {
      const was = kinds(), before = full(state);
      past.add(state); flip(mutate);
      if (full(state) === before) { past.back(); paintTray(); }
      keep(); resized(was);
    }
    function step(id, dx, dy) {
      const ids = live(), [x, y, w, h] = state.pos[id], rows = Math.max(...ids.map((i) => state.pos[i][1] + state.pos[i][3]));
      if (isWide()) {
        for (let k = 1; x + dx * k >= 0 && x + dx * k + w <= COLS && y + dy * k >= 0 && y + dy * k <= rows; k++) {
          const pos = layoutAt(state.pos, id, [x + dx * k, y + dy * k, w, h]);
          if (pos[id][0] !== x || pos[id][1] !== y) return commit(() => { state.pos = pos; });
        }
        if (dy) return;
      }
      const line = (at) => [...ids].sort((a, b) => at[a].r - at[b].r || at[a].c - at[b].c), seq = line(drawn), i = seq.indexOf(id), d = dx + dy;
      for (let j = i + d; seq[j]; j += d) {
        const o = state.pos[seq[j]], at = [Math.min(o[0], COLS - w), d > 0 ? o[1] + o[3] : o[1], w, h];
        for (const pos of [swapped(state.pos, id, seq[j]), layoutAt(state.pos, id, at)]) if ((line(drawnAt(pos, ids)).indexOf(id) - i) * d > 0) return commit(() => { state.pos = pos; });
      }
    }
    const LIST = '.attention, .rcs, .projects-list, .ptable';
    let raf = 0;
    const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; for (const b of grid.querySelectorAll('[data-fit] > .fit-body')) more(b); if (page === 'person') fitTree(); }); };
    function fitTree() {
      const c = el('what'), tree = c?.querySelector(':scope > .tree'), rowH = parseFloat(getComputedStyle(grid).gridAutoRows);
      if (!tree || arranging || !rowH || !tree.firstElementChild) return;
      const need = tree.getBoundingClientRect().top - c.getBoundingClientRect().top + tree.scrollHeight;
      fitTo('what', need <= rowH * 1.25 ? 1 : 2);
    }
    const more = (b) => { b.classList.toggle('can', b.scrollHeight > b.clientHeight + 1); b.classList.toggle('fit-more', b.scrollHeight - b.clientHeight - b.scrollTop > 4); };
    const ours = (n) => n.nodeType === 1 && SPECIAL.some((k) => n.classList.contains(k));
    new MutationObserver((list) => { if (arranging) for (const c of els()) if (byId.has(c.dataset.card) && (!c.querySelector(':scope > .lay-ctl') || (tiles && !c.querySelector(':scope > .lay-h')))) controls(c); if (list.some((m) => (m.target === grid && [...m.addedNodes, ...m.removedNodes].some((n) => !ours(n))) || m.target.parentNode === grid)) fill(); else soon(); })
      .observe(grid, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    let wide = grid.clientWidth;
    const watch = new ResizeObserver(() => { sized = null; if (grid.clientWidth !== wide) { wide = grid.clientWidth; loosen(); } requestAnimationFrame(() => { if (count() !== cols || opened) fill(); }); });
    watch.observe(grid); watch.observe(document.documentElement);

    let sent = JSON.stringify(whole(state, BASE)), pending = null, timer = 0, busy = false, tries = 0;
    const fail = (on) => { for (const b of [btn, done]) b.toggleAttribute('data-failed', on); if (on) done.setAttribute('aria-label', 'Done, not saved'); else done.removeAttribute('aria-label'); };
    const store = (s) => { if (saved !== undefined) return; const all = local.read(); all[page] = s; local.write(all); };
    function keep() {
      if (pinned) return;
      const body = whole(settled(), BASE), text = JSON.stringify(body);
      if (text === (pending ? JSON.stringify(pending) : sent)) return;
      edited = true; store(body);
      if (!save) return;
      clearTimeout(timer); tries = 0;
      if (text === sent && !busy) { pending = null; fail(false); return; }
      pending = body; timer = setTimeout(push, 800);
    }
    async function push() {
      clearTimeout(timer);
      if (busy || !pending) return;
      busy = true;
      const body = pending, r = await Promise.resolve(save(page, body)).catch(() => ({ ok: false, status: 0 }));
      busy = false;
      if (!r || r.ok || (saved === undefined && [401, 403, 404].includes(r.status))) {
        sent = JSON.stringify(body); tries = 0; fail(false);
        if (pending === body) pending = null; else if (pending) timer = setTimeout(push, 0);
        return;
      }
      if (pending !== body) { timer = setTimeout(push, 0); return; }
      const final = r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
      tries++; if (final || tries > 3) fail(true);
      if (!final) timer = setTimeout(push, Math.min(60 * RETRY, RETRY * 2 ** (tries - 1)));
    }
    addEventListener('online', () => push());
    addEventListener('pagehide', () => { if (pending) Promise.resolve(save(page, pending, { keepalive: true })).catch(() => {}); });
    function flip(mutate) {
      const before = new Map(els().map((c) => [c, c.getBoundingClientRect()]));
      mutate(); apply();
      if (!motion()) return;
      for (const [c, a] of before) {
        if (c.hasAttribute('data-off') || c.classList.contains('lay-drag') || c.classList.contains('lay-sizing')) continue;
        const b = c.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { ...ease('snappy', { duration: 320, easing: 'ease-out' }), composite: 'add' });
      }
    }

    const bars = globalThis.ResizeObserver && new ResizeObserver(() => barH());
    function barH() {
      const h = document.querySelector('.top, header.bar')?.getBoundingClientRect().height || 0;
      document.documentElement.style.setProperty('--bar-h', `${h / rem()}rem`);
      return h;
    }
    const lifted = (e) => { if (gesture && e.cancelable) e.preventDefault(); };
    const quiet = (e) => { if (e.pointerType !== 'mouse') e.preventDefault(); };
    function start() {
      if (opened) { const o = opened; opened = null; el(o)?.dispatchEvent(new Event('layout-close')); }
      const root = document.documentElement, head = document.querySelector('.top, header.bar');
      barH(); if (head) bars?.observe(head);
      root.style.overflowAnchor = 'none';
      grid.addEventListener('touchmove', lifted, { passive: false }); grid.addEventListener('contextmenu', quiet);
      arranging = true; past.clear(); origin.clear(); state = fitted(state); began = snapshot();
      document.body.classList.add('arranging'); btn.setAttribute('aria-pressed', 'true');
      els().forEach((c, i) => c.style.setProperty('--jd', `${-(i * 97) % 500}ms`)); apply();
    }
    function stop() {
      if (gesture) gesture();
      mark(null); state = settled(); arranging = false; began = null; past.clear(); origin.clear();
      document.body.classList.remove('arranging'); btn.setAttribute('aria-pressed', 'false'); apply();
      bars?.disconnect(); grid.removeEventListener('touchmove', lifted); grid.removeEventListener('contextmenu', quiet);
      document.documentElement.style.overflowAnchor = '';
      keep(); if (pending && !busy) push();
      onDone();
    }
    function bare(c) {
      const had = c.querySelectorAll(':scope > .lay-ctl, :scope > .lay-h');
      if (!had.length) return;
      for (const x of had) x.remove();
      c.removeAttribute('tabindex'); c.removeAttribute('aria-roledescription'); c.onkeydown = null; c.onpointerdown = null;
    }
    function controls(c) {
      const id = c.dataset.card, def = byId.get(id);
      if (tiles && !c.querySelector(':scope > .lay-h')) for (const d of EDGES) { const g = Object.assign(document.createElement('div'), { className: `lay-h lh-${d}` }); g.dataset.e = d; c.append(g); sizeDrag(c, g, d); }
      if (c.querySelector(':scope > .lay-ctl')) return;
      const ctl = Object.assign(document.createElement('div'), { className: 'lay-ctl' });
      ctl.innerHTML = `<button type="button" class="lay-eye" title="Hide ${def.title}" aria-label="Hide ${def.title}">${EYE}</button>${!tiles && def.sizes.length > 1 ? `<span class="lay-sizes" role="group" aria-label="Size">${def.sizes.map((s) => `<button type="button" data-s="${s}" aria-pressed="${state.size[id] === s}">${LABEL[s]}</button>`).join('')}</span>` : ''}`;
      ctl.querySelector('.lay-eye').onclick = () => hide(id);
      for (const b of ctl.querySelectorAll('[data-s]')) b.onclick = () => { commit(() => { state = { ...state, size: { ...state.size, [id]: b.dataset.s } }; }); for (const x of ctl.querySelectorAll('[data-s]')) x.setAttribute('aria-pressed', String(x === b)); };
      c.prepend(ctl);
      c.tabIndex = 0; c.setAttribute('aria-roledescription', 'movable card');
      c.onkeydown = (e) => {
        if (!arranging || e.target !== c) return;
        const dx = { ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0, dy = { ArrowUp: -1, ArrowDown: 1 }[e.key] || 0;
        if (tiles && (dx || dy)) {
          e.preventDefault();
          if (!e.shiftKey) step(id, dx, dy);
          else {
            const p = spotOf(id), from = [p.w, p.h], to = snap(def.sizes, p.w + dx, p.h + dy, isWide() ? COLS - p.c : cols, MAXH, minW(id));
            if (to && to.join() !== from.join()) commit(() => { const at = resize(state.pos[id], from, to, cols); if (at[3] !== state.pos[id][3]) freed(id); state.pos = layoutAt(state.pos, id, at); });
          }
          el(id)?.focus({ preventScroll: true }); el(id)?.scrollIntoView({ block: 'nearest' }); return;
        }
        const k = dx || dy;
        if (k) { e.preventDefault(); move(id, k); c.focus(); } else if (e.key === 'h' || e.key === 'H') hide(id);
      };
      cardDrag(c);
    }
    function move(id, step) {
      const shown = state.order.filter(visible), i = shown.indexOf(id), j = i + step;
      if (j < 0 || j >= shown.length) return;
      commit(() => { const o = state.order; o.splice(o.indexOf(id), 1); o.splice(o.indexOf(shown[j]) + (step > 0 ? 1 : 0), 0, id); });
    }

    function hide(id) {
      const c = el(id); if (!c) return;
      const from = c.getBoundingClientRect(), ghost = motion() ? c.cloneNode(true) : null, held = c.contains(document.activeElement);
      commit(() => { state.hidden.push(id); if (tiles) state.pos = lift(copy(state.pos), live()); });
      onChange();
      const chip = tray.querySelector(`.lay-chip[data-id="${id}"]`);
      if (held) chip?.focus({ preventScroll: true });
      if (!ghost || !chip) return;
      for (const x of ghost.querySelectorAll(':scope > .lay-ctl, :scope > .lay-h')) x.remove();
      Object.assign(ghost.style, { position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: 0, zIndex: 80, pointerEvents: 'none', transformOrigin: '0 0', order: '' });
      ghost.removeAttribute('data-off'); ghost.classList.add('lay-ghost'); document.body.append(ghost);
      chip.style.opacity = '0';
      const to = chip.getBoundingClientRect(), sx = to.width / from.width, sy = to.height / from.height;
      ghost.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${sx}, ${sy})`, opacity: 0 }],
        { duration: 260, easing: 'cubic-bezier(.4, 0, .2, 1)' }).finished.then(() => { ghost.remove(); chip.style.opacity = ''; chip.animate([{ transform: 'scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2, 0, 0, 1)' }); }, () => ghost.remove());
    }
    function show(id, beforeId = null, cell = null) {
      commit(() => {
        state.hidden = state.hidden.filter((x) => x !== id);
        if (tiles) {
          const [, , w, h] = state.pos[id] || [0, 0, ...(UNIT[byId.get(id).size] || UNIT.s)];
          const over = !cell && beforeId && beforeId !== id && state.pos[beforeId];
          const at = cell ? [Math.min(cell.c, COLS - w), cell.r] : over ? [Math.min(over[0], COLS - w), over[1]] : spot(taken(state.pos, state.order.filter((x) => visible(x) && x !== id)), w, h);
          const b = copy(state.pos); delete b[id];
          state.pos = layoutAt(b, id, [at[0], at[1], w, h]);
        }
        if (beforeId && beforeId !== id) { const o = state.order; o.splice(o.indexOf(id), 1); o.splice(o.indexOf(beforeId), 0, id); }
      });
      onChange(); fresh(id);
      const c = el(id); if (!c) return;
      if (!motion()) { c.scrollIntoView({ block: 'nearest' }); return; }
      c.style.opacity = '0';
      c.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      let fired = false;
      const arrive = () => { if (fired) return; fired = true; c.style.opacity = '';
        c.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'scale(1.015)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2, 0, 0, 1)' }); };
      addEventListener('scrollend', arrive, { once: true }); setTimeout(arrive, 380);
    }

    const targetAt = (x, y, self) => {
      for (const n of document.elementsFromPoint(x, y)) { const c = n.closest?.('[data-card]'); if (c && c !== self && grid.contains(c) && !c.hasAttribute('data-off')) return c; }
      return null;
    };
    const swapped = (base, id, o) => {
      const pos = copy(base), a = pos[id], b = pos[o];
      [a[0], a[1], b[0], b[1]] = [b[0], b[1], a[0], a[1]]; a[0] = Math.min(a[0], COLS - a[2]); b[0] = Math.min(b[0], COLS - b[2]);
      return lift(settle(pos, live(), a[1] < b[1] || (a[1] === b[1] && a[0] <= b[0]) ? id : o), live());
    };
    const spotOf = (id) => (isWide() ? { c: state.pos[id][0], r: state.pos[id][1], w: Math.min(state.pos[id][2], cols), h: state.pos[id][3] } : flowed[id] || null);
    function track(e, move, up, lost) {
      const mine = (f) => (ev) => { if (ev.pointerId === e.pointerId) f(ev); }, on = { pointermove: mine(move), pointerup: mine(up), pointercancel: mine(lost) };
      for (const k in on) addEventListener(k, on[k]);
      return () => { for (const k in on) removeEventListener(k, on[k]); };
    }
    function edgeScroll(moved) {
      const zone = 4 * rem(), top = document.querySelector('.top, header.bar')?.getBoundingClientRect().bottom || 0;
      let y = null, raf = 0, at = 0, rest = 0;
      const speed = () => (y == null ? 0 : pull(y, Math.max(0, top), innerHeight, zone) * innerHeight);
      const run = (t) => {
        const v = speed(); raf = 0;
        if (!v) { rest = 0; return; }
        rest += (at ? Math.min(t - at, 100) / 1000 : 0) * v; at = t;
        const by = Math.trunc(rest), was = scrollY; rest -= by;
        if (by) { scrollBy({ top: by, behavior: 'instant' }); if (scrollY !== was) moved(); }
        raf = requestAnimationFrame(run);
      };
      return { to: (v) => { y = v; if (!raf && speed()) { at = 0; raf = requestAnimationFrame(run); } }, stop: () => { cancelAnimationFrame(raf); raf = 0; y = null; } };
    }
    function cardDrag(c) {
      c.onpointerdown = (e) => {
        if (!arranging || e.button > 0 || gesture || e.target.closest('.lay-ctl, .lay-h, a, input, select')) return;
        const id = c.dataset.card, x0 = e.clientX, y0 = e.clientY, touch = e.pointerType !== 'mouse';
        let on = false, grab = null, last = { clientX: x0, clientY: y0 }, before = null, base = null, was = null, at = '', box = null, want = null, hold = 0;
        const edge = edgeScroll(() => moveTo(last));
        const measure = () => { c.style.transform = ''; const r = c.getBoundingClientRect(); box = { x: r.left + scrollX, y: r.top + scrollY }; };
        const land = (mutate) => { flip(mutate); mark(spotOf(id)); measure(); };
        const take = () => {
          on = true; try { c.setPointerCapture(e.pointerId); } catch {} c.classList.add('lay-drag');
          const r = c.getBoundingClientRect(); grab = { x: x0 - r.left, y: y0 - r.top };
          before = snapshot(); base = copy(state.pos); was = kinds(); gesture = () => end(false);
          if (tiles) mark(spotOf(id));
          measure();
        };
        const move = (ev) => {
          last = { clientX: ev.clientX, clientY: ev.clientY };
          if (!on) {
            const far = Math.hypot(ev.clientX - x0, ev.clientY - y0);
            if (touch) { if (far > SLOP) end(false); return; }
            if (far < 6) return;
            take();
          }
          edge.to(ev.clientY); moveTo(last);
        };
        const moveTo = (ev) => {
          if (tiles) {
            const [, , w, h] = base[id];
            if (isWide()) {
              const m = cellAt(ev.clientX - grab.x, ev.clientY - grab.y, Math.min(w, cols), h);
              if (want && Math.abs(m.fc - want[0]) < STICK && Math.abs(m.fr - want[1]) < STICK) m.c = want[0], m.r = want[1];
              const k = `${m.c},${m.r}`;
              if (k !== at) { at = k; want = [m.c, m.r]; land(() => { state.pos = layoutAt(base, id, [m.c, m.r, w, h]); }); }
            } else {
              const o = targetAt(ev.clientX, ev.clientY, c)?.dataset.card;
              if (o && o !== at) { at = o; land(() => { state.pos = swapped(base, id, o); }); }
            }
          } else {
            const t = targetAt(ev.clientX, ev.clientY, c);
            if (t) {
              const r = t.getBoundingClientRect(), after = ev.clientY > r.top + r.height / 2 && ev.clientX > r.left + r.width / 3;
              const o = state.order, to = o.indexOf(t.dataset.card) + (after ? 1 : 0);
              if (o.indexOf(id) !== to && o.indexOf(id) !== to - 1) land(() => { const i = o.indexOf(id); o.splice(i, 1); o.splice(to > i ? to - 1 : to, 0, id); });
            }
          }
          c.style.transform = `translate(${ev.clientX - grab.x - (box.x - scrollX)}px, ${ev.clientY - grab.y - (box.y - scrollY)}px) scale(1.03)`;
        };
        const end = (kept) => {
          off(); clearTimeout(hold); edge.stop();
          if (!on) return;
          if (!kept) flip(() => { state = before; });
          on = false; gesture = null; mark(null);
          const from = c.getBoundingClientRect(); c.classList.remove('lay-drag'); c.style.transform = '';
          const to = c.getBoundingClientRect();
          if (motion()) c.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(1.03)` }, { transform: 'none' }], ease('snappy', { duration: 260, easing: 'ease-out' }));
          if (kept && full(before) !== full(state)) { past.add(before); paintTray(); }
          keep(); resized(was);
        };
        const off = track(e, move, () => end(true), () => end(false));
        if (touch) hold = setTimeout(() => { if (!arranging || gesture) return end(false); take(); moveTo(last); }, HOLD);
      };
    }
    function sizeDrag(c, g, d) {
      g.onpointerdown = (e) => {
        if (!arranging || e.button > 0 || gesture) return;
        e.preventDefault(); e.stopPropagation();
        const id = c.dataset.card, def = byId.get(id), before = snapshot(), base = copy(state.pos), wide = isWide();
        const [c0, r0, w0, h0] = base[id], box = c.getBoundingClientRect(), m = cellAt(0, 0), x0 = e.clientX, y0 = e.clientY, sx = scrollX, sy = scrollY;
        const first = wide ? [w0, h0] : [flowed[id]?.w ?? Math.min(w0, cols), flowed[id]?.h ?? h0], from = first.join();
        const E = d.includes('e') ? 1 : d.includes('w') ? -1 : 0, S = d.includes('s') ? 1 : d.includes('n') ? -1 : 0;
        const maxW = wide ? (E < 0 ? c0 + w0 : COLS - c0) : cols, maxH = wide && S < 0 ? Math.min(MAXH, r0 + h0) : MAXH;
        const lo = { w: m.cw * 0.6, h: m.rh * 0.6 };
        let cur = from, last = null;
        const edge = edgeScroll(() => moveTo(last));
        c.classList.add('lay-sizing'); document.documentElement.dataset.sizing = d;
        const frame = Object.assign(document.createElement('div'), { className: 'lay-pull' }); document.body.append(frame);
        const moveTo = (ev) => {
          const dx = E * (ev.clientX - x0 + scrollX - sx), dy = S * (ev.clientY - y0 + scrollY - sy);
          const W = Math.max(lo.w, box.width + dx), H = Math.max(lo.h, box.height + dy);
          frame.style.transform = `translate(${(E < 0 ? box.right - W : box.left) + sx}px, ${(S < 0 ? box.bottom - H : box.top) + sy}px)`;
          frame.style.width = `${W}px`; frame.style.height = `${H}px`;
          const fw = (W + m.gap) / (m.cw + m.gap), fh = (H + m.rgap) / (m.rh + m.rgap), to = snap(def.sizes, fw, fh, maxW, maxH, minW(id));
          if (!to || to.join() === cur) return;
          const [cw, ch] = cur.split(',').map(Number), far = (x, y) => Math.hypot(x - fw, y - fh);
          if (far(cw, ch) - far(...to) < STICK - 0.5) return;
          cur = to.join();
          const [w, h] = to, was = kinds(), p = wide ? [E < 0 ? c0 + w0 - w : c0, S < 0 ? r0 + h0 - h : r0, w, h] : resize(base[id], first, to, cols);
          flip(() => { state = { ...snapshot(), tall: before.tall, pos: layoutAt(base, id, p) }; if (p[3] !== h0) freed(id); });
          resized(was);
        };
        const end = (kept) => {
          off(); edge.stop();
          if (!kept) { const was = kinds(); flip(() => { state = before; }); resized(was); }
          gesture = null; frame.remove(); c.classList.remove('lay-sizing'); delete document.documentElement.dataset.sizing;
          if (kept && full(before) !== full(state)) { past.add(before); paintTray(); }
          keep();
        };
        gesture = () => end(false);
        const off = track(e, (ev) => { last = { clientX: ev.clientX, clientY: ev.clientY }; edge.to(ev.clientY); moveTo(last); }, () => end(true), () => end(false));
      };
    }
    function chipDrag(chip) {
      let dragged = false;
      chip.onclick = (e) => { if (dragged) return; const id = chip.dataset.id; show(id); if (!e.detail) el(id)?.focus({ preventScroll: true }); };
      chip.onpointerdown = (e) => {
        if (e.button > 0) return;
        const id = chip.dataset.id, x0 = e.clientX, y0 = e.clientY;
        let ghost = null; dragged = false;
        const moveTo = (ev) => {
          if (!ghost) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; dragged = true; ghost = chip.cloneNode(true); ghost.classList.add('lay-chip-drag'); document.body.append(ghost); }
          ghost.style.transform = `translate(${ev.clientX - 20}px, ${ev.clientY - 16}px)`;
        };
        const end = (ev) => {
          off();
          if (!ghost) return;
          ghost.remove();
          if (ev.type !== 'pointerup') return;
          const t = targetAt(ev.clientX, ev.clientY, null);
          const on = grid.contains(document.elementFromPoint(ev.clientX, ev.clientY));
          if (tiles && on && isWide()) { const [, , w, h] = state.pos[id] || UNIT.s; show(id, null, cellAt(ev.clientX - 20, ev.clientY - 20, w, h)); }
          else if (t || on) show(id, t?.dataset.card || null);
        };
        const off = track(e, moveTo, end, end);
      };
    }

    const ready = Promise.race([(load?.() || Promise.resolve(null)).then((all) => {
      if (!all?.[page] || edited || arranging) return;
      const next = norm(all[page]);
      if (JSON.stringify(next) === JSON.stringify(state)) return;
      const back = state.hidden.filter((id) => !next.hidden.includes(id)), changed = state.hidden.join() !== next.hidden.join();
      state = next; const body = whole(state, BASE), l = local.read(); sent = JSON.stringify(body); l[page] = body; local.write(l); apply();
      if (changed) onChange();
      for (const id of back) onShow(id);
    }).catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]);

    apply();
    return {
      apply,
      ready,
      visible,
      size,
      past: (ids, y) => { if (!tiles || pinned || !room().row) return []; const at = drawnAt(state.pos, ids.filter((id) => byId.has(id))), top = grid.getBoundingClientRect().top; return Object.keys(at).filter((id) => top + at[id].r * room().row >= y); },
      hidden: () => [...state.hidden],
      arranging: () => arranging && !showing,
      fit: fitTo,
      open: (id) => { if (arranging || opened === id) return; const was = opened; opened = id; fill(); if (was && id) el(was)?.dispatchEvent(new Event('layout-close')); },
      opened: () => opened,
      extra: (list) => {
        if (list.join() === extra.join()) return;
        const body = whole(settled(), BASE), plain = BASE, was = began && whole(settled(began), BASE);
        past.map((s) => whole(settled(s), plain));
        extra = list; cards = pageCards(page, extra); byId = new Map(cards.map((c) => [c.id, c]));
        if (opened && !extra.includes(opened)) opened = null;
        BASE = look(norm({})); origin.clear(); state = norm(body);
        if (!pending) sent = JSON.stringify(whole(state, BASE));
        if (arranging) { state = fitted(state); began = fitted(norm(was)); past.map((s) => fitted(norm(s))); }
        apply();
      },
    };
  }

  const account = {
    load: () => PuddleAsk.get('/api/me/layout').then((r) => r.data),
    save: (page, layout, { keepalive = false } = {}) => fetch('/api/me/layout', { method: 'POST', keepalive, headers: { 'content-type': 'application/json', 'x-puddle': '1' }, body: JSON.stringify({ page, layout }) }),
  };

  globalThis.Layout = { PAGES, SIZES, cards: pageCards, normalize, pack, place, settle, flow, arrange, snap, resize, grown, below, steps, pull, look, whole, mount, account };
})();
