const GAP = 5 * 60_000, POINT = 15_000;
const localDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function makeActive(steps = []) {
  const times = Array.from(steps, ((t) => (d) => (t += d))(0));
  let sorted = times.every((t, i) => !i || t >= times[i - 1]), from = 0, counted = 0, days = new Map(), kept = null;
  const firstAt = (edge) => { let a = 0, b = times.length; while (a < b) { const m = (a + b) >> 1; if (times[m] < edge) a = m + 1; else b = m; } return a; };
  return {
    add(t) { if (t < times[times.length - 1]) sorted = false; times.push(t); },
    steps: () => Float64Array.from(times, (t, i) => (i ? t - times[i - 1] : t)),
    since(edge) {
      const again = !sorted;
      if (again) { times.sort((a, b) => a - b); sorted = true; }
      const at = firstAt(edge);
      if (again || at !== from) { from = counted = at; days = new Map(); kept = null; }
      if (from === times.length) return null;
      if (counted < times.length) kept = null;
      for (; counted < times.length; counted++) {
        const t = times[counted], d = counted > from ? t - times[counted - 1] : 0, k = localDay(t);
        days.set(k, (days.get(k) || 0) + POINT + (d > 0 && d < GAP ? d : 0));
      }
      return kept ||= { first: times[from], last: times[times.length - 1], ms: [...days.values()].reduce((a, b) => a + b, 0), byDay: Object.fromEntries([...days].map(([k, v]) => [k, Math.round(v / 6000) / 10])) };
    },
  };
}
