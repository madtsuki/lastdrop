// What the client needs from whoever referees a match: a local authority in the browser, or the
// server over a socket. The game screen is written against this and nothing else.
import type { SlotView, ViewEvent } from '../sim/observe.ts';
import type { World } from '../sim/world.ts';
import type { InputChange } from './authority.ts';

/** What one seat is shown when a round opens or the match ends. */
export interface SeatUpdate {
  /** Events since the last update: the reveal of the round before, then the new `round_start`. */
  events: ViewEvent[];
  /** The seat's view at the start of its pour, or at the end of the match. */
  view: SlotView;
}

export type RefereeNotice =
  | 'rival_left'
  | 'rival_back'
  | 'rematch_asked'
  /** This device lost its connection to the room and is trying to get back. */
  | 'reconnecting'
  /** This device is back in its seat. */
  | 'reconnected';

export interface Referee {
  readonly world: World;
  /** The human seats on this device, in the order they pour. */
  readonly seats: number[];
  /** Wait for the next update: the first round of a match, the next round, or the end. */
  next(): Promise<Record<number, SeatUpdate>>;
  /** Hand in a seat's masks for the open round. */
  submit(slot: number, changes: InputChange[]): void;
  /** Write a report marker into the match log. */
  report(slot: number): void;
  /** Ask for another match with the same seats. `next()` then waits for it to start. */
  rematch(): void;
  /** The match log as NDJSON once the match is over, else null. */
  log(): string | null;
  /** A line for the debug overlay. Never player-facing. */
  debug(): string;
  close(): void;
  onNotice: ((notice: RefereeNotice) => void) | null;
}
