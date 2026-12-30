const NEXT = /^(1d|7d|30d|90d):(\d+)-(\d+)$/;

export function spansOf(sp) {
  const first = { range: String(sp.get('range') || '7d'), from: Number(sp.get('from')), to: Number(sp.get('to')) };
  const wider = String(sp.get('wider') || '').split(',').map((x) => x.match(NEXT)).filter(Boolean).slice(0, 3).map(([, range, from, to]) => ({ range, from: Number(from), to: Number(to) }));
  return [first, ...wider];
}

export async function openWork(ask, { spans, person = null, project = null, session = null, sub = null }) {
  const tree = (span, q = {}) => ask('tree', span, q);
  const find = async (span, people) => {
    if (project == null) return person != null ? [person] : people.length === 1 ? [people[0].key] : people.length ? [] : null;
    const pool = person != null ? people.filter((p) => p.key === person) : people;
    const trees = await Promise.all(pool.map((p) => tree(span, { person: p.key, all: true })));
    const has = pool.filter((p, i) => trees[i]?.rows?.some((x) => x.name === project)).map((p) => p.key);
    if (session == null) return has.length ? has : null;
    const convs = await Promise.all(has.map((key) => tree(span, { person: key, project, all: true })));
    const at = has.findIndex((key, i) => convs[i]?.rows?.some((c) => c.session === session));
    return at < 0 ? null : [has[at]];
  };
  let hit = null, first = null;
  for (const span of spans) {
    const top = await tree(span), keys = await find(span, top?.rows || []);
    first ||= { span, top, keys: person != null ? [person] : [] };
    if (keys) { hit = { span, top, keys }; break; }
  }
  const { span, top, keys } = hit || first, one = keys.length === 1 ? keys[0] : null;
  const wants = one == null ? keys.map((key) => ['tree', { person: key, open: true }]) : [
    ['series', { person: one, project, session, sub }], ['tools', { person: one, project, session }], ['tree', { person: one, open: true }],
    ...(project != null ? [['tree', { person: one, all: true, open: true }]] : []),
    ...(session != null ? [['tree', { person: one, project, all: true }]] : []),
    ...(sub != null ? [['tree', { person: one, project, session }], ['tree', { person: one, project, session, all: true }]] : []),
  ];
  const got = await Promise.all(wants.map(async ([what, q]) => [what, q, await ask(what, span, q)]));
  return { range: span.range, found: Boolean(hit), keys, name: top?.rows?.find((p) => p.key === one)?.name ?? null, answers: [['tree', {}, top], ...got].filter((x) => x[2]) };
}
