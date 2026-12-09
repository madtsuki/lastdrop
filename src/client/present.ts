// Turns what a seat (or the god view) knows into the model the renderer draws, choosing every
// word from the strings file. Used by the client and by headless renders alike.
import type { SlotView } from '../sim/observe.ts';
import type { State } from '../sim/sim.ts';
import type { World } from '../sim/world.ts';
import { cupMarksFor, type SceneModel, type StationModel } from '../render/model.ts';
import { mlNumber, t } from './i18n.ts';

const SEAT_KEYS = ['seat.tide', 'seat.ember'] as const;

/** What is known about one seat at the moment being drawn. */
export interface SeatFacts {
  seat: number;
  name: string;
  wins: number;
  /** Units left in the flask, or null when hidden from the viewer. */
  flask: number | null;
  /** Units in the cup, or null while it is behind the screen. */
  cup: number | null;
  /** True when `cup` is an amount judged by eye, rounded to the reveal grain. */
  cupApprox: boolean;
  pouring: boolean;
  locked: boolean;
  /** True to let the cup fill in over a moment: the reveal. */
  easeCup: boolean;
  roundWinner: boolean;
}

export interface SceneWords {
  header: string;
  timer: number | null;
  banner: string;
  bannerSub: string;
}

function station(facts: SeatFacts, world: Pick<World, 'table'>): StationModel {
  let cupLabel = t('scene.cupHidden');
  if (facts.cup !== null) {
    const amount = mlNumber(facts.cup);
    cupLabel = facts.cupApprox ? t('scene.mlAbout', { amount }) : t('scene.ml', { amount });
  }
  return {
    seat: facts.seat,
    name: t('scene.nameSeat', { name: facts.name, seat: t(SEAT_KEYS[facts.seat]) }),
    wins: facts.wins,
    flaskLevel: facts.flask === null ? null : facts.flask / world.table.flaskUnits,
    flaskLabel:
      facts.flask === null
        ? t('scene.flaskHidden')
        : t('scene.flaskLeft', { amount: mlNumber(facts.flask) }),
    cupLevel: facts.cup === null ? null : facts.cup / world.table.cupUnits,
    cupLabel,
    pouring: facts.pouring,
    locked: facts.locked,
    lockedLabel: t('scene.locked'),
    easeCup: facts.easeCup,
    roundWinner: facts.roundWinner,
  };
}

/** The scene for two seats, the viewer's first. */
export function buildScene(
  world: Pick<World, 'table'>,
  seats: [SeatFacts, SeatFacts],
  words: SceneWords,
): SceneModel {
  return {
    stations: [station(seats[0], world), station(seats[1], world)],
    winsToWin: world.table.winsToWin,
    cupMarks: cupMarksFor(world.table.cupUnits),
    header: words.header,
    timer: words.timer,
    banner: words.banner,
    bannerSub: words.bannerSub,
  };
}

/** The header line: which round, of how many, and the score that wins. */
export function headerText(round: number, world: Pick<World, 'table'>): string {
  return t('scene.header', {
    round: Math.max(1, round),
    max: world.table.maxRounds,
    wins: world.table.winsToWin,
  });
}

/** A seat's own station, straight from its view. */
export function ownFacts(view: SlotView, name: string): SeatFacts {
  return {
    seat: view.slot,
    name,
    wins: view.me.wins,
    flask: view.me.flask,
    cup: view.me.cup,
    cupApprox: false,
    pouring: false,
    locked: view.me.locked === 1 && view.phase === 'pour',
    easeCup: false,
    roundWinner: false,
  };
}

/** The other seat as a view shows it: score only, cup behind its screen, flask unknown. */
export function hiddenFacts(view: SlotView, name: string): SeatFacts {
  return {
    seat: 1 - view.slot,
    name,
    wins: view.opp.wins,
    flask: null,
    cup: null,
    cupApprox: true,
    pouring: false,
    locked: false,
    easeCup: false,
    roundWinner: false,
  };
}

/** A frame as one seat sees it, with no banner: for `match observe --as <slot> --format png`. */
export function sceneForSlot(view: SlotView, world: World): SceneModel {
  const timer = view.phase === 'pour' ? 1 - view.phaseTick / world.pourWindowTicks : null;
  return buildScene(world, [ownFacts(view, t('scene.you')), hiddenFacts(view, t('scene.rival'))], {
    header: headerText(view.round, world),
    timer,
    banner: '',
    bannerSub: '',
  });
}

/** A frame of the whole state, both seats in full: for debugging renders. */
export function sceneForGod(state: State, world: World): SceneModel {
  const facts = state.players.map((player, slot): SeatFacts => ({
    seat: slot,
    name: t(slot === 0 ? 'scene.player1' : 'scene.player2'),
    wins: player.wins,
    flask: player.flask,
    cup: player.cup,
    cupApprox: false,
    pouring: false,
    locked: player.locked === 1 && state.phase === 'pour',
    easeCup: false,
    roundWinner:
      state.phase !== 'pour' &&
      state.history.length > 0 &&
      state.history[state.history.length - 1].winner === slot,
  }));
  const timer = state.phase === 'pour' ? 1 - state.phaseTick / world.pourWindowTicks : null;
  return buildScene(world, [facts[0], facts[1]], {
    header: headerText(state.round, world),
    timer,
    banner: '',
    bannerSub: '',
  });
}
