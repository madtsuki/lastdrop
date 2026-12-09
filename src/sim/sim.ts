// The simulation. PURE: step(state, inputs, world) -> events. No clock, no platform RNG, no
// floats, no I/O, no imports from outside sim/. State is plain JSON data.
//
// A match is a run of rounds. Each round both players fill their own cup from their own flask
// during one pour window, neither seeing the other; the fuller cup takes the round. Until a
// player sets the flask down they may pour back and forth freely. A flask is never refilled, so
// every drop committed to one round is gone for the rest of the match.
import { LOCK, REPORT, cutMask, levelOf } from './bits.ts';
import { hashText } from './hash.ts';
import { rngBelow, rngSeed, type Rng } from './rng.ts';
import { canonical, type World } from './world.ts';

export type Phase = 'rest' | 'pour' | 'over';

/** Why a match ended. `none` while it is still being played. */
export type WinReason = 'none' | 'score' | 'drought' | 'cap' | 'reserve' | 'coin';

export interface PlayerState {
  /** What is left in the flask. Never refilled between rounds. */
  flask: number;
  /** What is in the cup this round. Until the seat locks, it can go back into the flask. */
  cup: number;
  /** 1 once the flask is set down for this round. */
  locked: number;
  wins: number;
  /** The mask applied last tick, for edge-triggered bits. */
  mask: number;
}

export interface RoundRecord {
  pours: [number, number];
  /** The slot that took the round, or -1 for a tie. */
  winner: number;
}

export interface State {
  tick: number;
  phase: Phase;
  /** Ticks spent in the current phase. */
  phaseTick: number;
  /** The round being played or rested after; 0 before the first. */
  round: number;
  players: [PlayerState, PlayerState];
  history: RoundRecord[];
  /** Tie-break stream: the only randomness in a match, and part of its replay. */
  tieRng: Rng;
  /** The winning slot, or -1 while the match is live. */
  winner: number;
  winReason: WinReason;
}

export type GameEvent =
  | { e: 'round_start'; round: number }
  | { e: 'lock'; slot: number; cup: number }
  | { e: 'all_in'; slot: number }
  | { e: 'reveal'; round: number; pours: [number, number]; winner: number }
  | { e: 'match_point'; slot: number }
  | { e: 'win'; slot: number; reason: WinReason; wins: [number, number] }
  | { e: 'report'; slot: number };

const TIE_STREAM = 2;

function createPlayer(world: World): PlayerState {
  return { flask: world.table.flaskUnits, cup: 0, locked: 0, wins: 0, mask: 0 };
}

/** A fresh match: resting before round 1. */
export function createState(seed: number, world: World): State {
  return {
    tick: 0,
    phase: 'rest',
    phaseTick: 0,
    round: 0,
    players: [createPlayer(world), createPlayer(world)],
    history: [],
    tieRng: rngSeed(seed, TIE_STREAM),
    winner: -1,
    winReason: 'none',
  };
}

/** A deep copy, for snapshots and seeking. */
export function cloneState(state: State): State {
  return JSON.parse(JSON.stringify(state)) as State;
}

/** 64-bit hash of the canonical form of a state, as 16 hex digits. */
export function hashState(state: State): string {
  return hashText(canonical(state));
}

function startRound(state: State, events: GameEvent[]): void {
  state.phase = 'pour';
  state.phaseTick = 0;
  state.round += 1;
  for (const player of state.players) {
    player.cup = 0;
    player.locked = 0;
  }
  events.push({ e: 'round_start', round: state.round });
}

function lockPlayer(player: PlayerState, slot: number, events: GameEvent[]): void {
  player.locked = 1;
  events.push({ e: 'lock', slot, cup: player.cup });
  if (player.flask === 0 && player.cup > 0) {
    events.push({ e: 'all_in', slot });
  }
}

function stepPlayerPour(
  player: PlayerState,
  slot: number,
  mask: number,
  world: World,
  events: GameEvent[],
): void {
  if (player.locked === 1) {
    return;
  }
  // flask and cup together are what the seat has to work with this round
  const available = player.flask + player.cup;
  if (available === 0) {
    // nothing left to decide, so the round does not wait for this seat
    lockPlayer(player, slot, events);
    return;
  }
  const wanted = levelOf(mask) * world.levelUnits;
  player.cup = Math.min(wanted, world.table.cupUnits, available);
  player.flask = available - player.cup;
  if ((mask & LOCK) !== 0) {
    lockPlayer(player, slot, events);
  }
}

