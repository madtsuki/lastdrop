// Shared by the tests: the data files and a few ways to drive a match.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseLog, type LogRecord } from '../src/net/log.ts';
import { LOCK, makeMask } from '../src/sim/bits.ts';
import { createState, step, type GameEvent, type State } from '../src/sim/sim.ts';
import { buildWorld, type World } from '../src/sim/world.ts';
import { tuning } from '../tools/data.ts';

export const goldenDir = fileURLToPath(new URL('./golden/', import.meta.url));
export const repoRoot = fileURLToPath(new URL('../', import.meta.url));

export function world(table = 'counter'): World {
  return buildWorld(tuning, table);
}

export function goldens(): Array<{ name: string; records: LogRecord[] }> {
  return readdirSync(goldenDir)
    .filter((name) => name.endsWith('.ndjson'))
    .map((name) => ({ name, records: parseLog(readFileSync(path.join(goldenDir, name), 'utf8')) }));
}

/** A state at the first tick of round 1's pour. */
export function atPour(seed = 1, table = 'counter'): { state: State; world: World } {
  const tableWorld = world(table);
  const state = createState(seed, tableWorld);
  while (state.phase !== 'pour') {
    step(state, [0, 0], tableWorld);
  }
  return { state, world: tableWorld };
}

/** Step with fixed masks for a number of ticks, collecting events. */
export function run(state: State, tableWorld: World, masks: number[], ticks: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (let count = 0; count < ticks; count++) {
    events.push(...step(state, masks, tableWorld));
  }
  return events;
}

/** Play one round: each seat pours its millilitres and sets down. */
export function playRound(state: State, tableWorld: World, pours: [number, number]): GameEvent[] {
  const events: GameEvent[] = [];
  while (state.phase === 'rest') {
    events.push(...step(state, [0, 0], tableWorld));
  }
  const round = state.round;
  const masks = pours.map((millilitres) => makeMask(millilitres, LOCK));
  while (state.phase === 'pour' && state.round === round) {
    events.push(...step(state, masks, tableWorld));
  }
  return events;
}
