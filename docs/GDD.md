# Lastdrop: Game Design Document

Two players each have a flask that is never refilled and a cup. Every round both fill their cup at
the same time, hidden from each other, and the fuller cup takes the round. First to five rounds
wins a standard match, which lasts two to four minutes. A match also ends when a flask runs dry or
the rounds run out. The whole game is one question asked a dozen times: how much is this round
worth to you, when everything you spend is gone for good?

Genre references: simultaneous blind bidding with a budget that does not come back (the family of
sealed-bid and "spend from a fixed purse" games), read as a bluffing duel. What we take from that
family is the principle only: both commit in secret, the larger commitment wins, and the purse is
hidden. Everything here (theme, names, art, tables, sounds) is original.

## 0. Game profile and technical shape

From the playbook's `patterns.md`. Fill this in before code; change it only with a decision memo.

| Question                                                | Answer                                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------------- |
| Session length                                          | 1–5 minutes a match (3 to 16 rounds, up to 12 s a round plus the reveal)    |
| Players per simulation                                  | 2                                                                           |
| Hidden information matters?                             | Yes: the other cup during a round, and the other flask for the whole match  |
| What outlives a session                                 | Nothing but device options and the last five reported logs, on the device   |
| Who owns the sim (engine physics inside?)               | Our own pure TypeScript sim; no engine, no physics                          |
| Join in progress                                        | No. A dropped online player may resume their own seat by player id          |
| Platforms and main controller                           | Web. Phone, one thumb, drag anywhere; desktop mouse, keyboard or gamepad    |
| Languages: source, first wave, any right-to-left or CJK | English source. No first wave chosen yet; none right-to-left or CJK planned |
| Business model                                          | Free, no purchases, no ads (not yet decided beyond that; see §14)           |
| Could children play it?                                 | Yes. No chat, no names, no purchases, no random paid items                  |

| Choice                                       | Ours                                                            | Why (and what the Default would have been)                                                                                                                     |
| -------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sync model                                   | Server-authoritative, lockstep on turns                         | Default is rollback with a relay. With rollback every peer holds the whole state, so a peer could read the other cup. Here only the Authority holds both seats |
| Record of truth                              | The input log (Default)                                         | A match is a header and both seats' masks; everything else is derived                                                                                          |
| Replay / reproduction method                 | Replay the log through `step`; hashes every 60 ticks            | Default                                                                                                                                                        |
| Bug-report bundle                            | The match log to the tick with a `report` marker                | Default. Online the server saves it; offline the device keeps the last five                                                                                    |
| Determinism level                            | Full, cross-runtime                                             | Default. Spike: 10,000 ticks, 166 hashes equal on Node (V8 13.6) and Chromium 159. A non-V8 engine has not been tried                                          |
| What persists, where                         | Options and reported logs in `localStorage`; nothing else       | No accounts, no profile, no ledger                                                                                                                             |
| Retention period for uploaded logs and saves | Server: 30 days (`LOG_RETENTION_DAYS`). Device: 14 days, 5 logs | Logs carry a random device id and no names                                                                                                                     |

## 1. Pillars

1. **Every drop is gone for good.** What you set down this round you never get back, so each round
   is a price. Tested by: a flask never rises between rounds (`tests/sim.test.ts`), and the
   drought share of match endings stays inside its target (`data/balance-targets.json`).
2. **You never see their hand.** The other cup is hidden until both are down, the other flask for
   the whole match, and even the reveal shows the other cup only to the nearest 10 ml. Tested by:
   a seat's view does not change with anything the other seat hides (`tests/bot.test.ts`,
   `tests/server.test.ts`), and on a shared device no sound or buzz follows the amount
   (`tests/feedback.test.ts`).
3. **One gesture.** Drag up to fill, drag down to pour back, set down. Nothing is spent until you
   set down. Tested by: every device produces the same mask (`src/input/input.ts`), and a first
   round is playable from the first tip alone (human playtest: not yet run).
4. **The reveal is the show.** Both cups come up together after a beat that is the same length
   whatever was poured. Tested by: the reveal timings are constants in `src/client/game.ts`, and a
   playtest question (not yet run).

