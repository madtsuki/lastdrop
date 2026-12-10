# AGENTS.md: Lastdrop

This file is the contract for humans and AI agents working on Lastdrop. Game rules live in
`docs/GDD.md`; this file says how the game is built. It follows the madtsuki playbook. If a change
would break a rule here, stop and raise it instead.

## 1. Non-negotiables

The game's profile and technical shape are in `docs/GDD.md` §0. Items marked _(profile)_ take the
form chosen there; the playbook's `patterns.md` lists the options.

1. **Playable everywhere we ship.** The web, phone first (one thumb, portrait or landscape); desktop
   browsers with mouse, keyboard or gamepad run the same build.
2. **Headless simulation core.** A fixed gameplay tick, seeded RNG kept with the state (one stream
   per concern), domain events out. Rendering, audio, input and network never write to it.
3. **Determinism** _(profile)_: full and cross-platform. Same build + same seed + same inputs ⇒
   bit-identical state on every runtime (proved on Node and Chromium; `npm run spike`).
4. **A record of truth and a replay method** _(profile)_: the input log. Every log carries build,
   sim version and tuning hash. A match is its input log; state, replays, bug reproduction and
   statistics are derived from it.
5. **Agent-first.** An agent can start, play, pause, inspect, rewind, render and compare any session
   from the command line or MCP, with no human and no GPU.
6. **Bots are players.** Same inputs and visibility as humans. A roster plays, tests and tunes the
   game.
7. **Every report is reproducible.** Each report carries a bundle (the match log to the tick, with a
   `report` marker) that gets an agent back to the moment something went wrong.
8. **Fair and safe.** Nothing bought changes who wins; no paid random items where children may play;
   pseudonymous ids, a retention period, and erasure by player id.
9. **Multiplayer** _(profile)_: two seats. A bot, a second person on the same device (pass and
   play), or a second person online in a room. Hidden information matters, so online play is
   server-authoritative: no client is ever sent the other seat's cup or flask.

## 2. Stack

TypeScript everywhere: one language for the sim, the client, the server and the tools, so the same
`step` runs in the browser, on the server and under the test runner. The playbook's stack
requirements (a headless sim that runs with no GPU, integer maths, the web as a first-class
target) are met by plain TypeScript with no engine. A full game engine was considered and
rejected: the game is two cups and a turn timer, an engine's physics and scene tree would own
state the sim must own, and a web build is the primary one. A plain-DOM menu was built first and
replaced: menus are React with Tailwind and shadcn components, around a PixiJS stage.

| Layer      | Choice                                                                                                                                             | Why                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Simulation | Pure TypeScript, integers only, 60 Hz, no dependencies                                                                                             | Bit-identical on every JS runtime; every line that touches a hash is ours     |
| Rendering  | PixiJS v8 (WebGL) for the table; React 19 + Tailwind v4 + shadcn (Base UI) for menus and HUD                                                       | The table is drawn; menus are ordinary accessible controls, not drawn ones    |
| Netcode    | Server-authoritative, lockstep on turns (`src/net/authority.ts`)                                                                                   | Hidden information: a peer that held the whole state could read the other cup |
| Transport  | WebSocket (`ws`), JSON frames checked with zod                                                                                                     | A turn is one small message; nothing needs UDP                                |
| Server     | Node, `apps/server/server.ts`: rooms, the shared server kit in `apps/server/kit/` (Hono, pino, OpenTelemetry), rate limits (rate-limiter-flexible) | The same sim and Authority class the browser uses for local play              |
| Packaging  | Vite build to `dist/`, served by the room server or any static host                                                                                | One build for phone and desktop                                               |
| Audio      | WebAudio, synthesised (`src/audio/audio.ts`); no files                                                                                             | Small download; every sound is code and can follow an event exactly           |
| Input      | Pointer drag anywhere, wheel, keyboard, gamepad → one mask per tick (`src/input/input.ts`)                                                         | One analogue level and one button cover every device                          |

## 3. Architecture (layers may only depend downward)

```text
tools/       CLI, MCP server, asset generators, tournament and sweep runners, stats
ai/          bot brains: observe(state) -> input mask. No privileged access unless flagged
client/      the page: React menus and HUD, the match flow, strings lookup, options
render/      reads a scene model; never writes state
audio/       reacts to domain events
net/         the Authority (one full sim per match), per-seat recorder, log, replay, protocol
input/       devices -> input mask per player per tick
sim/         PURE: step(state, inputs[], world) -> events[]
data/        tuning.json (tables are the maps), bots.json, balance-targets.json, palette.json (versioned, hashed);
             strings/ (player-facing text, one file per language; read by the client only)
```

Rules for `sim/`:

- No platform RNG, clock, timers, floats in game logic, iteration over unstable collections, or I/O.
- Fixed tick (60 Hz). Amounts are integers in units of 0.01 ml. There is no trig and no position.
- One seeded RNG stored inside state: PCG32 (`sim/rng.ts`, checked against reference vectors).
  The only stream is the tie-break coin.
