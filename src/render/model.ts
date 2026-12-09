// What the renderer draws: a plain description of the table, with every word already chosen by
// the caller. The renderer reads this and never reads or writes simulation state.

export interface StationModel {
  /** Which seat's colours and emblem to use. */
  seat: number;
  name: string;
  wins: number;
  /** Fraction of the flask left, or null when this flask is not the viewer's to see. */
  flaskLevel: number | null;
  flaskLabel: string;
  /** Fraction of the cup filled, or null while the cup is behind its screen. */
  cupLevel: number | null;
  cupLabel: string;
  pouring: boolean;
  locked: boolean;
  lockedLabel: string;
  /** True to ease the cup toward its level instead of jumping: the reveal filling in. */
  easeCup: boolean;
  /** True for the cup that took the round, during a reveal. */
  roundWinner: boolean;
}

export interface SceneModel {
  stations: [StationModel, StationModel];
  winsToWin: number;
  /** Millilitre marks drawn on a cup, as fractions of its height. */
  cupMarks: number[];
  header: string;
  /** Fraction of the pour window left, or null when no window is open. */
  timer: number | null;
  banner: string;
  bannerSub: string;
}

/** Fractions of a cup at each 100 ml mark. */
export function cupMarksFor(cupUnits: number): number[] {
  const marks: number[] = [];
  for (let units = 10000; units < cupUnits; units += 10000) {
    marks.push(units / cupUnits);
  }
  return marks;
}
