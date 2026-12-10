<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="assets/readme/logo-dark.png">
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/logo-dark-live.png">
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/logo-light.png">
    <img src="assets/readme/logo-light-live.png" width="100%" alt="Puddle">
  </picture>
</p>

<h1 align="center">Puddle</h1>

<p align="center"><em>Work has changed. See it differently.</em></p>

<p align="center">
  <strong>Local-first analytics for agentic work.</strong><br>
  Understand where your agent hours go, spot what slows runs down, and stay ahead of plan limits—without leaving your Mac.
</p>

<p align="center">
  <a href="../../releases/latest"><img src="assets/readme/download-mac.png" width="234" alt="Download for Mac"></a>
</p>

<p align="center">
  MIT Open Source · <a href="https://puddle.rip">puddle.rip</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-111111?style=flat-square" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/macOS-Apple%20silicon-111111?style=flat-square" alt="macOS, Apple silicon">
  <img src="https://img.shields.io/badge/supports-Claude%20%C2%B7%20Codex%20%C2%B7%20Antigravity-111111?style=flat-square" alt="Supports Claude, Codex, and Antigravity">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="assets/readme/scene-dark.png">
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/scene-dark-live.png">
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/scene.png">
    <img src="assets/readme/scene-live.png" width="100%" alt="Puddle dashboard preview">
  </picture>
</p>

<p align="center"><sub>Puddle's demo: made-up people and projects.</sub></p>

---

A growing share of your work now happens inside autonomous agent sessions, yet most of it is still a black box. It is hard to tell how much time agents spend working versus waiting on you, which failing tools or approval loops are quietly eating your day, or how close you are to a usage cap before it cuts a session short.

**Puddle opens that box.** Open the app and your history is already waiting for you—pulled straight from the logs on your Mac, so you can see what is working and fix what is not without changing how you work.

- **Ready the moment you open it** — Automatically picks up your existing sessions and brings all of your agents into one timeline.
- **See real progress, not just token spend** — Compare active agent time against time spent waiting on approvals, track how far each prompt runs on its own, and see what actually shipped.
- **Catch friction early** — Surface broken tools, retry loops, and approval bottlenecks before they waste an afternoon.
- **Stay ahead of plan limits** — Watch your 5-hour and weekly usage windows with live reset countdowns so you never get cut off mid-task.
- **Optional: Record work time more accurately** — Your time counts the minutes you were actually at the keyboard between the agent's answer and your next prompt, not a guess from gaps. Off by default on your Mac, on by default in a team; see [DATA.md](DATA.md).
- **Private by design** — Only counts, timings, tool and model names, and the names that tell your work apart (project folders, repos and conversation titles) are recorded. Your code, commands, and prompts are ignored on read and never leave your Mac. Audited in [DATA.md](DATA.md).
- **Solo or with a team** — Works completely locally by default. Sign in only if you want to share a live public profile or give your team visibility into active work and shared limits.

## Install

1. Download Puddle for Mac from [puddle.rip](https://puddle.rip) or the [latest release](../../releases/latest),
   double-click the zip and move **Puddle** to Applications.
2. Open it. It finds Claude Code, Codex and Antigravity by itself and reads the session logs they already keep, so your
   past work is there the first time you look.
3. Sign in only if you want to share with a team or a live page. New agent sessions then report live.

Needs a Mac with Apple silicon (M1 or newer) on macOS 12 or later, and
[Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex) or Antigravity. Everything about
your own work runs without an account.

Only download Puddle from this repository's releases or puddle.rip.

**What signing in changes:** to share, Puddle switches on Claude Code's and Codex's own usage reports in their settings
files (backed up first). Signing out puts them back. Exactly what is written where:
[DATA.md](DATA.md#what-signing-in-changes-on-your-mac).

## Uninstall

Menu bar → right-click Puddle → **Remove Puddle…** → **Remove Puddle**. In one step it puts Claude Code's and Codex's
settings back, signs this Mac out and cancels its key on the website, stops background counting and opening at login,
and moves Puddle to the Bin. Tick **Also delete my history on this Mac** to delete `~/.puddle`, Puddle's caches and
this Mac's device key too. If a step can't finish, Puddle says which one and offers **Try again**.

Dragging Puddle to the Bin also works: within a minute it puts the agents' settings back and stops counting.

From a terminal, `puddle off` puts the agents' settings back.

## For developers

### Build it yourself

You need Node 22.13 or newer and Rust (`rustup`, with `cargo` on your PATH).

```bash
npm ci
npm test            # everything, a minute or two
npm run dev:app     # builds and installs Puddle Dev next to Puddle
```

**Puddle Dev** ("DEV" in the menu bar) keeps its own data in `~/.puddle-dev` and never changes your agents' settings,
so you can try anything. A copy built from source has no website to sign in to: everything else works, and nothing
leaves your Mac.

### Tests

```bash
npm run test:changed               # the tests for what you changed, and why each runs
npm run test:changed -- --dry      # only list them
npm run test:changed -- --since main
```

[docs/testing.md](docs/testing.md) says which checks each kind of change needs.

### How it works

1. **Reading.** The helper finds the agents and reads the logs they already keep: `~/.claude/projects/` (Claude
   Code), `~/.codex/sessions/` (Codex) and `~/.gemini/antigravity/` (Antigravity). Text is dropped as it's read
   (`collector/backfill.js`, `collector/codex-backfill.js`, `collector/antigravity-backfill.js`).
2. **Live.** After sign-in, Claude Code and Codex also send their own OpenTelemetry usage reports to the helper on
   `127.0.0.1`, with prompt logging off (`collector/otlp.js`, `collector/codex.js`).
3. **Storing.** Everything lands in SQLite at `~/.puddle/personal.db` (`collector/db.js`).
4. **Showing.** The helper serves the pages in `collector/public/` (plain JS and CSS, no build step, libraries vendored).

| | Puddle | Puddle Dev |
|---|---|---|
| Data | `~/.puddle` | `~/.puddle-dev` |
| Helper API | `127.0.0.1:4600` | `127.0.0.1:4610` |
| Me page | `127.0.0.1:4601` | `127.0.0.1:4611` |

### Where things are

| Folder | What it is |
|---|---|
| `companion-app/` | The Mac app (Rust, Tauri): windows, and the watchdog that keeps the helper running. |
| `companion/` | The helper (Node, bundled in the app): finds the agents and keeps them connected, Me, onboarding, updates. |
| `collector/` | The engine and the pages: reading telemetry and session logs, storage, the numbers, the charts. |
| `plugin/` | The `puddle` command and plugin for Claude Code and Codex. |
| `test/` | The tests. |

### The `puddle` command

| Command | What it does |
|---|---|
| `puddle status` | Whether you're signed in, and whether Claude Code and Codex are connected. |
| `puddle setup` | Signs in and connects Claude Code and Codex (the app does this for you when you sign in). |
| `puddle off` | Puts Claude Code's and Codex's settings back and signs the command out. |

### Adding an agent

Cursor, Gemini CLI, anything with logs: [docs/agents.md](docs/agents.md) walks through the few files it takes.
Open an issue first, so two people don't build the same one.

### Rules for changes

Counts, lengths and timings only, plus the few names [DATA.md](DATA.md) lists: never prompt or answer text, code,
commands or file paths. Anything that leaves the Mac is listed in DATA.md next to the code that sends it. Pages load
nothing from other sites. The details are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributing

Bug reports and new agents are very welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Security issues go through
[SECURITY.md](SECURITY.md), not the issue tracker.

## License

[MIT](LICENSE).