- State is plain serialisable data. `hash(state)` is a 64-bit hash of its canonical form:
  xxHash64 over sorted-key JSON (`sim/hash.ts`, checked against reference vectors). Changing the RNG or the hash re-baselines every
  golden, so choose both before the first one.
- `step` returns domain events. Events are derived: never read them back into the sim. Events are
  typed data, never text: the client turns an event into words (§8).
- No imports from outside `sim/`, and no libraries (§13).
- An input mask is cut to its valid bits where it is made, with the same mask on every peer and
  the server.

Rules for anything that listens on a port (`apps/server/`):

- Every frame is validated against a schema and dropped if it fails. No handler exception can end
  the process. Every socket and stream has an error listener.
- Every client-supplied tick, index and length is bounded against the server's own state. The work
  one message can cause is budgeted and yields.
- Rate limits per connection and per address, above all on anything that writes to disk. Addresses
  are never logged; a proxy header is trusted only by an explicit setting.
- Every setting is a zod schema (`apps/server/kit/env.ts`, `apps/server/config.ts`), never a
  hand-written parser. A value that is not allowed stops the server at start, naming the setting;
  an empty value is the default.
- Connection caps, a heartbeat, an idle timeout and a clean stop on SIGTERM.
- The trust model (who may connect, who is trusted with what) is in `docs/GDD.md`; a change to it
  is a product decision.
- `apps/server/kit/` is what every madtsuki game server shares (settings, logs, telemetry, the HTTP
  routes, profiling, stopping, identity). It imports nothing from outside its own folder and knows
  nothing about this game (`tests/kit.test.ts`); game code goes in `apps/server/`, not in the kit.
- Log through the logger passed down, never `console`. A line is a constant phrase plus an object
  of ids and enumerated values: no address, name, room code or anything a player typed.
- Metric attributes are small fixed sets (table, reason, error code), never an id.
- Identity comes from the kit's `IdentityProvider`. Every player is a guest today; nothing may
  require an account.

## 4. Match log

NDJSON, one record per line: `header` (game, sim version + git hash, tuning hash, table, seed,
slots, platform, transport), `input` (`{tick, slot, b}`, on change only), `ev`, `hash` (every 60
ticks), `snap` (every 600), `marker` (report), `end`. Code: `src/net/log.ts`, `src/net/replay.ts`.

- `replay(header, inputs)` reproduces every hash. CI fails if not. Verification also fails when no
  hash was checked, when hashes lie past the replay's end, and when the header's sim version or
  tuning hash is not this build's; it returns the reason.
- Seek = nearest snapshot at or before the tick, then step.
- One author: the Authority. Online the server holds the only log and sends it whole to both
  seats when the match ends, so each peer's log is the server's byte for byte. During a match a
  seat holds no log, because a log holds both cups.
- Gzip on disk; tools read both.
- Logs carry no names or personal data. No free text a player typed goes into any line except the
  note on their own report. Player ids are random, made on the device and checked by the server.
- Nothing changes inputs after the fact: a round's masks are logged once, when both seats have
  handed theirs in or the deadline has zero-filled a missing one.

## 5. Agent interface

CLI (`npm run cli --`) and MCP (`npm run mcp`) expose: `match new / step / observe / act`, `replay load / seek /
render / diff`, `bots tournament`, `tune sweep`. Both call the same functions, and each verb has
a test on each. The MCP server uses the protocol's official SDK. ASCII observation under about
3 KB. Headless rendering uses the real renderer, and the frame's state hash is checked against the
headless sim's. Debug overlay on `F1`: tick, hash, bot intent, the seat's
input mask and its turn recorder (there is no rollback and there are no hitboxes). `F8` reports.

## 6. Bots

Same input mask and visibility as humans: a bot is handed a `SlotView` and nothing else, so the
type system keeps the other cup and flask out of reach. There is no `cheat_vision`.
Personality (`data/bots.json`) × skill tier. A tier sets how far a pour lands from what the bot
meant, how fast it drags, and how long it looks before setting down. Roster: economy, hunter, leader-killer, objective runner, controller, defender,
opportunist, gambler, novice, fuzzer, (later) imitation.

## 7. Testing

