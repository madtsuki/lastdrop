// The input mask: what a seat is doing this tick. Humans, bots, replays and agents all produce
// one mask per slot per tick, so anything a player can do is logged and replayed for free.
//
// Two bits are buttons. The rest is the level the seat is holding its cup at, in steps of
// `levelUnits` (1 ml): dragging a cup up or down is an analogue input, so it travels as a
// number, the way an aim direction would.

/** Set the flask down: commit the cup as it stands. A locked seat cannot change it again. */
export const LOCK = 1;
/** Report button. Emits a `report` event so the authority can write a marker. */
export const REPORT = 2;

/** The level field sits above the button bits. */
export const LEVEL_SHIFT = 2;
/** The highest level a mask can carry. */
export const LEVEL_MAX = 1023;

/** Every bit the sim understands. */
export const VALID_BITS = (LEVEL_MAX << LEVEL_SHIFT) | LOCK | REPORT;

/** Cut a mask to its valid bits. Called wherever a mask is made, with the same value everywhere. */
export function cutMask(mask: number): number {
  return (mask | 0) & VALID_BITS;
}

/** The level a mask asks for, in level steps. */
export function levelOf(mask: number): number {
  return (mask >> LEVEL_SHIFT) & LEVEL_MAX;
}

/** A mask holding the cup at `level` steps, with the given buttons. */
export function makeMask(level: number, buttons = 0): number {
  const clamped = Math.max(0, Math.min(LEVEL_MAX, Math.trunc(level)));
  return cutMask((clamped << LEVEL_SHIFT) | (buttons & (LOCK | REPORT)));
}

/** `L150+LOCK` style text for a mask, for observations and the debug overlay. */
export function maskToText(mask: number): string {
  const parts = [`L${levelOf(mask)}`];
  if ((mask & LOCK) !== 0) {
    parts.push('LOCK');
  }
  if ((mask & REPORT) !== 0) {
    parts.push('REPORT');
  }
  return parts.join('+');
}
