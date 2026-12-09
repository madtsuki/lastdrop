// The read-only world a match is played in: the tuning numbers plus one table (the game's
// equivalent of a map). Built once from data/tuning.json by the caller; the sim never reads files.
import { hashText } from './hash.ts';

/** One table: how much each flask holds, how big a cup is, and how a match ends. */
export interface Table {
  flaskUnits: number;
  cupUnits: number;
  winsToWin: number;
  maxRounds: number;
}

/** The shape of data/tuning.json. Amounts are units of 0.01 ml; times are ticks. */
export interface Tuning {
  version: number;
  tickHz: number;
  restTicks: number;
  pourWindowTicks: number;
  /** Units in one step of the level a mask carries. */
  levelUnits: number;
  revealGrainUnits: number;
  tables: Record<string, Table>;
}

/** Everything `step` reads besides state and inputs. */
export interface World {
  tableId: string;
  table: Table;
  tickHz: number;
  restTicks: number;
  pourWindowTicks: number;
  levelUnits: number;
  revealGrain: number;
  tuningHash: string;
}

/** Units in one millilitre. */
export const UNITS_PER_ML = 100;

/** JSON with object keys sorted, so equal data always serialises to the same text. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const parts = Object.keys(record)
      .filter((key) => key !== '$comment')
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`);
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** The hash a log header records for the tuning it was played with. */
export function tuningHash(tuning: Tuning): string {
  return `xxh64:${hashText(canonical(tuning))}`;
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`tuning: ${name} must be a positive integer, got ${value}`);
  }
  return value;
}

/** Build the world for one table. Throws on an unknown table or a number that is not an integer. */
export function buildWorld(tuning: Tuning, tableId: string): World {
  const table = Object.hasOwn(tuning.tables, tableId) ? tuning.tables[tableId] : undefined;
  if (table === undefined) {
    throw new Error(`unknown table: ${tableId}`);
  }
  for (const [id, entry] of Object.entries(tuning.tables)) {
    // a mask carries the level in 10 bits, so every cup has to fit in 1023 steps
    if (entry.cupUnits > 1023 * tuning.levelUnits || entry.cupUnits % tuning.levelUnits !== 0) {
      throw new Error(`tuning: table ${id} cup must be a whole number of levels, at most 1023`);
    }
  }
  return {
    tableId,
    table: {
      flaskUnits: positiveInteger(table.flaskUnits, 'flaskUnits'),
      cupUnits: positiveInteger(table.cupUnits, 'cupUnits'),
      winsToWin: positiveInteger(table.winsToWin, 'winsToWin'),
      maxRounds: positiveInteger(table.maxRounds, 'maxRounds'),
    },
    tickHz: positiveInteger(tuning.tickHz, 'tickHz'),
    restTicks: positiveInteger(tuning.restTicks, 'restTicks'),
    pourWindowTicks: positiveInteger(tuning.pourWindowTicks, 'pourWindowTicks'),
    levelUnits: positiveInteger(tuning.levelUnits, 'levelUnits'),
    revealGrain: positiveInteger(tuning.revealGrainUnits, 'revealGrainUnits'),
    tuningHash: tuningHash(tuning),
  };
}
