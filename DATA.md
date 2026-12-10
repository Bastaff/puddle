# What Puddle reads, keeps and sends

Puddle counts how you work with your coding agents. It never reads, keeps or sends your conversations: no prompts, no
answers, no code, no commands, no file contents, no file paths. The only words from your work it keeps are names, so
your work can be told apart: each project's folder and repo name, each conversation's title as Claude Code shows it,
and the names of the tools the agent used (all below).

Every claim on this page points at the code that makes it true. If you find a place where the code does more than
this page says, that's a bug: please [report it](SECURITY.md).

Counting runs in a small background process that is part of the Puddle app (System Settings → General → Login Items lists it as
Puddle; `companion-app/src/main.rs`, `--collector`). Quitting the Puddle window doesn't stop it; **Remove Puddle** or
dragging Puddle to the Bin does, and leaves nothing running. Only the copy in Applications registers anything: a copy opened
from Downloads or a disk image registers nothing and offers to move itself.

## Without signing in: nothing leaves your Mac

**What Puddle reads:**
- **Claude Code's session logs** (`~/.claude/projects/…`).
- **Codex's session logs** (`~/.codex/sessions/…`).
- **Antigravity's conversation logs** (`~/.gemini/antigravity/brain/…/transcript.jsonl`, and the CLI's and IDE's
  `antigravity-cli` and `antigravity-ide` folders), its list of conversations (`conversation_summaries.db`: title, folder,
  and which conversation started a subagent) and, for the kind of account, whether the app's sign-in was a Google Cloud
  one (`~/Library/Application Support/Antigravity/app_storage.json`). It keeps none of the prompts, answers or tool arguments in them.
- **The account files of both** (`~/.claude.json`, `~/.codex/auth.json`), for the plan you're on and the account's name.
- **Your plan limits, from the agents themselves:** Claude Code's status line (5-hour and weekly % used and reset times),
  the "usage limit reached" notes in Claude Code's session logs (which limit and when it resets), the Claude app's own
  usage file, and Codex's limits as Codex reports them to its own local `codex app-server` (`companion/codex-limits.js`,
  every 2 minutes), and Antigravity's as Antigravity reports them to its own local service on `127.0.0.1`
  (`companion/antigravity-limits.js`, every 2 minutes: how much of each model's quota is used and when it resets; it uses the
  local access code Antigravity keeps in `~/.gemini/antigravity/daemon/` and never keeps it). Puddle never reads, keeps or sends your login tokens for this.
- **Optional: Record work time more accurately.** Once a minute, how many seconds have passed since your last key
  press, mouse move or trackpad touch: macOS's own counter (`HIDIdleTime`), which any app can read without asking.
  It never sees which key, where the pointer is, or which app is in front (`companion/presence.js`). Off unless you
  switch it on in Me (Settings → Work time); on by default once you join a team, and you can switch it off there.

**What it keeps:**
- **Timings, counts and names**, in a database on your Mac (`~/.puddle/personal.db`): when you worked, which model, how many tokens, what it cost, which tool ran and whether it worked, how long a prompt was.
- **With "Record work time more accurately" on:** for each minute, only whether you were at the keyboard (input within
  the last 60 seconds) or not. The seconds count itself is dropped.
- **Text is dropped as it's read** (`collector/otlp.js` `eventRow`, `collector/backfill.js`).
- **For tool runs:** what was run or opened is never stored, only the tool's name (`TOOL_DETAIL_KEYS`).
- **Me's last answers**, so Me opens at once (`~/.puddle/answers/`): the same numbers Me shows, plus your project folders' names for the Shipped card. Only on this Mac, readable only by you, replaced as new numbers come in.
- **Two labels that stay on this Mac:** for a command an agent ran, only its kind (test, build, commit, push, deploy or other); for a file it edited, only its type (`js`, `swift`, … or other). The command, the path and the file name are never stored (`collector/kinds.js`). These labels are never uploaded, even after you sign in (they are not in `SENT`).

**The Me page** is served by Puddle's helper on `127.0.0.1` and loads nothing from the internet. Its charts and font are vendored (`collector/public/vendor/`).

**The one request** Puddle makes before you sign in: every 15 minutes it asks the update server whether a newer version exists (`companion/update.js`). That request carries nothing about you.

## When you sign in

Signing in (email code) is optional. You need it to share a live page or join a team. After that, Puddle sends the following to the Puddle website (`companion/cloud.js`, `companion/mirror.js`, `plugin/bin/puddle`).

