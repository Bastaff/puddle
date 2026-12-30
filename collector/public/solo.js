import { K } from '/craft.js';
import '/fmt.js';
import { CAT } from '/person.js';
import '/look.js';


const { esc, num: nf, clock: hm } = globalThis.PuddleFmt;
const at = (t) => (t ? new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const ago = (ms) => globalThis.PuddleFmt.ago(Date.now() - Math.max(ms, 60_000));
const track = (v, c) => `<em class="tw-bar tw-track"><span style="width:${Math.max(2, Math.min(100, v || 0))}%"><i style="flex:1;background:${c}"></i></span></em>`;
const row = (name, bar, val) => `<div class="tw-row"><span class="tw-nm">${name}</span>${bar}<b>${val}</b></div>`;
const muted = (t) => ` <small class="so-m">${t}</small>`;
const kindOf = (t) => /^(Read|Grep|Glob|LS|NotebookRead)$/.test(t) ? 'read' : /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t) ? 'edit' : /^(Bash|BashOutput|KillShell|KillBash|Monitor)$/.test(t) ? 'run' : /^(WebFetch|WebSearch)$/.test(t) ? 'web' : /^(Agent|Task|Skill|Workflow)$/.test(t) ? 'agent' : /^mcp(__|_tool$)/.test(String(t)) ? 'mcp' : 'other';
const toolName = (t) => String(t).replace(/^mcp__/, '').replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=__|$)/i, 'Connector').replace(/__/g, ' · ').replace(/_/g, ' ');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const { IC: FLAG_IC, LABEL: FLAG_LABEL, sev, plans: planList, order } = globalThis.PuddleLook;

const toolsOf = (p, data) => (p.toolStats || data?.tools || []).filter((t) => t.calls).sort((a, b) => b.calls - a.calls);
const flagsOf = (P) => order(P?.flags || []);
const evidence = (x) => {
  const e = x.evidence || {}, pc = (a, b) => `${Math.round((a / Math.max(1, b)) * 100)}%`;
  switch (x.kind) {
    case 'failures': return e.calls ? [pc(e.fails, e.calls), `steps failed · ${Math.round((e.expected || 0.06) * 100)}% is normal`] : null;
    case 'broken': return e.calls ? [pc(e.fails, e.calls), 'of tries failed'] : null;
    case 'hook': return e.runs ? [`${nf(e.errors)}/${nf(e.runs)}`, 'runs failed'] : null;
    case 'limit': return e.five != null || e.week != null ? [`${Math.max(e.five ?? 0, e.week ?? 0)}%`, 'of the plan used'] : null;
    case 'context': return e.autoCompactions ? [nf(e.autoCompactions), 'context full'] : null;
    case 'ratelimit': return e.n429 ? [nf(e.n429), 'slow-downs'] : null;
    case 'stuck': return e.longest ? [nf(e.longest), 'tries in a row'] : null;
    case 'friction': return e.prompts ? [(e.asks / Math.max(1, e.prompts)).toFixed(1), 'allows per prompt'] : null;
    case 'version': return e.mine ? [e.mine, e.newest ? `newest ${e.newest}` : 'version'] : null;
    default: return null;
  }
};

export function soloTeam(data) {
  const P = data.person || {};
  return { people: P.user_key ? [P] : [], projectTime: data.projectTime || [], promptTraits: data.promptTraits || null, tokenMix: data.tokenMix || null, when: data.when || null, codeLines: data.codeLines || null, headline: {} };
}

