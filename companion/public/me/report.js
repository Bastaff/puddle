(() => {
  const S = (d) => `<svg class="rp-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    cal: S('<rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"/>'),
    tag: S('<path d="M1.8 2.6v4.3l6.6 6.6a1 1 0 0 0 1.4 0l3.7-3.7a1 1 0 0 0 0-1.4L6.9 1.8H2.6a.8.8 0 0 0-.8.8z"/><circle cx="5" cy="5" r=".9" fill="currentColor"/>'),
    note: S('<path d="M3 2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8l-4 3v-3H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/>'),
    steps: S('<circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="4"/><circle cx="8" cy="8" r="6.6" stroke-dasharray="2.4 1.8" opacity=".6"/>'),
  };
  const { esc } = globalThis.PuddleFmt;
  const dayName = (d) => new Date(`${d}T12:00`).toLocaleString('en', { day: 'numeric', month: 'short' });

  function bar(r) {
    const rels = (r.projects || []).flatMap((p) => p.releases || []);
    const tags = rels.filter((x) => x.tag).length, notes = rels.reduce((s, x) => s + (x.notes || []).length, 0), rips = rels.reduce((s, x) => s + (x.ripples || []).length, 0);
    return `<div class="rp-bar"><b>Draft</b><span title="Range">${I.cal}${esc(dayName(r.range.from))} – ${esc(dayName(r.range.to))}</span><span title="Releases">${I.tag}${tags}</span><span title="Release notes">${I.note}${notes}</span><span title="Ripples">${I.steps}${rips}</span></div>`;
  }

  const root = document.getElementById('rp'), LOOK = { title: false, draft: true, open: true, all: true };
  const ask = () => PuddleAsk.get('/api/reports', { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).then((r) => r.data).catch(() => null);
  async function reports() {
    const late = setTimeout(() => root.insertAdjacentHTML('afterbegin', '<p class="rp-none" role="status">Reconnecting…</p>'), 30_000);
    for (let wait = 1000; ; wait = Math.min(wait * 2, 30_000)) {
      const list = await ask();
      if (Array.isArray(list)) { clearTimeout(late); return list; }
      await new Promise((ok) => setTimeout(ok, wait));
    }
  }

  function tones(names) {
    const all = document.createElement('div');
    globalThis.PuddleReleases.mount(all, { projects: names.map((name) => ({ name, releases: [{ notes: [{ kind: 'new', text: '' }] }] })) }, LOOK);
    return new Map([...all.querySelectorAll('.rl-pj')].map((el) => [el.dataset.pj, el.style.cssText]));
  }

  function pieces(r) {
    const projects = r.projects || [], names = [...new Set(projects.map((p) => p.name))];
    let grid = null, tone = null;
    const start = () => {
      tone = tones(names);
      root.insertAdjacentHTML('beforeend', `<section class="rp-rep">${bar(r)}<div class="rl-sec"><div class="rl-pjs"></div></div></section>`);
      grid = root.lastElementChild.querySelector('.rl-pjs');
    };
    return [start, ...names.map((name) => () => {
      const host = document.createElement('div'); host.className = 'rp-one'; grid.append(host);
      globalThis.PuddleReleases.mount(host, { projects: projects.filter((p) => p.name === name) }, LOOK);
      const el = host.querySelector('.rl-pj'); if (el) el.style.cssText = tone.get(String(name));
    })];
  }

  reports().then((list) => {
    root.innerHTML = list.length ? '' : '<p class="rp-none">No reports yet. Run <code>/puddle:report</code> in your agent.</p>';
    const left = list.flatMap(pieces);
    while (left.length && root.getBoundingClientRect().bottom < innerHeight * 1.5) left.shift()();
    root.removeAttribute('aria-busy');
    const rest = () => { const t = performance.now(); while (left.length && performance.now() - t < 8) left.shift()(); if (left.length) setTimeout(rest); };
    if (left.length) PuddleAsk.rest(rest);
  });
})();
