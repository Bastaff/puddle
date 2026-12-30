(() => {
  const INK = '#2b2118', YEL = '#ffca28';
  const body = (() => {
    const pts = [];
    for (let i = 0; i < 96; i += 1) {
      const t = (i / 96) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const x = Math.sign(c) * Math.abs(c) ** (2 / 4.2) * 10.4 * (1 + .05 * s), y = Math.sign(s) * Math.abs(s) ** (2 / 4.2) * 10;
      pts.push(`${(12 + x).toFixed(2)} ${(12.4 + y).toFixed(2)}`);
    }
    return `M${pts.join('L')}Z`;
  })();
  const st = (w = 1.4, c = INK) => `stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  const eye = (x, y, rx = 1.2, ry = 1.75) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${INK}"/><circle cx="${x - .35}" cy="${y - .7}" r=".42" fill="#fff" opacity=".85"/>`;
  const eyes = (y = 10.8, rx, ry, dx = 0) => eye(9 + dx, y, rx, ry) + eye(15 + dx, y, rx, ry);
  const smile = (w = 1.4) => `<path d="M9.4 15c1.5 1.1 3.7 1.1 5.2 0" ${st(w)}/>`;
  const grin = (tongue) => `<path d="M8.6 14h6.8c0 2.2-1.5 3.6-3.4 3.6s-3.4-1.4-3.4-3.6z" fill="${INK}"/>${tongue ? '<path d="M12 17.3c1.3 0 2.2-.7 2.4-1.9-.8-.5-1.6-.6-2.4-.6s-1.6.1-2.4.6c.2 1.2 1.1 1.9 2.4 1.9z" fill="#f2637e"/>' : ''}`;
  const frown = (y = 16.6) => `<path d="M9.2 ${y}c1.7-1.5 3.9-1.5 5.6 0" ${st(1.5)}/>`;
  const flat = (y = 15.6, x1 = 9.8, x2 = 14.2) => `<path d="M${x1} ${y}H${x2}" ${st()}/>`;
  const wave = (y = 15.6) => `<path d="M9.2 ${y}c1.1-.6 1.6.6 2.7 0s1.6.6 2.7 0" ${st()}/>`;
  const heart = (x, y, s = 1, c = '#e8365d') => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 2.3C-2.7.6-3.6-.8-3.6-1.9a1.8 1.8 0 0 1 3.6-.6 1.8 1.8 0 0 1 3.6.6c0 1.1-.9 2.5-3.6 4.2z" fill="${c}"/>`;
  const cheeks = '<ellipse cx="7.3" cy="13.8" rx="1.3" ry=".8" fill="#ff8a65" opacity=".55"/><ellipse cx="16.7" cy="13.8" rx="1.3" ry=".8" fill="#ff8a65" opacity=".55"/>';
  const sweat = '<path d="M18 6.6c-.9 1.3-1.3 2-1.3 2.6a1.3 1.3 0 0 0 2.6 0c0-.6-.4-1.3-1.3-2.6z" fill="#4fc3f7"/>';
  const E = {
    calm: () => eyes() + smile(),
    happy: () => `<path d="M7.6 11.2c.6-1.4 2.2-1.4 2.8 0M13.6 11.2c.6-1.4 2.2-1.4 2.8 0" ${st(1.5)}/>` + grin() + cheeks,
    love: () => heart(8.9, 10.9, 1.08) + heart(15.1, 10.9, 1.08) + grin(true),
    angry: () => `<path d="M6.9 8.3l3.6 1.5M17.1 8.3l-3.6 1.5" ${st(1.6)}/>` + eyes(11.6, 1.2, 1.45) + frown(),
    unsure: () => `<path d="M7.4 7.9c.9-.9 2.3-1 3.3-.3M13.4 9.1h3.1" ${st()}/>` + eye(9, 10.9) + eye(15, 11.2, 1.2, 1.5) + wave(),
    confused: () => [9, 15].map((x) => `<path d="M${x} 10.9m-.7 0a.7.7 0 1 1 .7.7 1.4 1.4 0 0 1-1.4-1.4 2.1 2.1 0 0 1 2.1-2.1" ${st(1.1)}/>`).join('') + wave(15.8),
    surprised: () => eyes(10.4, 1.4, 2.1) + `<ellipse cx="12" cy="15.9" rx="1.5" ry="1.9" fill="${INK}"/>`,
    focused: () => `<path d="M7.4 10h3.4M13.2 10h3.4" ${st(1.7)}/>` + eye(9.1, 11.6, 1.1, 1) + eye(15.1, 11.6, 1.1, 1) + flat(),
    look: () => eyes(10.8, 1.2, 1.75, 1.2) + `<path d="M10.2 15.4c1.1.6 2.6.6 3.8 0" ${st()}/>`,
    lookUp: () => eye(9, 10.2, 1.2, 1.6) + eye(15, 10.2, 1.2, 1.6) + `<circle cx="9.4" cy="9.4" r=".6" fill="#fff"/><circle cx="15.4" cy="9.4" r=".6" fill="#fff"/>` + `<path d="M10.4 15.6c.9.3 2.2.3 3.2-.2" ${st()}/>`,
    firm: () => `<path d="M7.2 8.9l3.4.6M16.8 8.9l-3.4.6" ${st(1.6)}/>` + eyes(11.2, 1.2, 1.5) + flat(15.8, 9.4, 14.6),
    skeptical: () => `<path d="M7.4 8.4c.9-.6 2.3-.7 3.3-.1M13.4 10h3.2" ${st()}/>` + eye(9, 10.9) + eye(15, 11.4, 1.2, 1.1) + `<path d="M9.8 15.8c1.4-.6 3-.6 4.4.2" ${st()}/>`,
    worried: () => `<path d="M7.2 9.4l2.9-1.1M16.8 9.4l-2.9-1.1" ${st()}/>` + eyes(11.2, 1.2, 1.6) + wave(16) + sweat,
    impatient: () => `<path d="M7.4 9.6h3.2M13.4 9.6h3.2" ${st(1.6)}/>` + eye(9.6, 11.4, 1.1, 1.3) + eye(15.6, 11.4, 1.1, 1.3) + `<path d="M9.4 16h5.2" ${st(1.5)}/><path d="M16.6 15.2c.8-.4 1.6-.4 2.2.2" ${st(1.1)}/>`,
    sorry: () => `<path d="M7.4 8.6l2.9 1M16.6 8.6l-2.9 1" ${st()}/>` + `<path d="M7.8 11.4c.5.8 2 .8 2.5 0M13.7 11.4c.5.8 2 .8 2.5 0" ${st(1.4)}/>` + `<path d="M10 15.4c1.2.7 2.8.7 4 0" ${st()}/>` + cheeks,
    wink: () => eye(9, 10.6) + `<path d="M13.5 10.8c.6-.9 2.4-.9 3 0" ${st(1.5)}/>` + grin(),
  };
  const S = (d) => `<g fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</g>`;
  const P = {
    brush: S('<path d="M13 3l-6.5 6.5"/><path d="M6.5 9.5c-1.6-.4-3 .8-3 2.5 0 .8-.4 1.4-1 1.8 2.6.6 5.4-.4 5.4-3z"/>'),
    bulb: S('<path d="M6 11c-1.3-.9-2.2-2.3-2.2-3.9a4.2 4.2 0 0 1 8.4 0c0 1.6-.9 3-2.2 3.9v1.2H6z"/><path d="M6.4 14.3h3.2"/>'),
    question: S('<path d="M5.6 5.6a2.4 2.4 0 1 1 3.3 2.2c-.7.3-.9.8-.9 1.5v.4"/><circle cx="8" cy="12.6" r=".5" fill="' + INK + '"/>'),
    check: S('<path d="m3.4 8.4 3 3 6.2-6.6"/>'),
    bug: S('<ellipse cx="8" cy="9.4" rx="3.2" ry="4"/><path d="M8 5.4v8M4.8 8H2.6M11.2 8h2.2M5.2 11.4 3.4 13M10.8 11.4l1.8 1.6M6.4 4l-1-1.4M9.6 4l1-1.4"/>'),
    hand: S('<path d="M5 8.5V4.2a1 1 0 0 1 2 0V8M7 7.6V3.2a1 1 0 0 1 2 0v4.4M9 7.8V4a1 1 0 0 1 2 0v5.2"/><path d="M5 8.5 4 7.3a1 1 0 0 0-1.6 1.2l2.2 3.4A4 4 0 0 0 8 13.8h.4a3.6 3.6 0 0 0 3.6-3.6V8.8"/>'),
    clock: S('<circle cx="8" cy="8" r="5.6"/><path d="M8 5v3l2 1.4"/>'),
    send: S('<path d="M2.6 8h9.2M8.6 4.6 12 8l-3.4 3.4"/><path d="M13.6 3.4v9.2"/>'),
    fork: S('<path d="M8 14V8M8 8 3.6 3.6M8 8l4.4-4.4M3.6 3.6v3M3.6 3.6h3"/>'),
    shield: S('<path d="M8 1.8 13 3.6v4c0 3.2-2.2 5.4-5 6.6-2.8-1.2-5-3.4-5-6.6v-4z"/><path d="m5.6 8 1.7 1.7L10.6 6.4"/>'),
    rocket: S('<path d="M9.8 2.4c2 0 3.8 1.8 3.8 3.8L8.4 11.4 4.6 7.6z"/><path d="M4.6 7.6 2.4 7.4 4 5.4h2.4M8.4 11.4l.2 2.2 2-1.6V9.6M4.4 11.6c-1 .4-1.6 1.2-1.8 2 .8-.2 1.6-.8 2-1.8"/>'),
    broom: S('<path d="M12.8 2.4 8.2 7"/><path d="M8.2 7c-1.6-.6-3.4.2-4.2 1.8L2.6 12.8c2.2.8 4.6.6 6.2-1.4.8-1 .8-2.6-.6-4.4z"/>'),
    keys: S('<rect x="2" y="4.6" width="12" height="7.6" rx="1.4"/><path d="M4.6 7.4h.1M7 7.4h.1M9.4 7.4h.1M11.6 7.4h.1M5.4 9.8h5.2"/>'),
    magnifier: S('<circle cx="7" cy="7" r="4"/><path d="m10 10 3.6 3.6"/>'),
    grid: S('<rect x="2.6" y="2.6" width="4.4" height="4.4" rx="1"/><rect x="9" y="2.6" width="4.4" height="4.4" rx="1"/><rect x="2.6" y="9" width="4.4" height="4.4" rx="1"/><rect x="9" y="9" width="4.4" height="4.4" rx="1"/>'),
    rule: S('<path d="M3.4 2.6h7.2a2 2 0 0 1 2 2v8.8H5.4a2 2 0 0 1-2-2z"/><path d="M3.4 10.8a2 2 0 0 1 2-2h7.2M6.2 5.4h3.6"/>'),
  };
  function face(expr, { c = YEL, prop = null } = {}) {
    const id = `fs${Math.random().toString(36).slice(2, 8)}`;
    const badge = prop && P[prop] ? `<g transform="translate(15.2 14.6)"><circle cx="4.6" cy="4.6" r="5.1" fill="#fff" stroke="${INK}" stroke-opacity=".12" stroke-width=".6"/><g transform="translate(.8 .8) scale(.475)">${P[prop]}</g></g>` : '';
    return `<svg class="rp-face" viewBox="0 0 ${badge ? 25.4 : 24} ${badge ? 25 : 24}" aria-hidden="true"><defs><clipPath id="${id}"><path d="${body}"/></clipPath></defs><path d="${body}" fill="${c}"/><g clip-path="url(#${id})"><ellipse cx="12" cy="25.4" rx="14" ry="7.2" fill="#000" opacity=".1"/><ellipse cx="9" cy="3.6" rx="7" ry="3.2" fill="#fff" opacity=".22"/></g>${(E[expr] || E.calm)()}${badge}</svg>`;
  }
  const ACTS = [
    ['design', 'Design notes', 0, 'Says how a screen should look: spacing, type, shapes, motion.', 'focused', 'brush'],
    ['plan', 'Plan', 0, 'Lays out a feature, a direction or the next steps.', 'lookUp', 'bulb'],
    ['ask', 'Ask', 0, 'Wants to know how or why.', 'unsure', 'question'],
    ['approve', 'Go ahead', 0, 'Says yes to a plan or a result.', 'happy', 'check'],
    ['bug', 'Report a bug', 0, 'Found something broken while using it.', 'surprised', 'bug'],
    ['pushback', 'Push back', 0, 'Rejects an approach or a claim and redirects.', 'firm', 'hand'],
    ['status', 'Check in', 0, 'Asks where things stand, or for a short recap.', 'look', 'clock'],
    ['delegate', 'Hand off', 0, 'Briefs another agent or session, or passes context on.', 'wink', 'send'],
    ['decide', 'Decide', 0, 'Picks, keeps, drops or defers.', 'firm', 'fork'],
    ['verify', 'Demand proof', 0, 'Asks for tests, real data or before-and-after numbers.', 'skeptical', 'shield'],
    ['ship', 'Ship', 0, 'Commits, deploys, publishes or releases.', 'happy', 'rocket'],
    ['tidy', 'Tidy up', 0, 'Stops runs, reverts or cleans up.', 'calm', 'broom'],
    ['handson', 'Hands on', 0, 'Does a step by hand so the agent can go on: sign-ins, keys, test messages.', 'focused', 'keys'],
    ['investigate', 'Investigate', 0, 'Sends the agent into logs, production or data for a cause.', 'skeptical', 'magnifier'],
    ['options', 'Ask for options', 0, 'Wants several versions side by side, then picks.', 'look', 'grid'],
    ['rule', 'Set a rule', 0, 'States how agents should always work from now on.', 'firm', 'rule'],
  ];
  const FEEL = [
    ['delighted', 'Delighted', 0, 'love', YEL],
    ['angry', 'Angry', 0, 'angry', '#ff7043'],
    ['impatient', 'Impatient', 0, 'impatient', YEL],
    ['confused', 'Confused', 0, 'confused', YEL],
    ['worried', 'Worried', 0, 'worried', YEL],
    ['doubtful', 'Doubtful', 0, 'skeptical', YEL],
    ['sorry', 'Sorry', 0, 'sorry', YEL],
  ];
  globalThis.PuddleFaces = { face, ACTS, FEEL, E: Object.keys(E), P: Object.keys(P) };
})();