## 2. Teams and roles

Two seats, one role. A seat is told apart by colour and by emblem, never by colour alone.

| Role           | Moves                       | Can                                         | Dies to                        |
| -------------- | --------------------------- | ------------------------------------------- | ------------------------------ |
| Tide (seat 0)  | Its cup level, 0 to the rim | Fill, pour back, set down; report a problem | A dry flask; the other's score |
| Ember (seat 1) | Its cup level, 0 to the rim | The same                                    | The same                       |

## 3. Win conditions

| Win     | Rule                                                                                                                                                                                                                                                              | Feels like                            |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Score   | First to `winsToWin` rounds                                                                                                                                                                                                                                       | Out-reading the other player          |
| Drought | One flask is dry and the other is not: the wet seat is credited one round for each millilitre it still has, up to the rounds left and the wins it needs; most rounds then wins, level goes to a flask with something left, then a coin. Both dry: most rounds won | Being bled dry, or bleeding them      |
| Cap     | `maxRounds` played: most rounds won                                                                                                                                                                                                                               | A long cagey match going the distance |
| Reserve | Level on rounds at a drought or the cap: the fuller flask wins                                                                                                                                                                                                    | Thrift paying off                     |
| Coin    | Level on rounds and on flasks: the seeded tie-break coin                                                                                                                                                                                                          | Rare by design (target under 2%)      |

**Time limit and tie-break**: every round ends by itself when the pour window closes
(`pourWindowTicks`, 12 s), with the cups as they stand, so a match cannot stall. A match cannot
outlast `maxRounds`. The coin uses the sim RNG (`tieRng`, PCG32), so it replays.

## 4. Systems

- **Round.** `rest` for `restTicks` (30), then `pour` for at most `pourWindowTicks` (720), then
  the reveal. Events: `round_start`, `reveal`. `src/sim/sim.ts`.
- **Cup level.** While a seat is not locked, its cup is whatever level its mask holds, in steps
  of `levelUnits` (100 units = 1 ml), capped by the rim (`cupUnits`) and by what the seat has
  (flask + cup). Raising the level takes from the flask; lowering it gives back. There is no flow
  rate, no jitter and no spill: the cup is exactly where the hand puts it.
- **Set down.** `LOCK` commits the cup for the round. Event `lock`; `all_in` if that emptied the
  flask. A seat with nothing left is locked at once, so a round never waits for it. When both
  seats are locked the round resolves without waiting for the window.
- **Reveal.** The fuller cup takes the round; equal cups tie and nobody scores. A seat sees its
  own pour exactly and the other's rounded to `revealGrainUnits` (10 ml). `match_point` fires
  when a seat is one round from winning.
- **Ending.** §3. Event `win` with the reason.
- **Report.** `REPORT` emits `report`, which the Authority turns into a log marker.
- **Independence.** A cup depends on nothing but its own seat's mask and flask. That is what lets
  a seat pour in private against a shadow state (`src/net/seat.ts`) and hand in its masks, and
  the Authority replay both seats' masks to the same cups (`tests/authority.test.ts`).

## 5. Maps

Lastdrop has no geometry. Its maps are **tables**: a flask size, a cup size, a target and a round
cap, in `data/tuning.json`. Both seats always have the same flask and cup, so every table is
symmetric by construction.

| Map     | Signature                              | Lean                         | Notes                                        |
| ------- | -------------------------------------- | ---------------------------- | -------------------------------------------- |
| Counter | "First to five on a litre"             | Score, with drought in reach | 1000 ml flask, 300 ml cup, 5 wins, 12 rounds |
| Shot    | "Three rounds, no time to be clever"   | Score                        | 500 ml flask, 250 ml cup, 3 wins, 7 rounds   |
| Cellar  | "The long one: seven, and it gets dry" | Drought and cap matter more  | 1500 ml flask, 300 ml cup, 7 wins, 16 rounds |

Map checks: each table has a golden replay, and the goldens between them end every way a match
can end (`tests/golden.test.ts`); swapped seats give the mirrored result (`tests/sim.test.ts`);
`npm run cli -- bots tournament --table <id>` reports each table against the targets. See
`docs/MAP.md`.

