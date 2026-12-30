(() => {
  const HOUR = 36e5, DAY = 864e5;
  const midnight = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
  const step = (span) => (span <= 26 * HOUR ? HOUR : span <= 8 * DAY ? 4 * HOUR : DAY);
  const RANGES = ['1d', '7d', '30d', '90d'];
  globalThis.PuddleWhen = {
    step,
    known: (r) => (RANGES.includes(r) ? r : null),
    kept() { try { return PuddleWhen.known(sessionStorage.getItem('pv-range')) || '7d'; } catch { return '7d'; } },
    window(days, now = Date.now()) {
      if (days <= 1) { const d = new Date(now); d.setMinutes(0, 0, 0); const to = d.getTime() + HOUR; return { from: to - DAY, to, step: HOUR }; }
      const to = addDays(midnight(now), 1);
      const from = addDays(to, -days);
      return { from, to, step: step(to - from) };
    },
    midnight,
    addDays,
    dayOff() { try { return Math.max(-365, Math.min(0, Math.round(Number(sessionStorage.getItem('pv-day')) || 0))); } catch { return 0; } },
    setDay(off) { try { sessionStorage.setItem('pv-day', String(Math.max(-365, Math.min(0, off)))); } catch {} dispatchEvent(new Event('puddle-day')); },
    span(r, now = Date.now()) {
      if (r !== '1d') return PuddleWhen.window({ '7d': 7, '30d': 30, '90d': 90 }[r] || 7, now);
      const from = addDays(midnight(now), PuddleWhen.dayOff());
      return { from, to: addDays(from, 1), step: HOUR };
    },
    key: (r) => (r === '1d' ? `1d${PuddleWhen.dayOff()}` : r),
    id: (r) => `${r}|${PuddleWhen.span(r).from}`,
    dayLabel() {
      const off = PuddleWhen.dayOff();
      return off === 0 ? 'Today' : off === -1 ? 'Yesterday' : new Date(addDays(midnight(Date.now()), off)).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    },
  };
})();