Golden replays on two runtimes (Node in `npm test`; Chromium in `npm run test:browser`, its own CI
job); fuzz (60 matches in the test command; `FUZZ_MATCHES=10000` from the same file for a long
run); table checks (every table and every way a match can end has a golden); mirror test (swapped
seats give the mirrored result); authority tests (a seat's private recorder agrees with the
authority; a seat's view never changes with what the other seat hides); the shared-device sound
rule (`tests/feedback.test.ts`); a perf budget as a test (`step` under 0.5 ms scaled to a mid
phone); a test per agent verb on the CLI and on MCP; no rollback exists, so there is no rollback
stress test or budget; for the server,
malformed, wrong-typed, oversized and flooding input; the strings check (every key used exists, none
unused, every language has the source's keys and placeholders, no player-facing literal in UI
code). A suite named here exists in CI.

## 8. Client-only state and player-facing text

Options, the chosen language, key bindings, cosmetics, profile and daily-challenge progress live on
the device, never in the sim, the header or the log.

- Every word a player reads comes from the strings file (`data/strings/en.json`), by key. None is
  typed into UI code or markup. Components call `t('key')`, `tCount('key', n)` or
  `tId('prefix', id)` from `src/client/i18n.ts` (i18next); keys are type-checked.
- A message is whole, with named placeholders; never join translated pieces. Plurals, numbers, dates
  and lists go through the platform's locale functions.
- Logs, event names, ids, agent observations and the debug overlay are not translated.
- Language: the player's option, then the launch parameter, then the device, then the source
  language. A missing key shows the source language. A generated pseudo-locale (`en-XA`) is
  selectable by the launch parameter (`?lang=en-XA`).

## 9. Definition of done for any gameplay change

- [ ] Meets the determinism level in §1; goldens (replays or saves) pass or are re-baselined with a
      reason; save migrations added if persisted data changed.
- [ ] Events for anything a player would notice; a sound and a visual for each.
- [ ] Bots use it; a tournament shows no balance target newly broken.
- [ ] Observable in `match observe` (JSON and ASCII).
- [ ] Not by colour alone; works on a phone, a gamepad and a keyboard.
- [ ] New player-facing text is in the strings file and holds up in the pseudo-locale.
- [ ] GDD and tuning updated; a changeset written for players.

## 10. Layout and commands

```text
AGENTS.md  docs/  data/  src/{sim,net,input,render,audio,ai,client}/  src/components/ui/ (shadcn)
tools/  tests/ (tests/golden/ holds the replays)  apps/server/  .changeset/  .agents/
```

| Task                                | Command                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| Run the game                        | `npm run dev` (port 5310); `npm run server` for rooms (3210)                  |
| Tests                               | `npm test`; `npm run test:browser`; `npm run test:fuzz`                       |
| Typecheck                           | `npm run typecheck`                                                           |
| Format / format check               | `npm run format` / `npm run format:check`                                     |
| Agent CLI                           | `npm run cli -- help`                                                         |
| MCP server                          | `npm run mcp`                                                                 |
| Tournament                          | `npm run cli -- bots tournament --table counter --games 30`                   |
| Sweep                               | `npm run cli -- tune sweep --param tables.counter.flaskUnits --range 480,720` |
| Determinism spike                   | `npm run spike`                                                               |
| Re-baseline goldens (with a reason) | `npm run golden:rebaseline -- --reason "why the sim changed"`                 |
| Regenerate the pseudo-locale        | `npm run strings:pseudo`                                                      |
| Changeset                           | `npm run changeset`                                                           |

## 11. Working in this repo

- `AGENTS.md` is the only agent instruction file; skills live in `.agents/skills/`.
- Studies and sweeps run from a snapshot of a commit, not a working tree someone is editing.
- Commit messages and pull requests carry no tool attribution lines.
- A format-only change is its own commit.

## 12. Code style: write for the next reader

Code here is read far more often than it is written, by people and by agents. Dense code is not
faster to work with; it hides bugs.

- **One statement per line.** No `a(); b(); return c;` on one line, no several declarations joined
  by commas, no `if (x) { y(); z(); }` on one line.
- **Lines stay under 100 characters.** The formatter (Prettier, `npm run format`) decides layout;
  do not hand-pack code to save lines. `npm run format:check` must pass, and CI runs it.
- **Names say what a thing is.** `state`, `world`, `player`, `room`, `client`, not `s`, `w`, `p`,
  `r`, `c`. Single letters are for loop indices and coordinates (`i`, `x`, `y`) only. Rename a
  short name when you touch its function; never copy one into new code.
- **Functions do one thing and fit on a screen.** Split a function when it passes about 50 lines
  or needs a comment to separate its parts. Prefer early returns to nested conditionals; never
  nest a ternary inside a ternary.
- **Types over casts.** Give events and messages real types; a cast means a type is missing.
- **Comments say why,** not what. A function another module calls gets a one-line doc comment.
- **Do not imitate terse code you find.** Match these rules, not the density of the file you are
  in.

## 13. Libraries: do not hand-roll what a mature library does

- Outside `sim/`, use the platform or a maintained, widely used library for solved problems:
  argument parsing, schema validation of untrusted input, static file serving, rate limiting,
  protocol SDKs (MCP), focus management, diffing, statistics. A hand-rolled version needs its
  reason stated next to it. "To avoid a dependency" is not a reason.
- Prefer, in order: the platform or the runtime's standard library, then a small focused library,
  then a framework. Here: `node:util` parseArgs, zod, sirv, rate-limiter-flexible, the MCP SDK,
  i18next, shadcn components over Base UI (dialogs manage focus), sonner for toasts.
- `sim/` is the exception: it stays dependency-free, so every line that can affect a hash is ours
  and deterministic (RNG, hash, fixed-point maths, trig tables).
- A new dependency must be maintained, licensed compatibly with this game's licence and, for
  client code, small. The server runs from source with `tsx`, so its dependencies must be
  pure JavaScript with no native add-ons. Validation schemas are
  imported as types only by the client, so the schema library stays out of its download.