## 6. Controls

Input mask: `LOCK = 1`, `REPORT = 2`, and the cup level in millilitres in the bits above
(`level << 2`, 0 to 1023). The level is an analogue input, so it travels as a number, as an aim
direction would. `src/sim/bits.ts`.

- **Touch and mouse**: press anywhere on the table and drag. Up fills, down pours back. A drag of
  half the table's height (at least 200 px) covers an empty cup to the rim. The drag is relative,
  so a thumb can start anywhere and nothing needs a thumb in two places. **Set down** is one
  large button under the table.
- **Wheel**: fills and pours back.
- **Keyboard**: arrow keys or W/S step 1 ml, and repeat when held; Page Up / Page Down step
  25 ml; Enter or Space sets down. `F1` debug overlay, `F8` report.
- **Gamepad**: left stick or the D-pad moves the level; the bottom face button sets down.
- **Forgiveness**: nothing is spent until set down, so an overshoot costs nothing; a pour window
  that closes takes the cup as it stands rather than emptying it.

## 7. Tuning

All numbers live in `data/tuning.json`. Targets in `data/balance-targets.json`:

- Win reasons: score 50–90%, drought 5–40%, cap up to 15%, reserve up to 5%, coin up to 2%.
- Median rounds: Counter 6–10, Shot 4–6, Cellar 9–14.
- Comeback rate at least 20%. First-round win to match win correlation at most 0.62.
- Tied rounds at most 15%. Best bot win rate at most 70%. Seat bias |z| under 2 at n ≥ 1,000.

History, newest last. Each entry: version, what changed, why, runs (matches, maps, sizes, seeds),
results, **still off**.

- **0.1.0, tuning v1 (2026-12-09).** First numbers: hold-to-pour with a flow that sped up while
  held, ±20% seeded jitter and spill over the rim; 1.5 s rest, 6 s window. Runs: 1,215 matches a
  table, silver tier, nine bots round-robin. **Still off**: best bot (Warden, Magpie) at
  0.79–0.83 on every table against a 0.70 target; Shot coin endings 2.5% against 2%; Shot
  first-round correlation 0.636 against 0.62.
- **0.1.0, tuning v2 (2026-12-09), before any release.** The pour became a held level: drag to
  fill or pour back, exact, no flow ramp, no jitter, no spill; `levelUnits` 100; `restTicks` 30;
  `pourWindowTicks` 720. Why: the first hands-on play asked for a drag anywhere that can also
  reduce the cup, and the hold-to-pour timing game was fighting the bluffing game. Goldens
  re-baselined (nine; reason "drag-to-level input replaces hold-to-pour before first release").
  Runs: 1,215 matches a table, silver tier, nine bots round-robin, one seed. Results: Counter
  score 69.9% / drought 29.0% / cap 0.2% / reserve 0.7% / coin 0.2%, median 7 rounds, comeback
  0.561, first-round correlation 0.571, tied rounds 2.3%, seat 0 wins 49.2% (z = −0.5). Shot
  score 81.1% / drought 17.3%, median 4 rounds, comeback 0.395, tied rounds 2.1%, seat 0 51.7%
  (z = 1.2), coin 0.9% (now inside target). Cellar score 73.6% / drought 24.5%, median 10
  rounds, comeback 0.591, first-round correlation 0.540, seat 0 48.4% (z = −1.1). **Still
  off**: best bot win rate on every table (Warden 0.771 Counter, 0.808 Shot, 0.763 Cellar;
  Magpie 0.74–0.77) against 0.70; Shot first-round correlation 0.635 against 0.62. Plunger is
  the weakest everywhere (0.20–0.32). These are bot-against-bot numbers; no human match has
  been measured yet.

## 8. Bots

Personalities and tiers in `data/bots.json`; code in `src/ai/bot.ts`.

- **Perception.** A bot is given the same `SlotView` a player's screen is built from: its own
  flask and cup, the score, and the history with the other pours rounded to 10 ml. It never sees
  the other cup during a round or the other flask at any time; it guesses the other flask from
  the rounded history, as a player would.
