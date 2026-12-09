// What a seat may know. A slot view never holds the other flask's level, the other cup during a
// pour, or the other seat's inputs; bots, the client and `match observe --as <slot>` all
// read this and nothing else. The god view is the whole state, for debugging only.
import { maskToText } from './bits.ts';
import type { GameEvent, Phase, State, WinReason } from './sim.ts';
import { UNITS_PER_ML, type Table, type World } from './world.ts';

export type Outcome = 'me' | 'opp' | 'tie';

export interface ViewRound {
  round: number;
  /** My pour, exact. */
  mine: number;
  /** The other pour, rounded to the reveal grain: a cup is judged by eye. */
  oppShown: number;
  winner: Outcome;
}

export interface SlotView {
  v: 'slot';
  slot: number;
  tick: number;
  phase: Phase;
  phaseTick: number;
  round: number;
  tableId: string;
  table: Table;
  restTicks: number;
  pourWindowTicks: number;
  revealGrain: number;
  /** Units in one step of the level a mask carries. */
  levelUnits: number;
  me: {
    flask: number;
    cup: number;
    locked: number;
    wins: number;
    mask: number;
  };
  opp: { wins: number };
  history: ViewRound[];
  winner: 'me' | 'opp' | null;
  winReason: WinReason;
}

export interface GodView {
  v: 'god';
  tableId: string;
  table: Table;
  state: State;
}

/** An event as one seat is allowed to see it. */
export type ViewEvent =
  | { e: 'round_start'; round: number }
  | { e: 'lock'; cup: number }
  | { e: 'all_in' }
  | { e: 'reveal'; round: number; mine: number; oppShown: number; winner: Outcome }
  | { e: 'match_point'; who: 'me' | 'opp' }
  | { e: 'win'; who: 'me' | 'opp'; reason: WinReason; myWins: number; oppWins: number };

/**
 * The other seat's cup as this seat is shown it: rounded to the grain, but never onto the wrong
 * side of this seat's own cup, so the number shown cannot contradict who took the round.
 */
export function shownPour(theirs: number, mine: number, grain: number): number {
  const rounded = roundToGrain(theirs, grain);
  if (theirs > mine && rounded <= mine) {
    return rounded + grain;
  }
  if (theirs < mine && rounded >= mine) {
    return rounded - grain;
  }
  return rounded;
}

/** Round an amount to the nearest multiple of the grain, halves up. */
export function roundToGrain(units: number, grain: number): number {
  const shifted = units + (grain >> 1);
  return shifted - (shifted % grain);
}

function outcomeFor(slot: number, winner: number): Outcome {
  if (winner < 0) {
    return 'tie';
  }
  return winner === slot ? 'me' : 'opp';
}

/** The view from one seat. */
export function viewFor(state: State, world: World, slot: number): SlotView {
  const me = state.players[slot];
  const opp = state.players[1 - slot];
  return {
    v: 'slot',
    slot,
    tick: state.tick,
    phase: state.phase,
    phaseTick: state.phaseTick,
    round: state.round,
    tableId: world.tableId,
    table: { ...world.table },
    restTicks: world.restTicks,
    pourWindowTicks: world.pourWindowTicks,
    revealGrain: world.revealGrain,
    levelUnits: world.levelUnits,
    me: {
      flask: me.flask,
      cup: me.cup,
      locked: me.locked,
      wins: me.wins,
      mask: me.mask,
    },
    opp: { wins: opp.wins },
    history: state.history.map((record, index) => ({
      round: index + 1,
      mine: record.pours[slot],
      oppShown: shownPour(record.pours[1 - slot], record.pours[slot], world.revealGrain),
      winner: outcomeFor(slot, record.winner),
    })),
    winner: state.winner < 0 ? null : state.winner === slot ? 'me' : 'opp',
    winReason: state.winReason,
  };
}

/** The whole state. Bots and balance statistics never use this. */
export function godView(state: State, world: World): GodView {
  return { v: 'god', tableId: world.tableId, table: { ...world.table }, state };
}

/** The events of a tick as one seat sees them: the other seat's pouring stays behind the screen. */
export function eventsFor(events: readonly GameEvent[], world: World, slot: number): ViewEvent[] {
  const visible: ViewEvent[] = [];
  for (const event of events) {
    switch (event.e) {
      case 'round_start':
        visible.push(event);
        break;
      case 'all_in':
        if (event.slot === slot) {
          visible.push({ e: 'all_in' });
        }
        break;
      case 'lock':
        if (event.slot === slot) {
          visible.push({ e: 'lock', cup: event.cup });
        }
        break;
      case 'reveal':
        visible.push({
          e: 'reveal',
          round: event.round,
          mine: event.pours[slot],
          oppShown: shownPour(event.pours[1 - slot], event.pours[slot], world.revealGrain),
          winner: outcomeFor(slot, event.winner),
        });
        break;
      case 'match_point':
        visible.push({ e: 'match_point', who: event.slot === slot ? 'me' : 'opp' });
        break;
      case 'win':
        visible.push({
          e: 'win',
          who: event.slot === slot ? 'me' : 'opp',
          reason: event.reason,
          myWins: event.wins[slot],
          oppWins: event.wins[1 - slot],
        });
        break;
      case 'report':
        break;
    }
  }
  return visible;
}

