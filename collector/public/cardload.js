(() => {
  const TEAM = ['people', 'presence', 'limits', 'time', 'clients', 'totals', 'prompts', 'models', 'features', 'tokens', 'context', 'tools', 'errors', 'lines', 'flags', 'work'];
  const PERSON = [...TEAM, 'rhythm'];
  const zeros = (n) => Array(n).fill(0);
  const blank = () => ({
    prompts: 0, sessions: 0, tokens: 0, cost: 0, requests: 0, activeMinutes: 0, activeDays: 0, lastActive: null, avgPrompt: null, autonomy: null, toolsPerPrompt: null,
    tools: 0, toolFail: 0, apiErrors: 0, failRate: null, asks: 0, rejects: 0, decisions: 0, cacheHit: null, compactions: 0, medianWait: null,
    features: { skills: 0, mcp: 0, subagents: 0, web: 0, edits: 0, mentions: 0 }, featureNames: { skills: [], mcp: [], subagents: [], plugins: [] },
    output: { added: 0, removed: 0 }, models: [], effort: {}, clients: [], context: null, mix: {}, runs: { prompts: 0, long: 0, chat: 0, smooth: 0, longest: 0 },
    work: { you: 0, agent: 0, days: [] }, today: { you: 0, youByHour: zeros(24), usualYou: 0, typicalYou: zeros(24) }, recent: [], flags: [], hiddenFlags: [], plan: null,
    five_pct: null, week_pct: null, now: { lastTs: null, last: null, toolTs: null, doing: null, tool: null, promptTs: null, everTs: null, sessions: [] },
  });
  function merge(parts, { single = false } = {}) {
    const out = { headline: {} }, by = new Map();
    for (const r of parts) for (const [k, v] of Object.entries(r || {})) {
      if (k === 'people') {
        for (const p of v || []) {
          const key = single ? '' : p.user_key;
          const o = by.get(key) || by.set(key, blank()).get(key);
          for (const [f, x] of Object.entries(p)) if (!(f === 'user_key' && x == null)) o[f] = x;
        }
      } else if (k === 'headline') Object.assign(out.headline, v);
      else out[k] = v;
    }
    const order = (parts.find((r) => r?.people && r.feedback !== undefined)?.people || []).map((p) => p.user_key);
    out.people = [...by.values()].filter((p) => p.user_key != null).sort((a, b) => order.indexOf(a.user_key) - order.indexOf(b.user_key));
    return out;
  }
  async function load(get, names, qs) {
    return Promise.all(names.map((n) => get(`/api/card/${n}?${qs}`)));
  }
  function person(m) {
    if (m.person) return m;
    const p = m.people[0] || null;
    return { person: p, rhythm: p?.rhythm || null, tools: p?.toolList || [], recent: m.recent || [], projectTime: m.projectTime || [], promptTraits: m.promptTraits || null, tokenMix: m.tokenMix || null, codeLines: m.codeLines || null };
  }
  globalThis.PuddleCards = { TEAM, PERSON, merge, load, person };
})();