| What | When | Fields |
|---|---|---|
| **Your agents' own usage reports.** Claude Code and Codex send OpenTelemetry events to Puddle on your Mac (`127.0.0.1`, with a key that only works there), and Puddle signs them and passes them on unchanged. While Puddle isn't running they're lost and Puddle fills the gap from the agents' session files later. | As you work | The events Claude Code and Codex emit, with prompt and answer logging switched **off** (`OTEL_LOG_USER_PROMPTS=0`, `log_user_prompt = false`). They include your agent account's email and id: the website deletes both on arrival and keeps a 16-character fingerprint of the account. That part runs on the website, whose code isn't in this repository. |
| **History from before you connected**, so your page isn't empty | A few seconds after new work (at most once every 5 s) and every 30 s, the last 90 days, until sent | Each batch is labelled as history. Only the allow-listed fields in `SENT` (`companion/mirror.js`): the event's name, time, session id, the ids that prevent double counting (for rows without one of the agent's own ids, the row's key on this Mac, `puddle.key`: made only of the conversation's id, the event's kind and its place in the log, or a hash; never text), model, tokens, cost, duration, success, tool name, prompt length, for a subagent its kind (like `Explore`) and Claude Code's random id for it, your time zone and country (the Mac's region), and the account as a fingerprint. From the session logs, also these timings, flags and labels (`collector/backfill.js`, `codex-backfill.js`, `antigravity-backfill.js`):
  - **Prompts:** who sent each one (typed, task notification, another agent, scheduled, script), the permission mode at the time, how long it waited in the queue, how many images it had, whether you sent it while the agent was still working, and whether it was a slash command (yes or no, never which one).
  - **Agent steps:** thinking time and how many tokens went to thinking, why an answer stopped (like `tool_use`), whether it was cut off, a model fallback, and the skill, plugin or connector behind it.
  - **Tools:** whether a command ran in the background and how long until it finished, interruptions, why a step was refused (like `user-rejected`), sandboxing, and how long the agent took to write the call.
  - **Agent events:** interruptions, retries after an API error (status code, attempt, wait), Claude Code's own totals per conversation (API, tool and total time), Codex's own time per turn and time to first token, the kind of Codex thread (like `user` or `subagent`) and where it was started, and Antigravity's errors.
  - When a row reached the website before these were known, it is sent again with them. When Puddle removes a history row on the Mac (a duplicate, or a row it found under a better key), it sends that row's key, conversation id, time and kind, so the website deletes its copy. Anything else stays on the Mac, and a test checks it (`test/mirror-fields.test.js`). |
