(() => {
  const H = 60, now = () => Date.now();
  const SAMPLE = [
    { name: 'website', convs: [
      { title: 'Fix login redirect', branch: 'fix/login-redirect', minutes: 3 * H + 12, subs: [{ title: 'Find callers of redirect()', type: 'Explore', minutes: 34 }, { title: 'Check session cookie flags', type: 'general-purpose', minutes: 21 }] },
      { title: 'Add dark mode toggle', branch: 'feature/dark-mode', minutes: 2 * H + 5, subs: [] },
      { title: 'Speed up image loading', branch: 'main', minutes: 48, subs: [] }] },
    { name: 'api', convs: [
      { title: 'Rate limit the upload route', branch: 'feature/rate-limit', minutes: 2 * H + 40, subs: [{ title: 'Read the upload handler', type: 'Explore', minutes: 18 }] },
      { title: 'Write tests for billing', branch: 'main', minutes: 1 * H + 15, subs: [] }] },
  ];
  const sum = (a) => a.reduce((x, c) => x + c.minutes, 0);
  function sample(show) {
    const none = { count: 0, minutes: 0 }, of = (name) => SAMPLE.find((p) => p.name === name);
    return {
      async tree(q) {
        if (q.session != null) {
          const c = of(q.project)?.convs[Number(q.session) - 1];
          if (!c || !show.subagents) return null;
          return { level: 'parts', rows: c.subs.map((s, i) => ({ id: String(i + 1), title: s.title, type: s.type, model: 'claude-haiku-5-5', minutes: s.minutes })), rest: none };
        }
        if (q.project != null) {
          const p = of(q.project);
          return { level: 'convs', rows: (p?.convs || []).map((c, i) => ({ session: String(i + 1), title: show.titles ? c.title : `Conversation ${i + 1}`, ...(show.branches ? { branch: c.branch } : {}),
            agent: 'claude-code', minutes: c.minutes, last: now() - (i + 1) * 3 * 36e5, live: false, subs: c.subs.length, prompts: 4 + i, days: 1 + i })), rest: none };
        }
        if (q.person != null) return { level: 'projects', rows: show.folders ? SAMPLE.map((p, i) => ({ name: p.name, minutes: sum(p.convs), last: now() - (i + 1) * 36e5, convs: p.convs.length, live: null })) : [], rest: none };
        return { level: 'people', rows: [{ key: 'me', name: 'You', minutes: sum(SAMPLE.flatMap((p) => p.convs)), human: 3 * H, last: now() - 36e5, projects: show.folders ? SAMPLE.length : 0, convs: 5, live: null }], rest: none };
      },
      series: async () => null,
      onTool: () => () => {},
    };
  }
  const shown = new WeakMap();
  function example(el, show) {
    shown.get(el)?.destroy();
    const t = PuddleWorkTree.card(el, { provider: sample(show), range: '7d', open: ['me'], colorOf: () => (globalThis.PuddleColour?.mine() ? PuddleColour.css(PuddleColour.mine()) : 'var(--s2)'), nameOf: () => 'You', faceOf: () => globalThis.PuddleColour?.face?.({ photo: PuddleColour.photo?.() }) });
    shown.set(el, t);
    let tries = 0;
    const expand = () => { const c = el.querySelector('[data-conv][aria-expanded="false"]'); if (c) c.click(); else if (++tries < 30) requestAnimationFrame(expand); };
    requestAnimationFrame(expand);
    return t;
  }
  Object.assign((globalThis.PuddleWorkPub ||= {}), { example });
})();
