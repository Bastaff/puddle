(() => {
  const real = globalThis.fetch.bind(globalThis), inApp = Boolean(globalThis.__TAURI_INTERNALS__), scheme = document.currentScript.dataset.scheme;
  const locked = (r) => r.status === 401 && r.headers.get('www-authenticate') === 'Puddle';
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const ready = new Promise((ok) => (document.body ? ok() : addEventListener('DOMContentLoaded', () => ok(), { once: true })));
  let asked = 0, offered = false;
  async function ask() {
    if (Date.now() - asked < 900) return;
    asked = Date.now(); await ready;
    const f = document.createElement('iframe'); f.hidden = true; f.src = '/__puddle/let_in';
    document.documentElement.append(f); setTimeout(() => f.remove(), 800);
  }
  async function offer() {
    if (offered) return; offered = true; await ready;
    const a = document.createElement('a'); a.textContent = 'Open in Puddle'; a.id = 'open-in-puddle';
    a.href = `${scheme}://open?to=${encodeURIComponent(location.pathname)}`;
    a.style.cssText = 'position:fixed;left:50%;bottom:2rem;transform:translateX(-50%);z-index:2147483000;padding:.75rem 1.25rem;border-radius:999px;background:#0865fc;color:#fff;font:700 .9375rem/1.2 system-ui;text-decoration:none';
    document.body.append(a);
  }
  globalThis.fetch = async (u, o) => {
    let r = await real(u, o);
    for (const ms of inApp ? [100, 200, 400, 800, 1500, 3000, 5000] : []) { if (!locked(r)) return r; ask(); await wait(ms); r = await real(u, o); }
    if (!inApp && self === top && locked(r)) offer();
    return r;
  };
  if ('locked' in document.documentElement.dataset) (async () => {
    let last = 0; try { last = Number(sessionStorage.getItem('puddle-go')) || 0; sessionStorage.setItem('puddle-go', String(Date.now())); } catch {}
    const r = await globalThis.fetch('/api/theme').catch(() => null);
    if (r?.ok) { if (Date.now() - last < 3000) await wait(3000); location.replace(location.href); }
  })();
})();
