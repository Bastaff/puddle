(() => {
  const { esc } = globalThis.PuddleFmt;
  const LIMIT = 20_000, PER = 10;
  const SERIES = [['var(--s1)', '#fff'], ['var(--s3)', '#fff'], ['var(--s7)', '#fff'], ['var(--s5)', '#fff'], ['var(--s4)', '#1f1b16']];
  const hash = (s) => { let h = 0x811c9dc5; for (const ch of String(s ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
  const spread = (names) => {
    const out = new Map(), taken = new Set();
    for (const n of [...names].sort()) { let k = hash(n) % SERIES.length; if (taken.size < SERIES.length) while (taken.has(k)) k = (k + 1) % SERIES.length; out.set(n, SERIES[k]); taken.add(k); }
    return out;
  };
  const COUNTS = ['releases', 'notes', 'ripples'];
  const spoken = (x) => esc([x.name, x.tag || 'Next', ...COUNTS.map((k) => `${x[k]} ${x[k] === 1 ? k.slice(0, -1) : k}`)].join(', '));
  const at = (n) => `.pm-pick[data-p="${CSS.escape(n)}"]`;

  function make({ box, count, all = false, drawn = () => {} }) {
    let list = null, page = 0, order = null;
    const saving = new Set(), failed = new Set();
    const pinned = () => list.projects.filter((x) => x.pin).length, max = () => list.max || 10;
    const label = () => `${pinned()} of ${max()}`;
    const ordered = () => {
      if (!order) order = list.projects.map((x) => x.name);
      const place = new Map(order.map((n, i) => [n, i]));
      return list.projects.filter((x) => all || x.menu).sort((a, b) => (place.get(a.name) ?? order.length) - (place.get(b.name) ?? order.length));
    };
    const row = (x, [c, on], full) => `<button type="button" class="pm-row pm-pick" role="${all ? 'checkbox' : 'menuitemcheckbox'}" aria-checked="${Boolean(x.pin)}"${all ? ` aria-label="${spoken(x)}"` : ''}${!x.pin && full ? ' aria-disabled="true"' : ''}${saving.has(x.name) ? ' aria-busy="true"' : ''}${failed.has(x.name) ? ' data-failed' : ''} data-p="${esc(x.name)}"><i class="pm-sq" style="--c:${c};--on:${on}">${x.icon ? `<img src="${esc(x.icon)}" alt="">` : esc(x.name.trim().charAt(0).toUpperCase())}</i><span class="pm-l">${esc(x.name)}</span><span class="pm-v" title="${esc(x.tag || 'Next')}">${esc(x.tag || 'Next')}</span>${all ? COUNTS.map((k) => `<span class="pm-n">${x[k]}</span>`).join('') : ''}<i class="pm-ck">${saving.has(x.name) ? '' : failed.has(x.name) ? '!' : x.pin || ''}</i></button>`;
    const rows = () => {
      const col = spread(list.projects.map((x) => x.name)), items = ordered(), per = all ? items.length : PER, pages = Math.ceil(items.length / per) || 1, full = pinned() >= max();
      page = Math.min(page, pages - 1);
      return items.slice(page * per, page * per + per).map((x) => row(x, col.get(x.name), full)).join('')
        + (pages > 1 ? `<div class="pm-pg"><button type="button" class="pm-pgb" data-go="-1" aria-label="Previous"${page ? '' : ' disabled'}>‹</button><span>${page + 1}/${pages}</span><button type="button" class="pm-pgb" data-go="1" aria-label="Next"${page < pages - 1 ? '' : ' disabled'}>›</button></div>` : '');
    };
    const wire = () => {
      const el = list && document.querySelector(box);
      if (!el) return;
      for (const b of el.querySelectorAll('.pm-pick')) b.onclick = () => toggle(b);
      for (const b of el.querySelectorAll('.pm-pgb')) b.onclick = () => { page += Number(b.dataset.go); redraw(`.pm-pgb[data-go="${b.dataset.go}"]`); };
    };
    const held = (el) => { const on = document.activeElement?.closest('.pm-pick, .pm-pgb'); return on && el.contains(on) && (on.dataset.p ? at(on.dataset.p) : `.pm-pgb[data-go="${on.dataset.go}"]`); };
    const redraw = (focus) => {
      const el = list && document.querySelector(box);
      if (!el) return;
      const to = focus || held(el);
      el.innerHTML = rows();
      const n = document.querySelector(count); if (n) n.textContent = label();
      wire(); drawn();
      if (!to) return;
      const f = el.querySelector(to);
      (f && !f.disabled ? f : el.querySelector('.pm-pgb:not(:disabled)') || el.querySelector('.pm-pick'))?.focus();
    };
    const toggle = async (el) => {
      if (el.getAttribute('aria-disabled') === 'true') return;
      const name = el.dataset.p, x = list?.projects.find((y) => y.name === name);
      if (!x || saving.has(name)) return;
      saving.add(name); failed.delete(name); redraw(at(name));
      const r = await fetch('/api/reports/share', { method: 'POST', headers: { 'x-puddle': '1', 'content-type': 'application/json' }, body: JSON.stringify({ name, on: !x.pin }), signal: AbortSignal.timeout(LIMIT) }).then((v) => (v.ok ? v.json() : null)).catch(() => null);
      saving.delete(name);
      if (r) list = r; else failed.add(name);
      redraw();
    };
    return { set: (s) => { list = s; }, rows, label, wire, redraw, saving: () => saving.size > 0, reset: () => { order = null; page = 0; failed.clear(); } };
  }
  globalThis.PuddlePicks = { make };
})();
