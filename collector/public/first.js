(() => {
  const q = new URLSearchParams(globalThis.PUDDLE_Q ?? location.search), S = globalThis.PuddleWorkSite;
  const embed = q.has('embed'), demo = q.get('demo'), team = q.get('team'), user = q.get('user'), crew = demo && q.get('crew');
  const read = (store, k) => { try { return JSON.parse(globalThis[store].getItem(k) || 'null'); } catch { return null; } };
  const local = !('PUDDLE_Q' in globalThis) && /^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin);
  const pinned = embed && q.get('show') ? q.get('show').split(',').map((x) => x.split(':')[0]) : null;
  const off = new Set(globalThis.PUDDLE_OFF || []);
  const shown = (page, id) => !off.has(id) && (pinned ? pinned.includes(id) : !(read('localStorage', 'joule-layout')?.[page]?.hidden || []).includes(id));
  const tz = () => -new Date().getTimezoneOffset();
  const span = (r) => { const { from, to } = PuddleWhen.span(r); return { from, to, tz: tz() }; };
  const nav = () => (embed ? [] : [local ? '/api/site-nav' : '/api/me/nav']);
  const colour = () => (demo !== '1' || read('localStorage', 'puddle-colour') ? ['/api/me/colour'] : []);
  const layout = () => (pinned ? [] : ['/api/me/layout']);
  const ahead = (...lists) => PuddleAsk.ahead(lists.flat().filter(Boolean));
  const pack = (...urls) => { const list = urls.flat().filter(Boolean); return !list.length ? [] : local ? [list] : list; };

  const extra = [team && `team=${encodeURIComponent(team)}`, user && `user=${encodeURIComponent(user)}`, demo && 'demo=1', crew && `crew=${encodeURIComponent(crew)}`].filter(Boolean).join('&');
  const of = (path) => ({ from, to, tz }) => `${path}?from=${from}&to=${to}&tz=${tz}${extra ? '&' + extra : ''}`;
  const site = { api: of('/api/person'), cards: (name, p) => of(`/api/cards/${name}`)(p), card: (name, p) => of(`/api/card/${name}`)(p),
    stream: `/api/stream${team ? `?team=${encodeURIComponent(team)}` : demo ? `?demo=1${crew ? `&crew=${encodeURIComponent(crew)}` : ''}` : ''}` };
  const tree = (r, key) => [S.url('tree', { range: r }), key != null && S.url('tree', { range: r, person: key, open: true })];

  function person(more = []) {
    const r = embed ? '7d' : PuddleWhen.kept(), p = span(r), key = user ?? (demo ? null : S.me() ?? 'me');
    const cards = PuddleCards.PERSON.map((n) => site.card(n, p)), work = [shown('person', 'what') ? tree(r, key) : [], shown('person', 'week') && key != null && S.url('series', { range: '90d', person: key })].flat();
    if (local) return ahead(pack(cards, more), pack(work), layout(), nav(), colour());
    ahead(nav(), layout(), cards, colour(), user && of('/api/macs')(p), work, more);
  }
  const ATLAS = { 110: '/vendor/countries-110m.json', 50: '/vendor/countries-50m.json' };
  const atlas = () => (read('localStorage', 'puddle-atlas') === 50 ? [110, 50] : [110]);
  function view(r, { skip = '', beat = null } = {}) {
    const { from, to, tz } = span(r), b = beat ? { beat } : {};
    return { board: `/api/board?${new URLSearchParams({ from, to, ...b })}`, cards: new URLSearchParams({ from, to, tz, parts: 'core', ...(skip ? { skip } : {}), ...b }) };
  }
  function board() {
    const kept = read('localStorage', 'cu2') || {}, r = embed || !kept.range || kept.range === 'today' ? '7d' : kept.range;
    if (kept.demo && demo !== '1') return;
    const add = demo === '1' ? `&demo=1${crew ? `&crew=${encodeURIComponent(crew)}` : ''}` : team ? `&team=${encodeURIComponent(team)}` : '';
    const v = view(r, { skip: shown('team', 'plugins') ? '' : 'features' }), { from, to } = span(r);
    ahead(nav(), layout(), `${v.board}${add}`, PuddleCards.TEAM.map((n) => `/api/card/${n}?${v.cards}${add}`), colour(), demo !== '1' && team && !document.hidden && `/api/macs?${new URLSearchParams({ from, to })}${add}`,
      shown('team', 'what') && S.url('tree', { range: r }), shown('team', 'map') && atlas().map((n) => ATLAS[n]));
  }
  function work() {
    const r = PuddleWhen.known(q.get('range')) || PuddleWhen.kept(), person = q.get('person'), project = q.get('project') ?? q.get('p'), session = q.get('session') ?? q.get('c'), sub = q.get('sub');
    const pick = project != null ? { project, session: session ?? undefined, sub: sub ?? undefined } : {}, at = { range: r, person };
    if (person == null || !q.get('range')) return ahead(local ? [] : nav(), colour(), S.openUrl({ range: r, person, project, session, sub }));
    ahead(local ? [] : nav(), colour(), S.url('tree', { range: r }), [S.url('series', { ...at, ...pick }), S.url('tools', { ...at, ...pick, sub: undefined }), S.url('tree', { ...at, open: true }), project != null && S.url('tree', { ...at, all: true, open: true }), session != null && S.url('tree', { ...at, project, all: true }),
      ...(sub != null ? [S.url('tree', { ...at, project, session }), S.url('tree', { ...at, project, session, all: true })] : [])]);
  }
  const releases = () => ahead(local ? [] : nav(), colour(), S.reportsOf(q.get('person')));
  function share(base, on) {
    const r = PuddleWhen.kept(), url = globalThis.PuddleWorkPub?.url;
    ahead(`${base}/person?from=${span(r).from}&to=${span(r).to}&tz=${tz()}`, on && url ? [url(base, 'tree', { range: r }), url(base, 'tree', { range: r, person: 'me', open: true })] : []);
  }
  globalThis.PuddleFirst = { site, extra, view, person, board, work, releases, share, atlas, ATLAS };
})();
