// PCG32 (XSH-RR 64/32), the reference algorithm from pcg-random.org. The 64-bit state and stream
// increment are kept as two unsigned 32-bit halves so the generator is plain JSON data inside the
// match state: it hashes, snapshots and replays with everything else.

/** A PCG32 generator: `[stateHigh, stateLow, incHigh, incLow]`, each an unsigned 32-bit integer. */
export type Rng = [number, number, number, number];

const MULTIPLIER = 6364136223846793005n;
const MASK_64 = (1n << 64n) - 1n;

function join(high: number, low: number): bigint {
  return (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
}

function store(rng: Rng, state: bigint): void {
  rng[0] = Number(state >> 32n);
  rng[1] = Number(state & 0xffffffffn);
}

/** Seed a generator the way the reference `pcg32_srandom_r` does. */
export function rngSeed(seed: number, stream: number): Rng {
  const increment = ((BigInt(stream >>> 0) << 1n) | 1n) & MASK_64;
  const rng: Rng = [0, 0, Number(increment >> 32n), Number(increment & 0xffffffffn)];
  rngNext(rng);
  const seeded = (join(rng[0], rng[1]) + BigInt(seed >>> 0)) & MASK_64;
  store(rng, seeded);
  rngNext(rng);
  return rng;
}

/** The next unsigned 32-bit value. Advances the generator in place. */
export function rngNext(rng: Rng): number {
  const oldState = join(rng[0], rng[1]);
  const increment = join(rng[2], rng[3]);
  store(rng, (oldState * MULTIPLIER + increment) & MASK_64);
  const xorShifted = Number((((oldState >> 18n) ^ oldState) >> 27n) & 0xffffffffn);
  const rotation = Number(oldState >> 59n);
  return ((xorShifted >>> rotation) | (xorShifted << (-rotation & 31))) >>> 0;
}

/** A uniform integer in `[0, bound)` with no modulo bias. `bound` must be 1 or more. */
export function rngBelow(rng: Rng, bound: number): number {
  const threshold = (0x100000000 - bound) % bound;
  for (;;) {
    const value = rngNext(rng);
    if (value >= threshold) {
      return value % bound;
    }
  }
}
