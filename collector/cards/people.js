export default {
  name: 'people',
  uses: [],
  reader: true,
  async read(S, q) {
    const users = q.members || (q.user ? [q.user] : null);
    const rows = await S.all(`SELECT user_key, email, name, country, timezone FROM users${users ? ` WHERE user_key IN (${users.map(() => '?').join(',') || 'NULL'})` : ''} ORDER BY first_seen, user_key`, users || []);
    const n = (v) => `SUM(CASE WHEN ${v} THEN 1 ELSE 0 END)`;
    const feedback = await S.all(`SELECT kind, ${n(`verdict = 'yes'`)} yes, ${n(`verdict = 'no'`)} no FROM flag_feedback${users ? ` WHERE user_key IN (${users.map(() => '?').join(',') || 'NULL'})` : ''} GROUP BY kind ORDER BY kind`, users || []).catch(() => []);
    return { people: rows.map((r) => ({ user_key: r.user_key, email: r.email, name: r.name, country: r.country, timezone: r.timezone })), feedback: feedback.map((r) => ({ kind: r.kind, yes: Number(r.yes) || 0, no: Number(r.no) || 0 })) };
  },
};
