(async () => {
  if (!globalThis.PuddleBar || document.documentElement.classList.contains('embed')) return;
  for (let n = 0; ; n++) {
    try {
      const r = await PuddleAsk.get('/api/me/nav', { tries: n });
      if (r.ok) { PuddleBar.nav(r.data); dispatchEvent(new Event('puddle-nav')); }
      if (r.status < 500 && r.status !== 429) return;
    } catch {}
    await new Promise((done) => PuddleAsk.later(done, PuddleAsk.wait(n)));
  }
})();
