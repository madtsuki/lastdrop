// Replaying a log: rebuild the match from its header and inputs, and check every derived line.
// Verification is strict and says why it failed.
import {
  cloneState,
  createState,
  hashState,
  step,
  type GameEvent,
  type State,
} from '../sim/sim.ts';
import { buildWorld, type Tuning, type World } from '../sim/world.ts';
import { SIM_VERSION } from '../version.ts';
import type { HeaderRecord, LogRecord } from './log.ts';

export type VerifyReason = 'header' | 'version' | 'hash' | 'trailing' | 'unchecked';

export type VerifyResult =
  | { ok: true; checked: number; endTick: number }
  | { ok: false; reason: VerifyReason; detail: string };

export interface VerifyOptions {
  /** Skip the sim version and tuning hash check, for looking at old logs. */
  anyVersion?: boolean;
}

/** The header of a log, or null when the first record is not a usable one. */
export function readHeader(records: readonly LogRecord[]): HeaderRecord | null {
  const first = records[0];
  if (first === undefined || first.t !== 'header' || first.game !== 'lastdrop' || first.v !== 1) {
    return null;
  }
  if (!Number.isInteger(first.seed) || typeof first.table !== 'string') {
    return null;
  }
  return first;
}

/** Input masks keyed by tick, in log order. */
function inputsByTick(records: readonly LogRecord[]): Map<number, Array<[number, number]>> {
  const byTick = new Map<number, Array<[number, number]>>();
  for (const record of records) {
    if (record.t !== 'input') {
      continue;
    }
    const list = byTick.get(record.tick) ?? [];
    list.push([record.slot, record.b]);
    byTick.set(record.tick, list);
  }
  return byTick;
}

function lastTick(records: readonly LogRecord[]): number {
  let last = 0;
  for (const record of records) {
    if (record.t !== 'header' && record.tick > last) {
      last = record.tick;
    }
  }
  return last;
}

/** A log being stepped. `next()` plays one tick and returns its events. */
export class Replayer {
  readonly header: HeaderRecord;
  readonly world: World;
  state: State;
  readonly masks: number[] = [0, 0];
  private readonly inputs: Map<number, Array<[number, number]>>;

  constructor(records: readonly LogRecord[], tuning: Tuning) {
    const header = readHeader(records);
    if (header === null) {
      throw new Error('log has no valid header');
    }
    this.header = header;
    this.world = buildWorld(tuning, header.table);
    this.state = createState(header.seed, this.world);
    this.inputs = inputsByTick(records);
  }

  next(): GameEvent[] {
    for (const [slot, mask] of this.inputs.get(this.state.tick) ?? []) {
      if (slot === 0 || slot === 1) {
        this.masks[slot] = mask;
      }
    }
    return step(this.state, this.masks, this.world);
  }

  /** Step until the state's tick reaches `tick` or the match is over. */
  runTo(tick: number): void {
    while (this.state.tick < tick && this.state.phase !== 'over') {
      this.next();
    }
  }
}

/** The state of a logged match at a tick: nearest snapshot at or before it, then step. */
export function stateAt(records: readonly LogRecord[], tuning: Tuning, tick: number): State {
  const replayer = new Replayer(records, tuning);
  let snapTick = 0;
  for (const record of records) {
    if (record.t === 'snap' && record.tick <= tick && record.tick > snapTick) {
      snapTick = record.tick;
      replayer.state = cloneState(record.state);
    }
  }
  if (snapTick > 0) {
    // masks in force at the snapshot are the last ones logged before it
    for (const record of records) {
      if (record.t === 'input' && record.tick < snapTick) {
        replayer.masks[record.slot] = record.b;
      }
    }
  }
  replayer.runTo(tick);
  return replayer.state;
}

function versionProblem(header: HeaderRecord, world: World): string | null {
  const simVersion = header.sim.split('+')[0];
  if (simVersion !== SIM_VERSION) {
    return `log sim ${simVersion}, this build ${SIM_VERSION}`;
  }
  if (header.tuning !== world.tuningHash) {
    return `log tuning ${header.tuning}, this build ${world.tuningHash}`;
  }
  return null;
}

/**
 * Replay a log and check every `hash` line and the `end` line. Fails when the header is
 * unusable, the version or tuning is not this build's, a hash differs, a derived line lies past
 * where the replay ended, or nothing was checked at all.
 */
export function verify(
  records: readonly LogRecord[],
  tuning: Tuning,
  options: VerifyOptions = {},
): VerifyResult {
  const header = readHeader(records);
  if (header === null) {
    return { ok: false, reason: 'header', detail: 'first record is not a lastdrop header' };
  }
  let replayer: Replayer;
  try {
    replayer = new Replayer(records, tuning);
  } catch (error) {
    return { ok: false, reason: 'header', detail: String(error) };
  }
  if (options.anyVersion !== true) {
    const problem = versionProblem(header, replayer.world);
    if (problem !== null) {
      return { ok: false, reason: 'version', detail: problem };
    }
  }
  const expected = new Map<number, string>();
  for (const record of records) {
    if (record.t === 'hash' || record.t === 'end') {
      expected.set(record.tick, record.h);
    }
  }
  const target = lastTick(records);
  let checked = 0;
  while (replayer.state.tick < target && replayer.state.phase !== 'over') {
    replayer.next();
    const want = expected.get(replayer.state.tick);
    if (want === undefined) {
      continue;
    }
    const got = hashState(replayer.state);
    if (got !== want) {
      return {
        ok: false,
        reason: 'hash',
        detail: `tick ${replayer.state.tick}: log ${want}, replay ${got}`,
      };
    }
    checked += 1;
  }
  const endTick = replayer.state.tick;
  for (const record of records) {
    if (
      (record.t === 'hash' || record.t === 'end' || record.t === 'input') &&
      record.tick > endTick
    ) {
      return {
        ok: false,
        reason: 'trailing',
        detail: `${record.t} at tick ${record.tick}, replay ended at ${endTick}`,
      };
    }
    if (record.t === 'end') {
      const sameResult =
        record.tick === endTick &&
        record.winner === replayer.state.winner &&
        record.reason === replayer.state.winReason;
      if (!sameResult) {
        return {
          ok: false,
          reason: 'hash',
          detail: `end line says slot ${record.winner} by ${record.reason} at ${record.tick}; replay says slot ${replayer.state.winner} by ${replayer.state.winReason} at ${endTick}`,
        };
      }
    }
  }
  if (checked === 0) {
    return { ok: false, reason: 'unchecked', detail: 'no hash or end line was checked' };
  }
  return { ok: true, checked, endTick };
}

export interface Divergence {
  tick: number;
  stateA: State;
  stateB: State;
}

/** Step two logs side by side; the first tick where their states differ, or null if none. */
export function firstDivergence(
  recordsA: readonly LogRecord[],
  recordsB: readonly LogRecord[],
  tuning: Tuning,
): Divergence | null {
  const replayA = new Replayer(recordsA, tuning);
  const replayB = new Replayer(recordsB, tuning);
  const target = Math.max(lastTick(recordsA), lastTick(recordsB));
  for (;;) {
    if (hashState(replayA.state) !== hashState(replayB.state)) {
      return { tick: replayA.state.tick, stateA: replayA.state, stateB: replayB.state };
    }
    const bothOver = replayA.state.phase === 'over' && replayB.state.phase === 'over';
    if (bothOver || replayA.state.tick >= target) {
      return null;
    }
    replayA.next();
    replayB.next();
  }
}
