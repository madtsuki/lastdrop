---
name: side-bias-hunt
description: Find and fix a bias toward one seat. Use when one seat wins more than about 52% over a large batch, when a tournament report flags the seat split, or after changes to the sim's round resolution, tie-breaks or bot planning.
---

# Seat-bias hunt

Both seats get the same flask and cup, so the sim should be fair by construction. A bias can
still come from a tie-break that favours a slot, from the order the two seats are stepped in, or
from a bot that plans differently by slot.

Run everything from a snapshot of one commit (`git worktree` or `git archive`), never from a tree
someone is editing.

## Steps

1. **Measure.** `npm run cli -- bots tournament --table <id> --games <n>` reports `side`
   (`firstSeatWins`, `winRate`, `z`). Use a batch large enough to see 2 points: n ≥ 1,000
   matches (z = (wins − n/2) / √(n/4); act on |z| > 2). Slice by table and tier.
2. **Swap seats.** The tournament plays each pairing both ways round. Bias that follows the seat
   is in the game; bias that follows the bot is in the bots.
3. **Mirror test.** `tests/sim.test.ts` has it: swap the two seats' masks and the mirrored state
   must match every tick. If it fails, record the first tick and field. The usual places are in
   `src/sim/sim.ts`: `resolveRound` and `checkEnd` (`first.x > second.x ? 0 : 1` must have its
   equal case handled before it), and the coin (`rngBelow(tieRng, 2)` must be the only thing
   that breaks a full tie).
4. **Bots.** In `src/ai/bot.ts`, search for any use of `slot` or `view.slot` in a decision, and
   for any seed derived from the slot in a way that correlates with outcomes.
5. **Fix by symmetry.** Never add a per-seat offset.
6. **Confirm.** Rerun the mirror test, then the batch at n ≥ 1,000. A bot-only fix changes bot
   outcomes per seed but not sim hashes; goldens made from bot matches will need a re-baseline
   with the reason.
7. **Record** the cause, the fix and the before/after numbers with n in the GDD's bots section.
