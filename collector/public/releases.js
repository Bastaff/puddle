(() => {
  const S = (d, fill) => `<svg class="rl-ico" viewBox="0 0 16 16" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${d}</svg>`;
  const I = {
    tag: S('<path d="M1.8 2.6v4.3l6.6 6.6a1 1 0 0 0 1.4 0l3.7-3.7a1 1 0 0 0 0-1.4L6.9 1.8H2.6a.8.8 0 0 0-.8.8z"/><circle cx="5" cy="5" r=".9" fill="currentColor"/>'),
    note: S('<path d="M3 2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8l-4 3v-3H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/>'),
    steps: S('<circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="4"/><circle cx="8" cy="8" r="6.6" stroke-dasharray="2.4 1.8" opacity=".6"/>'),
    people: S('<circle cx="6" cy="5.4" r="2.4"/><path d="M1.6 13.6a4.4 4.4 0 0 1 8.8 0"/><path d="M10.6 3.2a2.4 2.4 0 0 1 0 4.4M12.2 9.6a4.4 4.4 0 0 1 2.2 4"/>'),
    down: S('<path d="M8 2v8.5M4.5 7.2 8 10.7l3.5-3.5M2.5 14h11"/>'),
    plus: S('<path d="M8 3.5v9M3.5 8h9"/>'),
    up: S('<path d="M8 13V3.5M4 7.2 8 3.2l4 4"/>'),
    copy: S('<rect x="5.5" y="5.5" width="8" height="8" rx="2"/><path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>'),
    fix: S('<path d="m3.2 8.4 3 3 6.6-6.8"/>'),
    gh: S('<path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.33.66.07-.52.28-.87.5-1.07-1.77-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0z"/>', 1),
    globe: S('<circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8c1.7 1.8 2.5 3.9 2.5 6.2S9.7 12.4 8 14.2M8 1.8C6.3 3.6 5.5 5.7 5.5 8s.8 4.4 2.5 6.2"/>'),
    scale: S('<path d="M8 2v12M4.5 14h7M3 4.5h10M3 4.5 1.2 9a1.9 1.9 0 0 0 3.6 0zM13 4.5 11.2 9a1.9 1.9 0 0 0 3.6 0z"/>'),
    star: S('<path d="M8 .9l2.15 4.5 4.95.7-3.6 3.45.9 4.9L8 12.1l-4.4 2.35.9-4.9L.9 6.1l4.95-.7z"/>', 1),
    commit: S('<circle cx="8" cy="8" r="2.6"/><path d="M1 8h4.4M10.6 8H15"/>'),
    more: S('<path d="M9.6 2.4h4v4M13.4 2.6 9.2 6.8M6.4 13.6h-4v-4M2.6 13.4l4.2-4.2"/>'),
    less: S('<path d="M13.4 6.6h-4v-4M9.6 6.4l4-4M2.6 9.4h4v4M6.4 9.6l-4 4"/>'),
  };
  const KIND = { new: ['New', I.plus], better: ['Better', I.up], fixed: ['Fixed', I.fix] };
  const OUT = { found: 'Found', decided: 'Decided', built: 'Built', fixed: 'Fixed', dropped: 'Dropped', open: 'Open' };
  const SERIES = [['var(--s1)', '#fff'], ['var(--s3)', '#fff'], ['var(--s7)', '#fff'], ['var(--s5)', '#fff'], ['var(--s4)', '#1f1b16']];
  const BRAND = Object.fromEntries(Object.entries({ React: 'react', Stripe: 'stripe', PostgreSQL: 'postgresql', 'Google Cloud': 'google-cloud', Terraform: 'terraform', 'Apache Airflow': 'apache-airflow', 'Google BigQuery': 'google-bigquery', 'Node.js': 'node-js', SQLite: 'sqlite', Homebrew: 'homebrew', Tauri: 'tauri', 'React Native': 'react', Postgres: 'postgresql', Node: 'node-js', NodeJS: 'node-js', GCP: 'google-cloud', BigQuery: 'google-bigquery', Airflow: 'apache-airflow' }).map(([k, v]) => [k.toLowerCase(), v]));
  const techPic = (b) => { const k = BRAND[b.toLowerCase()]; return k ? `<img src="/brands/${k}.png?v=2" alt="${esc(b)}" loading="lazy" decoding="async">` : `<b>${esc(b.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?')}</b>`; };
  const LANG = ['var(--s1)', 'var(--s4)', 'var(--s3)', 'var(--s7)'];
  const VIS = 3, NMAX = 3, FACES = 3;
  const { esc, initial } = globalThis.PuddleFmt;
  const hash = (s) => { let h = 0x811c9dc5; for (const ch of String(s ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
  const told = (o) => { const f = new Intl.DateTimeFormat('en', o); return (d) => (Number.isNaN(d.getTime()) ? 'Invalid Date' : f.format(d)); };
  const DAY = told({ day: 'numeric', month: 'short' }), MONTH = told({ month: 'short' }), TIME = told({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  const dayName = (d) => DAY(new Date(`${d}T12:00`));
  const monthOf = (d) => (d ? MONTH(new Date(`${d}T12:00`)) : '');
  const when = (at) => TIME(new Date(at));
  const first = (n) => String(n || '?').trim().split(/\s+/)[0];
  const tone = (c) => (/^[a-z]{2,12}$/.test(c || '') ? `--c:var(--pc-${c});--on:var(--pc-${c}-on)` : '--c:var(--muted);--on:#fff');
  const nf = (v) => Number(v).toLocaleString('en');
  const still = () => globalThis.Motion?.any?.() === false || matchMedia('(prefers-reduced-motion: reduce)').matches;

  const av = (who, extra = '') => (who ? `<i class="rl-av" data-who="${esc(who.key)}" style="${tone(who.colour)}" title="${esc(who.name)}">${esc(initial(first(who.name)))}${globalThis.PuddleColour?.face?.(who) || ''}${extra}</i>` : '');
  const faces = (who, cls = 'rl-fc', all = who.length) => (who.length ? `<span class="${cls}">${who.slice(0, FACES).map((p) => av(p)).join('')}${all > FACES ? `<i class="rl-av rl-av-more" title="${esc(who.slice(FACES).map((p) => p.name).join(', '))}">+${all - FACES}</i>` : ''}</span>` : '');
  const kind = (k) => `<b class="rl-k rl-k-${esc(k)}" title="${KIND[k]?.[0] || ''}">${KIND[k]?.[1] || ''}</b>`;
  const mark = (pj, more = '') => (pj.about.icon ? `<img src="${esc(pj.about.icon)}" alt=""${more}>` : esc(initial(pj.name || '?')));

  const count = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)));
  function facts(a) {
    if (!a || typeof a !== 'object') return { langs: [], soft: [] };
    const hid = a.github?.private === true, gh = a.github && typeof a.github === 'object' && !hid ? a.github : {};
    const raw = typeof a.site === 'string' && !(hid && /^(https?:\/\/)?(www\.)?github\.com\//i.test(a.site.trim())) ? a.site.trim() : '', site = /^https?:\/\/[^\s"]+$/.test(raw) ? raw : /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(raw) ? `https://${raw}` : null;
    const langs = (Array.isArray(a.langs) ? a.langs : []).map((l) => (Array.isArray(l) ? l : [l?.name, l?.percent])).filter(([n, v]) => n && Number(v) > 0).map(([n, v]) => [String(n), Math.round(Number(v))]);
    const owner = typeof gh.owner === 'string' && gh.owner ? gh.owner : null, repo = typeof gh.repo === 'string' && gh.repo ? gh.repo : null;
    const ours = (x) => (typeof x === 'string' && /^\/(?!\/)[\w@/.-]+$/.test(x) ? x : null), pic = (x) => (x && typeof x === 'object' ? { src: ours(x.src), small: ours(x.small), poster: ours(x.poster), w: count(x.w), h: count(x.h) } : { src: ours(x) });
    const icon = ours(a.iconSmall?.src) || [a.icon, a.mark].map(pic).map((x) => x.small || x.src).find(Boolean) || null;
    const meta = Array.isArray(a.shotsMeta) ? a.shotsMeta : [];
    const shots = (Array.isArray(a.shots) ? a.shots : []).map((x, k) => { const m = meta[k], p = pic(x); return m && typeof m === 'object' ? { ...p, w: count(m.w), h: count(m.h), nw: count(m.from?.w), nh: count(m.from?.h), poster: ours(m.anim) ? ours(m.poster) || p.src : p.poster, src: ours(m.anim) || p.src } : p; }).filter((x) => x.src).slice(0, 3);
    return { shots, what: typeof a.what === 'string' && a.what.trim() ? a.what.trim() : null, site, host: site ? site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : null, licence: typeof a.licence === 'string' && a.licence ? a.licence : null,
      langs, soft: Array.isArray(a.soft) ? a.soft.filter((x) => typeof x === 'string') : [], owner, repo, stars: count(gh.stars), downloads: count(gh.downloads), releases: count(gh.releases), commits: count(a.commits), icon };
  }

  function normal(input) {
    if (input && Array.isArray(input.projects)) return { reports: [{ who: null, report: input }], about: {} };
    const people = new Map((input?.people || []).map((p) => [p.key, p]));
    return { reports: (input?.reports || []).map((x) => ({ who: x.who || people.get(x.key) || null, report: x.report })), about: input?.about || {}, range: input?.range || null };
  }

  const HEAD = 12, LINES = 60, ROWS = 60, MOST = 400, ROWN = 12;
  const noteN = (r) => r.nn ?? r.notes.length, ripN = (r) => r.rn ?? r.ripples.length, plus = (l) => l.reduce((x, y) => x + y, 0);
  function take(r, e, who) {
    r.notes.push(...(e?.notes || []).map((n) => ({ ...n, who: who.get(n.who) || null }))); r.ripples.push(...(e?.ripples || []).map((y) => ({ ...y, who: who.get(y.who) || null })));
    if (!r.got) r.who = (e?.who || []).map((k) => who.get(k)).filter(Boolean);
    r.next = e?.next || null; r.got = true;
    return r;
  }
  const relOf = (w, who) => { const nn = plus(w.n), r = { tag: w.tag, date: w.date, nn, rn: w.r, notes: [], ripples: [], who: [], next: null, got: !(nn + w.r) }; return w.e ? take(r, w.e, who) : r; };
  function indexed(d) {
    const who = new Map((d.people || []).map((p) => [p.key, p]));
    return d.projects.map((p) => ({ name: p.name, about: facts(p.about), people: p.people.map(([k]) => who.get(k)).filter(Boolean), rels: p.rels.map((r) => relOf(r, who)), sum: p, next: p.next, url: d.url, who }));
  }
  const part = (url, what, q) => { const [p, s = ''] = url.split('?'), u = new URLSearchParams(s); for (const [k, v] of q) u.append(k, v); return `${p.replace(/\/index$/, `/${what}`)}?${u}`; };
  function heads(pj) {
    const rels = pj.wants.splice(0, ROWS), done = (d) => { for (const r of rels) { take(r, d?.rels.find((x) => x.tag === (r.tag || '')), pj.who); r.busy = null; } };
    if (pj.wants.length) heads(pj);
    const p = sure(part(pj.url, 'entries', [['project', pj.name], ...rels.map((r) => ['tag', r.tag || '']), ['limit', HEAD]])).then(done);
    for (const r of rels) r.told(p);
  }
  function want(pj, r, i = 0) {
    if (r.busy || (r.got && (!r.next || i < r.ripples.length))) return r.busy || null;
    if (r.got) return (r.busy = sure(part(pj.url, 'entries', [['project', pj.name], ['tag', r.tag || ''], ['after', r.next], ['limit', Math.min(MOST, i - r.ripples.length + LINES)]])).then((d) => { r.busy = null; take(r, d?.rels[0], pj.who); }));
    r.busy = new Promise((ok) => { r.told = ok; });
    pj.wants ||= []; if (pj.wants.push(r) === 1) queueMicrotask(() => heads(pj));
    return r.busy;
  }
  function older(pj, i = 0) {
    if (pj.busy || !pj.next || i < pj.rels.length) return pj.busy || null;
    return (pj.busy = sure(part(pj.url, 'list', [['project', pj.name], ['after', pj.next], ['limit', Math.min(MOST, i - pj.rels.length + ROWS)]])).then((d) => { pj.busy = null; pj.next = d?.next || null; pj.rels.push(...(d?.rels || []).map((r) => relOf(r, pj.who))); }));
  }
  async function reach(pj, tag) {
    const at = typeof tag === 'function' ? tag : (r) => (r.tag || '') === (tag || '');
    while (pj && !pj.rels.some(at)) { const p = older(pj, pj.rels.length + MOST); if (!p) return null; await p; }
    return pj?.rels.find(at) || null;
  }
  const unseen = (pj) => (pj.next ? Math.max(1, pj.sum.all - pj.rels.length) : 0);

  function merge(input) {
    if (input?.index) return indexed(input);
    const { reports, about } = normal(input), byName = new Map();
    for (const { who, report } of reports) for (const p of report?.projects || []) {
      if (!byName.has(p.name)) byName.set(p.name, { name: p.name, about: facts(p.about || about[p.name]), people: new Map(), rels: new Map() });
      const pj = byName.get(p.name);
      for (const r of p.releases || []) {
        const k = r.tag || '';
        if (!pj.rels.has(k)) pj.rels.set(k, { tag: r.tag || null, date: r.date || null, notes: [], ripples: [], who: new Map() });
        const rel = pj.rels.get(k);
        if (!rel.date && r.date) rel.date = r.date;
        for (const n of r.notes || []) { const had = rel.notes.find((m) => m.text === n.text), mine = [who?.key, { ...n, who }]; if (!had) rel.notes.push({ ...n, who, by: [mine] }); else if (!had.by.some(([k]) => k === who?.key)) had.by.push(mine); }
        for (const x of r.ripples || []) rel.ripples.push({ ...x, who });
        if (who && (r.notes?.length || r.ripples?.length)) { rel.who.set(who.key, who); pj.people.set(who.key, who); }
      }
    }
    return [...byName.values()].map((pj) => ({ ...pj, people: [...pj.people.values()], rels: [...pj.rels.values()].map((r) => ({ ...r, who: [...r.who.values()] })).sort((a, b) => (!b.tag) - (!a.tag) || String(b.date || '').localeCompare(String(a.date || '')) || String(b.tag || '').localeCompare(String(a.tag || ''), 'en', { numeric: true })) }));
  }

  const notesBy = (notes, key) => notes.flatMap((n) => (n.by ? n.by.filter(([k]) => k === key).map((x) => x[1]) : n.who?.key === key ? [n] : []));

  function rippleItems(list, team) {
    const sorted = [...list].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const days = new Set(sorted.map((x) => String(x.at).slice(0, 10))).size > 1, F = globalThis.PuddleFaces;
    let last = '';
    return sorted.map((x) => {
      const day = String(x.at).slice(0, 10), fresh = days && day !== last; last = day;
      const act = F.ACTS.find((a) => a[0] === x.move) || F.ACTS[1];
      const feel = x.mood && F.FEEL.find((f) => f[0] === x.mood);
      const span = x.at ? `${when(x.at)}${x.until ? ` – ${when(x.until)}` : ''}` : '';
      return `<li${fresh ? ` class="rl-day" data-day="${esc(dayName(day))}"` : ''} title="${esc(span)}"><i class="rl-act" title="${esc(act[1])} · ${OUT[x.kind] || ''}">${F.face(act[4], { prop: act[5] })}</i><p>${team ? av(x.who) : ''}${esc(x.text)}${feel ? ` <span class="rl-md" title="${esc(feel[1])}">${F.face(feel[3], { c: feel[4] })}</span>` : ''}${x.rounds > 1 ? ` <small>· ${x.rounds} rounds</small>` : ''}</p></li>`;
    });
  }
  const ripples = (list, team) => `<ul class="rl-rpl">${rippleItems(list, team).join('')}</ul>`;

  const stat = (icon, v, t) => (v == null ? '' : `<li title="${t}">${icon}<b>${nf(v)}</b></li>`);
  function stats(a, tagged) {
    const gh = [stat(I.tag, a.releases, 'Releases'), stat(I.star, a.stars, 'Stars'), stat(I.down, a.downloads, 'Downloads')].filter(Boolean);
    const link = a.owner && a.repo ? `https://github.com/${encodeURIComponent(a.owner)}/${encodeURIComponent(a.repo)}` : null;
    const pill = gh.length ? (a.owner ? `<li class="rl-gh"><${link ? `a href="${esc(link)}" target="_blank" rel="noopener"` : 'span'} title="GitHub"><i class="rl-gh-l">${I.gh}</i><ul>${gh.join('')}</ul></${link ? 'a' : 'span'}></li>` : gh.join('')) : '';
    const html = [stat(I.commit, a.commits, 'Commits'), a.releases == null && tagged ? stat(I.tag, tagged, 'Releases') : '', pill, a.licence ? `<li class="rl-lic" title="Licence">${I.scale}<span>${esc(a.licence)}</span></li>` : ''].join('');
    return html ? `<ul class="rl-st">${html}</ul>` : '';
  }
  const brands = (a) => { const l = a.soft; return l.length ? `<div class="rl-brs">${l.map((b) => `<span class="rl-br" title="${esc(b)}"><i>${techPic(b)}</i></span>`).join('')}</div>` : ''; };
  const langs = (a) => (a.langs.length ? `<div class="rl-lg"><div class="rl-lg-bar">${a.langs.map(([l, v], i) => `<i style="--lc:${l === 'Other' ? 'var(--axis)' : LANG[i % LANG.length]};--w:${v}" title="${esc(l)} · ${v}%"></i>`).join('')}</div><ul>${a.langs.map(([l, v], i) => (l === 'Other' ? '' : `<li style="--lc:${LANG[i % LANG.length]}"><i></i><span>${esc(l)}</span><b>${v}%</b></li>`)).join('')}</ul></div>` : '');
  const www = (a) => (a.site ? `<a class="rl-www" href="${esc(a.site)}" target="_blank" rel="noopener" title="${esc(a.host)}" aria-label="${esc(a.host)}">${I.globe}</a>` : '');
  const owner = (a) => (a.owner ? `<small class="rl-own">${I.gh}<span>${esc(a.owner)}</span></small>` : '');

  function tile(pj, st, ctx) {
    const only = st.only, mine = (x) => !only || x.who?.key === only;
    const rels = pj.rels.map((r) => ({ ...r, notes: only ? notesBy(r.notes, only) : r.notes, ripples: r.ripples.filter(mine) })).filter((r) => r.notes.length || r.ripples.length);
    if (!rels.length) return '';
    const [c, on] = SERIES[ctx.colours.get(pj.name) ?? hash(pj.name) % SERIES.length], latest = rels.find((r) => r.tag);
    let shown = 0;
    const parts = [], folded = new Map();
    for (const r of rels) {
      const hid = Boolean(r.tag) && shown++ >= VIS && !ctx.all;
      const tag = ctx.team && !only, id = ctx.blocks.push({ r, team: tag }) - 1;
      const xp = r.ripples.length ? `<button class="rl-xp" type="button" data-b="${id}" title="Ripples · ${r.ripples.length}" aria-expanded="${ctx.open}">${I.steps}${r.ripples.length}</button>` : '';
      const notes = r.notes.length ? `<ul class="rl-notes">${r.notes.map((n, j) => `<li${j >= NMAX ? ' hidden' : ''}>${tag ? av(n.who, kind(n.kind)) : kind(n.kind)}<p>${esc(n.text)}</p></li>`).join('')}${r.notes.length > NMAX ? `<li class="rl-nmore"><button class="rl-more" type="button">+${r.notes.length - NMAX}</button></li>` : ''}</ul>` : '';
      const html = `<section class="rl-rk${r.tag ? '' : ' rl-next'}${r === latest ? ' rl-latest' : ''}" data-m="${esc(monthOf(r.date))}"${hid ? ' hidden' : ''}><div class="rl-rk-h"><b>${r.tag ? esc(r.tag) : 'Next'}</b>${r === latest ? '<span class="rl-lt">Latest</span>' : ''}${xp}${r.date ? `<time datetime="${esc(r.date)}">${esc(dayName(r.date))}</time>` : ''}</div>${notes}<div class="rl-drw" data-b="${id}"${ctx.open ? '' : ' hidden'}>${ctx.open ? ripples(r.ripples, tag) : ''}</div></section>`;
      if (hid) { const m = monthOf(r.date); if (!folded.has(m)) { folded.set(m, []); parts.push({ fold: m }); } folded.get(m).push(r); }
      parts.push({ html });
    }
    const kinds = (list) => ['new', 'better', 'fixed'].map((k) => { const n = list.filter((x) => x.kind === k).length; return n ? `<span class="rl-kc">${kind(k)}${n}</span>` : ''; }).join('');
    const body = parts.map((x) => (x.fold ? `<button class="rl-mf" type="button" data-m="${esc(x.fold)}"><b>${esc(x.fold)}</b><span class="rl-cm">${I.tag}${folded.get(x.fold).length}</span>${kinds(folded.get(x.fold).flatMap((r) => r.notes))}<i class="rl-mf-go">${I.down}</i></button>` : x.html)).join('');
    const who = ctx.team ? pj.people.filter((p) => !only || p.key === only) : [];
    const a = pj.about;
    return `<article class="card rl-pj${ctx.draft ? ' rl-draft' : ''}" data-pj="${esc(pj.name)}" style="--c:${c};--on:${on}"><header class="rl-hd"><span class="rl-mark">${mark(pj, ' loading="lazy" decoding="async"')}</span><h3>${owner(a)}<b class="rl-ti"><span>${esc(pj.name)}</span>${www(a)}</b></h3>${faces(who, 'rl-who')}${a.what ? `<p class="rl-what">${esc(a.what)}</p>` : ''}</header>`
      + `<div class="rl-bd">${stats(a, rels.filter((r) => r.tag).length)}${brands(a)}${langs(a)}<div class="rl-rels">${body}</div></div></article>`;
  }

  function spread(names) {
    const out = new Map(), taken = new Set();
    for (const n of [...names].sort()) {
      let j = hash(n) % SERIES.length;
      if (taken.size < SERIES.length) while (taken.has(j)) j = (j + 1) % SERIES.length;
      out.set(n, j); taken.add(j);
    }
    return out;
  }

  function filterRow(projects, st, people = null) {
    const tally = new Map((people || []).filter((p) => p.notes || p.rips).map((p) => [p.key, { who: p, notes: p.notes, rips: p.rips }]));
    if (!people)
    for (const pj of projects) for (const r of pj.rels) for (const [k, l] of [['notes', r.notes.flatMap((n) => n.by?.map((x) => x[1]) || [n])], ['rips', r.ripples]]) for (const x of l) if (x.who) { const t = tally.get(x.who.key) || { who: x.who, notes: 0, rips: 0 }; t[k]++; tally.set(x.who.key, t); }
    const list = [...tally.values()].sort((a, b) => b.notes + b.rips - a.notes - a.rips || String(a.who.name).localeCompare(String(b.who.name)));
    if (list.length < 2) return '';
    const on = list.findIndex((x) => x.who.key === st.only); if (on >= PEOPLE) list.unshift(...list.splice(on, 1));
    return `<div class="rl-ppl">${chips(list, st.only)}</div>`;
  }
  const PEOPLE = 24, later = new Map();
  let turn = 0;
  function chips(list, only) {
    const rest = list.slice(PEOPLE), html = list.slice(0, PEOPLE).map(({ who, notes, rips }) => `<button type="button" style="${tone(who.colour)}" data-k="${esc(who.key)}" aria-pressed="${only === who.key}"><span class="nm">${esc(who.name)}</span>${countsOf(notes, rips)}</button>`).join('');
    if (!rest.length) return html;
    later.set(String(++turn), rest);
    return `${html}<button type="button" class="rl-ppl-more" data-more="${turn}"><b>+${nf(rest.length)}</b></button>`;
  }
  addEventListener('click', (e) => {
    const b = e.target.closest?.('.rl-ppl-more'); if (!b) return;
    e.stopPropagation();
    const rest = later.get(b.dataset.more) || [], first = b.previousElementSibling; later.delete(b.dataset.more);
    b.insertAdjacentHTML('beforebegin', chips(rest, null)); b.remove(); first?.nextElementSibling?.focus({ preventScroll: true });
  }, true);

  function rails(root = document) {
    const set = [];
    for (const ul of root.querySelectorAll('.rl-rpl')) {
      if (ul._win) { ul._win.draw(); continue; }
      const acts = ul.querySelectorAll('.rl-act'); if (!acts.length || !ul.offsetParent) continue;
      const top = ul.getBoundingClientRect().top, mid = (a) => { const b = a.getBoundingClientRect(); return b.top + b.height / 2 - top; };
      set.push([ul, mid(acts[0]), mid(acts[acts.length - 1])]);
    }
    for (const [ul, a, b] of set) { ul.style.setProperty('--y1', `${a}px`); ul.style.setProperty('--y2', `${b}px`); }
  }

  const VIEWS = new Set();
  let frame = 0;
  const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; for (const v of VIEWS) v.draw(); }); };
  addEventListener('scroll', soon, { passive: true, capture: true });
  addEventListener('resize', soon);
  const barH = () => document.querySelector('.top, header.bar')?.getBoundingClientRect().height || 0;
  const rowsIn = (space, each, gap) => Math.max(0, Math.floor((space + gap + 0.5) / (each + gap)));
  function slice(sizes, from, to) {
    let y = 0, a = sizes.length, b = -1;
    for (let i = 0; i < sizes.length; i++) { if (y + sizes[i] > from && y < to) { if (i < a) a = i; b = i; } y += sizes[i]; }
    return b < 0 ? (from > y ? [Math.max(0, sizes.length - 1), sizes.length - 1] : [0, Math.min(0, sizes.length - 1)]) : [a, b];
  }
  const AHEAD = 24;
  function endless(host, items, { onAdd = null, onDraw = null, head = () => 0 } = {}) {
    const cs = getComputedStyle(host), base = [parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingBottom) || 0], gap = parseFloat(cs.rowGap) || 0;
    const known = new Map(), nodes = new Map(), v = { host }, sum = (l) => l.reduce((x, y) => x + y, 0);
    let width = 0, seen = false;
    const kindOf = (x) => x.type || '';
    const guess = () => { const sum = {}; for (const x of items) { const h = known.get(x.k); if (h) { const t = (sum[kindOf(x)] ||= [0, 0]); t[0] += h; t[1]++; } } const all = Object.values(sum).reduce((a, t) => [a[0] + t[0], a[1] + t[1]], [0, 0]), row = 2.5 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16); return (x) => known.get(x.k) || (sum[kindOf(x)] ? sum[kindOf(x)][0] / sum[kindOf(x)][1] : all[1] ? all[0] / all[1] : row); };
    const asked = new WeakSet();
    const grip = (box) => {
      if (box.top >= 0) return null;
      const line = head() + 1;
      for (const [k, { node }] of [...nodes].sort((x, y) => (x[1].node.compareDocumentPosition(y[1].node) & 4 ? -1 : 1))) { if (node.getAttribute('data-shut')?.startsWith('p|')) continue; const r = node.getBoundingClientRect(); if (r.bottom > line) return r.top < innerHeight ? { k, y: r.top } : null; }
      return null;
    };
    v.draw = (again = 0, held0 = null) => {
      if (!host.isConnected) { if (seen) v.stop(); return; }
      seen = true;
      const box = host.getBoundingClientRect();
      if (!box.width) return;
      if (Math.abs(box.width - width) > 0.5) { width = box.width; known.clear(); }
      const hold = again ? held0 : grip(box), size = guess(), sizes = items.map(size), gripped = hold ? items.findIndex((x) => x.k === hold.k) : -1, top = gripped < 0 ? -box.top - base[0] : sum(sizes.slice(0, gripped)) - hold.y, [a, b] = slice(sizes, top - innerHeight / 2, top + innerHeight * 1.5);
      const anchor = slice(sizes, top, top + 1)[0], ahead = sum(sizes.slice(0, anchor)), line = top + head();
      let now = slice(sizes, line, line + 1)[0], held = null;
      while (now > 0 && items[now].open === undefined) now--;
      const pin = items[now]?.open && now < a ? now : -1, drawn = [...(pin < 0 ? [] : [pin]), ...Array.from({ length: b - a + 1 }, (_, i) => a + i)], keep = new Set(drawn.map((i) => items[i].k));
      for (const [k, { node }] of nodes) if (!keep.has(k)) { node.remove(); nodes.delete(k); }
      drawn.forEach((i, j) => {
        const x = items[i], had = nodes.get(x.k);
        let n = had?.node;
        if (!had || had.html !== x.html) {
          const t = document.createElement('template'); t.innerHTML = x.html.trim(); n = t.content.firstElementChild;
          if (had) { if (had.node.contains(document.activeElement)) held = n; had.node.remove(); }
          nodes.set(x.k, { node: n, html: x.html }); onAdd?.(n, x);
        }
        if (x.open !== undefined) n.classList.toggle('rl-past', i < now);
        const at = host.children[j];
        if (at !== n) host.insertBefore(n, at || null);
      });
      held?.focus({ preventScroll: true });
      host.style.paddingTop = `${base[0] + sum(sizes.slice(0, a)) - (pin < 0 ? 0 : sizes[pin])}px`; host.style.paddingBottom = `${base[1] + sum(sizes.slice(b + 1))}px`;
      let moved = 0;
      for (const i of drawn) {
        const n = nodes.get(items[i].k).node, h = n.getBoundingClientRect().height + (parseFloat(getComputedStyle(n).marginTop) || 0) + gap;
        known.set(items[i].k, h); if (Math.abs(h - sizes[i]) > 0.5) moved++;
        sizes[i] = h;
      }
      v.range = [a, b];
      const shift = gripped < 0 ? sum(sizes.slice(0, anchor)) - ahead : (nodes.get(hold.k)?.node.getBoundingClientRect().top ?? hold.y) - hold.y;
      if (box.top < 0 && Math.abs(shift) > 0.5) scrollBy({ top: shift, behavior: 'instant' });
      if (moved && again < 4) return v.draw(again + 1, hold);
      for (let i = a; i <= Math.min(b + AHEAD, items.length - 1); i++) { const p = items[i].need?.(); if (p && !asked.has(p)) { asked.add(p); p.then(() => v.again?.()); } }
      onDraw?.(a, b, items.length);
    };
    v.set = (next) => { items = next; v.draw(); };
    v.to = (k, up = false) => {
      const i = items.findIndex((x) => x.k === k); if (i < 0) return;
      for (let n = 0; n < 4; n++) { const size = guess(), y = sum(items.slice(0, i).map(size)), at = host.getBoundingClientRect().top + base[0] + y, want = head(); if (Math.abs(at - want) < 1 || (up && at > want)) break; scrollBy({ top: at - want, behavior: 'instant' }); v.draw(); }
    };
    v.where = () => { const g = grip(host.getBoundingClientRect()); const x = g && items.find((y) => y.k === g.k); return x ? { ...g, pj: x.pj, tag: x.tag } : null; };
    v.at = ({ k, y }) => { v.to(k); const n = nodes.get(k)?.node; if (n) { scrollBy({ top: n.getBoundingClientRect().top - y, behavior: 'instant' }); v.draw(); } };
    v.stop = () => { VIEWS.delete(v); };
    VIEWS.add(v); v.draw();
    return v;
  }

  const WAIT = '<li class="rl-wait" aria-hidden="true"><p></p></li>';
  function longRipples(root, r, pj = null) {
    const ul = root?.querySelector('.rl-rpl'); if (!ul || !r) return;
    ul._win?.stop();
    const items = () => [...rippleItems(r.ripples, false).map((html, i) => ({ k: `${i}`, html })), ...Array.from({ length: r.next ? ripN(r) - r.ripples.length : 0 }, (_, i) => ({ k: `${r.ripples.length + i}`, html: WAIT, need: () => want(pj, r, r.ripples.length + i) }))];
    ul.replaceChildren();
    ul._win = endless(ul, items(), { onDraw: (a, b, n) => {
      const acts = ul.querySelectorAll('.rl-act'), top = ul.getBoundingClientRect().top, mid = (x) => { const q = x.getBoundingClientRect(); return q.top + q.height / 2 - top; };
      if (!acts.length) return;
      ul.style.setProperty('--y1', `${a ? 0 : mid(acts[0])}px`); ul.style.setProperty('--y2', `${b === n - 1 ? mid(acts[acts.length - 1]) : ul.offsetHeight}px`);
    } });
    ul._win.again = () => ul._win.set(items());
  }

  const tipOf = (el, html) => (globalThis.PuddleTips ? globalThis.PuddleTips.hover(el, html) : import('/tips.js').then((t) => t.hover(el, html), () => {}));
  const ptt = (h, big, line, rows = []) => (globalThis.TeamCards ? globalThis.TeamCards.ptt(h, big, line, rows) : `<div class="tt pwt"><div class="pwt-hd"><p class="tt-h">${h}</p>${line ? `<p class="tt-l">${line}</p>` : ''}</div></div>`);
  const actOf = (x) => globalThis.PuddleFaces.ACTS.find((a) => a[0] === x.move) || globalThis.PuddleFaces.ACTS[1], feelOf = (x) => x.mood && globalThis.PuddleFaces.FEEL.find((f) => f[0] === x.mood);
  const countsOf = (notes, rips) => `<b class="rl-n2"><span>${notes ? `${I.note}${nf(notes)}` : ''}</span><span>${rips ? `${I.steps}${nf(rips)}` : ''}</span></b>`;
  const lazily = (o, make) => { let h; return Object.defineProperty(o, 'html', { enumerable: true, get: () => (h ??= make()) }); };
  function timeline(list, { shut = new Set(), team = false, look = null } = {}) {
    const out = [], most = Math.max(1, ...list.flatMap((x) => (x.pj.sum ? [x.pj.sum.most] : x.pj.rels.map((r) => ripN(r) + noteN(r))))), top = Math.max(1, ...list.map((x) => x.rips + x.notes)), F = globalThis.PuddleFaces;
    const lines = (cls) => `<span class="tr">${cls.map((c) => `<span class="${c}"></span>`).join('')}</span>`;
    for (const x of list) {
      const p = `p|${x.pj.name}`, open = !shut.has(p), css = look || colour(x);
      out.push({ k: p, type: 'row', open, html: `<button type="button" class="row project" style="${css}" data-shut="${esc(p)}" aria-expanded="${open}"><span class="rb"><i style="--w:${(x.rips + x.notes) / top}"></i><span class="rl-sq">${mark(x.pj)}</span><span class="nm">${esc(x.pj.name)}</span>${countsOf(x.notes, x.rips)}</span></button>` });
      if (!open) continue;
      const { pj } = x, later = unseen(pj), wait = (end, guide) => `<div class="rl-e rl-wait" style="${css}" aria-hidden="true">${lines([guide])}<span class="rl-ln${end ? ' end' : ''}"></span><p></p></div>`;
      pj.rels.forEach((r, j) => {
        const k = `r|${x.pj.name}|${r.tag || ''}`, last = !later && j === pj.rels.length - 1, some = noteN(r) + ripN(r), on = some > 0 && !shut.has(k), Tag = some ? 'button' : 'div', guide = last ? '' : 'v';
        out.push({ k, type: 'row', pj: pj.name, tag: r.tag || '', ...(r.got || !pj.url ? {} : { need: () => want(pj, r) }), html: `<${Tag}${some ? ` type="button" data-shut="${esc(k)}" aria-expanded="${on}"` : ''} class="row conv${r.tag ? '' : ' rl-todo'}" style="${css}">${lines([last ? 'l' : 't'])}<span class="nd k2${on ? ' on' : ''}">${I.tag}</span><span class="rb"><i style="--w:${some / most}"></i><span class="nm">${esc(r.tag || 'Next')}</span>${r.tag && r.date ? `<time datetime="${esc(r.date)}">${esc(dayName(r.date))}</time>` : ''}${countsOf(noteN(r), ripN(r))}</span></${Tag}>` });
        if (!on) return;
        if (r.nn != null && !r.got) { for (let i = 0; i < some; i++) out.push({ k: i < r.nn ? `${k}|n${i}` : `${k}|s${i - r.nn}`, type: i < r.nn ? 'note' : 'ripple', pj: pj.name, tag: r.tag || '', wait: true, html: wait(i === some - 1, guide) }); return; }
        const total = r.next ? ripN(r) : r.ripples.length;
        const notes = ['new', 'better', 'fixed'].flatMap((q) => r.notes.filter((n) => (KIND[n.kind] ? n.kind : 'new') === q).map((n) => [q, n])), rips = [...r.ripples].sort((a, b) => String(a.at).localeCompare(String(b.at)));
        notes.forEach(([q, n], i) => out.push(lazily({ k: `${k}|n${i}`, type: 'note', pj: pj.name, tag: r.tag || '', n: q }, () => `<div class="rl-e" style="${css}">${lines([guide])}<span class="rl-ln${i === notes.length - 1 && !rips.length ? ' end' : ''}"><i class="rl-k rl-k-${q}" role="img" aria-label="${KIND[q][0]}">${KIND[q][1]}</i></span><p>${team ? av(n.who) : ''}${esc(n.text)}</p></div>`)));
        let was = '';
        rips.forEach((y, i) => {
          const act = actOf(y), feel = feelOf(y), day = String(y.at || '').slice(0, 10), fresh = day !== was; was = day;
          out.push(lazily({ k: `${k}|s${i}`, type: 'ripple', pj: pj.name, tag: r.tag || '', x: y }, () => `<div class="rl-e" style="${css}">${lines([guide])}<span class="rl-ln${i === total - 1 ? ' end' : ''}"><i class="rl-act" role="img" aria-label="${esc(act[1])}">${F.face(act[4], { prop: act[5] })}</i></span><p>${team ? av(y.who) : ''}${esc(y.text)}${feel ? ` <span class="rl-md" role="img" aria-label="${esc(feel[1])}">${F.face(feel[3], { c: feel[4] })}</span>` : ''}</p><span class="rl-at">${fresh && day ? `<b>${esc(dayName(day))}</b>` : ''}${y.at ? `<time datetime="${esc(y.at)}">${esc(String(y.at).slice(11, 16))}</time>` : ''}${y.rounds > 1 ? `<span>${nf(y.rounds)} rounds</span>` : ''}</span></div>`));
        });
        for (let i = rips.length; i < total; i++) out.push({ k: `${k}|s${i}`, type: 'ripple', pj: pj.name, tag: r.tag || '', wait: true, need: () => want(pj, r, i), html: wait(i === total - 1, guide) });
      });
      for (let i = 0; i < later; i++) out.push({ k: `${p}|+${pj.rels.length + i}`, type: 'row', wait: true, need: () => older(pj, pj.rels.length + i), html: `<div class="row conv rl-todo rl-wait" style="${css}" aria-hidden="true">${lines([i === later - 1 ? 'l' : 't'])}<span class="nd k2"></span><span class="rb"></span></div>` });
    }
    return out;
  }
  function expand(host, list, { team = false, to = null, look = null, shut = new Set() } = {}) {
    host.classList.add('tree', 'rl-tree');
    const own = host.closest('.rl-card, .rl-work');
    let was = '';
    const head = () => {
      const top = barH(), big = own?.querySelector(':scope > .cr-big, :scope > .wt-big'), y = top + (big && getComputedStyle(big).position === 'sticky' ? big.getBoundingClientRect().height : 0);
      if (own && was !== `${top}|${y}`) { was = `${top}|${y}`; own.style.setProperty('--rl-top', `${top}px`); own.style.setProperty('--rl-pin', `${y}px`); }
      return y;
    };
    const rows = () => timeline(list, { shut, team, look });
    const v = endless(host, rows(), { head, onAdd: (n, x) => {
      if (x.wait) return;
      if (x.type === 'note') tipOf(n.querySelector('.rl-k'), () => ptt(KIND[x.n][0], '', ''));
      if (x.type !== 'ripple') return;
      const act = actOf(x.x), feel = feelOf(x.x);
      tipOf(n.querySelector('.rl-act'), () => ptt(esc(act[1]), '', OUT[x.x.kind] || ''));
      if (feel) tipOf(n.querySelector('.rl-md'), () => ptt(esc(feel[1]), '', ''));
    } });
    host.onclick = (e) => { const b = e.target.closest('[data-shut]'); if (!b) return; const k = b.dataset.shut; if (shut.has(k)) shut.delete(k); else { v.to(k, true); shut.add(k); } v.redraw(); };
    let due = false;
    v.redraw = () => v.set(rows());
    v.again = () => { if (due) return; due = true; queueMicrotask(() => { due = false; if (host.isConnected) v.redraw(); }); };
    if (to) v.to(to);
    return v;
  }
  const spanOf = (d, list) => {
    const r = d?.range, tags = list.flatMap((x) => (x.pj.sum ? [x.pj.sum.first] : x.pj.rels.filter((y) => y.tag && y.date).map((y) => y.date))), from = [r?.from, ...tags].filter(Boolean).sort()[0];
    return r?.to && from ? Math.round((Date.parse(r.to) - Date.parse(from)) / 864e5) + 1 : 0;
  };
  function byWho(projects, key) {
    if (key == null) return projects;
    const mine = (x) => x.who?.key === key;
    return projects.map((pj) => ({ ...pj, people: pj.people.filter((p) => p.key === key), rels: pj.rels.map((r) => ({ ...r, notes: notesBy(r.notes, key), ripples: r.ripples.filter(mine), who: r.who.filter((p) => p.key === key) })).filter((r) => r.notes.length || r.ripples.length) })).filter((pj) => pj.rels.length);
  }
  function section(host, url, { whole = false, team = false, only = null, to = null, onPick = null } = {}) {
    return Promise.resolve(url ? get(url) : null).then((d) => {
      const projects = d ? merge(d) : [];
      if ((!projects.length && !whole) || !host.isConnected) return null;
      const st = { only: d?.people ? only : null }, sec = document.createElement('section'), colours = spread(projects.map((p) => p.name)), look = !whole && d.people?.[0]?.colour ? tone(d.people[0].colour) : null;
      const show = (at = null) => {
        const list = summary(byWho(projects, st.only), false, colours), n = list.reduce((s, x) => s + x.rel, 0), days = spanOf(d, list), tree = document.createElement(list.length ? 'div' : 'p');
        sec.firstElementChild.hidden = !list.length;
        sec.firstElementChild.innerHTML = `${nf(n)}<span class="pl-u">${n === 1 ? 'release' : 'releases'}</span>${days ? `<span class="wt-per"><b class="wt-pd" aria-pressed="true">${days}D</b></span>` : ''}`;
        st.view?.stop(); sec.lastElementChild.replaceWith(tree);
        if (!list.length) { tree.className = 'cr-nodata'; tree.textContent = 'No data yet'; }
        if (whole && !st.shut) st.shut = new Set(projects.flatMap((p) => (`p|${p.name}` === at ? [] : [`p|${p.name}`, ...p.rels.map((r) => `r|${p.name}|${r.tag || ''}`)])));
        st.view = list.length ? expand(tree, list, { team, to: at, look, shut: st.shut }) : null;
        return st.view;
      };
      sec.className = `card wt-card rl-work${whole ? ' rl-page' : ''}`;
      sec.innerHTML = `<p class="wt-big"></p>${whole ? filterRow(projects, st, d?.index ? d.people : null) : ''}<div></div>`;
      host.classList.add('wtree'); host.replaceChildren(sec);
      const row = sec.querySelector(':scope > .rl-ppl');
      if (row) row.onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        st.only = st.only === b.dataset.k ? null : b.dataset.k;
        for (const x of row.children) x.setAttribute('aria-pressed', String(x.dataset.k === st.only));
        show(); onPick?.(st.only);
      };
      const on = row?.querySelector('[aria-pressed="true"]'); if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
      return show(to);
    });
  }
  const page = (host, url, opts = {}) => section(host, url, { ...opts, whole: true });

  const fades = (root) => { for (const l of root.querySelectorAll('.rl-tile .rl-rels')) l.classList.toggle('more', l.scrollTop + l.clientHeight < l.scrollHeight - 2); };

  function draw(host, st) {
    const ctx = { team: st.opts.team, open: Boolean(st.opts.open), draft: Boolean(st.opts.draft), all: Boolean(st.opts.all), blocks: [], colours: spread(st.projects.map((p) => p.name)) };
    const tiles = st.projects.map((pj) => tile(pj, st, ctx)).join('');
    const head = st.opts.title === false ? '' : `<header class="rl-sec-h"><h2>${esc(st.opts.title || 'Releases')}</h2>${st.opts.period ? `<span class="rl-per">${esc(st.opts.period)}</span>` : ''}</header>`;
    host.innerHTML = `${head}${ctx.team ? filterRow(st.projects, st) : ''}<div class="rl-pjs">${tiles}</div>`;
    st.blocks = ctx.blocks;
    for (const l of host.querySelectorAll('.rl-rels')) l.addEventListener('scroll', () => fades(host), { passive: true });
    requestAnimationFrame(() => { if (ctx.open) rails(host); fades(host); });
  }

  function act(e, host, blocks) {
    const xp = e.target.closest('.rl-xp');
    if (xp) {
      const d = host.querySelector(`.rl-drw[data-b="${xp.dataset.b}"]`), open = xp.getAttribute('aria-expanded') !== 'true', b = blocks[Number(xp.dataset.b)];
      if (open && !d.firstChild && b) d.innerHTML = ripples(b.r.ripples, b.team);
      xp.setAttribute('aria-expanded', String(open)); d.hidden = !open; if (open) rails(d);
      fades(host);
      return true;
    }
    const mf = e.target.closest('.rl-mf');
    if (mf) { for (const r of mf.parentNode.querySelectorAll(`.rl-rk[hidden][data-m="${CSS.escape(mf.dataset.m)}"]`)) r.hidden = false; mf.remove(); fades(host); return true; }
    const more = e.target.closest('.rl-more');
    if (more) { for (const li of more.closest('ul').querySelectorAll('li[hidden]')) li.hidden = false; more.closest('li').remove(); fades(host); return true; }
    return false;
  }

  function mount(host, input, opts = {}) {
    const st = { projects: merge(input), only: null, opts, blocks: [] };
    host.classList.add('rl-sec');
    draw(host, st);
    host.onclick = (e) => {
      if (act(e, host, st.blocks)) return;
      const pp = e.target.closest('.rl-ppl button');
      if (pp) { st.only = st.only === pp.dataset.k ? null : pp.dataset.k; draw(host, st); }
    };
    return { update(next) { st.projects = merge(next); draw(host, st); } };
  }

  const SC = (d) => `<svg class="sc-ico" viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
  const SCI = {
    gh: '<svg class="sc-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.71 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.83-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0z"/></svg>',
    tag: SC('<path d="M1.8 2.6v4.3l6.6 6.6a1 1 0 0 0 1.4 0l3.7-3.7a1 1 0 0 0 0-1.4L6.9 1.8H2.6a.8.8 0 0 0-.8.8z"/><circle cx="4.8" cy="4.8" r=".9"/>'),
    star: SC('<path d="m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/>'),
    down: SC('<path d="M8 2v8.5M4.5 7.2 8 10.7l3.5-3.5M2.5 14h11"/>'),
  };
  function squares(pj, end) {
    const per = new Map(), rels = new Set(pj.rels.filter((r) => r.tag && r.date).map((r) => r.date));
    for (const r of pj.rels) for (const x of r.ripples) { const d = String(x.at).slice(0, 10); per.set(d, (per.get(d) || 0) + 1); }
    const most = Math.max(1, ...per.values()), last = new Date(`${end}T12:00:00`), start = new Date(last), out = [];
    start.setDate(start.getDate() - last.getDay() - 7 * 12);
    for (let k = 0; k < 91; k++) {
      const t = new Date(start); t.setDate(start.getDate() + k);
      const d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`, n = per.get(d) || 0;
      out.push(t > last ? '<i class="fut"></i>' : `<i${rels.has(d) ? ' class="rel"' : ''} style="--a:${n ? 0.3 + 0.7 * n / most : 0.12}" title="${d}${n ? ` · ${n} ripples` : ''}"></i>`);
    }
    return `<div class="sc-days">${out.join('')}</div>`;
  }
  function showcase(pj, end, at = 0) {
    const a = pj.about, last = pj.rels.find((r) => r.tag), rips = pj.rels.reduce((s, r) => s + r.ripples.length, 0);
    const pic = a.shots.length ? `<div class="sc-shot">${a.shots.map((x, k) => `<img ${k ? 'data-' : ''}src="${esc(x.poster || x.src)}"${x.poster ? ` data-live="${esc(x.src)}"` : ''}${x.nw && x.nh ? ` data-nw="${x.nw}" data-nh="${x.nh}"` : ''} alt="" decoding="async"${at ? ' loading="lazy"' : ''}${x.w && x.h ? ` width="${x.w}" height="${x.h}"` : ''}${k ? '' : ' class="on"'}>`).join('')}</div>` : squares(pj, end);
    const dots = a.shots.length > 1 ? `<div class="sc-dots">${a.shots.map((_, k) => `<button type="button" aria-label="Screenshot ${k + 1}" aria-current="${!k}"></button>`).join('')}</div>` : '';
    const n = (icon, v, t) => (v == null ? '' : `<span title="${t}">${icon}${nf(v)}</span>`);
    const link = a.owner && a.repo ? `https://github.com/${encodeURIComponent(a.owner)}/${encodeURIComponent(a.repo)}` : null;
    const gh = a.owner ? `<${link ? `a href="${esc(link)}" target="_blank" rel="noopener"` : 'span'} class="sc-gh" title="GitHub"><i>${SCI.gh}</i>${n(SCI.tag, a.releases, 'Releases')}${n(SCI.star, a.stars, 'Stars')}${n(SCI.down, a.downloads, 'Downloads')}</${link ? 'a' : 'span'}>` : '';
    const tech = a.soft.map((b) => `<i title="${esc(b)}">${techPic(b)}</i>`).join('');
    const ic = `<span class="sc-ic">${a.icon ? `<img src="${esc(a.icon)}" alt="" decoding="async"${at ? ' loading="lazy"' : ''}>` : esc(initial(pj.name || '?'))}</span>`;
    const id = `<span class="sc-id">${ic}<span class="sc-nm"><b>${esc(pj.name)}</b><small>${esc(a.owner ? `${a.owner}/${a.repo || pj.name}` : 'This Mac')}</small></span></span>`;
    const rel = link && last ? `${link}/releases${/^[\w.+-]+$/.test(last.tag) ? `/tag/${encodeURIComponent(last.tag)}` : ''}` : null, V = rel ? `a href="${esc(rel)}" target="_blank" rel="noopener"` : 'span', v = rel ? 'a' : 'span';
    const ver = last ? `<${V} class="sc-ver"><b>${esc(last.tag)}</b>${last.date ? `<small>${esc(dayName(last.date))}</small>` : ''}</${v}>` : '<span class="sc-ver"><b>Next</b></span>';
    const big = `<${V} class="sc-big">${esc(last ? last.tag : 'Next')}<small>${last?.date ? esc(dayName(last.date)) : `${nf(rips)} ripples`}</small></${v}>`;
    return `<article class="card rl-sc" data-pj="${esc(pj.name)}"${a.site || link ? ` data-go="${esc(a.site || link)}"` : ''} role="link" tabindex="0"><div class="sc-bg">${pic}</div><div class="sc-bg sc-blur" aria-hidden="true">${pic}</div>${dots}`
      + `<div class="sc-ov"><div class="sc-top">${id}<span></span>${ver}</div><div class="sc-low">${big}<div class="sc-foot">${gh}${tech ? `<span class="sc-tech">${tech}</span>` : ''}</div>${a.what ? `<p class="sc-what">${esc(a.what)}</p>` : ''}</div></div></article>`;
  }
  const HUES = 'puddle-pj-colour';
  const hues = () => { try { return JSON.parse(localStorage.getItem(HUES)) || {}; } catch { return {}; } };
  const dominant = (src) => new Promise((ok) => {
    const known = hues()[src];
    if (known !== undefined) return ok(known);
    const im = new Image();
    im.onload = () => {
      const n = 48, cv = document.createElement('canvas'); cv.width = cv.height = n;
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, n, n);
      let px; try { px = g.getImageData(0, 0, n, n).data; } catch { return ok(null); }
      const bins = new Map();
      for (let i = 0; i < px.length; i += 4) {
        const [r, gg, b, al] = [px[i], px[i + 1], px[i + 2], px[i + 3]]; if (al < 200) continue;
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 510, sat = mx ? (mx - mn) / mx : 0;
        if (l > 0.93 || l < 0.08 || sat < 0.18) continue;
        const k = `${r >> 5},${gg >> 5},${b >> 5}`, w = sat * (1 - Math.abs(l - 0.5)), e = bins.get(k) || { w: 0, r: 0, g: 0, b: 0 };
        e.w += w; e.r += r * w; e.g += gg * w; e.b += b * w; bins.set(k, e);
      }
      const best = [...bins.values()].sort((x, y) => y.w - x.w)[0], c = best ? `rgb(${Math.round(best.r / best.w)} ${Math.round(best.g / best.w)} ${Math.round(best.b / best.w)})` : null;
      try { localStorage.setItem(HUES, JSON.stringify({ ...hues(), [src]: c })); } catch {}
      ok(c);
    };
    im.onerror = () => ok(null); im.src = src;
  });

  const whenLoaded = (im, fn) => (im.complete && im.naturalWidth ? fn() : im.addEventListener('load', fn, { once: true }));
  function trim(im) {
    const n = 64, cv = document.createElement('canvas'); cv.width = cv.height = n;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, n, n);
    let px; try { px = g.getImageData(0, 0, n, n).data; } catch { return; }
    let x0 = n, y0 = n, x1 = -1, y1 = -1;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (px[(y * n + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const side = Math.max(x1 - x0, y1 - y0) + 1;
    if (x1 < 0 || side >= n * 0.94) return;
    const cx = (x0 + x1 + 1) / 2 / n * 100, cy = (y0 + y1 + 1) / 2 / n * 100;
    im.style.transformOrigin = `${cx}% ${cy}%`;
    im.style.transform = `translate(${50 - cx}%, ${50 - cy}%) scale(${(n / side).toFixed(3)})`;
  }

  const cache = new Map();
  const sure = async (url) => {
    for (let n = 0; ; n++) {
      const r = await PuddleAsk.get(url, { cache: 'no-store', tries: n }).catch(() => null);
      if (r?.ok) { if (r.data?.index) r.data.url = url; return r.data; }
      if (r && r.status < 500 && r.status !== 429) { cache.delete(url); return null; }
      await new Promise((done) => PuddleAsk.later(done, PuddleAsk.wait(n)));
    }
  };
  const get = (url) => { if (!cache.has(url)) cache.set(url, sure(url)); return cache.get(url); };
  const KEPT = 'puddle-work:releases|', ROOM = 512 * 1024, FRESH = 30 * 60_000;
  function recall(url, onNew) {
    const k = KEPT + url; let was = null;
    try { const v = JSON.parse(sessionStorage.getItem(k)); if (v && Date.now() - v.at < FRESH) was = v.text; } catch {}
    const asked = get(url), d = was && JSON.parse(was);
    asked.then((x) => {
      const text = x ? JSON.stringify(x) : null, same = text === was;
      try { if (text && text.length < ROOM) sessionStorage.setItem(k, JSON.stringify({ at: Date.now(), text })); else sessionStorage.removeItem(k); } catch {}
      if (d && !same) { cache.set(url, asked); onNew(); }
    });
    if (d) cache.set(url, Promise.resolve(d));
    return d ? kindsOf(d) : null;
  }
  function again(...secs) { for (const sec of secs) if (sec) { sec._rl?.stop(); sec._rl = null; sec._rm?.watch?.disconnect(); sec._rm = null; sec._pj = null; } }

  function tiles(sec, url) {
    if (!sec) return;
    get(url).then((d) => {
      if (!sec.isConnected) return;
      const projects = (d ? merge(d) : []).filter((pj) => pj.rels.some((r) => r.notes.length || r.ripples.length)), colours = spread(projects.map((p) => p.name)), key = projects.map((p) => p.name).join('\n');
      sec.hidden = !projects.length;
      if (!projects.length || sec._pj === key) return fitRow(sec);
      const end = d.range?.to || new Date().toISOString().slice(0, 10), row = document.createElement('div');
      row.className = 'sc-row';
      projects.forEach((pj, at) => {
        const t = document.createElement('template'); t.innerHTML = showcase(pj, end, at).trim();
        const n = t.content.firstElementChild, [c, on] = SERIES[colours.get(pj.name) ?? hash(pj.name) % SERIES.length];
        n.style.setProperty('--c', c); n.style.setProperty('--on', on); n.setAttribute('aria-label', pj.name);
        if (pj.about.icon) dominant(pj.about.icon).then((x) => { if (x) n.style.setProperty('--c', x); });
        for (const im of n.querySelectorAll('.sc-shot img')) whenLoaded(im, () => { im.style.setProperty('--nw', Number(im.dataset.nw) || im.naturalWidth); im.style.setProperty('--nh', Number(im.dataset.nh) || im.naturalHeight); });
        const play = (im) => { if (im?.dataset.live && !still()) whenLoaded(im, () => { im.src = im.dataset.live; delete im.dataset.live; }); };
        play(n.querySelector('.sc-bg:not(.sc-blur) img.on'));
        const mark = n.querySelector('.sc-ic img');
        if (mark) whenLoaded(mark, () => trim(mark));
        n.onclick = (e) => {
          const b = e.target.closest('.sc-dots button');
          if (document.body.classList.contains('arranging') || (!b && e.target.closest('a, button'))) return;
          if (!b) { if (n.dataset.go) open(n.dataset.go, '_blank', 'noopener'); else [...document.querySelectorAll('[data-card="releases"]:not([data-off])')].find((c) => c._rl)?._rl.whole(`p|${pj.name}`); return; }
          const k = [...b.parentNode.children].indexOf(b);
          for (const box of n.querySelectorAll('.sc-shot')) box.querySelectorAll('img').forEach((im, j) => { if (j === k && im.dataset.src) { im.src = im.dataset.src; delete im.dataset.src; } im.classList.toggle('on', j === k); });
          play(n.querySelectorAll('.sc-bg:not(.sc-blur) img')[k]);
          b.parentNode.querySelectorAll('button').forEach((x, j) => x.setAttribute('aria-current', String(j === k)));
        };
        n.onkeydown = (e) => { if (e.key === 'Enter' && e.target === n) n.click(); };
        row.append(n);
      });
      sec.querySelector(':scope > .sc-row')?.remove();
      sec.prepend(row);
      sec.querySelector(':scope > .sc-more')?.remove();
      const next = Object.assign(document.createElement('button'), { type: 'button', className: 'sc-more', hidden: true });
      next.onclick = () => row.scrollBy({ left: row.clientWidth, behavior: still() ? 'instant' : 'smooth' });
      row.after(next);
      sec._pj = key;
      row.addEventListener('scroll', () => edges(row), { passive: true });
      if (sec._fit) fitRow(sec); else { sec._fit = new ResizeObserver(() => fitRow(sec)); sec._fit.observe(sec); }
    });
  }
  const edges = (row) => {
    const next = row.parentNode?.querySelector(':scope > .sc-more'), right = row.getBoundingClientRect().right, left = [...row.children].filter((c) => { const b = c.getBoundingClientRect(); return b.left + b.width / 2 > right; }).length;
    if (next) { next.hidden = !left; next.textContent = `+${left}`; }
    row.classList.toggle('more-l', row.scrollLeft > 4); row.classList.toggle('more-r', row.scrollWidth - row.clientWidth - row.scrollLeft > 4);
  };
  function fitRow(sec) {
    const row = sec.querySelector(':scope > .sc-row');
    if (!row) return;
    const w = Number(sec.dataset.w) || 2, h = Math.min(Number(sec.dataset.h) || 1, 2), n = row.children.length, gap = parseFloat(getComputedStyle(row).columnGap) || 0;
    const least = 16 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * h, room = Math.floor((sec.clientWidth + gap) / (least + gap));
    const per = Math.max(1, Math.min(n, Math.floor(w / h), room)), each = Math.max(1, Math.round(w / per));
    row.style.setProperty('--per', per);
    for (const c of row.children) c.dataset.size = each <= 1 ? 's' : h >= 2 ? 'l' : 'm';
    requestAnimationFrame(() => edges(row));
  }

  function summary(projects, team, colours = spread(projects.map((p) => p.name))) {
    const list = projects.map((pj) => {
      if (pj.sum) { const s = pj.sum, latest = s.latest ? { tag: s.latest[0], date: s.latest[1] } : null; return { pj, latest, rel: s.rel, notes: plus(s.n), rips: s.r, who: team ? pj.people : [], seen: [latest?.date || '', s.last || ''].sort().at(-1), col: SERIES[colours.get(pj.name) ?? hash(pj.name) % SERIES.length] }; }
      const tagged = pj.rels.filter((r) => r.tag), latest = tagged[0] || null;
      const seen = [latest?.date || '', ...pj.rels.flatMap((r) => r.ripples.map((x) => String(x.at || '').slice(0, 10)))].sort().at(-1);
      return { pj, latest, rel: tagged.length, notes: pj.rels.reduce((s, r) => s + r.notes.length, 0), rips: pj.rels.reduce((s, r) => s + r.ripples.length, 0), who: team ? pj.people : [], seen, col: SERIES[colours.get(pj.name) ?? hash(pj.name) % SERIES.length] };
    });
    list.sort((a, b) => String(b.seen).localeCompare(String(a.seen)) || b.rips - a.rips);
    const top = Math.max(1, ...list.map((x) => x.rips));
    for (const x of list) x.w = x.rips / top;
    return list;
  }

  const colour = (x) => `--c:${x.col[0]};--on:${x.col[1]}`;
  function row(x, i, team, on = false) {
    const n = (icon, v, t) => (v ? `<span title="${t}">${icon}${v}</span>` : '');
    return `<button type="button" class="rl-row" data-i="${i}" style="--w:${x.w}" aria-expanded="${on}"><i class="rl-fill"></i>`
      + `<span class="rl-sq">${mark(x.pj)}</span><span class="rl-nm"><b>${esc(x.pj.name)}</b><small>${x.latest ? esc(x.latest.tag) : 'Next'}</small></span>${team ? faces(x.who, undefined, x.pj.sum?.ppl) : ''}`
      + `<span class="rl-nb">${x.latest?.date ? `<time datetime="${esc(x.latest.date)}">${esc(dayName(x.latest.date))}</time>` : ''}<span class="rl-cn">${n(I.note, x.notes, 'Release notes')}${n(I.steps, x.rips, 'Ripples')}</span></span></button>`;
  }

  function cover(x) {
    const a = x.pj.about, body = `${stats(a, x.rel)}${brands(a)}${langs(a)}`;
    return `<div class="rl-cov" data-back="1"><div class="rl-top"><header class="rl-ch"><span class="rl-sq">${mark(x.pj)}</span><h3><b>${esc(x.pj.name)}</b>${www(a)}${owner(a)}</h3></header>${body ? `<div class="rl-cb">${body}</div>` : ''}</div></div>`;
  }

  function notesOf(r) {
    const by = ['new', 'better', 'fixed'].flatMap((k) => r.notes.filter((n) => (KIND[n.kind] ? n.kind : 'new') === k).map((n) => [k, n]));
    return by.length ? `<ul class="rl-kn">${by.map(([k, n]) => `<li data-k="${k}"><i>${KIND[k][1]}${KIND[k][0]}</i><span>${esc(n.text)}</span></li>`).join('')}</ul>` : '';
  }
  const picked = (r, team) => `${notesOf(r)}${ripN(r) ? `<h3 class="rl-rh">${team ? faces(r.who) : ''}<span>${nf(ripN(r))} ${ripN(r) === 1 ? 'ripple' : 'ripples'}</span></h3>${r.nn != null && !r.got ? `<ul class="rl-rpl">${WAIT.repeat(Math.min(ripN(r), HEAD))}</ul>` : ripples(r.ripples, false)}` : ''}`;
  const pickOf = (x, r) => (r != null && x.pj.rels[r] ? r : Math.max(0, x.pj.rels.findIndex((y) => y.tag)));

  function opened(x, i, sel, team) {
    const p = x.pj, r = p.rels[sel];
    const shelf = p.rels.map((y, j) => `<button type="button" class="rl-tk${y.tag ? '' : ' rl-tk-next'}${j === sel ? ' on' : ''}" data-r="${j}" aria-pressed="${j === sel}"><b>${esc(y.tag || 'Next')}</b><time>${y.tag && y.date ? esc(dayName(y.date)) : 'Unreleased'}</time></button>`).join('');
    return `<div class="rl-pjr on" style="${colour(x)}">${team ? row(x, i, true, true) : cover(x)}<div class="rl-open">${p.about.what ? `<p class="rl-desc">${esc(p.about.what)}</p>` : ''}<div class="rl-shelf">${shelf}</div><div class="rl-sel">${picked(r, team)}</div></div></div>`;
  }

  function teach(sec, id, title, { text, agents = [] }, size) {
    if (sec.querySelector(':scope > .rl-how') && sec.dataset.sz === size) return;
    const marks = agents.map((a) => `<i role="img" aria-label="${esc(globalThis.PuddleAgents.agent(a).name)}">${globalThis.PuddleAgents.mark(a, '100%')}</i>`).join('');
    const ctl = [...sec.children].filter((c) => c.classList.contains('lay-ctl') || c.classList.contains('lay-h')), t = document.createElement('template');
    t.innerHTML = `<header><h2>${title}</h2></header><div class="rl-how"><button type="button" class="rl-cmd" aria-label="Copy ${esc(text)}"><b>${esc(text)}</b>${I.copy}${I.fix}</button>${marks ? `<span class="rl-in">${marks}</span>` : ''}</div>`;
    for (const c of [...sec.classList]) if (/^cr-/.test(c)) sec.classList.remove(c);
    sec.classList.add(`cr-${id}`, `cr-${size}`); sec.dataset.sz = size;
    sec.replaceChildren(t.content, ...ctl);
    const b = sec.querySelector('.rl-cmd');
    let timer = 0;
    b.onclick = async () => {
      if (document.body.classList.contains('arranging')) return;
      try { await navigator.clipboard.writeText(text); } catch { return; }
      b.classList.add('done'); clearTimeout(timer); timer = setTimeout(() => b.classList.remove('done'), 1500);
    };
  }
  const commandOf = (d, own) => { const c = own && typeof d?.command?.text === 'string' ? d.command : null; if (c && globalThis.LEARN) globalThis.LEARN.command = c.text; return c; };

  function card(sec, url, { team = false, layout = null, href = null, whole = false, own = false, page = null } = {}) {
    if (!sec) return null;
    if (sec._rl?.url === url) { sec._rl.draw(); return sec._rl; }
    sec._rl?.stop();
    const st = { url, data: null, how: null, list: [], people: new Map(), p: null, r: null, all: false, to: null, shown: '' };
    const T = () => globalThis.TeamCards, id = sec.dataset.card;
    const put = (html) => {
      const t = document.createElement('template'); t.innerHTML = html.trim();
      const n = t.content.firstElementChild;
      for (const c of [...sec.classList]) if (/^cr-/.test(c)) sec.classList.remove(c);
      for (const c of n.classList) sec.classList.add(c);
      sec.classList.add('rl-card'); sec.classList.toggle('rl-team', team); sec.classList.toggle('rl-opened', st.p != null); sec.classList.toggle('rl-whole', st.all);
      sec.dataset.sz = n.dataset.sz; delete sec.dataset.none;
      const ctl = [...sec.children].filter((c) => c.classList.contains('lay-ctl') || c.classList.contains('lay-h'));
      sec.replaceChildren(...n.childNodes, ...ctl);
    };
    const head = (size) => {
      const n = st.list.reduce((s, x) => s + x.rel, 0), days = spanOf(st.data, st.list);
      return `${globalThis.PuddleFmt.go(!st.all && page?.(), `${globalThis.PuddleFmt.big(n)}<span class="pl-u">${n === 1 ? 'release' : 'releases'}</span>`)}${st.all ? `<button type="button" class="rl-x" aria-label="Close">${I.less}</button>` : whole && !page ? `<button type="button" class="rl-x" data-all aria-label="All releases">${I.more}</button>` : ''}${size === 's' && !st.all ? '' : `<span class="cr-per">${T().perH(days ? `Last ${days} days` : '')}</span>`}`;
    };
    const fit = () => {
      if (!layout || layout.arranging?.() || st.all) return;
      if (st.p != null) { if (team) layout.fit(id, 2); return; }
      const rows = sec.querySelectorAll('.rl-list > .rl-pjr'), rowH = parseFloat(getComputedStyle(sec.parentNode).gridAutoRows);
      if (!rows.length || !rowH) return;
      const each = rows[0].getBoundingClientRect().height, gap = parseFloat(getComputedStyle(rows[0].parentNode).rowGap) || 0;
      const need = rows[0].getBoundingClientRect().top - sec.getBoundingClientRect().top + rows.length * (each + gap) - gap;
      layout.fit(id, need <= rowH + 1 ? 1 : 2);
    };
    const cut = () => {
      const l = sec.querySelector(':scope > .rl-list'), rows = l ? [...l.querySelectorAll(':scope > .rl-pjr')] : [];
      if (!rows.length || st.p != null || st.all) return;
      const each = rows[0].getBoundingClientRect().height, gap = parseFloat(getComputedStyle(l).rowGap) || 0, fits = rowsIn(l.clientHeight, each, gap), all = st.list.length, n = all <= fits ? rows.length : Math.max(1, Math.min(rows.length, fits - 1));
      if (!each || l.dataset.n === `${n}/${all}`) return;
      l.dataset.n = `${n}/${all}`;
      rows.forEach((r, i) => { r.hidden = i >= n; });
      l.querySelector(':scope > .rl-rest')?.remove();
      if (n < all) l.append(Object.assign(document.createElement('button'), { type: 'button', className: 'rl-rest', textContent: `+${all - n}` }));
    };
    const more = () => { const l = sec.querySelector('.rl-list'); if (!l || st.all) return; cut(); l.classList.toggle('can', l.scrollHeight > l.clientHeight + 1); l.classList.toggle('more', l.scrollTop + l.clientHeight < l.scrollHeight - 2); };
    st.draw = () => {
      if (st.how) { teach(sec, id, 'Releases', st.how, sec.dataset.size || 'l'); if (!layout?.arranging?.()) layout?.fit(id, 1); return; }
      if (!st.data || !T()) return;
      const size = sec.dataset.size || 'l', sig = `${size}|${st.p}|${st.all}`;
      if (sig === st.shown && sec.querySelector(':scope > .rl-list')) { fit(); more(); return; }
      st.shown = sig;
      const y = sec.querySelector(':scope > .rl-list')?.scrollTop || 0;
      const tall = Math.max(ROWN, (st.p ?? -1) + 1, Math.ceil(innerHeight / (2 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)))), rows = st.all ? '<div></div>' : st.list.slice(0, tall).map((x, i) => (i === st.p ? opened(x, i, pickOf(x, st.r), team) : `<div class="rl-pjr" style="${colour(x)}">${row(x, i, team)}</div>`)).join('');
      put(T().shell(id, '', '', head(size), '', `<div class="rl-list${st.all ? ' rl-all wtree' : ''}">${rows}</div>`, '', size));
      const l = sec.querySelector(':scope > .rl-list');
      l.scrollTop = y; l.addEventListener('scroll', more, { passive: true });
      const own = st.all || (!team && st.p != null);
      if (own !== st.own) { st.own = own; layout?.open(own ? id : null); }
      st.view?.stop(); st.view = st.all ? expand(l.firstElementChild, st.list, { team, to: st.to }) : null;
      if (st.p != null) { sec.style.setProperty('--rl-top', `${barH()}px`); shelf(); fill(l, st.list[st.p], pickOf(st.list[st.p], st.r)); }
      fit(); more(); rails(sec); requestAnimationFrame(() => { fit(); more(); rails(sec); });
    };
    const fill = (box, x, j) => {
      const r = x.pj.rels[j]; if (!r) return;
      if (!x.pj.url || r.got) { longRipples(box, r, x.pj); return; }
      want(x.pj, r)?.then(() => { if (st.list[st.p] === x && pickOf(x, st.r) === j) pick(j); });
    };
    const shelf = () => {
      const row = sec.querySelector('.rl-shelf'); if (!row) return;
      row.querySelector('.rl-tk-more')?.remove();
      const all = [...row.querySelectorAll('.rl-tk')]; for (const b of all) b.hidden = false;
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0, ws = all.map((b) => b.getBoundingClientRect().width), sum = (l) => l.reduce((x, y) => x + y + gap, 0);
      const edge = getComputedStyle(row), space = row.clientWidth - parseFloat(edge.paddingLeft) - parseFloat(edge.paddingRight);
      const past = unseen(st.list[st.p].pj);
      if (!past && sum(ws) - gap <= space + 1) return;
      const cue = Object.assign(document.createElement('button'), { type: 'button', className: 'rl-tk rl-tk-more', innerHTML: `<b>+${all.length + past}</b>` }); row.append(cue);
      const on = Math.max(0, all.findIndex((b) => b.classList.contains('on'))), keep = new Set([on]); let left = space - cue.getBoundingClientRect().width - gap - ws[on];
      for (let i = 0; i < all.length; i++) { if (i === on) continue; if (ws[i] + gap > left) break; keep.add(i); left -= ws[i] + gap; }
      all.forEach((b, i) => { b.hidden = !keep.has(i); }); cue.firstChild.textContent = `+${all.length + past - keep.size}`;
    };
    const tag = (on) => [...sec.querySelectorAll('.rl-list > .rl-pjr')].forEach((pj, k) => {
      pj.classList.toggle('rl-moving', on);
      const box = pj.querySelector(':scope > .rl-row, :scope > .rl-cov .rl-top'), sq = pj.querySelector(':scope > .rl-row .rl-sq, :scope > .rl-cov .rl-sq'), nm = pj.querySelector(':scope > .rl-row .rl-nm b, :scope > .rl-cov h3 b');
      for (const [el, n] of [[box, 'box'], [sq, 'sq'], [nm, 'nm']]) if (el) { el.style.viewTransitionName = on ? `rl-${n}-${k}` : ''; el.style.viewTransitionClass = on ? `rl-vt${n === 'box' ? ' rl-morph' : ''}` : ''; }
    });
    const unstick = () => {
      const pj = sec.querySelector('.rl-pjr.on'), b = pj?.querySelector('.rl-row, .rl-ch')?.getBoundingClientRect(), by = b && b.bottom > 0 ? pj.getBoundingClientRect().top - b.top : 0;
      if (by < -1) (team ? pj.parentNode : globalThis).scrollBy({ top: by, behavior: 'instant' });
    };
    const go = (i) => {
      if (layout?.arranging?.()) return;
      if (i == null) unstick();
      st.p = i; st.r = null;
      if (team || still() || !document.startViewTransition) { st.draw(); return; }
      tag(true);
      const vt = document.startViewTransition(() => { st.draw(); tag(true); });
      vt.ready.catch(() => {});
      vt.finished.finally(() => tag(false));
    };
    const pick = (j) => {
      const x = st.list[st.p]; if (!x || !x.pj.rels[j]) return;
      st.r = j;
      for (const b of sec.querySelectorAll('.rl-tk')) { const on = Number(b.dataset.r) === j; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
      const box = sec.querySelector('.rl-sel'); if (box) { box.innerHTML = picked(x.pj.rels[j], team); fill(box, x, j); }
      rails(sec); more();
    };
    st.whole = (to = null) => {
      if (layout?.arranging?.() || !st.list.length) return;
      if (page) { location.href = page(to); return; }
      st.p = null; st.all = true; st.to = to; st.draw();
      if (!to) sec.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    };
    const back = () => { st.all = false; st.to = null; st.draw(); if (sec.getBoundingClientRect().top < 0) sec.scrollIntoView({ block: 'center', behavior: 'instant' }); };
    const click = (e) => {
      if (e.target.closest('.lay-ctl, .lay-h') || layout?.arranging?.()) return;
      const w = e.target.closest('[data-who]');
      if (w && href) { const p = st.people.get(w.dataset.who); if (p) { e.preventDefault(); location.href = href(p); } return; }
      if (e.target.closest('a')) return;
      const fm = e.target.closest('.rl-av-more');
      if (fm && !st.all) { const i = fm.closest('.rl-row') ? Number(fm.closest('.rl-row').dataset.i) : st.p, pj = st.list[i]?.pj; if (pj) { st.whole(`p|${pj.name}`); return; } }
      const x = e.target.closest('.rl-x, .rl-rest');
      if (x) { if (st.all) back(); else st.whole(); return; }
      if (e.target.closest('.rl-tk-more')) { st.whole(`p|${st.list[st.p].pj.name}`); return; }
      if (st.all) return;
      const tk = e.target.closest('.rl-tk');
      if (tk) { pick(Number(tk.dataset.r)); return; }
      if (e.target.closest('[data-back]')) { go(null); return; }
      const r = e.target.closest('.rl-row');
      if (r && e.target.closest('.rl-nm b')) { st.whole(`p|${st.list[Number(r.dataset.i)].pj.name}`); return; }
      if (r) { const i = Number(r.dataset.i); go(st.p === i ? null : i); }
    };
    const key = (e) => { if (e.key !== 'Escape' || layout?.arranging?.()) return; if (st.all) back(); else if (st.p != null) go(null); };
    const shut = () => { st.p = null; st.all = false; st.own = false; st.draw(); };
    sec.addEventListener('click', click); document.addEventListener('keydown', key); sec.addEventListener('layout-close', shut);
    const watch = new ResizeObserver(() => { if (st.data && !st.all) { if (st.p != null) sec.style.setProperty('--rl-top', `${barH()}px`); more(); shelf(); } }); watch.observe(sec);
    const again = () => { if (st.how) { cache.delete(url); ask(); } };
    addEventListener('focus', again);
    st.stop = () => { removeEventListener('focus', again); watch.disconnect(); st.view?.stop(); sec.removeEventListener('click', click); document.removeEventListener('keydown', key); sec.removeEventListener('layout-close', shut); if (st.own) layout?.open(null); };
    sec._rl = st;
    const ask = () => get(url).then((d) => {
      if (sec._rl !== st || (!d && st.how)) return;
      const projects = d ? merge(d) : [], how = commandOf(d, own);
      if (!projects.length) { st.how = how; sec.hidden = !how; st.draw(); return; }
      st.how = null; st.data = d; st.list = summary(projects, team); st.people = new Map((d.people || []).map((p) => [p.key, p])); sec.hidden = false; st.draw();
    });
    ask();
    return st;
  }

  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function pattern(projects, days, now = Date.now()) {
    const list = summary(projects, false).filter((x) => x.rips || x.rel), today = new Date(now), slots = [];
    today.setHours(12, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); slots.push({ day: dayKey(d), n: 0, by: list.map(() => [0, 0]), tags: [], kinds: new Map() }); }
    const at = new Map(slots.map((x) => [x.day, x])), moves = new Map(), moods = new Map(), rounds = [0, 0, 0, 0, 0], next = list.map(() => 0);
    let n = 0;
    list.forEach((x, i) => {
      for (const r of x.pj.rels) {
        if (r.tag && at.has(r.date)) at.get(r.date).tags.push({ i, r });
        for (const y of r.ripples) {
          const slot = at.get(String(y.at).slice(0, 10)); if (!slot) continue;
          const move = actOf(y)[0], m = moves.get(move) || { n: 0, by: list.map(() => 0) };
          n++; slot.n++; slot.kinds.set(move, (slot.kinds.get(move) || 0) + 1); slot.by[i][r.tag ? 0 : 1]++; m.n++; m.by[i]++; moves.set(move, m);
          if (feelOf(y)) moods.set(y.mood, (moods.get(y.mood) || 0) + 1);
          rounds[Math.min(5, Math.max(1, Math.round(y.rounds) || 1)) - 1]++;
          if (!r.tag) next[i]++;
        }
      }
    });
    const order = (a, b) => b[1] - a[1];
    return { list, n, slots, next, rounds, most: Math.max(1, ...slots.map((x) => x.n)), moves: [...moves].map(([k, m]) => ({ k, ...m })).sort((a, b) => b.n - a.n), moods: [...moods].sort(order) };
  }
  function crowd(counts, width, { top, least, gap, rows = 1 }) {
    const sizes = counts.map((n) => Math.max(least, top * Math.sqrt(n / counts[0])));
    const fits = (m) => { let row = 1, x = 0; for (let i = 0; i < m + (m < sizes.length ? 1 : 0); i++) { const w = i < m ? sizes[i] : least * 1.25; if (x && x + gap + w > width) { row++; x = w; } else x += (x ? gap : 0) + w; } return row <= rows; };
    let m = sizes.length; while (m > 1 && !fits(m)) m--;
    return sizes.slice(0, m);
  }
  function moves(sec, url, { days = 7, period = '', layout = null, own = false } = {}) {
    if (!sec) return;
    sec._rm ||= { sig: '' };
    const st = Object.assign(sec._rm, { days, period });
    st.draw = () => {
      if (st.how) { teach(sec, 'ripples', 'Ripples', st.how, sec.dataset.size || 'm'); return; }
      const T = globalThis.TeamCards, F = globalThis.PuddleFaces;
      if (!st.projects || !T || !sec.isConnected || !sec.clientWidth) return;
      const size = sec.dataset.size || 'm', rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16, wide = sec.clientWidth - 2 * rem, sig = [size, st.days, dayKey(Date.now()), Math.round(wide), sec.clientHeight].join('|');
      if (st.sig === sig && sec.querySelector(':scope > .cr-big')) return;
      st.sig = sig;
      const P = pattern(st.projects, st.days), per = size === 's' ? '' : `<span class="cr-per">${T.perH(st.period)}</span>`, big = globalThis.PuddleFmt.big;
      let html;
      if (!P.n) html = T.shell('ripples', 'Ripples', '', `—${per}`, '', '<p class="cr-nodata">No data yet</p>', '', size);
      else {
        const week = st.days <= 7 && size !== 's', pic = (k) => { const a = F.ACTS.find((x) => x[0] === k); return `<i role="img" aria-label="${esc(a[1])}">${F.face(a[4], { prop: a[5] })}</i>`; };
        const sizes = week || size === 's' ? [] : crowd(P.moves.map((m) => m.n), wide / rem, { top: size === 'l' ? 3.25 : 2.5, least: 1.625, gap: 0.5, rows: 1 }), left = P.moves.length - sizes.length;
        const faces = sizes.length ? `<ul class="rm-f">${sizes.map((d, i) => `<li data-i="${i}" style="--d:${d.toFixed(3)}rem">${pic(P.moves[i].k)}<b>${nf(P.moves[i].n)}</b></li>`).join('')}${left ? `<li class="rm-rest"><button type="button">+${left}</button></li>` : ''}</ul>` : '';
        const stack = (x) => { const l = [...x.kinds].sort((a, b) => b[1] - a[1]), top = l.slice(0, 5), rest = l.slice(5).reduce((a, y) => a + y[1], 0); return `${rest ? `<i class="rm-s rm-o" style="--h:${rest / P.most}"></i>` : ''}${top.reverse().map(([k, v], j) => `<i class="rm-s" style="--h:${v / P.most};--i:${top.length - 1 - j}"><span>${pic(k)}</span></i>`).join('')}`; };
        const label = (x, i) => { const d = new Date(`${x.day}T12:00`), first = d.getDate() === 1, m = d.toLocaleString('en', { month: 'short' }); return st.days <= 7 ? `<em${first ? ' class="mo"' : ''}>${i === 0 || first ? `${d.getDate()} ${m}` : d.getDate()}</em>` : first ? `<em class="mo">${m}</em>` : st.days <= 30 && i % 5 === 0 && Math.abs(d.getDate() - 1) > 2 && d.getDate() < 29 ? `<em>${d.getDate()}</em>` : ''; };
        const bars = P.slots.map((x, i) => `<div class="rm-d" data-i="${i}"><span class="rm-b">${!x.n ? '' : week ? stack(x) : `<i style="--c:var(--gold);--h:${x.n / P.most}"></i>`}</span>${size === 'l' ? `<span class="rm-x">${label(x, i)}</span>` : ''}</div>`).join('');
        html = T.shell('ripples', '', '', `${big(P.n)}<span class="pl-u">${P.n === 1 ? 'ripple' : 'ripples'}</span>${per}`, '', `${faces}<div class="rm-c${st.days > 30 ? ' many' : ''}${week ? ' rm-wk' : ''}">${bars}</div>`, '', size);
      }
      const t = document.createElement('template'); t.innerHTML = html.trim();
      const n = t.content.firstElementChild, ctl = [...sec.children].filter((c) => c.classList.contains('lay-ctl') || c.classList.contains('lay-h'));
      for (const c of [...sec.classList]) if (/^cr-/.test(c)) sec.classList.remove(c);
      for (const c of n.classList) sec.classList.add(c);
      sec.dataset.sz = n.dataset.sz; sec.toggleAttribute('data-none', !P.n);
      sec.replaceChildren(...n.childNodes, ...ctl);
      const unit = (v) => `${nf(v)}<span class="pl-u">${v === 1 ? 'ripple' : 'ripples'}</span>`, act = (k) => F.ACTS.find((x) => x[0] === k);
      const rows = (l) => l.map(([k, v]) => ({ c: 'var(--gold)', w: v / l[0][1], n: `<i class="rm-tf">${F.face(act(k)[4], { prop: act(k)[5] })}</i>${esc(act(k)[1])}`, v: nf(v) }));
      for (const li of sec.querySelectorAll('.rm-f li[data-i]')) { const m = P.moves[li.dataset.i]; tipOf(li, () => ptt(esc(act(m.k)[1]), unit(m.n), '')); }
      const rest = sec.querySelector('.rm-rest button');
      if (rest) { const l = P.moves.slice(P.moves.length - Number(rest.textContent.slice(1))).map((m) => [m.k, m.n]); tipOf(rest, () => ptt('', '', '', rows(l))); rest.onclick = () => { if (!layout?.arranging?.()) { globalThis.PuddleTips?.hideTip(); [...document.querySelectorAll('[data-card="releases"]:not([data-off])')].find((c) => c._rl)?._rl.whole(); } }; }
      for (const d of sec.querySelectorAll('.rm-d')) { const x = P.slots[d.dataset.i]; tipOf(d, () => ptt(esc(dayName(x.day)), x.n ? unit(x.n) : '', x.n ? '' : 'No data', rows([...x.kinds].sort((a, b) => b[1] - a[1])))); }
    };
    if (!st.watch) {
      st.watch = new ResizeObserver(() => st.draw()); st.watch.observe(sec);
      get(url).then((d) => { st.projects = d ? merge(d) : []; const how = commandOf(d, own); st.how = st.projects.length ? null : how; sec.hidden = !st.how && !st.projects.some((p) => p.rels.some((r) => r.ripples.length)); st.draw(); });
    }
    st.draw();
  }
  const kindsOf = (d) => { const p = d ? merge(d) : [], any = (f) => p.some((x) => x.rels.some(f)); return [any((r) => r.ripples.length) && 'ripples', any((r) => r.notes.length || r.ripples.length) && 'releases'].filter(Boolean); };
  const kinds = (url) => get(url).then(kindsOf);

  addEventListener('resize', () => { rails(); fades(document); });
  document.fonts?.ready.then(() => rails());
  globalThis.PuddleReleases = { mount, card, tiles, merge, rails, moves, kinds, recall, again, section, page, byWho, summary, pattern, crowd, slice, rowsIn, expand, timeline, part, reach, filterRow, countsOf, tone };
})();