- **Plan and hand.** When a round opens the bot plans a target, misjudges it by its tier's
  `targetNoisePct`, drags its level there at `dragMlPerTick`, looks at it for `thinkTicks`, and
  sets down. A plan of nothing stays nothing: sitting a round out is a choice.
- **Tiers.** Bronze (18% noise, 2 ml/tick, 50 ticks), silver (9%, 4, 30), gold (3%, 8, 15).
- **Roster.** Miser (economy), Shark (hunter), Closer (leader-killer), Sprinter (objective
  runner), Metronome (controller), Warden (defender), Magpie (opportunist), Plunger (gambler),
  Rookie (novice), Chaos (fuzzer; random masks, kept out of balance statistics). An imitation bot
  from human logs comes later.
- **Fairness checks.** `tests/bot.test.ts`: a seat's view is identical whatever the other seat
  hides; a lower tier lands further from its target; bots use every verb (set-downs, all-ins and
  match points all occur).

## 9. Audio, music and feel

Event → sound table: `docs/AUDIO.md`. All sound is synthesised; there is no music yet. Juice is
client-side only: the flask tilts while the cup rises, the revealed cup fills in over 0.75 s, the
winning cup gets a rim glow and rays, the score pip lands with the result.

**The shared-device rule.** In pass and play the other player is in the room, and in an online
room they very likely are too (two phones side by side), so anything that follows the amount would
give the pour away. Only a match against a bot is private. There, nothing audible or haptic depends on the
level: no pour hiss, no detent ticks, no buzz, no all-in sound; the turn is silent until the flask is set down. One file decides it
(`withinEarshot` and `pourFeedback` in `src/audio/feedback.ts`) and a test pins it.

**Timing** (`src/client/game.ts`): round intro 0.8 s (tap to skip), pour window up to 12 s with a
tick on each of the last 3 seconds, reveal in three beats (roll 0.9 s with cups hidden, cups fill
in 0.75 s, result 2.0 s, tap to skip the last), match-point alert 1.7 s (tap to skip). Reduced
motion scales pauses to 60% and snaps the cup.

## 9b. Options and accessibility

Language (follows the device), sound volume (80%), text size (Normal / Large / Larger), reduce
motion (follows the OS), vibration (on). Saved in `localStorage` on the device, never in a match
or its log. See `docs/ACCESSIBILITY.md`.

## 9d. Text and languages

Strings live in `data/strings/en.json` (flat keys, i18next format, `{{named}}` placeholders,
`_one` / `_other` plurals). The language is the player's option, then `?lang=`, then the device,
then English. The pseudo-locale `en-XA` is generated by `npm run strings:pseudo` and selectable
with `?lang=en-XA` (and from Options in a dev build). Shipped languages: English only; nobody
else has reviewed a translation because there is none yet. Glossary: flask (your supply, never
refilled; translate), cup (what you fill each round; translate), set down (commit the cup;
translate), Tide / Ember (seat names; translate), table names Counter / Quick shot / Cellar
(translate), Lastdrop (keep). Font: Geist Variable for menus, the system sans for the table; no
fallback per script is chosen yet.

## 9c. Teaching and the end of a match

The first match shows one tip a round: drag, the hidden rival, set down, the flask. After that the
tip line is the control reminder, or a warning when the flask is under 15%. "About to win" alerts
name the counter-action ("Your rival needs one more round. Out-pour them now, or it is over").
The result screen gives the score, the reason in words, the rounds played, a rematch and the
match log as a file. There are no awards yet. How to play is a four-line dialog on the menu.

## 10. Milestones

1. Sim core, headless CLI, ASCII observe, bots, golden replays. **Done.**
2. Renderer, play against a bot, pass and play on one device, debug overlay. **Done.**
3. Room server, online 1v1, server-saved logs, report button. **Done.**
4. Full bot roster, tournament, tuning sweeps. **Done**; a nightly run is not set up.
5. Human playtests, balance pass on the bots, art and sound pass, first translation. **Open.**

## 11. Online play

One process (`apps/server/server.ts`) serves the page and the rooms. A room is a four-letter code
and one `Authority` holding the only full sim and the only log.

