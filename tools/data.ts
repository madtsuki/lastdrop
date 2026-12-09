// The data files, loaded once for every tool and test.
import balanceTargetsJson from '../data/balance-targets.json' with { type: 'json' };
import botsJson from '../data/bots.json' with { type: 'json' };
import tuningJson from '../data/tuning.json' with { type: 'json' };
import type { BotsData } from '../src/ai/bot.ts';
import type { Tuning } from '../src/sim/world.ts';

export const tuning: Tuning = tuningJson;
export const botsData = botsJson as BotsData;
export const balanceTargets = balanceTargetsJson;

/** Ids of the personalities that count in balance statistics. */
export function balanceRoster(): string[] {
  return botsData.personalities.filter((entry) => entry.inBalance).map((entry) => entry.id);
}
