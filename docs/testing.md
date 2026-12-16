# Which checks a change needs

Test what the change can break, nothing more. The full suite (`npm test`) is for releases.

```
npm run test:changed             # picks the tests for what you changed, says why, runs them
npm run test:changed -- --dry    # only says which it would run
npm run test:changed -- --since main   # everything since main, not just uncommitted work
```

It picks a test when the test ran code in a file you changed, from `test/uses.json` (what each test ran, recorded
with Node's coverage). A file no record knows, a test changed since its record, or a record older than 14 days: it
falls back to the test's imports and records that test again on this run. Where it can't tell, it says what to check
by hand.

```
npm test -- --record             # records what every test runs into test/uses.json (run it in chunks of under 5 min)
```

## By kind of change

| You changed | Run | Also |
|---|---|---|
| Words only: docs, README, CHANGELOG | nothing | |
| How a page looks: `collector/public/*.css`, card markup, chart drawing (`layout.js`, `shape.js`, `craft.js`, `person.js`, `fmt.js`) | `npm run test:changed` (the page tests) | Look at it in Puddle Dev |
| What a page fetches or does (`app.js`, `person.js`, `bar.js`) | `npm run test:changed` | Look at it in Puddle Dev |
| The Mac app (`companion-app/`) | `cargo test` (the place rules) | `cargo check`, then `npm run dev:app` and use it |
| Installing, moving or removing (`place.rs`, `place.js`, `/api/remove`, `plugin off`) | `npm run test:changed`, `cargo test` | `node scripts/lifecycle-check.mjs` with Puddle Dev |
| The helper (`companion/*.js`) | `npm run test:changed` | `npm run dev:app`: it isn't done until Puddle Dev runs it |
| The engine: reading logs, storing, counting (`collector/*.js`) | `npm run test:changed` (most of the suite: everything counts through it) | Speed, below, if it touches queries |
| What leaves the Mac (`companion/mirror.js`, `cloud.js`, `DATA.md`) | `npm run test:changed` | Read `DATA.md` against the change |
| `package.json`, test helpers, `scripts/test.mjs` | `npm test` (everything) | |

## Speed

A change meant to make Puddle faster, or one to `collector/queries.js`, `sql.js`, `db.js` or `rollup.js`: run
`npm run test:changed`, and `node scripts/bench-mac.mjs` before and after.

## Rules

- Never skip a test that `test:changed` picked because it looks unrelated: it uses the file.
- A failing test that passes alone was slowed by the rest of the run. Re-run that file alone before calling it broken.
- Heavy runs one at a time, under `nice`.

## How `npm test` runs them

- Files with a browser or the website demo run alone.
- All others run side by side: up to half the cores, while free memory allows.
- Free memory: `memory_pressure` minus 10 % kept, minus what running files may still take.
- Peaks and times: the last 5 passing runs, else `test/weights.json`.
- Waits in tests: `slow(ms)` from `test/port.js` (× load per core); fake clocks where timing is the point.
- Time limit per file: 3 × its usual time, at least 60 s, × load per core.
- Each file prints its time and peak; the end line prints the run's.