- **A round.** The server sends each seat an `open` with that seat's `SlotView` and a deadline.
  Each seat pours privately in real time against a shadow of its own seat and sends one `pour`
  with its mask changes. When both are in, or at the deadline (the window plus
  `ROUND_EXTRA_MS`), the Authority replays the masks through the pour phase and sends each seat
  its own events and next view. A missing seat is zero-filled: its cup stays empty.
- **Trust model.** Anyone with the page may open a room; anyone with the code may take the second
  seat. The server trusts no client with anything but its own seat's masks. A client is never
  sent the other cup, the other flask, or the log before the match is over. A cheating client can
  at most choose its own cup, which is the game. Masks are cut to valid bits and ticks are
  bounded against the Authority's own window.
- **Hostile input.** Every frame is checked against a zod schema and refused with
  `bad_message`; frames over 64 KB close the socket; rate limits per connection and per address;
  connection and room caps; a heartbeat; addresses are never logged.
- **Liveness.** A dropped player's client tries for about fifteen seconds to take its seat back
  by device id, and sends its pour again if the round is still open; the other player is told. A
  round has one end time, set when it opens and never moved (the pour window plus
  `ROUND_EXTRA_MS`, 9 s: up to 6.2 s of reveal, alert and intro on the client, the rest for the
  network). At that time any seat that has not poured is zero-filled; a seat with no connection
  is zero-filled after `LEAVER_GRACE_MS` (8 s). A `pour` names its round, and one for a round
  already played is refused. The turn clock follows wall time, not frames, so a hidden tab still
  hands its round in.
- **Limits.** Frames are limited per connection and per address, and a connection that keeps
  hitting the limit is closed. Behind a proxy (`TRUST_PROXY=1`) the address is the last
  `X-Forwarded-For` entry, the one the proxy wrote. A socket that takes no seat in 15 s is closed;
  a room with no match in play and nothing happening for 10 minutes is removed; a room plays at
  most 50 matches.
- **Running out of rooms.** The server holds `MAX_ROOMS` (200). So that one visitor cannot take
  them all: an address opens or joins 30 rooms a minute, holds 20 sockets
  (`MAX_CONNECTIONS_PER_ADDRESS`) and has at most 8 rooms open (`MAX_ROOMS_PER_ADDRESS`); past
  that it is told `rate`. A room everyone has left is gone in a minute. Limits per address stop
  one machine, not many, so an operator can also ask for a check that a person is opening the
  room. With `CHALLENGE_PROVIDER` (`turnstile`, `hcaptcha` or `recaptcha`), `CHALLENGE_SITE_KEY`
  and `CHALLENGE_SECRET_KEY` set, a `create` must carry a token from that provider's widget,
  which the server asks the provider about; without a good one the answer is `challenge`.
  `CHALLENGE_VERIFY_URL` and `CHALLENGE_SCRIPT_URL` point either call somewhere else. Joining a
  room, taking a seat back and playing never need it. It is off by default: with it on, a player
  who opens a room loads a script from the provider, which sees their address; the server sends
  the provider the token only, never the address. If the provider cannot be reached the room is
  opened anyway, so its outage is not the game's.
- **Logs.** The server gzips each finished match to `logs/matches/` and each report to
  `logs/reports/`, pruned after 30 days. Both seats receive the same log at the end, without
  either player's device id or any report note.
- **The log after a match shows the rival's exact pours. This is kept on purpose.** A log with one
  seat's inputs removed cannot be replayed or verified, and the point of the log is that either
  player can check the result; the rounding at the reveal protects the match while it is being
  played, and once it is over there is nothing left to protect.
- **Versions.** A client whose sim version or tuning hash differs is refused (`version`).
- **Tests.** `tests/server.test.ts`, `tests/authority.test.ts`.

## 12. Rooms, screens and phones

Each player uses their own device online: one creates a room and shares the code (or a link with
`?room=CODE`), the other joins. There is no shared screen with phone controllers. Pass and play
uses one device: a hand-off screen covers the table between turns, and the reveal on the shared
screen shows both cups rounded and neither flask. Rematch keeps the room and the seats.

## 13. Persistence and live operations

