# Lastdrop: checklist

The playbook's lists for starting a game, Gate 1 and Gate 2, ticked against this repo on
2026-12-09. The repo has no remote yet, so this file stands in for the issue. An unticked item has
its reason on the next line.

## Starting a new game

- [x] Repo created from the templates; `mygame` replaced; every file read once
- [x] `AGENTS.md` with the engine choice and its reason (§2)
- [x] `docs/GDD.md` with pillars, core loop, roles, win conditions, platforms, references
- [x] Game profile and technical shape filled in (GDD §0)
- [x] Determinism spike passed: 10,000 ticks, 166 hashes equal on Node and Chromium (`npm run spike`)
- [x] `data/tuning.json`, `data/bots.json`, `data/balance-targets.json`, `data/palette.json`
- [ ] A source strings file, with the first screen's text read from it; target languages named
      Strings file and lookup are done; no target language has been chosen (GDD §9d says so).
- [x] The input mask defined, including REPORT (LOCK, REPORT, and the cup level as a number; the
      game has no ping)
- [x] Record format: the match log (header, input, ev, hash, snap, marker, end)
- [x] CLI with `match new / step / observe / act` and `replay`
- [ ] CI: typecheck, format check, tests, golden replays, strings check, agent-files check,
      changeset check
      The workflow is written (`.github/workflows/ci.yml`) and each command passes locally; it has
      never run, because there is no remote.
- [ ] A formatter configured and the whole repo formatted in the first commit
      Prettier is configured and `format:check` passes; there is no first commit yet.
- [x] The RNG (PCG32) and the state hash (xxHash64) chosen, both checked against reference vectors
- [x] Changesets set up, with a first changeset
- [x] Issue forms for bugs and playtest reports that ask for the log and the tick
- [x] Seat colours on the blue–orange axis with a lightness gap, plus an emblem per seat
- [x] Read lessons.md

## Gate 1: greenlight

- [x] Pillars: four, each with its test (GDD §1)
- [x] Core loop written as verbs and timings; how a match ends, including a stall (GDD §3, §4)
- [ ] References table: what we take from each, and what is ours
      The GDD states the genre principle and that everything is original; there is no table
      naming individual references.
- [ ] Prototype played by four people who did not design it; they asked for another round
      No human playtest has been run. Only the builder and the bots have played.
- [ ] Each role or verb used on purpose by someone in the prototype
      Bots use every verb (tested); no outside person has.
- [x] Game profile and technical shape decided; the one Default not used (rollback) has its reason
- [x] Determinism spike at the chosen level on the target engine
      Both runtimes are V8. A non-V8 engine (WebKit, Gecko) has not been tried.
- [ ] Platforms, main controller and screen setup decided; stores chosen
      Platform and controller are decided (web, phone first, drag). No store or host is chosen.
- [ ] Marketable: pitch repeated back, genre hit rate, comparables, capsule and clip tests
      None of it has been done.
- [ ] Business model chosen and checked against the fairness rules
      "Free, nothing sold" is a placeholder, not a decision.
- [x] Decision memo with appetite, kill criteria and a date (`docs/DECISION.md`)

## Gate 2: playable

**Simulation and log**

- [x] Fixed tick, integers only, seeded RNG in state, banned APIs checked in the test command
- [x] State is plain data; hash every 60 ticks; snapshots every 600
- [x] Every win condition implemented, each emitting events (score, drought, cap, reserve, coin)
- [x] A golden replay per table, passing on two runtimes, the second as its own CI job
      Nine goldens; Node in `npm test`, Chromium in `npm run test:browser` (passes locally).
- [x] Replay verification is strict and gives the reason (`header | version | hash | trailing | unchecked`)
- [ ] Rollback stress test passing
      Not applicable: the game is lockstep on turns and has no rollback. Its place is taken by
      the authority tests (a seat's private recorder agrees with the authority).
- [ ] Fuzz: chaos bots for 1,000+ matches; a short run in the test command, the long one nightly
      60 matches run in the test command and `FUZZ_MATCHES` scales the same file. The 1,000+ run
      has not been done and there is no nightly workflow.
- [x] A `step` perf budget test (0.5 ms scaled to a mid phone)
- [x] The sim imports no library; input masks are cut to valid bits at the sender

**Agents and bots**

- [x] CLI and MCP verbs, with a test per front end (`tests/tools.test.ts`)
      `replay render`, `tune sweep` and the CLI's `bots tournament` are listed and reachable but
      not each called by a test; the MCP test checks all ten tool names exist.
- [x] ASCII observation under about 3 KB
- [x] Debug overlay: tick, hash, bot intent, input masks (no rollback depth or hitboxes exist)
- [x] Bot roster: all ten roles
- [x] Bots see only what players see (a bot is handed a `SlotView`); skill is target noise, drag
      speed and think time
- [x] Bots use every feature (set-downs, all-ins and match points all occur)

**Play**

- [ ] Local couch play with gamepads and keyboard; a seat keeps its pad when another is unplugged
      Same-device play is pass and play, one seat at a time, because the cups must be hidden.
      Any connected gamepad drives the current turn; there is no per-seat pad.
- [x] Online play through the server, with the canonical log on the server
      There are no desync markers because clients do not simulate the match; nothing can desync.
- [ ] Phones as controllers, joining mid-match
      Not in the design: each online player uses their own device, and there is no join in
      progress.
- [x] Liveness: a missing seat is zero-filled; a dropped player resumes by device id; the turn
      clock follows wall time in a hidden tab
      The zero-fill deadline and the resume path are implemented but have no test yet.
- [x] One author per log line: both seats' logs equal the server's (`tests/server.test.ts`)
- [x] Map checks: tables are symmetric by construction; every table and every ending has a golden
- [x] Report button writing a marker and saving the log (server-side online; on the device offline)

**Text**

- [x] Every player-facing string comes from the source strings file
- [x] Whole messages with named placeholders; plurals by the platform's plural rules
- [x] The language is client-only state: option, then `?lang=`, then device, then source
- [x] A generated pseudo-locale (`en-XA`), selectable by the launch parameter
- [x] The strings check in the test command (`tests/i18n.test.ts`)

## Not part of these gates, but known

- Balance: the best bot wins 76–81% (target 70%) on every table; Shot's first-round correlation
  is 0.635 (target 0.62). GDD §7.
- The game has been seen only in headless Chromium screenshots, never on a phone.
