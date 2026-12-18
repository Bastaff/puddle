(() => {
  if (globalThis.PuddleScrollExit) return;
  let frame = 1000 / 60, last = 0, list = null, dir = 0;
  const ds = [], tick = (t0) => requestAnimationFrame((t) => { ds.push(t - t0); if (ds.length < 20) tick(t); else frame = ds.sort((a, b) => a - b)[10]; });
  requestAnimationFrame(tick);
  const root = document.scrollingElement || document.documentElement;
  const scroller = (el) => {
    for (; el && el !== root && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    }
    return null;
  };
  const atEnd = (el, d) => (d > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 1 : el.scrollTop <= 0);
  const reset = () => { if (list) list.classList.remove('let-go', 'hold'); list = null; dir = 0; };
  addEventListener('wheel', (e) => {
    const t = e.timeStamp, fresh = t - last > 2.5 * frame;
    last = t;
    if (!fresh || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const el = scroller(e.target);
    const d = Math.sign(e.deltaY);
    if (!el || el !== list || d !== dir) { reset(); if (!el) return; list = el; dir = d; el.classList.add('hold'); }
    el.classList.toggle('let-go', atEnd(el, d));
  }, { passive: true, capture: true });
  addEventListener('pointerover', (e) => { if (list && !list.contains(e.target)) reset(); }, { passive: true });
  globalThis.PuddleScrollExit = {};
})();