Nothing outlives a session but device options and the last five reported logs. No remote config,
no seasons.

**A refresh keeps a local match.** A match against a bot or in pass and play is kept for the tab
(`sessionStorage`, `src/client/resume.ts`) as its seed and the inputs of the rounds already played.
Loading the match's own page again replays them and lands at the start of the round that was open:
a round in progress is poured again by both seats, never restored mid-pour. Quitting, finishing,
loading any other page, closing the tab or a new build forgets it. The saved inputs hold both cups,
as the page's memory already does in a local match. An online match comes back through its room's
address instead (§11).

## 14. Distribution, marketing and money

Not decided. The build is a static site plus one Node process, so any web host will do. The
pitch, comparables, capsule and clip tests, and a business model beyond "free, nothing sold" are
Gate 1 items still open (`docs/CHECKLIST.md`, `docs/DECISION.md`).

### After the audit (sim 0.2.0)

- Drought no longer assumes the wet seat wins every round left: it is credited only the rounds its
  flask can pay for. Before, 3 wins against 1 with 1 ml left lost the match for the dry seat.
- The rival's cup is never shown on the wrong side of your own (12 against 14 used to read "about
  10" and a loss).
- Bots keep one step in the flask unless the round would win the match; magpie `capPct` 130 → 100.
  Silver round robins, 1,215 matches a table: magpie 0.63–0.65 (was 0.74–0.77). Still off: warden
  0.78–0.79 against a 0.70 target on every table; Shot score share 0.902 (target ≤ 0.9) and
  first-round correlation 0.659 (target ≤ 0.62).
- Known and open: every bot but the gambler is a function of what it has been shown, so a player who
  learns its rule beats it nearly every time. Mixing in randomised margins and bluffs is next.

### Bots that cannot be read (after the audit)

- Each personality is now a leaning, not a rule. Margins over a read are drawn from nothing to
  twice the personality's (`marginGrains`); every planned pour is stretched or shrunk by up to
  `wobblePct`; and `bluffPct` of rounds are played against type (a saver pours 110–200% of its
  share, a spender sits out), never in a round that would hand over the match. The closer's last
  round is 70–100% of what it has, the warden's token pour is 0–20 ml, and its hold at the door is
  55–100% of a full denial. All draws come from the bot's own seeded stream.
- Parameters: miser `sharePct` 75 → 85, wobble 40, bluff 35; warden `capPct` 150 → 110,
  `marginGrains` 2 → 1; closer bluff 22; magpie bluff 24; rookie `sharePct` 60 → 70; the rest
  wobble 25–35, bluff 15–20.
- Rule-of-thumb player (pours two grains over the bot's last, recent or average shown pour), gold
  bots, 240 matches each: worst case was 0.97–1.00 for seven of nine bots; now 0.71 on Counter
  (closer), 0.73 on Cellar (metronome), 0.81 on Shot (rookie). `tests/bot.test.ts` holds 0.78,
  0.78 and 0.86 at 120 matches.
- Silver round robins, 1,215 matches a table. Best bot: Counter closer 0.63, Shot shark and closer
  0.65, Cellar closer 0.63 (target 0.70; warden was 0.78–0.79, now 0.51–0.54). Lowest: plunger
  0.26–0.33. Every target is met on Counter and Cellar.
- Still off, Shot only: score share 0.916 (target ≤ 0.90) and first-round correlation 0.648
  (target ≤ 0.62). Bot changes did not move them; a sweep shows a 500 ml Shot flask (now 600 ml)
  gives 0.899 and 0.614 with every other target met. That is a `data/tuning.json` change and has
  not been made.
- Menu threat levels recomputed from the averages: plunger is an easy win, the other eight are fair
  fights; no bot is above 0.70, so none is rated tough.

### Shot flask 600 → 500 ml

Silver round robins, 1,215 matches a table, after the bot changes above: Shot score share 0.916 →
0.892 (target ≤ 0.90) and first-round correlation 0.648 → 0.607 (target ≤ 0.62). Every balance
target is now met on all three tables; best bot 0.629 Counter, 0.646 Shot, 0.625 Cellar.
