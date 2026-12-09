// The match log: a header and the input stream are the source of truth; everything else in the
// file (events, hashes, snapshots, the end line) is derived and checked against a replay.
// One record per line of NDJSON. No names, no free text except a report's own note.
import { cutMask } from '../sim/bits.ts';
import {
  createState,
  hashState,
  cloneState,
  step,
  type GameEvent,
  type State,
  type WinReason,
} from '../sim/sim.ts';
import type { World } from '../sim/world.ts';
import { SIM_BUILD } from '../version.ts';

export const HASH_EVERY_TICKS = 60;
export const SNAP_EVERY_TICKS = 600;
export const REPORT_NOTE_MAX = 280;

export type Transport = 'local' | 'server' | 'cli' | 'tournament';

export interface HeaderPlayer {
  slot: number;
  kind: 'human' | 'bot';
  /** `personality/tier` for a bot. */
  bot?: string;
  /** Pseudonymous id for a human: random, made on the device, never a name. */
  pid?: string;
}

export interface HeaderRecord {
  t: 'header';
  v: 1;
  game: 'lastdrop';
  sim: string;
  tuning: string;
  table: string;
  seed: number;
  transport: Transport;
  players: HeaderPlayer[];
}

export type MarkerKind = 'report' | 'crash' | 'desync' | 'bookmark' | 'timeout';

export type LogRecord =
  | HeaderRecord
  | { t: 'input'; tick: number; slot: number; b: number }
  | ({ t: 'ev'; tick: number } & GameEvent)
  | { t: 'hash'; tick: number; h: string }
  | { t: 'snap'; tick: number; state: State }
  | { t: 'marker'; tick: number; kind: MarkerKind; slot?: number; note?: string }
  | { t: 'end'; tick: number; winner: number; reason: WinReason; h: string };

export interface MatchSetup {
  world: World;
  seed: number;
  transport: Transport;
  players: HeaderPlayer[];
}

/** The header for a match played on this build. */
export function makeHeader(setup: MatchSetup): HeaderRecord {
  return {
    t: 'header',
    v: 1,
    game: 'lastdrop',
    sim: SIM_BUILD,
    tuning: setup.world.tuningHash,
    table: setup.world.tableId,
    seed: setup.seed >>> 0,
    transport: setup.transport,
    players: setup.players,
  };
}

/** Steps a match one tick at a time and writes its log as it goes. The one stepping path. */
export class Recorder {
  readonly world: World;
  readonly state: State;
  readonly records: LogRecord[];
  private readonly lastMasks: number[] = [0, 0];

  constructor(setup: MatchSetup) {
    this.world = setup.world;
    this.state = createState(setup.seed >>> 0, setup.world);
    this.records = [makeHeader(setup)];
  }

  get over(): boolean {
    return this.state.phase === 'over';
  }

  /** Advance one tick with one mask per slot. Returns the tick's events. */
  advance(inputs: readonly number[]): GameEvent[] {
    if (this.over) {
      return [];
    }
    const tick = this.state.tick;
    for (let slot = 0; slot < 2; slot++) {
      const mask = cutMask(inputs[slot] ?? 0);
      if (mask !== this.lastMasks[slot]) {
        this.records.push({ t: 'input', tick, slot, b: mask });
        this.lastMasks[slot] = mask;
      }
    }
    const events = step(this.state, this.lastMasks, this.world);
    for (const event of events) {
      this.records.push({ t: 'ev', tick, ...event });
      if (event.e === 'report') {
        this.records.push({ t: 'marker', tick, kind: 'report', slot: event.slot });
      }
    }
    this.writeDerived();
    return events;
  }

  /** Write a marker at the current tick. A note is capped and is the only free text in a log. */
  marker(kind: MarkerKind, slot?: number, note?: string): void {
    const record: LogRecord = { t: 'marker', tick: this.state.tick, kind };
    if (slot !== undefined) {
      record.slot = slot;
    }
    if (note !== undefined && note.length > 0) {
      record.note = note.slice(0, REPORT_NOTE_MAX);
    }
    this.records.push(record);
  }

  private writeDerived(): void {
    const tick = this.state.tick;
    if (this.over) {
      this.records.push({
        t: 'end',
        tick,
        winner: this.state.winner,
        reason: this.state.winReason,
        h: hashState(this.state),
      });
      return;
    }
    if (tick % HASH_EVERY_TICKS === 0) {
      this.records.push({ t: 'hash', tick, h: hashState(this.state) });
    }
    if (tick % SNAP_EVERY_TICKS === 0) {
      this.records.push({ t: 'snap', tick, state: cloneState(this.state) });
    }
  }
}

/** Records as NDJSON text. */
export function serializeLog(records: readonly LogRecord[]): string {
  return records.map((record) => JSON.stringify(record)).join('\n') + '\n';
}

/** Parse NDJSON text into records. Throws on a line that is not a JSON object with a `t`. */
export function parseLog(text: string): LogRecord[] {
  const records: LogRecord[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    const parsed: unknown = JSON.parse(line);
    if (parsed === null || typeof parsed !== 'object' || !('t' in parsed)) {
      throw new Error('log line is not a record');
    }
    records.push(parsed as LogRecord);
  }
  return records;
}
