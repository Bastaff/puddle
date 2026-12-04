(() => {
  const W = 36, H = 24;
  const h = (...c) => c.map((f, i) => `<rect y="${(i * H) / c.length}" width="${W}" height="${H / c.length + 0.1}" fill="${f}"/>`).join('');
  const v = (...c) => c.map((f, i) => `<rect x="${(i * W) / c.length}" width="${W / c.length + 0.1}" height="${H}" fill="${f}"/>`).join('');
  const bg = (f) => `<rect width="${W}" height="${H}" fill="${f}"/>`;
  const cross = (b, fg, inner) => `${bg(b)}<rect x="10" width="6" height="${H}" fill="${fg}"/><rect y="9" width="${W}" height="6" fill="${fg}"/>${inner ? `<rect x="11.75" width="2.5" height="${H}" fill="${inner}"/><rect y="10.75" width="${W}" height="2.5" fill="${inner}"/>` : ''}`;
  const star = (cx, cy, r, f) => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; d += `${i ? 'L' : 'M'}${(cx + q * Math.cos(a)).toFixed(2)} ${(cy + q * Math.sin(a)).toFixed(2)}`; } return `<path d="${d}Z" fill="${f}"/>`; };
  const RED = '#d8343a', WHITE = '#f6f4ef', BLUE = '#2a4ea0', GOLD = '#f2c230', GREEN = '#1f8a4c', INK = '#2b2b33';
  const F = {
    DE: h(INK, RED, GOLD), FR: v(BLUE, WHITE, RED), IT: v(GREEN, WHITE, RED), NL: h(RED, WHITE, BLUE), PL: h(WHITE, RED),
    UA: h('#2f6fd0', '#f5cf2c'), AT: h(RED, WHITE, RED), BE: v(INK, GOLD, RED), IE: v(GREEN, WHITE, '#f08a32'), NG: v(GREEN, WHITE, GREEN),
    ES: h(RED, GOLD, GOLD, RED), SE: cross('#2d6bb5', '#f5c826'), DK: cross(RED, WHITE), FI: cross(WHITE, '#2d5fae'), NO: cross(RED, WHITE, BLUE),
    CH: `${bg(RED)}<rect x="15.5" y="5" width="5" height="14" fill="${WHITE}"/><rect x="11" y="9.5" width="14" height="5" fill="${WHITE}"/>`,
    JP: `${bg(WHITE)}<circle cx="18" cy="12" r="6.5" fill="${RED}"/>`,
    CN: `${bg(RED)}${star(7, 7, 4.5, GOLD)}${star(13.5, 3.5, 1.3, GOLD)}${star(15.5, 7, 1.3, GOLD)}${star(15.5, 11, 1.3, GOLD)}${star(13.5, 14, 1.3, GOLD)}`,
    TR: `${bg(RED)}<circle cx="13" cy="12" r="6.5" fill="${WHITE}"/><circle cx="14.8" cy="12" r="5.2" fill="${RED}"/>${star(21, 12, 3, WHITE)}`,
    GH: `${h(RED, GOLD, GREEN)}${star(18, 12, 3.8, INK)}`,
    IN: `${h('#f39a3a', WHITE, '#2a9a4a')}<circle cx="18" cy="12" r="3" fill="none" stroke="${BLUE}" stroke-width="1.1"/>`,
    CZ: `${h(WHITE, RED)}<path d="M0 0 16 12 0 24Z" fill="${BLUE}"/>`,
    BR: `${bg(GREEN)}<path d="M18 3 33 12 18 21 3 12Z" fill="${GOLD}"/><circle cx="18" cy="12" r="5" fill="${BLUE}"/>`,
    US: `${Array.from({ length: 7 }, (_, i) => `<rect y="${(i * H) / 7}" width="${W}" height="${H / 7 + 0.1}" fill="${i % 2 ? WHITE : RED}"/>`).join('')}<rect width="15" height="${(H / 7) * 4}" fill="${BLUE}"/>`,
    GB: `${bg(BLUE)}<path d="M0 0 36 24M36 0 0 24" stroke="${WHITE}" stroke-width="5"/><path d="M0 0 36 24M36 0 0 24" stroke="${RED}" stroke-width="1.6"/><rect x="14" width="8" height="24" fill="${WHITE}"/><rect y="8" width="36" height="8" fill="${WHITE}"/><rect x="15.75" width="4.5" height="24" fill="${RED}"/><rect y="9.75" width="36" height="4.5" fill="${RED}"/>`,
    CA: `${bg(WHITE)}<rect width="9" height="24" fill="${RED}"/><rect x="27" width="9" height="24" fill="${RED}"/><path d="M18 5 20 9 23 8 21.5 13 23.5 14 18 18.5 12.5 14 14.5 13 13 8 16 9Z" fill="${RED}"/><rect x="17.4" y="17" width="1.2" height="3" fill="${RED}"/>`,
    MX: `${v(GREEN, WHITE, RED)}<circle cx="18" cy="12" r="2.8" fill="#9a6a32"/>`,
    AR: `${h('#76b4e4', WHITE, '#76b4e4')}<circle cx="18" cy="12" r="2.6" fill="${GOLD}"/>`,
    PT: `${bg(RED)}<rect width="14" height="24" fill="${GREEN}"/><circle cx="14" cy="12" r="4.2" fill="${GOLD}"/>`,
    KR: `${bg(WHITE)}<circle cx="18" cy="12" r="5" fill="${BLUE}"/><path d="M13 12a5 5 0 0 1 10 0Z" fill="${RED}"/>`,
  };
  globalThis.PuddleFlag = (cc) => {
    const k = String(cc || '').toUpperCase();
    const inner = F[k]; if (!inner) return '';
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${inner}</svg>`;
  };
})();