| **Your Mac's own totals of that history**, so your page fills at once | Once, before the history above, when this Mac's totals are up to date (`PREVIEW` and `PREVIEW_CARDS`, `companion/mirror.js`) | The last 90 days, per conversation and quarter hour, without your account's key and with the account as a fingerprint: counts by event kind, agent, tool name, model, permission decision, effort and the labels above (skill, plugin, connector, subagent and hook names, API status codes, why a conversation was compacted); tokens, cost and context used; prompt lengths; per prompt its id, steps, failures, cost, how long it took, the permission mode, who sent it, images, whether it was a slash command, interrupted or queued, and the tool of its longest run of failures; lines added and removed; the active and work time spans; for the newest event of a quarter hour its kind, tool name and this Mac's row number. |
| **Which project a conversation was in** | Every 2 min, for new or renamed conversations | Session id; the repo's address with any credentials removed (e.g. `github.com/acme/app`); the folder's name; the conversation's title as Claude Code shows it (its own generated title, or the name you gave it, never a prompt); the account fingerprint and plan, and the company's name for Team/Enterprise plans only. |
| **Minutes at the keyboard** (only with "Record work time more accurately" on) | Every 2 min | For each minute, at the keyboard or not, and the account as a fingerprint. No keys, pointer positions or app names. |
| **Plan limits** | When they change | How much of your 5-hour, weekly and monthly limits is used, and when they reset; the account as a fingerprint. |
| **How you arranged your pages** | When you change it | Which cards are shown or hidden, their order and size, and on Me where each card sits (column, row, width, height). |
| **A health check-in** | Every 2 min, and a short goodbye (nothing but the time) when Puddle quits | Puddle's version; how many conversations each app (terminal, desktop, IDE) had this week and how many had a title; error counts by kind, and for failed sends the kind of failure (such as offline, DNS, timeout, TLS or a server error); whether each agent is connected; the names of log record types and fields Puddle doesn't recognise yet, with how often they appeared (never their values); what Puddle itself cost the Mac in the last day (its CPU %, memory, longest freeze, how many times its helper stopped on an error and the error's code (such as `ERR_SQLITE_ERROR`), how much session log it read and how long that took, the total size of those logs, status line runs); whether Puddle's own files still match the ones it was built with (`ok`, or how many were edited, missing or added; never their names). How many times an agent's session file was rewritten or cut short after Puddle had read it (a count, never which file). Never which conversations they were. |
| **This Mac's device key** | Once, after signing in (again if the key changes) | The public half of a key Puddle makes in your Mac's Secure Enclave (the private half never leaves it), whether it is in the Secure Enclave, and, on macOS 27 or later, Apple's attestation that the key belongs to the genuine Puddle (Apple's certificates naming Puddle's team and app, and a fingerprint of the Mac's security settings as Apple states them). No serial number, hardware id or name. |
| **A signature on each request** | With every request to the website | The key's id, a counter, the time, a number the website sent back last time, whether Puddle's own files are unchanged (the check above), and the signature. It proves the request came from the genuine Puddle on this Mac and wasn't changed on the way. |
| **A problem report** | Only when you press Send report (Settings → This Mac, or Report a problem… in the menu bar) or send feedback from a Puddle window; also works signed out | Puddle's version and setup: where it is installed (Applications, Downloads…, never the path), whether its signature and macOS's check pass, how many other Puddle or Joule apps there are, how often macOS checked Puddle in the last day, whether it opens at login, update state, how often its helper stopped and the error codes. This Mac: macOS version, chip, model, memory, free disk space, time zone offset, language, uptime, low power mode. Whether it reaches the website (name lookup, answer, time, a proxy set or not). The agents found (how they're installed, not where), their connection state, conversations per app, minutes since the last one. Puddle's own cost on the Mac per day for 14 days and its error counts. Puddle's last 300 log lines unless you untick them, with paths, file names, web addresses, emails and keys removed on the Mac first. Your message and email if you write them. The page shows exactly this before you send. Kept 90 days. |
| **This Mac's name** | Once, when signing in | Your macOS user name (or the computer's name, from the `puddle` command), so you can tell your devices apart in Settings. Only you see it. |

### What signing in changes on your Mac

To get those reports, Puddle switches them on in your agents' own settings (`plugin/bin/puddle` `connect`). Without
an account none of this happens.

- **Claude Code** (`~/.claude/settings.json`):
  - An `env` block turns on its usage reports and sends them to Puddle with this Mac's key. Prompt and answer logging
    stays off.
  - The reports carry your time zone and country. Your country comes from the Mac's region setting.
  - Its status line becomes Puddle's, so Puddle can read your plan limits. Puddle's status line runs the one you had
    before, if any, so you see the same thing.
  - The file is backed up first, to `~/.puddle/claude-settings.backup`.
- **Codex** (`~/.codex/config.toml`): a marked `[otel]` block (`# >>> puddle … <<< puddle`) with the same address and
  key, and `log_user_prompt = false`. The original file is backed up to `~/.puddle/codex-config.backup`.
- **Kept in place:** Puddle checks every 10 minutes that each agent is still connected, and connects one that isn't
  (for example Codex used for the first time) (`companion/connections.js`). An agent that already sends its reports
  somewhere else is left alone.
- **Undone by signing out** (or `puddle off`): your status line and settings go back to how they were.

**What you share is your choice:**
- **A team** sees only the accounts and projects you chose to share when you joined.
- **A team** also sees your work time measured with "Record work time more accurately" while it's on: on by
  default in a team, and you can switch it off.
- **A public page** shows the cards of Me you switch on (Share live, or Settings → Sharing), for the last 7, 30 or 90
  days: Today, When, Prompting, Tokens, Code (lines in total, no project names), Models (model names) and Plugins
  (the names of the skills, plugins, connectors and subagents you used). It never shows project, repo, folder,
  conversation or file names, your limits, or anything you or the agent wrote. Its link is your name
  (`puddle.rip/@you`); you can change it, and search engines list it only while "Show in search results" is on.
  While it's open it only learns that something changed, then asks for the cards again.
  Under your name it shows a short line you write yourself (80 characters at most), or, if you leave it empty, one
  Puddle writes from those cards (like "Daytime builder · 24 days in a row").

**Signing out** disconnects your agents and stops all of the above.

## Where it goes

The Puddle website runs on Google Cloud in Frankfurt (`europe-west3`). It isn't part of this repository; what it receives is exactly what is listed above.
