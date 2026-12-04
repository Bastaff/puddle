(async () => {
  if (!globalThis.PuddleBar || document.documentElement.classList.contains('embed')) return;
  try { const r = await fetch('/api/me/nav'); if (r.ok) PuddleBar.nav(await r.json()); } catch {  }
})();
