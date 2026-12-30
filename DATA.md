# What Puddle reads, keeps and sends

Puddle counts how you work with your coding agents. It keeps counts, lengths, timings and the names that tell your
work apart. Prompts, answers, code, commands, file contents and file paths are dropped as they are read
(`collector/otlp.js` `eventRow`, `collector/backfill.js`).

A report you ask for is the one exception: your own agent writes it from your conversations.

Each item points at its code. If the code does more than this page says, that's a bug:
[report it](SECURITY.md).

Counting runs in a background helper inside the Puddle app (System Settings → General → Login Items lists it as
Puddle; `companion-app/src/main.rs`). **Remove Puddle**, or dragging Puddle to the Bin, stops it.

## Without signing in: nothing leaves your Mac

### What Puddle reads

- **Claude Code's session logs** (`~/.claude/projects/…`).
- **Codex's session logs** (`~/.codex/sessions/…`).
- **Antigravity's conversation logs** (`~/.gemini/antigravity/brain/…/transcript.jsonl`, and the `antigravity-cli`
  and `antigravity-ide` folders):
  - each conversation's database (`conversations/….db`): model, token counts, times;
  - the list of conversations (`conversation_summaries.db`): title, folder, which conversation started a subagent;
  - the kind of sign-in (`~/Library/Application Support/Antigravity/app_storage.json`).
- **Account files** (`~/.claude.json`, `~/.codex/auth.json`): your plan and the account's name.
- **Plan limits:**
  - Claude Code's status line: 5-hour and weekly % used, reset times.
  - The "usage limit reached" notes in Claude Code's session logs.
  - The Claude app's usage file.
  - Codex's limits, from its local `codex app-server` (`companion/codex-limits.js`).
  - Antigravity's limits, from its local service on `127.0.0.1` (`companion/antigravity-limits.js`): quota used
    per model and reset time, with the local access code in `~/.gemini/antigravity/daemon/`.
- **For a report** (`/puddle-report`):
  - the messages you typed in Claude Code and its last reply to each, shown to your own agent
    (`plugin/bin/report-gather.cjs`);
  - the project's files and git history;
  - the project's numbers on GitHub, if `gh` is signed in on your Mac.
- **With "Record work time more accurately" on:** how long since your last key, mouse or trackpad input, and
  whether the Mac is asleep, dark or locked.

### What it keeps

All in `~/.puddle`, on this Mac.

| What | Where | Contents |
|---|---|---|
| **Timings, counts and names** | `personal.db` | When you worked, which model, tokens, cost, which tool ran and whether it worked, how long a prompt was. |
| **Two labels** | `personal.db` (`collector/kinds.js`) | A command's kind (test, build, commit, push, deploy or other); an edited file's type (`js`, `swift`, … or other). |
| **Tool runs** | `personal.db` (`ATTRS`) | The tool's name. |
| **Work time readings**, with "Record work time more accurately" on | `personal.db` | Per minute: at the keyboard or not, or the Mac asleep, dark or locked. Per reading: its time, time since last input, first after a pause or not, display on and unlocked or not. |
| **How far it has read** each session log | `personal.db`, `scan-places` | A fingerprint of the log's place, its size, the position, and the ids, counts and times still open. |
| **Conversation titles** | `titles.json` | Id, title, last seen. 30 days, 3,000 at most. |
| **Project details already sent**, once signed in | `synced.json` | Conversation id, a fingerprint of what was sent, the day last seen. 90 days. |
| **Puddle's own log** | `companion.log` | What Puddle did and its errors. 3 MB, with one earlier copy. |
| **Puddle's own timings** | `logs/` | Its cost on the Mac per hour, and the times it stopped on an error with the error's code: 14 days. How long its pages took to open: 3 MB, with one earlier file. |
| **Reports your agent writes** | `reports/` | Release notes and ripples, as written. Per project: description, website, licence, languages, software, GitHub repository (owner, name, counts, private or not), commits, its icon and up to 3 screenshots from its repo, each also in a smaller size. |
| **Reports already sent** | `reports-sent.json` | Their times and fingerprints. |
| **Your profile picture**, if you set one | `photo/` (`companion/colour.js`) | The picture. |
| **Your Share page's project list** | `reports/share.json`, `reports/unticked`, `reports/shown` | Each project's place on the list, when you last took one off, which report the menu bar last showed. |

**The Me page** is served by Puddle's helper on `127.0.0.1`. Its charts and font are vendored
(`collector/public/vendor/`).

