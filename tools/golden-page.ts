// The page side of the browser golden run: the real sim and the real verifier, bundled into one
// script, so every golden is replayed by the second runtime itself.
import { parseLog } from '../src/net/log.ts';
import { stateAt, verify, type VerifyResult } from '../src/net/replay.ts';
import type { State } from '../src/sim/sim.ts';
import type { Tuning } from '../src/sim/world.ts';

/** Replay a log's inputs from its header and check every hash line, strictly. */
export function verifyLog(text: string, tuning: Tuning): VerifyResult {
  return verify(parseLog(text), tuning);
}

/** The state of a log at a tick, as this runtime computes it. */
export function stateOf(text: string, tuning: Tuning, tick: number): State {
  return stateAt(parseLog(text), tuning, tick);
}
