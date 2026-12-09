// Regenerate the golden replays in tests/golden. Re-baselining is a decision: the reason goes in
// the commit and the changeset. Usage: npm run golden:rebaseline -- --reason "why"
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { serializeLog } from '../src/net/log.ts';
import { botsData, tuning } from './data.ts';
import { runBotMatch } from './match.ts';

/** One golden per table, with pairings that between them reach every way a match can end. */
export const GOLDENS: Array<{ name: string; table: string; seed: number; bots: [string, string] }> =
  [
    {
      name: 'counter-shark-v-miser',
      table: 'counter',
      seed: 11,
      bots: ['shark/gold', 'miser/silver'],
    },
    {
      name: 'counter-sprinter-v-warden',
      table: 'counter',
      seed: 12,
      bots: ['sprinter/silver', 'warden/gold'],
    },
    {
      name: 'shot-plunger-v-rookie',
      table: 'shot',
      seed: 13,
      bots: ['plunger/bronze', 'rookie/bronze'],
    },
    {
      name: 'cellar-magpie-v-closer',
      table: 'cellar',
      seed: 14,
      bots: ['magpie/gold', 'closer/silver'],
    },
    {
      name: 'counter-chaos-v-chaos',
      table: 'counter',
      seed: 15,
      bots: ['chaos/silver', 'chaos/silver'],
    },
    { name: 'counter-drought', table: 'counter', seed: 20, bots: ['shark/silver', 'shark/silver'] },
    {
      name: 'counter-coin',
      table: 'counter',
      seed: 22,
      bots: ['metronome/silver', 'metronome/silver'],
    },
    {
      name: 'counter-reserve',
      table: 'counter',
      seed: 25,
      bots: ['plunger/silver', 'plunger/silver'],
    },
    { name: 'counter-cap', table: 'counter', seed: 20, bots: ['warden/silver', 'warden/silver'] },
  ];

const { values } = parseArgs({ options: { reason: { type: 'string' } } });
if (values.reason === undefined || values.reason.trim() === '') {
  console.error(
    'a reason is required: npm run golden:rebaseline -- --reason "why the sim changed"',
  );
  process.exit(1);
}
const directory = fileURLToPath(new URL('../tests/golden/', import.meta.url));
mkdirSync(directory, { recursive: true });
for (const golden of GOLDENS) {
  const result = runBotMatch(tuning, botsData, golden.table, golden.seed, golden.bots, 'cli');
  writeFileSync(path.join(directory, `${golden.name}.ndjson`), serializeLog(result.log));
  console.log(
    `${golden.name}: seat ${result.winner} by ${result.reason} in ${result.rounds} rounds`,
  );
}
console.log(`re-baselined ${GOLDENS.length} goldens. Reason: ${values.reason}`);