/**
 * A private state a seat can step on its own to pour without waiting for the authority. Only
 * this seat's fields are real; the other seat is an empty, locked stand-in. Because a cup
 * depends on nothing but its own seat's mask and flask, this seat's cup comes out exactly as the
 * authority's will.
 */
export function shadowState(view: SlotView): State {
  const mine = { ...view.me };
  const standIn = { flask: 0, cup: 0, locked: 1, wins: view.opp.wins, mask: 0 };
  return {
    tick: view.tick,
    phase: view.phase,
    phaseTick: view.phaseTick,
    round: view.round,
    players: view.slot === 0 ? [mine, standIn] : [standIn, mine],
    history: [],
    tieRng: [0, 0, 0, 1],
    winner: -1,
    winReason: 'none',
  };
}

/** Millilitres with one decimal, for observations. Not player-facing text. */
export function mlText(units: number): string {
  const tenths = Math.trunc((units * 10) / UNITS_PER_ML);
  return `${Math.trunc(tenths / 10)}.${tenths % 10}`;
}

function bar(value: number, full: number, width: number): string {
  const filled = Math.min(width, Math.trunc((value * width) / full));
  return `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}]`;
}

function pips(wins: number, target: number): string {
  return '*'.repeat(Math.min(wins, target)) + 'o'.repeat(Math.max(0, target - wins));
}

function historyLine(history: readonly ViewRound[]): string {
  if (history.length === 0) {
    return 'history: none yet';
  }
  const letters = { me: 'W', opp: 'L', tie: 'T' };
  const rounds = history.map(
    (entry) =>
      `r${entry.round} ${mlText(entry.mine)}/${mlText(entry.oppShown)}~ ${letters[entry.winner]}`,
  );
  return `history (you/opp~ ml): ${rounds.join(' | ')}`;
}

/** A compact text observation for language models, well under 3 KB. */
export function asciiSlot(view: SlotView): string {
  const target = view.table.winsToWin;
  const windowText =
    view.phase === 'pour'
      ? `pour ${view.phaseTick}/${view.pourWindowTicks}`
      : view.phase === 'rest'
        ? `rest ${view.phaseTick}/${view.restTicks}`
        : 'over';
  const status = view.me.locked === 1 ? 'locked' : 'open';
  const lines = [
    `LASTDROP ${view.tableId}  tick ${view.tick}  round ${view.round}/${view.table.maxRounds}  ${windowText}  seat ${view.slot}`,
    `score  you ${pips(view.me.wins, target)} ${view.me.wins}   opp ${pips(view.opp.wins, target)} ${view.opp.wins}   first to ${target}`,
    `you    flask ${mlText(view.me.flask)} ml ${bar(view.me.flask, view.table.flaskUnits, 20)}  cup ${mlText(view.me.cup)}/${mlText(view.table.cupUnits)} ml ${bar(view.me.cup, view.table.cupUnits, 20)}  ${status}`,
    `opp    flask ?  cup hidden until the reveal`,
    historyLine(view.history),
    `mask you ${maskToText(view.me.mask)}`,
  ];
  if (view.winner !== null) {
    lines.push(`result: ${view.winner === 'me' ? 'you won' : 'you lost'} by ${view.winReason}`);
  }
  lines.push('legend: ~ rounded to the reveal grain; W won, L lost, T tie; * round won, o open');
  lines.push(MASK_LEGEND);
  return lines.join('\n');
}

const MASK_LEGEND =
  'legend: mask L<ml> holds the cup at that many ml; +LOCK sets down (LOCK=1, REPORT=2, level<<2)';

/** The god view as text: both seats in full. */
export function asciiGod(view: GodView): string {
  const state = view.state;
  const lines = [
    `LASTDROP ${view.tableId}  tick ${state.tick}  round ${state.round}/${view.table.maxRounds}  ${state.phase} ${state.phaseTick}  (god view)`,
  ];
  state.players.forEach((player, slot) => {
    const status = player.locked === 1 ? 'locked' : 'open';
    lines.push(
      `seat ${slot}  wins ${player.wins}  flask ${mlText(player.flask)} ml ${bar(player.flask, view.table.flaskUnits, 20)}  cup ${mlText(player.cup)} ml ${bar(player.cup, view.table.cupUnits, 20)}  ${status}  mask ${maskToText(player.mask)}`,
    );
  });
  const rounds = state.history.map(
    (record, index) =>
      `r${index + 1} ${mlText(record.pours[0])}/${mlText(record.pours[1])} ${record.winner < 0 ? 'T' : record.winner}`,
  );
  lines.push(
    `history (seat0/seat1 ml, winner): ${rounds.length > 0 ? rounds.join(' | ') : 'none yet'}`,
  );
  if (state.winner >= 0) {
    lines.push(`result: seat ${state.winner} won by ${state.winReason}`);
  }
  lines.push(MASK_LEGEND);
  return lines.join('\n');
}