**One command in your agents:** Puddle adds `puddle-report` to Claude Code, Codex and Antigravity
(`companion/skills.js`). Removing Puddle removes it.

**One request before you sign in:** every 15 minutes Puddle asks the update server whether a newer version exists
(`companion/update.js`). The request carries nothing about you.

## When you sign in

Signing in (email code) is optional. After it, Puddle sends the following (`companion/cloud.js`,
`companion/mirror.js`, `plugin/bin/puddle`).

### As you work

**Your agents' usage reports.** Claude Code and Codex send OpenTelemetry events to Puddle on your Mac. Puddle removes
prompt and answer text, tool input and output, commands, file paths and error messages, signs the events and passes
them on. Prompt and answer logging is switched off (`OTEL_LOG_USER_PROMPTS=0`, `log_user_prompt = false`). The events
include your agent account's email and id.

### History

The last 90 days, labelled as history. Only the fields in `SENT` (`companion/mirror.js`, checked by
`test/mirror-fields.test.js`).

- **Every event:** name, time, session id, model, tokens, cost, duration, success, tool name, prompt length, your
  time zone and country (the Mac's region), the account as a fingerprint.
- **Ids that prevent double counting:** the agent's own, or the row's key on this Mac (`puddle.key`: conversation
  id, event kind and place in the log, or a hash).
- **Subagents:** kind (like `Explore`), Claude Code's random id, the short title the agent gave it.
- **Prompts:**
  - who sent it (typed, task notification, another agent, scheduled, script);
  - permission mode;
  - time in the queue;
  - number of images;
  - sent while the agent was still working, or not;
  - a slash command or a command's output, yes or no;
  - place in the conversation.
- **Agent steps:**
  - thinking time and thinking tokens;
  - tokens cached for an hour;
  - whether the input count leaves out newly cached tokens;
  - speed, service tier and region, as the agent's log names them;
  - why an answer stopped (like `tool_use`), and whether it was cut off;
  - model fallback;
  - tokens that missed the cache, and why;
  - the skill, plugin or connector behind it.
- **Tools:**
  - ran in the background or not, and time until it finished;
  - interruptions;
  - why a step was refused (like `user-rejected`);
  - sandboxing;
  - time the agent took to write the call, and time the call waited before it ran;
  - the time limit it hit;
  - lines and bytes a read returned, and the file's length;
  - a command's kind and an edited file's type (the two labels above);
  - lines and files a command, or a subagent's commands, changed;
  - whether an edit's removed lines were worked out from earlier steps or aren't known.
- **Agent events:**
  - compactions: tokens before and after, time, what set it off;
  - hooks: the event, how many ran, how it ended, exit code, time;
  - thinking left out of a request (counts);
  - refusals in a row;
  - a background task's tokens, steps and time;
  - interruptions;
  - retries after an API error: status code, attempt, wait;
  - Claude Code's own totals per conversation: API, tool and total time, lines added and removed, and per model
    its tokens, cost and web searches;
  - the part of those totals no answer in the log accounts for: per model its tokens, cost, and the start and end
    of the time it covers;
  - Codex's own time per turn and time to first token;
  - the kind of Codex thread (like `user` or `subagent`) and where it was started;
  - Antigravity's errors.
- **Removed rows:** the row's key, conversation id, time and kind.

### Your Mac's totals of that history

Once, before the history. Only the columns in `PREVIEW_COLS` (`PREVIEW` and `PREVIEW_CARDS`, `companion/mirror.js`,
checked by `test/mirror-preview.test.js`). The last 90 days, per conversation and quarter hour, with the account as a
fingerprint:

- counts by event kind, agent, tool name, model, permission decision, effort, and by skill, plugin, connector,
  subagent kind and hook name, API status code, and why a conversation was compacted;
- tokens, cost and context used;
- prompt lengths;
- per prompt: id, steps, failures, cost, time taken, permission mode, who sent it, number of images, slash command
  or not, interrupted or queued, and the tool of its longest run of failures;
- lines added and removed;
- active and work time spans;
- the newest event of each quarter hour: kind, tool name, time.

### Everything else

| What | When | Fields |
|---|---|---|
| **Which project a conversation was in** | Every 2 min, for new or renamed conversations | Session id; the repo's address without sign-in details (e.g. `github.com/acme/app`), none for a repo that is only on your Mac; the folder's name; the git branch's name; the conversation's title as Claude Code shows it; the account fingerprint and plan; the company's name on Team and Enterprise plans. |
| **Minutes at the keyboard**, with "Record work time more accurately" on | Every 2 min | Per minute: at the keyboard or not, or the Mac asleep, dark or locked. The account as a fingerprint. |
| **Plan limits** | When they change | How much of your 5-hour, weekly and monthly limits is used, when they reset, the account as a fingerprint. |
| **How you arranged your pages** | When you change it | Which cards are shown or hidden, their order and size; on Me and your Share page, where each card sits (column, row, width, height). |
| **Your colour** | When you pick it | Which of Puddle's 20 colours is yours. |
| **A health check-in** | Every 2 min, and the time when Puddle quits | See below. |
| **Your reports**, if you are in a team | Within minutes of `/puddle-report`; again when one changes | See below. |
| **This Mac's device key** | Once, after signing in; again if the key changes | The public half of a key made in your Mac's Secure Enclave, whether it is in the Secure Enclave, and, on macOS 27 or later, Apple's attestation that the key belongs to Puddle: Apple's certificates naming Puddle's team and app, and a fingerprint of the Mac's security settings as Apple states them. |
| **A signature on each request** | With every request | The key's id, a counter, the time, a number from the last answer, whether Puddle's own files are unchanged, and the signature. |
| **A problem report** | When you press Send report or send feedback; also signed out | See below. |
| **This Mac's name** | Once, when signing in | Your macOS user name, or the computer's name from the `puddle` command. |
| **Your sign-in** | When you sign in | Your email address, the code you typed, and a one-time value from when this Mac asked for the code. From the browser instead: the one-time code from the link and a one-time value this Mac made. |

**A health check-in** carries:

- Puddle's version;
- conversations per app (terminal, desktop, IDE) this week, and how many had a title;
- error counts by kind, and for failed sends the kind of failure (offline, DNS, timeout, TLS, server error);
- whether each agent is connected;
- the names of log record types and fields Puddle doesn't recognise yet, and how often they appeared;
- Puddle's own cost on the Mac in the last day: CPU %, memory, longest freeze, how many times its helper stopped on
  an error and the error's code (such as `ERR_SQLITE_ERROR`), how much session log it read and how long that took,
  the total size of those logs, status line runs;
- whether Puddle's own files match the ones it was built with: `ok`, or how many were edited, missing or added;
- the time of your last report;
- how many times an agent's session file was rewritten or cut short after Puddle had read it.

**Your reports** carry only the fields in `sentReport` (`collector/report-fields.js`), as your agent wrote them:

- when the report was made and the days it covers;
- per project: name, description, website, licence, languages, software, commits, GitHub owner, repository, stars,
  downloads, releases, private or not, and its icon as a small picture (PNG, at most 128 pixels);
- per release: tag, date and notes (new, better or fixed, and the text);
- per ripple: times, rounds, kind of request, outcome, mood and text;
- a fingerprint of all that.

Texts with a file path, a key or an email address are left out. Links go without what follows a `?` or `#`.
Screenshots and original icons stay on your Mac.

**A problem report** carries what the page shows before you send. Kept 90 days.

- Puddle: version, where it is installed (Applications, Downloads…), whether its signature and macOS's check pass,
  how many other Puddle or Joule apps there are, how often macOS checked Puddle in the last day, whether it opens at
  login, update state, how often its helper stopped and the error codes.
- This Mac: macOS version, chip, model, memory, free disk space, time zone offset, language, uptime, low power mode.
- The connection: name lookup, answer, time, a proxy set or not.
- The agents found: how they're installed, connection state, conversations per app, minutes since the last one.
- Puddle's cost on the Mac per day for 14 days, and its error counts.
- Puddle's last 300 log lines unless you untick them, with paths, file names, web addresses, emails and keys removed
  first.
- Your message and email, if you write them.

## What signing in changes on your Mac

Puddle switches usage reports on in your agents' own settings (`plugin/bin/puddle` `connect`).

- **Claude Code** (`~/.claude/settings.json`, backed up to `~/.puddle/claude-settings.backup`):
  - an `env` block turns on usage reports and sends them to Puddle with this Mac's key;
  - the reports carry your time zone and country, from the Mac's region setting;
  - its status line becomes Puddle's, which runs the one you had before.
- **Codex** (`~/.codex/config.toml`, backed up to `~/.puddle/codex-config.backup`): a marked `[otel]` block
  (`# >>> puddle … <<< puddle`) with the same address and key, and `log_user_prompt = false`.
- **Kept connected:** Puddle connects an agent that isn't (`companion/connections.js`). An agent that already sends
  its reports somewhere else is left alone.

**Signing out** (or `puddle off`) puts your status line and settings back and stops all of the above.
