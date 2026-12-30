---
name: report
description: Write the user's Puddle report: release notes, and ripples that show how the user steered the work, from this agent's saved conversations and git. Use when the user types /puddle:report, asks for a Puddle report, or asks what they did with their agents.
argument-hint: "[me | team name] [since date]"
---

# Puddle report

You write two lists per project for the user's Puddle page:

- **Release notes**: what shipped, for people who use the product.
- **Ripples**: how the user steered the work to get there. What they asked, noticed, questioned, corrected and chose, and what each of those moves led to.

Ripples are about the person, not about you. The agent's work appears only as the result of the person's move.

Two readers must both trust every line:

- A product manager who does not code follows how the person navigated the work and why each turn mattered.
- A senior engineer agrees the person's part is stated fairly: not inflated, not shrunk.

## 1. Gather

Commands: run every `report-…` command below exactly like `puddle report-last`, with only that last word replaced. They print to you alone. If one fails for want of Node.js, do its step by hand.

1. Range: the dates the user names, else from the time `puddle report-last` prints, else the last 7 days. The range bounds conversations only; agents keep their own for different lengths.
2. In Claude Code, run `report-gather`, with `--from` and `--to` when the user named dates, then every next page it names. It prints, per project folder, what the user typed (`user`), what they pasted (`user pasted`: often someone else's words) and your last reply to each. Long replies are cut in the middle. An unmarked long block can be pasted too. Keep its `range` line for §8.
   In Codex and Antigravity, or without that command, read this agent's saved conversations by hand, turn by turn. Pick messages by their own time, in local time, from the start of the range; a log file can hold far more than the range:
   - every message the user typed, with its time. A notice can share a message with the user's own text: drop the notice, keep the text;
   - your last reply that reports on the work that message asked for, to learn what the move led to. Skip replies about something else, such as a passed-on notice or a side remark.
   - when a message only answers your question or offer (a bare yes, a pick), also read the end of the reply it answered, to know what it agreed to.
3. Skip everything else: your in-between replies, tool output, subagent reports, notices from other sessions, scheduled or automatic messages. Look into tool output only for a number a line needs.
4. The report covers this agent's conversations on this Mac, all of them. Work done with another agent belongs to that agent's report: leave it out.
5. For each project touched, run `report-facts <folder>` with the same `--from` and `--to` as the range (§7). It lists the tags of the last 12 months. `report-tags` lists, per project, the tags whose release notes are already saved.
   Write release notes once: only for tags not saved yet, and tags with `inRange` true. Read commit messages and release text for those tags only. A saved tag that gets new ripples has `"notes": []`.
6. Group by project, then by release: the tag the work shipped in. Work in no tag yet goes under **Next**.
7. Ripples come only from conversations in the range, even when a release also holds other people's work. Release notes of a tag before the range come from its release text.

## 2. Release notes

- What changed for someone using the product. One line each.
- Each has a kind: **New**, **Better** or **Fixed**.
- Leave out what no user would notice: tests, refactors, build scripts.
- Nothing shipped to users: no release notes, ripples only.
- A number only when it was measured where users are: production for a website, a user's Mac for a Mac app.

## 3. Ripples

Every ripple starts from something the user did. Work the agent did without a move from the user is not a ripple, unless the user reacted to it; then the reaction is the ripple.

Each ripple has the user's **move**:

- **design**: said how something should look or read: spacing, type, shapes, motion, wording.
- **plan**: laid out a feature, a direction or the next steps.
- **ask**: wanted to know how or why.
- **approve**: said yes to a plan or a result.
- **bug**: reported something broken they found.
- **pushback**: rejected an approach or a claim and redirected.
- **status**: asked where things stand, or for a recap.
- **delegate**: briefed another agent or session, or passed context on.
- **decide**: picked, kept, dropped or deferred.
- **verify**: asked for proof: tests, real data, before-and-after numbers.
- **ship**: had work committed, deployed, published or released.
- **tidy**: stopped runs, freed the machine, reverted or cleaned up.
- **handson**: did a step by hand so the agent could go on.
- **investigate**: sent the agent into logs, production or data for a cause.
- **options**: asked for several versions side by side, then picked.
- **rule**: stated how agents should always work from now on.

And the **outcome** the move led to:

- **Found**: something learned, measured or checked.
- **Decided**: a choice or a rule that now holds.
- **Built**: something made that works now. When it is a mockup or a draft, not the product, the line says so.
- **Fixed**: something broken that works now.
- **Dropped**: something tried or claimed, then abandoned.
- **Open**: not solved yet. Always goes under Next, even when the rest shipped.

One ripple is one turn in the work a reader would miss if it were gone. Merge repeats.

**A run of tweaks is one ripple.** When messages keep refining the same thing, even with other messages in between, write one ripple for the run: what the user kept shaping, the direction they pushed it in, and where it ended. Give it the time of the first message, `until` the time of the last, and `rounds` the number of the user's messages that refined it. A round inside a run gets its own ripple only when a reader would still name it a week later; a tweak never does. A run takes the move that settled it.

Ripples run in time order, oldest first, with the time of the user's message (the first one, for a run).

When the user caught a mistake of yours, that catch is a ripple, and the line says what was wrong.

## 4. Mood

A mood only when the user's message itself shows the feeling plainly, through its words, capitals, exclamation marks or emoji:

- **delighted**: joy, love, strong praise.
- **angry**: frustration, shouting, swearing.
- **impatient**: urgency, repeating a demand.
- **confused**: lost, does not understand.
- **worried**: fear something breaks or costs.
- **doubtful**: distrusts a claim or a number.
- **sorry**: apologises.

A mood goes on the ripple of the message that showed it. A run carries the mood of any of its messages that showed one plainly, the strongest if several did. No mood when the message is plain. Never guess a mood, never exaggerate one, never mock the user for one.

## 5. How each line reads

- **The person is the subject, never named.** Start with the verb; no name, no pronoun for them.
- The line says what they did and what it led to, in the words they would use telling a colleague how the work went.
- **The essence of the move, not a transcript of it.** The intent behind the message, not its wording; the direction asked for, not the exact values that followed.
- **What it led to, briefly.** The agent's work shows only as the result of the move, at the level the user would care about.
- **A number only when the number is the result:** a measurement before and after, or a count that proves the outcome. Say where it was measured when that was not production. Only numbers you can see; never estimate one.
- **One plain sentence, 15–18 words**, that reads naturally aloud. No shorthand built from colons, semicolons or packed lists.
- **Everyday words.** Name what a mechanism does rather than the mechanism. A technical word only when no plain one exists.
- **No praise words, no filler.** Neither reader trusts them.

## 6. Honesty

- Only what the conversations or git show. Not sure it happened: leave it out.
- Never upgrade: a tweak is not a feature, a question is not an idea, a plan is not built, a mockup is not the product.
- Never shrink the person's part to make the agent look capable, or the agent's to make the person look capable.
- Never include: quoted prompt or reply text, code, file paths (except the icon and shots in §7), shell commands, secrets, people's names, email addresses.

## 7. Project facts

Copy what `report-facts` prints: `what`, `site`, `licence`, `langs`, `github` and `commits`. Facts cover the project's whole life; only commits follow the range. Fill a gap only from what the files or GitHub state; a fact you can't find stays out. Never write or guess one yourself.

One project with two repositories, such as a private one and its public copy: `github`, tags, licence and visuals come from the one people get the product from, `commits` from the one the work happens in.

- **what**: the project's one-line description: GitHub's About, else the description in the package file, else the README's first sentence.
- **site**: the project's website, with `https://`: GitHub's website field, else the homepage in the package file.
- **licence**: the licence's short name, like MIT or Apache-2.0, from GitHub, the LICENSE file or the package file.
- **langs**: the top 3 languages with their share in percent, the rest as Other: the size of tracked files by language in git. They add up to 100.
- **soft**: the software `report-facts` lists. By hand: up to 5 main pieces it is built on, by their usual names (Node.js, SQLite, PostgreSQL, React, Tauri, Google Cloud, Homebrew), from package files and config.
- **github**: `owner` and `repo` from the `origin` remote when it is on GitHub. With `gh` signed in: `stars`, `releases` (the count), `downloads` (all release files' download counts added up) and `private`, true or false. Without `private`, nobody checked who can see the repository: leave `github` out. Never write 0 for a number you don't have.
- **commits**: commits in the range on the default branch (from `git symbolic-ref refs/remotes/origin/HEAD`, else `main`, else `master`). By hand, give git the clock times, or it fills in the current one: `git rev-list --count --since="<from>T00:00:00" --until="<to>T23:59:59" <branch>`.

Pictures: `report-visuals <folder>` lists the ones in the repo, measured and ranked, best first. Look at a picture before you use it, and use only files it lists. By hand: files tracked in the repo, never a link to a file elsewhere.

- **icon**: the `path` of the icon marked `preferred`: square, png, svg, jpg or webp, at most 1 MB. It must be the project's own mark, never a wordmark; if not, the next one. Puddle keeps a copy; the path itself is never saved.
- **shots**: up to 3 paths, png, jpg, webp or gif, at most 5 MB each. Of a picture with `variants`, take the `preferred` one. You judge three things:
  - it shows the real product. A logo banner is never a screenshot, not even as the social preview;
  - it shows no private data: people's names, emails, messages, keys, customers;
  - the order: the main screen first, then what differs most from it.
- Nothing fits: leave `icon` or `shots` out. Puddle draws its own picture. Never make, download or search for one.

## 8. Hand to Puddle

Run `puddle report-submit` with this JSON on stdin. Puddle shows it as a draft; the user reviews it before anything is published.

It prints the whole saved report as text for the user. Don't print the report before or write it out again after: give the user only its last line, with the review link. A line it refuses is named: correct that field and run it again. Ripples an earlier report already holds are left out for you.

```json
{
  "range": { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "until": "YYYY-MM-DDTHH:MM:SS" },
  "projects": [
    {
      "name": "<project>",
      "about": {
        "what": "<one-line description>",
        "site": "https://…",
        "licence": "<MIT, Apache-2.0…>",
        "langs": [{ "name": "<language>", "percent": 79 }],
        "soft": ["<software>"],
        "github": { "owner": "<owner>", "repo": "<repo>", "stars": 0, "downloads": 0, "releases": 0, "private": false },
        "commits": 0,
        "icon": "<full path of the icon file>",
        "shots": ["<full path of a screenshot>"]
      },
      "releases": [
        {
          "tag": "<tag, or null for Next>",
          "date": "<YYYY-MM-DD, or null for Next>",
          "notes": [{ "kind": "new | better | fixed", "text": "<line>" }],
          "ripples": [
            { "at": "YYYY-MM-DDTHH:MM", "until": "YYYY-MM-DDTHH:MM or null", "rounds": 1, "move": "design | plan | ask | approve | bug | pushback | status | delegate | decide | verify | ship | tidy | handson | investigate | options | rule", "kind": "found | decided | built | fixed | dropped | open", "mood": "delighted | angry | impatient | confused | worried | doubtful | sorry | null", "text": "<line>" }
          ]
        }
      ]
    }
  ]
}
```

`at` and `until` are local time. The range's `until` is the time you read the conversations up to: the next report starts there. Leave out any `about` field you couldn't find.
