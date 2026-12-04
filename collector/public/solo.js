import { K } from '/craft.js';
import { esc } from '/you.js';
import { CAT, FLAG_IC } from '/person.js';


const nf = (n) => new Intl.NumberFormat().format(Math.round(n || 0));
const hm = (m) => `${Math.floor((m || 0) / 60)}:${String(Math.round((m || 0) % 60)).padStart(2, '0')}`;
const sev = (v) => (v >= 95 ? 'var(--critical)' : v >= 80 ? 'var(--warn)' : 'var(--s1)');
const at = (t) => (t ? new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const ago = (ms) => (ms < 3600_000 ? `${Math.max(1, Math.round(ms / 60_000))}m` : ms < 86400_000 ? `${Math.round(ms / 3600_000)}h` : `${Math.round(ms / 86400_000)}d`);
const track = (v, c) => `<em class="tw-bar tw-track"><span style="width:${Math.max(2, Math.min(100, v || 0))}%"><i style="flex:1;background:${c}"></i></span></em>`;
const row = (name, bar, val) => `<div class="tw-row"><span class="tw-nm">${name}</span>${bar}<b>${val}</b></div>`;
const muted = (t) => ` <small class="so-m">${t}</small>`;
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const FLAG_LABEL = { quiet: 'Gone quiet', failures: 'Actions failing', broken: 'Tool broken', stuck: 'Going in circles', hook: 'Hook erroring', ratelimit: 'Rate limited', auth: 'Login refused', limit: 'Plan almost used up', friction: 'Approves by hand a lot', rejects: 'Says no often', context: 'Memory fills up', heavy: 'Token use spiked', version: 'Old Claude Code', subagents: 'Costly sub-agents', longconvos: 'Long conversations', oldkey: 'Activity delayed', offline: 'Puddle offline', app: 'Old Puddle', statusline: 'Status line missing', limits: 'No limit reading', titles: 'Missing titles', macerrors: 'Puddle errors' };

const planList = (P) => (P?.plan && !P.plan.stale ? (P.plan.agents?.length ? P.plan.agents : [P.plan]) : []);
const flagsOf = (P) => {
  const f = [...(P?.flags || [])];
  const rank = { warn: 0, info: 1 };
  return f.sort((a, b) => (Boolean(a.acknowledged) - Boolean(b.acknowledged)) || (rank[a.level] ?? 1) - (rank[b.level] ?? 1));
};
const evidence = (x) => {
  const e = x.evidence || {}, pc = (a, b) => `${Math.round((a / Math.max(1, b)) * 100)}%`;
  switch (x.kind) {
    case 'failures': return e.calls ? [pc(e.fails, e.calls), `steps failed · ${Math.round((e.expected || 0.06) * 100)}% is normal`] : null;
    case 'broken': return e.calls ? [pc(e.fails, e.calls), 'of tries failed'] : null;
    case 'hook': return e.runs ? [`${nf(e.errors)}/${nf(e.runs)}`, 'runs failed'] : null;
    case 'limit': return e.five != null || e.week != null ? [`${Math.max(e.five ?? 0, e.week ?? 0)}%`, 'of the plan used'] : null;
    case 'context': return e.autoCompactions ? [nf(e.autoCompactions), 'squeezes'] : null;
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
    draw(card, { p }, { hover, rows }) {
      if (!hover) return;
      const t = p.today || {}, by = t.youByHour || [], typ = t.typicalYou || [], nowH = new Date().getHours();
      const pad = (h) => String(h).padStart(2, '0');
      for (const i of card.querySelectorAll('.pv-bars i')) {
        const h = +i.dataset.h;
        hover(i, () => `<b>${pad(h)}:00–${pad((h + 1) % 24)}:00</b>` + rows([['Today', h > nowH ? 'later today' : `${hm(by[h] || 0)} h`, 'var(--s2)'], ['Usual day', `${hm(typ[h] || 0)} h`]]));
      }
      const now = card.querySelector('.pv-day em');
      if (now) hover(now, () => { const since = p.now?.lastTs ? Date.now() - p.now.lastTs : Infinity, seen = p.now?.everTs || p.lastActive;
        return `<b>${kind === 'work' ? 'Working now' : kind !== 'off' ? `Idle for ${ago(since)}` : seen ? `Last active ${ago(Date.now() - seen)} ago` : 'No activity yet'}</b>`; });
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
      const body = `<div class="so-lc">${cols.map(([id, name, l, w, v, r, kind]) => `<span class="so-lcol ${kind}${v >= 95 ? ' bad' : v >= 80 ? ' warn' : ''}" tabindex="0" data-tip="${esc(`${name} · ${w}`)}" data-v="${v}" data-r="${r || ''}" style="--c:${globalThis.PuddleAgents?.color(id) || sev(v)}"><b>${v}%</b><span class="so-lf"><i style="height:${Math.max(3, Math.min(100, v))}%"></i></span><small>${globalThis.PuddleAgents?.mark(id, 12) || ''}${l}</small></span>`).join('')}</div>`;
      return K.shell('limits', 'Limits', '', `${hi[4]}%`, '', body, '', size);
    },
    draw(card, ctx, { hover, rows }) {
      if (!hover) return;
      for (const c of card.querySelectorAll('.so-lcol')) hover(c, () => `<b>${esc(c.dataset.tip)}</b>` + rows([['Used', `${c.dataset.v}%`, sev(+c.dataset.v)], ['Left', `${Math.max(0, 100 - c.dataset.v)}%`], ...(c.dataset.r ? [['Resets', esc(at(+c.dataset.r))]] : [])]));
    },
  },
  flags: {
    html({ p, period, rate, size }) {
      const f = flagsOf(p);
      if (!f.length) return `<section class="card issues so-issues clear" data-sz="${size}" data-learn="pv:flags"><h2 class="sr-only">Needs a look</h2><p class="cr-big at-big">✓<span class="cr-per">all clear</span></p></section>`;
      const open = f.filter((x) => !x.acknowledged), warn = open.filter((x) => x.level === 'warn').length;
      const items = f.map((x) => {
        const e = evidence(x), lab = FLAG_LABEL[x.kind] || x.kind;
        const text = String(x.text || '').replace(new RegExp(`^${reEsc(lab)}:\\s*`, 'i'), '').replace(/^./, (c) => c.toUpperCase());
        return `<li class="att so-at ${x.level}${x.acknowledged ? ' ack' : ''}" data-k="${esc(x.kind)}" data-learn="flag:${esc(x.kind)}"><span class="att-ic" aria-hidden="true">${FLAG_IC[x.kind] || '•'}</span>
          <span class="so-att"><b><span>${esc(lab)}</span>${x.at ? `<time class="so-when" datetime="${new Date(x.at).toISOString()}" title="${esc(new Date(x.at).toLocaleString())}">${ago(Math.max(0, Date.now() - x.at))}</time>` : ''}</b>${size === 's' ? '' : `<small>${esc(text)}</small>`}</span>
          ${size === 's' ? '' : e ? `<span class="so-ev"><b>${esc(e[0])}</b><small>${esc(e[1])}</small></span>` : '<span class="so-ev"></span>'}
          ${rate ? `<span class="att-fb">${x.acknowledged ? '<button data-v="undo" title="Undo">✓ noted</button>' : '<button data-v="yes" title="Useful, keep it" aria-label="Useful">✓</button><button data-v="no" title="Not an issue, hide for 14 days" aria-label="Not an issue">✕</button>'}</span>` : ''}</li>`;
      }).join('');
      return `<section class="card issues so-issues" data-sz="${size}" data-learn="pv:flags"><h2 class="sr-only">Needs a look</h2><p class="cr-big at-big">${open.length || f.length}<span class="cr-per">${warn ? `${warn} urgent` : open.length ? 'to look at' : 'noted'}</span></p><ul class="attention so-list">${items}</ul></section>`;
    },
    draw(card, ctx, { hover, rows }) {
      const l = card.querySelector('.so-list');
      if (l) { const m = () => { l.classList.toggle('can', l.scrollHeight > l.clientHeight + 1); l.classList.toggle('more', l.scrollTop + l.clientHeight < l.scrollHeight - 2); }; m(); l.addEventListener('scroll', m, { passive: true }); K.keep(l, m); }
      const f = flagsOf(ctx.p);
      if (hover) for (const li of card.querySelectorAll('.so-at')) { const x = f.find((y) => y.kind === li.dataset.k); if (x) hover(li.querySelector('.so-att'), () => `<b>${esc(FLAG_LABEL[x.kind] || x.kind)}</b><div>${esc(x.text)}</div>`); }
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
          if (!left.length) { card.classList.add('clear'); card.querySelector('.so-list')?.remove(); if (big) big.innerHTML = '✓<span class="cr-per">all clear</span>'; return; }
          if (big) big.innerHTML = `${open.length || left.length}<span class="cr-per">${warn ? `${warn} urgent` : open.length ? 'to look at' : 'noted'}</span>`;
        };
        if (v === 'no') setTimeout(() => { li.remove(); tally(); }, 260); else { li.classList.toggle('ack', v === 'yes'); tally(); }
        ctx.reload?.();
      };
    },
  },
  convos: {
    html({ data, period, size, links }) {
      const all = data.recent || [], list = all.slice(0, 10), mx = Math.max(1, ...list.map((c) => c.minutes || 0));
      if (!list.length) return K.none('convos', 'Conversations', period, '—', '', size);
      const rows$ = list.map((c) => { const href = links?.project?.(c); return `<${href ? `a href="${esc(href)}"` : 'span'} class="pw-lb" style="--c:var(--s1);--w:${((c.minutes || 0) / mx) * 100}%"><b>${esc(c.title || 'Untitled')}</b><small>${esc(String(c.project || '').split('/').pop())}</small><span class="pw-ppl"></span><em>${K.hrs(c.minutes || 0)}</em></${href ? 'a' : 'span'}>`; }).join('');
      return K.shell('convos', '', '', `${nf(all.length)}<span class="pl-u">conversations</span><span class="cr-per">${K.perH(period)}</span>`, '', `<div class="pw pw8">${rows$}${'<span class="pw-lb pw-slot" aria-hidden="true"></span>'.repeat(Math.max(0, 10 - list.length))}</div>`, '', size).replace('class="card cr ', 'class="card cr cr-what so-convos ');
    },
    draw(card) {
      const l = card.querySelector('.pw8'); if (!l) return;
      const m = () => { l.classList.toggle('can', l.scrollHeight > l.clientHeight + 1); l.classList.toggle('more', l.scrollTop + l.clientHeight < l.scrollHeight - 2); };
      m(); l.addEventListener('scroll', m, { passive: true }); K.keep(l, m);
    },
  },
  steps: {
    html({ data, p, period, size }) {
      const mix = p.mix || {}, tot = Object.values(mix).reduce((a, b) => a + (b || 0), 0);
      if (!tot) return K.none('steps', 'Agent steps', period, '—', '', size);
      const seg = `<em class="tw-seg">${Object.keys(CAT).filter((k) => mix[k]).map((k) => `<i style="flex:${mix[k]};background:${CAT[k].c}" data-k="${k}">${mix[k] / tot >= 0.12 ? `<span data-n="${CAT[k].short.length}">${CAT[k].short}</span>` : ''}</i>`).join('')}</em>`;
      const tools = (data.tools || []).filter((t) => t.calls).slice(0, 2).map((t) => { const r = (t.failures || 0) / t.calls;
        return row(esc(String(t.tool).replace(/^mcp__/, '').replace(/__/g, ' · ').replace(/_/g, ' ')), track(r * 100, r > 0.1 ? 'var(--warn)' : 'var(--s1)'), `${nf(t.calls)}${muted(`· ${Math.round(r * 100)}% fail`)}`); }).join('');
      return K.shell('steps', '', '', `${nf(tot)}<span class="pl-u">agent steps</span>${size === 's' ? '' : `<span class="cr-per">${K.perH(period)}</span>`}`, '', `<div class="tw-rows">${row('Kind', seg, '')}${tools}</div>`, '', size);
    },
    draw(card, { p }, { hover, rows }) {
      if (!hover) return;
      const mix = p.mix || {}, tot = Math.max(1, Object.values(mix).reduce((a, b) => a + (b || 0), 0));
      for (const i of card.querySelectorAll('.tw-seg i[data-k]')) { const k = i.dataset.k; hover(i, () => `<b>${esc(CAT[k].label)}</b>` + rows([['Share', `${Math.round((mix[k] / tot) * 100)}% of steps`, CAT[k].c], ['Steps', nf(mix[k])]])); }
    },
  },
  friction: {
    html({ p, period, size }) {
      const c = p.context || {}, w = p.medianWait, fr = p.failRate;
      if (!w && fr == null && !c.sessions) return K.none('friction', 'Friction', period, '—', '', size);
      const list = [
        fr != null && ['Steps failing', fr * 100, `${Math.round(fr * 100)}%${muted('· about 6% is normal')}`, fr > 0.1 ? 'var(--warn)' : 'var(--s1)'],
        c.sessions && ['Context, usual', c.typical || 0, `${c.typical ?? '—'}%${muted(`· max ${c.max ?? '—'}%`)}`, 'var(--s1)'],
        c.sessions && ['Squeezed', Math.min(100, ((p.compactions || 0) / Math.max(1, c.sessions)) * 100), `${nf(p.compactions)}${muted(`· in ${nf(c.sessions)} chats`)}`, 'var(--s1)'],
      ].filter(Boolean);
      const big = w ? (w >= 60_000 ? `${Math.floor(w / 6e4)}m ${Math.round((w % 6e4) / 1000)}s` : `${Math.round(w / 1000)}s`) : '—';
      return K.shell('friction', '', period, big, w ? 'usual wait for the agent per prompt' : '', `<div class="tw-rows">${list.map(([n, v, t, c2]) => row(n, track(v, c2), t)).join('')}</div>`, '', size);
    },
  },
};
