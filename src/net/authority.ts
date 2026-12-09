// The authority owns the one real simulation of a match and its canonical log. Seats never see
// it: each gets its own view, pours in private against a shadow of that view, and hands back the
// masks it pressed. The authority then plays the round with both seats' masks at once. In a
// browser it referees local play; on the server it referees a room. Hidden information stays
// hidden because no seat ever holds the other seat's state.
import { cutMask } from '../sim/bits.ts';
import { eventsFor, viewFor, type SlotView, type ViewEvent } from '../sim/observe.ts';
import { hashState, type GameEvent } from '../sim/sim.ts';
import type { World } from '../sim/world.ts';
import {
  Recorder,
  type HeaderPlayer,
  type LogRecord,
  type MarkerKind,
  type Transport,
} from './log.ts';

/** A bot: the mask for this tick, given what its seat can see. Supplied by the caller. */
export type SeatDriver = (view: SlotView) => number;

export interface SeatSpec {
  kind: 'human' | 'bot';
  bot?: string;
  pid?: string;
  driver?: SeatDriver;
}

/** One change of a seat's mask: from `tick` on, the mask is `b`. */
export interface InputChange {
  tick: number;
  b: number;
}

export type SubmitResult = { ok: true } | { ok: false; reason: 'not_needed' | 'bad_inputs' };

export interface RoundResult {
  /** What each seat is allowed to see of what just happened. */
  events: [ViewEvent[], ViewEvent[]];
  over: boolean;
}

export interface AuthorityOptions {
  world: World;
  seed: number;
  transport: Transport;
  seats: [SeatSpec, SeatSpec];
}

/** Hard stop for one `resolve`, far above any real round, so a sim bug cannot spin forever. */
const RESOLVE_TICK_LIMIT = 100_000;

export class Authority {
  readonly world: World;
  private readonly recorder: Recorder;
  private readonly seats: [SeatSpec, SeatSpec];
  private readonly submitted: [InputChange[] | null, InputChange[] | null] = [null, null];
  private readonly pending: [GameEvent[], GameEvent[]] = [[], []];

  constructor(options: AuthorityOptions) {
    this.world = options.world;
    this.seats = options.seats;
    const players: HeaderPlayer[] = options.seats.map((seat, slot) => {
      const player: HeaderPlayer = { slot, kind: seat.kind };
      if (seat.bot !== undefined) {
        player.bot = seat.bot;
      }
      if (seat.pid !== undefined) {
        player.pid = seat.pid;
      }
      return player;
    });
    this.recorder = new Recorder({
      world: options.world,
      seed: options.seed,
      transport: options.transport,
      players,
    });
    this.runToDecision();
  }

  get over(): boolean {
    return this.recorder.over;
  }

  get tick(): number {
    return this.recorder.state.tick;
  }

  /** The hash of the full state, for the debug overlay and desync checks. */
  get stateHash(): string {
    return hashState(this.recorder.state);
  }

  /** The canonical log so far. */
  get log(): readonly LogRecord[] {
    return this.recorder.records;
  }

  view(slot: number): SlotView {
    return viewFor(this.recorder.state, this.world, slot);
  }

  /** True while the round waits for this seat's masks. */
  needs(slot: number): boolean {
    if (this.over || this.seats[slot].kind !== 'human') {
      return false;
    }
    return this.submitted[slot] === null && this.recorder.state.players[slot].flask > 0;
  }

  /** True when every human seat has handed in its masks and the round can be played. */
  ready(): boolean {
    return !this.over && !this.needs(0) && !this.needs(1);
  }

  /**
   * Hand in a seat's masks for the open round. Every tick is bounded against the authority's
   * own pour window, ticks must rise, and each mask is cut to its valid bits.
   */
  submit(slot: number, changes: readonly InputChange[]): SubmitResult {
    if (!this.needs(slot)) {
      return { ok: false, reason: 'not_needed' };
    }
    const start = this.recorder.state.tick;
    const end = start + this.world.pourWindowTicks;
    if (changes.length > this.world.pourWindowTicks) {
      return { ok: false, reason: 'bad_inputs' };
    }
    let previous = start - 1;
    const clean: InputChange[] = [];
    for (const change of changes) {
      const inWindow = Number.isInteger(change.tick) && change.tick > previous && change.tick < end;
      if (!inWindow || !Number.isInteger(change.b)) {
        return { ok: false, reason: 'bad_inputs' };
      }
      previous = change.tick;
      clean.push({ tick: change.tick, b: cutMask(change.b) });
    }
    this.submitted[slot] = clean;
    return { ok: true };
  }

  /** Play the open round with every seat's masks, then rest up to the next pour or the end. */
  resolve(): RoundResult {
    if (!this.ready()) {
      throw new Error('resolve called before every seat handed in its masks');
    }
    this.playPourPhase();
    this.submitted[0] = null;
    this.submitted[1] = null;
    this.runToDecision();
    return this.takeResult();
  }

  /** The events since the last result, per seat: the opening `round_start` on a new match. */
  takeResult(): RoundResult {
    const events: [ViewEvent[], ViewEvent[]] = [
      eventsFor(this.pending[0], this.world, 0),
      eventsFor(this.pending[1], this.world, 1),
    ];
    this.pending[0] = [];
    this.pending[1] = [];
    return { events, over: this.over };
  }

  /** Write a marker into the canonical log at the current tick. */
  marker(kind: MarkerKind, slot?: number, note?: string): void {
    this.recorder.marker(kind, slot, note);
  }

  private advance(masks: readonly number[]): void {
    const events = this.recorder.advance(masks);
    this.pending[0].push(...events);
    this.pending[1].push(...events);
  }

  private playPourPhase(): void {
    const state = this.recorder.state;
    const cursors = [0, 0];
    const masks = [0, 0];
    let guard = 0;
    while (state.phase === 'pour' && guard < RESOLVE_TICK_LIMIT) {
      for (let slot = 0; slot < 2; slot++) {
        const seat = this.seats[slot];
        if (seat.driver !== undefined) {
          masks[slot] = cutMask(seat.driver(viewFor(state, this.world, slot)));
          continue;
        }
        const changes = this.submitted[slot] ?? [];
        while (cursors[slot] < changes.length && changes[cursors[slot]].tick <= state.tick) {
          masks[slot] = changes[cursors[slot]].b;
          cursors[slot] += 1;
        }
      }
      this.advance(masks);
      guard += 1;
    }
  }

  /** Rest ticks need no input: run until a seat has something to decide or the match is over. */
  private runToDecision(): void {
    const state = this.recorder.state;
    let guard = 0;
    while (state.phase === 'rest' && guard < RESOLVE_TICK_LIMIT) {
      this.advance([0, 0]);
      guard += 1;
    }
  }
}