export const SOLO = {
  today: {
    html({ p, size }) {
      const { since, kind } = globalThis.TeamCards.presence(p), T = globalThis.TeamCards.todayParts(p, kind === 'work' || kind === 'online');
      return `<section class="card so-today" data-sz="${size}" data-learn="pv:today"><h2 class="sr-only">Today</h2><div class="ppv"><div class="pv-pad">${T.big}</div>${T.day}</div></section>`;
    },
    draw(card, { p }, { hover }) {
      if (!hover) return;
      const t = p.today || {}, by = t.youByHour || [], typ = t.typicalYou || [], nowH = new Date().getHours();
      const pad = (h) => String(h).padStart(2, '0');
      for (const i of card.querySelectorAll('.pv-bars i')) {
        const h = +i.dataset.h;
        hover(i, () => K.tip(`${pad(h)}:00–${pad((h + 1) % 24)}:00`, [h <= nowH && ['Today', `${hm(by[h] || 0)} h`, 'var(--you)'], ['Usual day', `${hm(typ[h] || 0)} h`, 'var(--ghost)']]));
      }
      const now = card.querySelector('.pv-day em');
      if (now) hover(now, () => { const { kind } = globalThis.TeamCards.presence(p), since = p.now?.lastTs ? Date.now() - p.now.lastTs : Infinity, seen = p.now?.everTs || p.lastActive;
        return K.tip('', [[kind === 'work' ? 'Working now' : kind !== 'off' ? `Idle for ${ago(since)}` : seen ? `Last active ${ago(Date.now() - seen)} ago` : 'No activity yet', '']]); });
    },
  },
  limits: {
    html({ p, size }) {
      const pl = planList(p);
      if (!pl.length) return K.none('limits', 'Limits', '', '—', p.plan?.stale ? 'unknown right now' : '', size);
      const cols = pl.flatMap((a) => {
        const AG = globalThis.PuddleAgents, id = AG?.planTool(a.agent) || a.agent, name = a.label || AG?.agent(id).short || id;
        return [[id, name, '7D', '7 days', a.week_pct, a.week_reset, 'long'], [id, name, '5H', '5 hours', a.five_pct, a.five_reset, 'short']];
      }).filter((c) => c[4] != null).map((c) => { c[4] = Math.round(c[4]); return c; });
      if (!cols.length) return K.none('limits', 'Limits', '', '—', '', size);
      const longs = cols.filter((c) => c[6] === 'long'), hi = [...(longs.length ? longs : cols)].sort((x, y) => y[4] - x[4])[0];
      const body = `<div class="so-lc">${cols.map(([id, name, l, , v, r, kind]) => `<span class="so-lcol ${kind}${v >= 95 ? ' bad' : v >= 80 ? ' warn' : ''}" tabindex="0" data-tip="${esc(name)}" data-r="${r || ''}" style="--c:${globalThis.PuddleAgents?.color(id) || sev(v)}"><b>${v}%</b><span class="so-lf"><i style="height:${Math.max(3, Math.min(100, v))}%"></i></span><small>${globalThis.PuddleAgents?.mark(id, 12) || ''}${l}</small></span>`).join('')}</div>`;
      return K.shell('limits', 'Limits', '', `<span class="so-lm" title="${esc(hi[1])}">${globalThis.PuddleAgents?.mark(hi[0], 24) || ''}</span>${hi[4]}%`, '', body, '', size);
    },
    draw(card, ctx, { hover }) {
      if (!hover) return;
      for (const c of card.querySelectorAll('.so-lcol')) hover(c, () => (c.dataset.r ? K.tip(c.dataset.tip, [['Resets', esc(at(+c.dataset.r))]]) : K.tip('', [[c.dataset.tip, '']])));
    },
  },
  flags: {
    html({ p, period, rate, size }) {
      const f = flagsOf(p);
      if (!f.length) return `<section class="card issues so-issues clear" data-sz="${size}" data-learn="pv:flags"><h2 class="sr-only">Needs a look</h2><p class="cr-big at-big">${globalThis.PuddleLook.head(0, 0, 0)}</p></section>`;
      const open = f.filter((x) => !x.acknowledged), warn = open.filter((x) => x.level === 'warn').length;
      const items = f.map((x) => {
        const e = evidence(x), lab = FLAG_LABEL[x.kind] || x.kind;
        const text = String(x.text || '').replace(new RegExp(`^${reEsc(lab)}:\\s*`, 'i'), '').replace(/^./, (c) => c.toUpperCase());
        return `<li class="att so-at ${x.level}${x.acknowledged ? ' ack' : ''}" data-k="${esc(x.kind)}" data-learn="flag:${esc(x.kind)}"><span class="att-ic" aria-hidden="true">${FLAG_IC[x.kind] || '•'}</span>
          <span class="so-att"><b><span>${esc(lab)}</span>${x.at ? `<time class="so-when" datetime="${new Date(x.at).toISOString()}" title="${esc(new Date(x.at).toLocaleString())}">${ago(Math.max(0, Date.now() - x.at))}</time>` : ''}</b>${size === 's' ? '' : `<small>${esc(text)}</small>`}</span>
          ${size === 's' ? '' : e ? `<span class="so-ev"><b>${esc(e[0])}</b><small>${esc(e[1])}</small></span>` : '<span class="so-ev"></span>'}
          ${rate ? `<span class="att-fb">${globalThis.PuddleLook.rate(x.acknowledged)}</span>` : ''}</li>`;
      }).join('');
      return `<section class="card issues so-issues" data-sz="${size}" data-learn="pv:flags"><h2 class="sr-only">Needs a look</h2><p class="cr-big at-big">${globalThis.PuddleLook.head(open.length, warn, f.length)}</p><ul class="attention so-list">${items}</ul></section>`;
    },
    draw(card, ctx, { hover }) {
      const l = card.querySelector('.so-list');
      if (l) { const m = () => { l.classList.toggle('can', l.scrollHeight > l.clientHeight + 1); l.classList.toggle('more', l.scrollTop + l.clientHeight < l.scrollHeight - 2); }; m(); l.addEventListener('scroll', m, { passive: true }); K.keep(l, m); }
      const f = flagsOf(ctx.p);
      if (hover && card.dataset.sz === 's') for (const li of card.querySelectorAll('.so-at')) { const x = f.find((y) => y.kind === li.dataset.k); if (x) hover(li.querySelector('.so-att'), () => globalThis.TeamCards.flagTip(x)); }
      for (const li of card.querySelectorAll('.so-at')) for (const b of li.querySelectorAll('.att-fb button')) b.onclick = async (e) => {
        e.stopPropagation();
        const x = f.find((y) => y.kind === li.dataset.k);
        if (b.dataset.v === 'no') li.classList.add('gone');
        const r = await fetch('/api/flag-feedback', { method: 'POST', headers: { 'content-type': 'application/json', 'x-claude-usage': '1' }, body: JSON.stringify({ user_key: ctx.p.user_key, kind: li.dataset.k, verdict: b.dataset.v, text: x?.text }) }).catch(() => null);
        if (!r?.ok) { li.classList.remove('gone'); return; }
        globalThis.Sound?.play?.(b.dataset.v === 'no' ? 'remove' : 'toggle');
        const v = b.dataset.v, kind = li.dataset.k, p = ctx.p;
        p.flags = v === 'no' ? (p.flags || []).filter((y) => y.kind !== kind) : (p.flags || []).map((y) => (y.kind === kind ? { ...y, acknowledged: v === 'yes' } : y));
        if (v === 'no') p.hiddenFlags = [...new Set([...(p.hiddenFlags || []), kind])];
        const tally = () => {
          const left = [...card.querySelectorAll('.so-at')].filter((y) => !y.classList.contains('gone')), open = left.filter((y) => !y.classList.contains('ack')), warn = open.filter((y) => y.classList.contains('warn')).length;
          const big = card.querySelector('.at-big');
          if (!left.length) { card.classList.add('clear'); card.querySelector('.so-list')?.remove(); }
          if (big) big.innerHTML = globalThis.PuddleLook.head(open.length, warn, left.length);
        };
        if (v === 'no') setTimeout(() => { li.remove(); tally(); }, 260); else { li.classList.toggle('ack', v === 'yes'); tally(); }
        ctx.reload?.();
      };
    },
  },
  steps: {
    html(ctx) {
      const { data, p, period, size } = ctx, A = globalThis.TeamCards.all, mix = p.mix || {}, tot = Object.values(mix).reduce((a, b) => a + (b || 0), 0);
      if (!tot) return K.none('steps', 'Agent steps', period, '—', '', size);
      const seg = `<em class="tw-seg">${Object.keys(CAT).filter((k) => mix[k]).map((k) => `<i style="flex:${mix[k]};background:${CAT[k].c}" data-k="${k}">${mix[k] / tot >= 0.12 ? `<span data-n="${CAT[k].short.length}">${CAT[k].short}</span>` : ''}</i>`).join('')}</em>`;
      const list = toolsOf(p, data), failed = (t) => `${Math.round(((t.failures ?? t.fails ?? 0) / t.calls) * 100)}% fail`, [on, rest] = A.cut(list, 2), per = `<span class="cr-per">${K.perH(period)}</span>`, big = `${nf(tot)}<span class="pl-u">agent steps</span>`;
      if (A.is(ctx, 'steps')) return A.of('steps', `${big}${per}`, list.map((t) => A.row({ n: esc(toolName(t.tool)), s: failed(t), v: nf(t.calls), w: t.calls / list[0].calls, c: CAT[kindOf(t.tool)].c })).join(''));
      const tools = on.map((t) => row(esc(toolName(t.tool)), track((t.calls / tot) * 100, CAT[kindOf(t.tool)].c), `${nf(t.calls)}${muted(`· ${failed(t)}`)}`)).join('');
      return K.shell('steps', '', '', `${big}${size === 's' ? '' : per}`, '', `<div class="tw-rows">${row('Kind', seg, '')}${tools}${rest.length ? A.more(rest.length) : ''}</div>`, '', size);
    },
    draw(card, ctx, { hover }) {
      const { p, data } = ctx, { cues, cut, restRow } = globalThis.TeamCards.all;
      cues(card, ctx, 'steps');
      if (!hover) return;
      const mix = p.mix || {}, tot = Math.max(1, Object.values(mix).reduce((a, b) => a + (b || 0), 0));
      const by = (k) => {
        const [l, rest] = cut(toolsOf(p, data).filter((t) => kindOf(t.tool) === k), 3), left = rest.reduce((a, t) => a + t.calls, 0), m = Math.max(1, l[0]?.calls || 0);
        return l.length > 1 ? [...l.map((t) => ({ c: CAT[k].c, w: t.calls / m, n: esc(toolName(t.tool)), v: nf(t.calls) })), ...restRow(rest, left / m, nf(left))] : [];
      };
      for (const i of card.querySelectorAll('.tw-seg i[data-k]')) { const k = i.dataset.k; hover(i, () => globalThis.TeamCards.ptt(esc(CAT[k].label), `${Math.round((mix[k] / tot) * 100)}%`, `<i style="background:${CAT[k].c}"></i>${nf(mix[k])} steps`, by(k))); }
    },
  },
  friction: {
    html({ p, period, size }) {
      const c = p.context || {}, w = p.medianWait, fr = p.failRate;
      if (!w && fr == null && !c.sessions) return K.none('friction', 'Friction', period, '—', '', size);
      const list = [
        fr != null && ['Steps failing', fr * 100, `${Math.round(fr * 100)}%${muted('· about 6% is normal')}`, fr > 0.1 ? 'var(--warn)' : 'var(--s1)'],
        c.sessions && ['Context', c.typical || 0, `${c.typical ?? '—'}%${muted(`· max ${c.max ?? '—'}%`)}`, 'var(--s1)'],
        c.sessions && ['Context full', Math.min(100, ((p.compactions || 0) / Math.max(1, c.sessions)) * 100), `${nf(p.compactions)}${muted(`· in ${nf(p.sessions || c.sessions)} chats`)}`, 'var(--s1)'],
      ].filter(Boolean);
      const ws = Math.round((w || 0) / 1000), big = w ? (ws >= 60 ? `${Math.floor(ws / 60)}m ${ws % 60}s` : `${ws}s`) : '—';
      return K.shell('friction', '', period, big, w ? 'usual wait for the agent per prompt' : '', `<div class="tw-rows">${list.map(([n, v, t, c2]) => row(n, track(v, c2), t)).join('')}</div>`, '', size);
    },
  },
};
