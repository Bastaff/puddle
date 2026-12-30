(() => {
  const { esc, pad, clock, big, num } = globalThis.PuddleFmt, HOUR = 36e5, HEAD = 14, LIST = 12;
  const P = {
    clock: '<circle cx="8" cy="8" r="6" fill="none" stroke-width="1.6"/><path d="M8 4.600V8l2.400 1.600" fill="none" stroke-width="1.6"/>',
    coin: '<circle cx="8" cy="8" r="6" fill="none" stroke-width="1.6"/><path d="M10 6.300c-.4-.7-1.100-1.100-2-1.100-1.200 0-2 .6-2 1.400 0 1.900 4 .9 4 2.800 0 .8-.8 1.400-2 1.400-.9 0-1.600-.4-2.100-1.100M8 4v8" fill="none" stroke-width="1.2"/>',
    code: '<path d="M5.600 4.200 2 8l3.600 3.800M10.400 4.200 14 8l-3.600 3.800" fill="none" stroke-width="1.8"/>',
    human: '<circle cx="8" cy="4.9" r="3.3"/><path d="M1.9 14.6a6.1 6.1 0 0 1 12.2 0z"/>',
    request: '<rect x="3" y="1.400" width="11" height="3.800" rx="1.900"/><rect x="1.500" y="6.100" width="11" height="3.800" rx="1.900" opacity=".7"/><rect x="3" y="10.800" width="11" height="3.800" rx="1.900" opacity=".45"/>',
    tool: '<rect x="1.2" y="2.2" width="13.6" height="11.6" rx="2.2" opacity=".4"/><path d="m4.200 6 2.400 2-2.400 2" fill="none" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/><rect x="8" y="9.300" width="4" height="1.500" rx=".75"/>',
    sub: '<g transform="scale(1.3333)" stroke-width=".45"><path fill-rule="evenodd" d="M6 .4a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM5.5 2.2h1v1.2h-1zM3.5 3.2h5a2 2 0 0 1 2 2v3.8a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V5.2a2 2 0 0 1 2-2zM4.4 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM7.6 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM.3 6h1v2.2h-1zM10.7 6h1v2.2h-1z"/></g>',
  };
  const ic = (k) => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${P[k]}</svg>`;
  const LEFT = { wait: 'Waiting', away: 'Away', other: 'Other conversations', over: 'Past 5 min', shared: 'Other conversations', auto: 'Not typed' };
  const WORD = { typed: 'Typed', suggestion_accepted: 'Suggestion', command: 'Command', interrupted: 'Interrupted', approved: 'Approved', rejected: 'Rejected', notification: 'Notification', subagent: 'Subagent', host: 'App', sdk: 'SDK', scheduled: 'Scheduled', peer: 'Another agent', coordinator: 'Another agent', other: 'Other', exact: 'Exact', rebuilt: 'Rebuilt', unknown: 'Removed unknown' };
  const PART = { input: 'Input', output: 'Output', read: 'Cache read', write5: 'Cache write 5 m', write1h: 'Cache write 1 h', search: 'Web search', reported: 'Reported' };
  const word = (w) => WORD[w] || String(w || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const few = (n) => (n <= LIST + 1 ? n : LIST);
  const hms = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
  const took = (a, b, ms) => { const s = Math.round(b / 1000) - Math.round(a / 1000); return ms < 950 ? `${(ms / 1000).toFixed(1)} s` : hms(Math.abs(s * 1000 - ms) < 1000 ? s * 1000 : ms); };
  const at = (t) => { const d = new Date(Math.round(t / 1000) * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const money = (v) => (v == null ? '–' : `${v < 0 ? '−' : ''}$${Math.abs(v) >= 1 ? Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.abs(v).toFixed(Math.abs(v) >= 0.01 || !v ? 2 : 4)}`);
  const rate = (v) => `$${+v.toFixed(4)}`;
  const day = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const total = (list, i = null) => list.reduce((a, x) => a + (i == null ? x[1] - x[0] : x[i]), 0);
  const pos = (a, b, from, to) => `left:${((Math.max(a, from) - from) / (to - from) * 100).toFixed(3)}%;width:${((Math.min(b, to) - Math.max(a, from)) / (to - from) * 100).toFixed(3)}%`;
  const inside = (list, a, b) => list.filter((x) => x[1] > a && x[0] < b);
  const cut = (list, a, b) => inside(list, a, b).map((x) => { const p = Math.max(x[0], a), q = Math.min(x[1], b); return [p, q, ...x.slice(2)]; });
  const over = (list, a, b) => cut(list || [], a, b).reduce((n, x) => n + x[1] - x[0], 0);
  const soft = (list, still) => list.flatMap(([a, b, act]) => { const out = []; let x = a; for (const [p, q] of cut(still || [], a, b)) { if (p > x) out.push([x, p, act]); out.push([p, q, act, 0.75]); x = q; } if (x < b) out.push([x, b, act]); return out; });
  const counted = (list, a, b) => inside(list, a, b).reduce((n, x) => n + x[2] * (Math.min(x[1], b) - Math.max(x[0], a)) / (x[1] - x[0]), 0);

  function near(list, counts) {
    const out = [];
    for (const [a, b] of list) { const last = out.at(-1), n = counted(counts, a, b); if (last && a - last.b < 1000) Object.assign(last, { b, own: last.own + b - a, n: last.n + n }); else out.push({ a, b, own: b - a, n }); }
    return out;
  }

  function mount(el, o) {
    const S = { el, o, tab: 'time', open: new Set(), all: new Set(), data: new Map(), alive: true, seq: 0 };
    const id = (q) => JSON.stringify(q);
    const get = (q) => { const k = id(q), e = S.data.get(k); if (!e || (e.d === undefined && !e.p && !e.due)) load(q); return e?.d; };
    function load(q) {
      const k = id(q), e = S.data.get(k) || S.data.set(k, { q, d: undefined, p: null }).get(k);
      if (e.p) return e.p;
      e.due?.(); e.due = null;
      e.p = Promise.resolve().then(() => o.ask({ ...q, tries: e.fails })).then((d) => { e.d = d ?? null; e.fails = 0; }, (why) => {
        if (why?.status === 404) { e.d ??= null; return; }
        e.fails = (e.fails || 0) + 1;
        if (S.alive) e.due = PuddleAsk.later(() => { e.due = null; if (S.alive && el.isConnected) load(q); }, PuddleAsk.wait(e.fails - 1));
      }).then(() => { e.p = null; if (S.alive && el.isConnected) paint(); });
      return e.p;
    }
    const tr = (key, cls, inner, { btn = true, say = '', style = '' } = {}) => `<${btn ? 'button type="button"' : 'div'} class="wy-r ${cls}"${btn ? ` data-open="${esc(key)}" aria-expanded="${S.open.has(key)}"` : ''}${say ? ` aria-label="${esc(say)}"` : ''}${style ? ` style="${style}"` : ''}>${inner}</${btn ? 'button' : 'div'}>`;
    const nums = (a, h) => `<b>${a > 0 ? `<span class="ag">${ic('sub')}${hms(a)}</span>` : ''}${h > 0 ? `<span class="hm">${ic('human')}${hms(h)}</span>` : ''}</b>`;
    const chip = (icon, label, value, cls = '', tone = '') => `<span class="wy-c ${cls}"${tone ? ` style="--k:${tone}"` : ''}>${icon ? ic(icon) : ''}<b>${esc(value)}</b><small>${esc(label)}</small></span>`;
    const facts = (list) => `<dl class="wy-f">${list.filter((x) => x[1] != null && x[1] !== '').map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
    const more = (key, n, sum = '') => `<button type="button" class="wy-r more${sum ? ' day' : ''}" data-all="${esc(key)}"><span class="wy-n">+${num(n)}</span>${sum}</button>`;
    const track = (from, to, a, h, dash, ticks) => `<span class="wy-t" style="--n:${ticks}">${h.map((x) => `<i class="h" style="${pos(x[0], x[1], from, to)}${x[3] != null ? `;opacity:${x[3]}` : ''}"></i>`).join('')}${a.map((x) => `<i class="a" style="${pos(x[0], x[1], from, to)}${x[3] != null ? `;opacity:${x[3]}` : ''}"></i>`).join('')}${dash.map((x) => `<i class="n${x[2] === 'wait' ? ' a' : ' h'}" style="${pos(x[0], x[1], from, to)}"></i>`).join('')}</span>`;

    const NAME = { request: 'request', side: 'request', tool: 'tool' };
    const nameOf = (x) => (x.kind === 'prompt' || x.kind === 'decision' ? word(x.word) : x.kind === 'interrupt' ? 'Interrupted' : x.kind === 'turn' ? 'Turn' : x.name || word(x.kind));
    const iconOf = (x) => (x.kind === 'prompt' || x.kind === 'decision' || x.kind === 'interrupt' ? 'human' : NAME[x.kind] || 'sub');
    function record(x, key) {
      const k = `${key}|r${x.id}`, on = S.open.has(k), span = x.spans[0], ms = span ? x.spans.reduce((a, s) => a + s[1] - s[0], 0) : 0;
      let out = tr(k, `rec${x.kind === 'prompt' && !x.counted && x.word !== 'command' ? ' off' : ''}`, `<time>${at(span ? span[0] : x.at)}</time>${ic(x.sub ? 'sub' : iconOf(x))}<span class="wy-n">${esc(nameOf(x))}</span><b>${ms ? took(span[0], x.spans.at(-1)[1], ms) : ''}</b>`);
      if (on) out += facts([['Start', at(span ? span[0] : x.at)], ['End', at(span ? x.spans.at(-1)[1] : x.at)], ['Duration', ms ? took(span[0], x.spans.at(-1)[1], ms) : null], ['Waited', x.wait ? hms(x.wait) : null], ['Agent', x.title], ['Input', x.input ? num(x.input) : null], ['Output', x.output ? num(x.output) : null], ['Cache read', x.read ? num(x.read) : null], ['Cache write', x.written ? num(x.written) : null], ['Cost', x.cost != null ? money(x.cost) : null], ['Failed', x.failed ? 'Yes' : null]]);
      return out;
    }
    const isWork = (x) => x.kind === 'request' || x.kind === 'side' || x.kind === 'tool' || x.kind === 'turn';
    function actWord(recs, t) {
      const x = recs.find((r) => r.act === t && !isWork(r)) || recs.find((r) => r.act === t);
      return !x ? '' : x.kind === 'tool' ? 'Answered' : x.kind === 'interrupt' ? 'Interrupted' : word(x.word);
    }

    function hourRows(from, to, key) {
      const d = get({ part: 'time', at: from, until: to });
      if (d === undefined) return '<div class="wy-r wait"></div>';
      if (!d) return '';
      const recs = d.records || [], work = recs.filter(isWork), spans = cut(d.spans, from, to), human = cut(d.human, from, to), left = cut(d.left, from, to);
      const lanes = [['human', soft(human, d.still), left.filter((x) => x[2] !== 'wait'), 'h'], ['request', work.filter((x) => x.kind !== 'tool' && !x.sub).flatMap((x) => x.spans), [], 'a'], ['tool', work.filter((x) => x.kind === 'tool' && !x.sub).flatMap((x) => x.spans), left.filter((x) => x[2] === 'wait'), 'a'], ['sub', work.filter((x) => x.sub).flatMap((x) => x.spans), [], 'a']]
        .map(([icon, on, off, c]) => [icon, cut(on, from, to), off, c]).filter(([, on, off]) => on.length || off.length);
      const axis = `<div class="wy-x"><div class="wy-l ticks"><span></span><span class="wy-t">${[0, 10, 20, 30, 40, 50].map((m) => `<em style="left:${(m / 60 * 100).toFixed(2)}%">${hm(from + m * 60_000)}</em>`).join('')}</span></div>${lanes.map(([icon, on, off, c]) => `<div class="wy-l ${c}">${ic(icon)}<span class="wy-t" style="--n:6">${on.map((x) => `<i class="${c}" style="${pos(x[0], x[1], from, to)}${x[3] != null ? `;opacity:${x[3]}` : ''}"></i>`).join('')}${off.map((x) => `<i class="n ${c}" style="${pos(x[0], x[1], from, to)}"></i>`).join('')}</span></div>`).join('')}</div>`;
      const items = [
        ...near(spans, d.spans).map(({ a, b, own, n }) => ({ a, b, k: `a${a}`, cls: 'a', icon: 'sub', name: 'Agents', ms: n, lost: own - n, recs: work.filter((x) => x.spans.some((s) => s[1] > a && s[0] < b)).sort((x, y) => x.spans[0][0] - y.spans[0][0]) })),
        ...human.map(([a, b, act]) => ({ a, b, k: `h${a}`, cls: 'h', icon: 'human', name: actWord(recs, act), ms: b - a, still: over(d.still, a, b), recs: recs.filter((x) => x.act === act) })),
        ...left.map(([a, b, why]) => ({ a, b, k: `n${why}${a}`, cls: `off ${why === 'wait' ? 'a' : 'h'}`, icon: why === 'wait' ? 'sub' : 'human', name: LEFT[why], ms: b - a, recs: why === 'wait' ? recs.filter((x) => x.kind === 'tool' && x.at >= a && x.at - (x.ms || 0) - (x.wait || 0) <= b) : [] })),
        ...d.auto.filter(([t]) => t >= from && t < to).map(([t, w]) => ({ a: t, b: t, k: `p${t}`, cls: 'off h', icon: 'human', name: word(w), ms: 0, recs: recs.filter((x) => x.kind === 'prompt' && x.at === t) })),
      ].sort((x, y) => x.a - y.a || x.b - y.b);
      const full = S.all.has(key), shown = full ? items : items.slice(0, few(items.length)), rest = items.slice(shown.length);
      const list = shown.map((x) => {
        const k = `${key}|${x.k}`, on = S.open.has(k), ra = S.all.has(k), rs = x.recs, vis = ra ? rs : rs.slice(0, few(rs.length));
        const part = x.lost >= 1000 ? `<small class="wy-o">${hms(x.lost)}</small>` : '';
        return tr(k, `iv ${x.cls}`, `<time>${at(x.a)}</time>${ic(x.icon)}<span class="wy-n">${esc(x.name)}</span>${part}<b>${x.ms ? took(x.a, x.b, x.ms) : ''}</b>`)
          + (on ? `<div class="wy-in">${facts([['Start', at(x.a)], ['End', at(x.b)], [x.cls.startsWith('off') ? 'Not counted' : 'Counted', x.ms ? took(x.a, x.b, x.ms) : null], ['Not touching', x.still >= 1000 ? hms(x.still) : null], [LEFT.shared, part ? hms(x.lost) : null]])}${vis.map((r) => record(r, k)).join('')}${rs.length > vis.length ? more(k, rs.length - vis.length) : ''}</div>` : '');
      }).join('');
      return `<div class="wy-in">${axis}${list}${rest.length ? more(key, rest.length, nums(rest.reduce((n, x) => n + (x.cls === 'a' ? x.ms : 0), 0), rest.reduce((n, x) => n + (x.cls === 'h' ? x.ms : 0), 0))) : ''}</div>`;
    }

    function dayRows(from, to) {
      const d = get({ part: 'time', at: from, until: to });
      if (d === undefined) return '<div class="wy-r wait"></div>';
      if (!d) return '';
      let out = '';
      for (let h = from; h < to; h += HOUR) {
        const e = Math.min(h + HOUR, to), a = cut(d.spans, h, e), m = cut(d.human, h, e), n = cut(d.left, h, e), auto = d.auto.filter(([t]) => t >= h && t < e).length;
        if (!a.length && !m.length && !n.length && !auto) continue;
        const key = `h${h}`, on = S.open.has(key), ams = counted(d.spans, h, e), hms2 = total(m);
        out += tr(key, 'hour', `<time>${hm(h)}</time>${track(h, h + HOUR, a, soft(m, d.still), n, 6)}${nums(ams, hms2)}`, { say: `${hm(h)}, ${hms(ams)} agents, ${hms(hms2)} human` });
        if (on) out += hourRows(h, e, key);
      }
      return out;
    }

    function timeBody(d) {
      const W = globalThis.PuddleWhen, days = [], now = Date.now();
      for (let t = W.midnight(d.from); t < Math.min(d.to, now); t = W.addDays(t, 1)) {
        const e = W.addDays(t, 1), qs = d.qs.filter((q) => q[0] >= t && q[0] < e);
        if (qs.some((q) => q[1] || q[2] || q[3] || q[4])) days.push([t, e, qs]);
      }
      if (o.range === '1d') return days.map(([t, e]) => dayRows(t, e)).join('');
      const full = S.all.has('days'), shown = full ? days : days.slice(-HEAD), rest = days.slice(0, days.length - shown.length);
      return (rest.length ? more('days', rest.length, nums(rest.reduce((a, x) => a + total(x[2], 1), 0), rest.reduce((a, x) => a + total(x[2], 2), 0))) : '') + shown.map(([t, e, qs]) => {
        const key = `d${t}`, Q = 9e5, cell = (i) => qs.filter((q) => q[i] > 0).map((q) => [q[0], q[0] + Q, 0, (0.3 + 0.7 * Math.min(1, q[i] / Q)).toFixed(2)]), a = total(qs, 1), h = total(qs, 2);
        return tr(key, 'day', `<time>${esc(day(t))}</time>${track(t, e, cell(1), cell(2), [], 8)}${nums(a, h)}`, { say: `${day(t)}, ${hms(a)} agents, ${hms(h)} human` }) + (S.open.has(key) ? `<div class="wy-in">${dayRows(t, e)}</div>` : '');
      }).join('');
    }

    function costBody(d) {
      const one = (r, i) => {
        const key = `m${i}`, on = S.open.has(key), marks = [r.fast ? 'Fast' : '', r.long ? 'Long context' : '', r.tier && r.tier !== 'standard' ? r.tier : ''].filter(Boolean);
        return tr(key, 'cost', `${ic('request')}<span class="wy-n">${esc(r.model || 'Unknown')}</span>${marks.map((x) => `<em>${esc(x)}</em>`).join('')}<small>×${num(r.n)}</small><b>${money(r.cost)}</b>`)
          + (on ? `<div class="wy-in"><div class="wy-g"><small></small><small>Tokens</small><small>$ / M</small><small>Cost</small>${r.parts.map((p) => `<span>${PART[p.kind]}</span><span>${p.tokens == null ? '' : num(p.tokens)}</span><span>${p.rate == null ? '' : rate(p.kind === 'search' ? p.rate * 1e6 : p.rate)}</span><b>${money(p.cost)}</b>`).join('')}</div>${r.from ? facts([['Price from', new Date(r.from).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })]]) : ''}</div>` : '');
      };
      return d.rows.map(one).join('') + (d.side ? tr('', 'cost', `${ic('request')}<span class="wy-n">Side requests</span><small>×${num(d.side.n)}</small><b>${money(d.side.cost)}</b>`, { btn: false }) : '') + (d.none ? tr('', 'cost off', `${ic('request')}<span class="wy-n">No price</span><small>×${num(d.none.n)}</small><b>–</b>`, { btn: false }) : '');
    }

    function codeBody(d) {
      const top = Math.max(1, ...['exact', 'rebuilt', 'unknown'].map((w) => { const x = d.rows.filter((r) => r.word === w); return total(x.map((r) => [0, r.added + (r.removed || 0)])); }));
      return ['exact', 'rebuilt', 'unknown'].map((w) => {
        const rows = d.rows.filter((r) => r.word === w);
        if (!rows.length) return '';
        const key = `l${w}`, add = rows.reduce((a, r) => a + r.added, 0), rem = rows.reduce((a, r) => a + (r.removed || 0), 0), vis = S.all.has(key) ? rows : rows.slice(-few(rows.length));
        const pm = (a, r) => `<b class="pm"><span class="ad">+${num(a)}</span><span class="rm">${w === 'unknown' ? '−?' : `−${num(r)}`}</span></b>`;
        return tr(key, `code${w === 'unknown' ? ' off' : ''}`, `<span class="wy-w ${w}"><i class="ad" style="width:${(add / top * 100).toFixed(2)}%"></i><i class="rm" style="width:${(rem / top * 100).toFixed(2)}%"></i></span><span class="wy-n">${WORD[w]}</span><small>×${num(rows.length)}</small>${pm(add, rem)}`)
          + (S.open.has(key) ? `<div class="wy-in">${rows.length > vis.length ? more(key, rows.length - vis.length, pm(total(rows.slice(0, -vis.length).map((r) => [0, r.added])), total(rows.slice(0, -vis.length).map((r) => [0, r.removed || 0])))) : ''}${vis.map((r) => tr('', 'rec', `<time class="long">${esc(day(r.at))} ${at(r.at)}</time><span class="wy-n"></span>${pm(r.added, r.removed || 0)}`, { btn: false })).join('')}</div>` : '');
      }).join('');
    }

    function paint() {
      const T = [['time', 'Time', 'clock'], ['cost', 'Cost', 'coin'], ['code', 'Code', 'code']], d = get({ part: S.tab });
      const a = document.activeElement, keep = a && el.contains(a) ? ['open', 'all', 'tab'].map((k) => [k, a.dataset[k]]).find((x) => x[1] != null) : null;
      const tabs = `<div class="pt" role="group">${T.map(([k, l, i]) => `<button type="button" data-tab="${k}" aria-pressed="${k === S.tab}" aria-label="${l}">${ic(i)}${k === S.tab ? `<span>${l}</span>` : ''}</button>`).join('')}</div>`;
      let chips = '', body = d === undefined ? '<div class="wy-r wait"></div><div class="wy-r wait"></div>' : '';
      if (d && S.tab === 'time') {
        chips = chip('sub', 'Agents', `${clock(d.minutes)} h`, 'a') + chip('human', 'Human', `${clock(d.human)} h`, 'h')
          + [['sub', 'wait', d.left.wait], ['sub', 'shared', d.left.shared], ['human', 'away', d.left.away], ['human', 'other', d.left.other], ['human', 'over', d.left.over]].filter((x) => x[2] >= 1000).map(([i, k, v]) => chip(i, LEFT[k], hms(v), `off ${i === 'sub' ? 'a' : 'h'}`)).join('') + (d.auto ? chip('human', LEFT.auto, `×${num(d.auto)}`, 'off h') : '');
        body = timeBody(d);
      } else if (d && S.tab === 'cost') { chips = chip('', 'Cost', money(d.cost), '', 'var(--gold-2)') + chip('', 'Tokens', big(d.tokens), '', 'var(--s6)'); body = costBody(d); }
      else if (d && S.tab === 'code') { chips = chip('', 'Added', `+${num(d.added)}`, '', 'var(--added)') + chip('', 'Removed', `−${num(d.removed)}`, '', 'var(--removed)'); body = codeBody(d); }
      el.innerHTML = `<div class="wy-h">${tabs}${chips}</div><div class="wy-b">${body || (d === undefined ? '' : '<div class="wy-r none">–</div>')}</div>`;
      if (keep) [...el.querySelectorAll(`[data-${keep[0]}]`)].find((n) => n.dataset[keep[0]] === keep[1])?.focus({ preventScroll: true });
    }
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = e.target.closest('[data-tab]'), m = e.target.closest('[data-all]'), r = e.target.closest('[data-open]');
      if (t) S.tab = t.dataset.tab; else if (m) S.all.add(m.dataset.all); else if (r) { const k = r.dataset.open; S.open.has(k) ? S.open.delete(k) : S.open.add(k); } else return;
      paint();
    });
    paint();
    return { refresh() { for (const e of [...S.data.values()]) { if (e.q.until && e.q.until < Date.now() - HOUR) continue; load(e.q); } }, destroy() { S.alive = false; for (const e of S.data.values()) e.due?.(); } };
  }
  globalThis.PuddleWorkWhy = { mount };
})();
