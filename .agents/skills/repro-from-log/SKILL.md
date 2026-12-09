---
name: repro-from-log
description: Reproduce a player report or a failing replay from its match log, find the cause at the exact tick, fix it, and add the log as a regression test. Use when given a report file, a log with a marker, an issue that links a log, or "this happened in my match".
---

# Reproduce from a log

A match is its log. Never guess at a report: replay it to the tick.

## Steps

1. **Get the log.** From the issue; from the server's `logs/reports/<room>-m<match>-t<tick>.ndjson.gz`
   or `logs/matches/`; or the file a player saved from the result screen. Tools read gzip and
   plain text. Read its `header`: sim version, git hash, tuning hash, table, seed, slots. If the
   git hash is not head, check out that commit in a separate worktree first; old logs replay only
   at their version.
2. **Verify it replays.** `npm run cli -- replay load <file>`. The result's `verify` is `ok` or
   gives the reason (`header`, `version`, `hash`, `trailing`, `unchecked`). `--any-version` looks
   at an old log without the version check. If hashes fail at the recorded version, the bug is a
   determinism bug: go to step 7.
3. **Find the moment.** `replay load` lists the markers; take the `report` marker's tick. A round
   is at most 750 ticks, so seek to the start of that round:
   `npm run cli -- replay seek <tick> --as god`.
4. **Look as the reporter.** `npm run cli -- replay seek <tick> --as 0` (or `1`) shows exactly
   what their screen was built from. Render the span with the real renderer:
   `npm run cli -- replay render --from <tick - 300> --to <tick> --every 30 --as 0 --out <dir>`.
   Read the reporter's `input` lines around the tick: a mask is `LOCK=1`, `REPORT=2`, and the cup
   level in ml above (`level << 2`). Did the set-down arrive, and at which level?
5. **Classify.**
   - Bug: the code does the wrong thing.
   - Feel: the code does what it says; the player meant something else (set down a moment early,
     a drag that ended short).
   - Readability: the player did not see or hear it.
   - Balance: it works, and it is unfair.
6. **Fix** with the smallest change. For feel, readability and balance, follow the playbook page
   for that area.
7. **Golden or hash failure.** `npm run cli -- replay diff <logA> <logB>` gives the first
   differing tick and the fields. Usual causes: a field not initialised or not reset between
   rounds; iteration over an unstable collection; a float; state outside `State`; an event read
   back into the sim.
8. **Lock it in.** Copy the log to `tests/golden/` (plain `.ndjson`). If the fix changes the sim,
   re-baseline with `npm run golden:rebaseline -- --reason "<why>"` and put the reason in the
   commit. Run `npm test` and `npm run test:browser`.
9. **Report back** in plain language: what happened, why, what changed, which release.

## Do not

- Edit a log by hand.
- Re-baseline goldens to make a failure go away without a stated reason.
- Put the reporter's name or anything personal in the test or the commit.