function endMatch(state: State, winner: number, reason: WinReason, events: GameEvent[]): void {
  state.phase = 'over';
  state.phaseTick = 0;
  state.winner = winner;
  state.winReason = reason;
  const wins: [number, number] = [state.players[0].wins, state.players[1].wins];
  events.push({ e: 'win', slot: winner, reason, wins });
}

/** Both flasks empty, or no rounds left: score, then what is left in the flask, then a coin. */
function endByCount(state: State, reason: WinReason, events: GameEvent[]): void {
  const [first, second] = state.players;
  if (first.wins !== second.wins) {
    endMatch(state, first.wins > second.wins ? 0 : 1, reason, events);
    return;
  }
  if (first.flask !== second.flask) {
    endMatch(state, first.flask > second.flask ? 0 : 1, 'reserve', events);
    return;
  }
  endMatch(state, rngBelow(state.tieRng, 2), 'coin', events);
}

/** Decide whether the match is over after a round, and end it if so. Returns true when over. */
function checkEnd(state: State, world: World, events: GameEvent[]): boolean {
  const [first, second] = state.players;
  const target = world.table.winsToWin;
  if (first.wins >= target || second.wins >= target) {
    endMatch(state, first.wins >= target ? 0 : 1, 'score', events);
    return true;
  }
  const roundsLeft = world.table.maxRounds - state.round;
  const firstDry = first.flask === 0;
  const secondDry = second.flask === 0;
  if (firstDry && secondDry) {
    endByCount(state, 'drought', events);
    return true;
  }
  if (roundsLeft <= 0) {
    endByCount(state, 'cap', events);
    return true;
  }
  if (firstDry || secondDry) {
    // One flask is dry, so the rest is known. The player with liquid left takes a round with
    // each single level step they still have, for as many rounds as are left, and no more.
    const dry = firstDry ? 0 : 1;
    const wet = 1 - dry;
    const wetPlayer = state.players[wet];
    const dropsLeft = Math.trunc(wetPlayer.flask / world.levelUnits);
    const roundsWon = Math.min(roundsLeft, dropsLeft, target - wetPlayer.wins);
    const wetWins = wetPlayer.wins + roundsWon;
    const dryWins = state.players[dry].wins;
    if (wetWins !== dryWins) {
      endMatch(state, wetWins > dryWins ? wet : dry, 'drought', events);
    } else if (dropsLeft > roundsWon) {
      // level on rounds with something still in one flask: the fuller flask wins
      endMatch(state, wet, 'reserve', events);
    } else {
      endMatch(state, rngBelow(state.tieRng, 2), 'coin', events);
    }
    return true;
  }
  return false;
}

function resolveRound(state: State, world: World, events: GameEvent[]): void {
  const [first, second] = state.players;
  first.locked = 1;
  second.locked = 1;
  let winner = -1;
  if (first.cup !== second.cup) {
    winner = first.cup > second.cup ? 0 : 1;
    state.players[winner].wins += 1;
  }
  state.history.push({ pours: [first.cup, second.cup], winner });
  events.push({ e: 'reveal', round: state.round, pours: [first.cup, second.cup], winner });
  if (checkEnd(state, world, events)) {
    return;
  }
  state.phase = 'rest';
  state.phaseTick = 0;
  if (winner >= 0 && state.players[winner].wins === world.table.winsToWin - 1) {
    events.push({ e: 'match_point', slot: winner });
  }
}

/**
 * Advance one tick. `inputs` holds one mask per slot. Mutates `state` and returns the domain
 * events of this tick. Events are outputs only: nothing in the sim reads them back.
 */
export function step(state: State, inputs: readonly number[], world: World): GameEvent[] {
  const events: GameEvent[] = [];
  const masks = [cutMask(inputs[0] ?? 0), cutMask(inputs[1] ?? 0)];
  for (let slot = 0; slot < 2; slot++) {
    const player = state.players[slot];
    if ((masks[slot] & REPORT) !== 0 && (player.mask & REPORT) === 0) {
      events.push({ e: 'report', slot });
    }
    player.mask = masks[slot];
  }
  if (state.phase === 'rest') {
    state.phaseTick += 1;
    if (state.phaseTick >= world.restTicks) {
      startRound(state, events);
    }
  } else if (state.phase === 'pour') {
    stepPlayerPour(state.players[0], 0, masks[0], world, events);
    stepPlayerPour(state.players[1], 1, masks[1], world, events);
    state.phaseTick += 1;
    const bothLocked = state.players[0].locked === 1 && state.players[1].locked === 1;
    if (bothLocked || state.phaseTick >= world.pourWindowTicks) {
      resolveRound(state, world, events);
    }
  } else {
    state.phaseTick += 1;
  }
  state.tick += 1;
  return events;
}
