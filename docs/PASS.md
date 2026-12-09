# Lastdrop: controls, sound and timing pass, 2026-12

Scope: the pour verb, what a turn sounds like, and the pacing of a round, after the first hands-on
play of the hold-to-pour build. Commit: none (the repo has no commit yet; done in the working
tree). This pass changed game files; it was a redesign from play, not a study from a snapshot.

## 1. Research summary

No outside research was run for this pass. The evidence was the first hands-on session.

| Technique or principle         | What it is, with typical numbers                                  | Source (checked date)        |
| ------------------------------ | ----------------------------------------------------------------- | ---------------------------- |
| One relative drag, anywhere    | The thumb starts where it lands; no thumb in two places           | Hands-on session, 2026-12-09 |
| Commit is separate from adjust | Nothing is spent until an explicit set-down                       | Hands-on session, 2026-12-09 |
| Sound is information           | In a shared room a sound that follows the amount tells the amount | Hands-on session, 2026-12-09 |

## 2. Audit

What the game did before the pass.

| Item                               | Status  | Where                    | Number                                |
| ---------------------------------- | ------- | ------------------------ | ------------------------------------- |
| Fill by holding a button           | Present | old `src/input/input.ts` | flow 10 → 150 units/tick, ±20% jitter |
| Reduce the cup                     | Missing | old `src/sim/sim.ts`     | pours were one-way; overflow spilt    |
| Pour anywhere on the screen        | Missing | old `index.html`         | two fixed buttons                     |
| Pour sound safe on a shared device | Missing | old `src/audio/audio.ts` | hiss followed the flow in every mode  |
| Rest before a round                | Present | `data/tuning.json`       | 90 ticks (1.5 s)                      |
| Reveal                             | Present | `src/client/game.ts`     | one beat, 2.6 s                       |

## 3. Ranked recommendations

All done in this pass.

| #   | What                                                            | Why (evidence)                                                                | Where                                             | Effort | Sim or client | Priority |
| --- | --------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------- | ------ | ------------- | -------- |
| 1   | The mask carries a cup level; drag sets it; LOCK commits        | Asked for directly; removes a timing game that fought the bluff               | `src/sim/bits.ts`, `sim.ts`, `src/input/input.ts` | L      | Sim           | P0       |
| 2   | Nothing audible or haptic follows the amount on a shared device | Sounds gave the pour away                                                     | `src/audio/feedback.ts`, `game.ts`                | S      | Client        | P0       |
| 3   | Rest 0.5 s, window 12 s, reveal in three beats                  | Less waiting before a turn, more room to think, a held breath before the cups | `data/tuning.json`, `src/client/game.ts`          | S      | Both          | P1       |
| 4   | Menus in React + Tailwind + shadcn                              | Asked for directly                                                            | `src/client/*.tsx`, `src/components/ui/`          | M      | Client        | P1       |

Sim items: bundled into one tuning version (v2); goldens re-baselined once, with the reason
"drag-to-level input replaces hold-to-pour before first release".

## 4. Considered and not recommended

| Idea                                            | Why not                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| Keep the flow ramp and add a "pour back" button | Two verbs and a timing skill; the request was one gesture           |
| An absolute slider (finger height = cup level)  | A thumb's start position would jump the cup; relative drag does not |

## 5. How to verify

- `tests/sim.test.ts`: a cup can be filled and poured back with nothing lost; a locked seat cannot
  change; a cup depends on nothing the other seat does.
- `tests/feedback.test.ts`: on a shared device feedback is silent for every pair of levels.
- `npm run spike`: hashes still equal on two runtimes after the change (they are).
- Tournament at n = 1,215 a table: no target newly broken (none was; two were already off).
- A human playtest: can a first-time player fill, pour back and set down from the first tip? Not
  yet run.
