# Lastdrop: greenlight decision

Date: 2026-12-09 · Decider: the studio lead · Look again on: 2027-01-15

## Pillars

1. Every drop is gone for good.
2. You never see their hand.
3. One gesture.
4. The reveal is the show.

## The prototype

Built: the whole Gate 2 game. A deterministic sim, ten bots, play against a bot, pass and play on
one device, and online rooms. Played so far by its builder only, plus bot tournaments (1,215
matches a table). **Nobody who did not design it has played it.** The first hands-on session
already changed the core verb from hold-to-pour to drag-to-level, and added the rule that a
shared device must make no sound that follows the amount. Whether strangers ask for another round
is unknown.

## Game profile

GDD §0. Sync: server-authoritative, lockstep on turns, instead of the Default (rollback through a
relay), because the other cup and flask are hidden and a rollback peer holds the whole state.
Record of truth: the input log (Default). Replay: re-step the log, hashes every 60 ticks
(Default). Determinism: full, cross-runtime (Default). Persists: device options only.

## Determinism spike

Plain TypeScript, integers only. Node v24.7 (V8 13.6) against headless Chromium 159: 10,000 ticks
of seeded random masks, 166 hashes, all equal, all distinct (`npm run spike`). Run again after
the input change with the same result. Both runtimes are V8; a non-V8 engine (WebKit, Gecko) has
not been tried.

## Is it marketable?

Not tested. No pitch has been repeated back by an outsider; no genre hit rate, comparables,
capsule or clip test has been done. Business model: free with nothing sold, until this section is
done properly.

## The riskiest open question

Is guessing a hidden pour fun for more than three matches against a person, or does it collapse
into one safe strategy? The bots suggest a risk: two cautious personalities (Warden, Magpie) win
about 77–81% of their matches. Stage 2 answers it first with a human playtest of pass and play
and online, reading the logs for whether people converge on the same pours.

## Appetite

Two more weeks: a playtest with four people who did not build it, and a bot pass that brings the
best bot under 70% without making every bot the same.

## Kill criteria

- If fewer than three of four playtesters ask for another match by 2027-01-15, stop.
- If no change to tables or rules brings the best bot under 70% while keeping drought endings
  between 5% and 40%, the game has a dominant strategy: stop or redesign the round.

## Decision

Go, for the appetite above only. The build is cheap and already playable; the open risk is the
design, and only people can answer it.
