# Security

## Supported versions

| Version        | Supported |
| -------------- | --------- |
| Latest release | Yes       |
| Older          | No        |

Puddle updates itself.

## Reporting a problem

Please don't open a public issue. Use
[**Report a vulnerability**](https://github.com/Bastaff/puddle/security/advisories/new) in this repository's
**Security** tab: only the maintainers see it.

Puddle's promise is that it never sends your conversations: only counts, timings and the few names
[DATA.md](DATA.md) lists. **Anything that breaks that promise is a security issue**, even a small one: a field in an upload that [DATA.md](DATA.md) doesn't list, a log line that keeps a path, a
page that loads something from elsewhere.

### What to include

- Puddle version (Settings → This Mac → Updates) and macOS version.
- What happens, and the steps to make it happen.
- Leave out tokens, device keys (`~/.puddle/token`) and your agent sessions.

### What happens next

1. We reply in the private advisory.
2. We fix it in a release; Puddle updates itself.
3. We publish the advisory, crediting you unless you'd rather not.

## Known limits

- Official builds are signed with Puddle's Apple Developer ID (team `QTZU933VL4`) and notarized by Apple. A Puddle
  signed that way installs only updates signed by the same team (`TEAM` in `companion/update.js`). An ad hoc
  signed Puddle (0.0.1) doesn't make that check.
- Your device key (`~/.puddle/token`) is readable by your own user account, as the agents' settings files are.
