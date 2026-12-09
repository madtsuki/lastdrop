// The determinism spike's workload, shared by every runtime: seeded random masks through the
// real `step`, a state hash every 60 ticks. When a match ends the next one starts on a new seed,
// so 10,000 ticks cover pours, ties, droughts and tie-breaks.
import { VALID_BITS } from '../src/sim/bits.ts';
import { rngBelow, rngSeed } from '../src/sim/rng.ts';
import { createState, hashState, step } from '../src/sim/sim.ts';
import { buildWorld, type Tuning } from '../src/sim/world.ts';

const INPUT_STREAM = 77;

/** Change a slot's mask about every `1 / HOLD_ODDS` ticks, so levels are held, moved and locked. */
const HOLD_ODDS = 12;

export function spikeHashes(tuning: Tuning, seed: number, ticks: number): string[] {
  const tableIds = Object.keys(tuning.tables).sort();
  const inputRng = rngSeed(seed, INPUT_STREAM);
  const hashes: string[] = [];
  const masks = [0, 0];
  let matchIndex = 0;
  let world = buildWorld(tuning, tableIds[0]);
  let state = createState(seed, world);
  for (let tick = 1; tick <= ticks; tick++) {
    for (let slot = 0; slot < 2; slot++) {
      if (rngBelow(inputRng, HOLD_ODDS) === 0) {
        masks[slot] = rngBelow(inputRng, VALID_BITS + 1);
      }
    }
    step(state, masks, world);
    if (tick % 60 === 0) {
      hashes.push(hashState(state));
    }
    if (state.phase === 'over') {
      matchIndex += 1;
      world = buildWorld(tuning, tableIds[matchIndex % tableIds.length]);
      state = createState(seed + matchIndex, world);
    }
  }
  return hashes;
}
