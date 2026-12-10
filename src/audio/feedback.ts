// What a seat hears and feels while it moves its cup. On a shared device the other player is in
// the room, and in an online room they very likely are too (two phones on one sofa), so anything
// that follows the amount would give the pour away: there, the answer is always "nothing": the
// turn is silent until the flask is set down. Only a match against a bot has no one to overhear.

/** Millilitres between detent ticks. */
export const DETENT_ML = 10;

export interface PourFeedback {
  /** Loudness of the pouring sound, 0 to 1; negative while pouring back. */
  flow: number;
  /** True when the level crossed a detent this tick. */
  detent: boolean;
}

/** How a match is seated: against a bot, two people on one device, or two people in a room. */
export type Seating = 'bot' | 'pass' | 'online';

/** True when another person may be within earshot, so nothing may give a pour away. */
export function withinEarshot(seating: Seating): boolean {
  return seating !== 'bot';
}

const SILENT: PourFeedback = { flow: 0, detent: false };

/**
 * Feedback for a change of level over one tick. `discreet` is true when another player may
 * be within earshot (`withinEarshot`): then nothing here may depend on the level, so it is always silent.
 */
export function pourFeedback(discreet: boolean, before: number, after: number): PourFeedback {
  if (discreet || before === after) {
    return SILENT;
  }
  const delta = after - before;
  const flow = Math.max(-1, Math.min(1, delta / 4));
  const detent = Math.floor(before / DETENT_ML) !== Math.floor(after / DETENT_ML);
  return { flow, detent };
}
