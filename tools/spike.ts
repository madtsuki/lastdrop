// Determinism spike (playbook determinism.md, "Prove it on day one"): the same 10,000 ticks of
// seeded random input on two runtimes, hashes compared every 60 ticks.
// Usage: npm run spike [-- --seed N --ticks N]
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import tuningJson from '../data/tuning.json' with { type: 'json' };
import type { Tuning } from '../src/sim/world.ts';
import { bundleForBrowser, openWithScript } from './browser.ts';
import { spikeHashes } from './spike-run.ts';

const tuning: Tuning = tuningJson;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      seed: { type: 'string', default: '20261209' },
      ticks: { type: 'string', default: '10000' },
    },
  });
  const seed = Number(values.seed);
  const ticks = Number(values.ticks);
  const nodeHashes = spikeHashes(tuning, seed, ticks);
  const script = await bundleForBrowser(
    fileURLToPath(new URL('./spike-page.ts', import.meta.url)),
    'lastdropSpike',
  );
  const { browser, page } = await openWithScript(script);
  const browserHashes = await page.evaluate(
    ([tuningArg, seedArg, ticksArg]) =>
      (
        globalThis as unknown as {
          lastdropSpike: { spikeHashes: (t: unknown, s: number, n: number) => string[] };
        }
      ).lastdropSpike.spikeHashes(tuningArg, seedArg, ticksArg),
    [tuning, seed, ticks] as const,
  );
  const version = browser.version();
  await browser.close();
  let firstDifference = -1;
  for (let index = 0; index < nodeHashes.length; index++) {
    if (nodeHashes[index] !== browserHashes[index]) {
      firstDifference = index;
      break;
    }
  }
  const same = firstDifference < 0 && nodeHashes.length === browserHashes.length;
  console.log(`seed ${seed}, ${ticks} ticks, ${nodeHashes.length} hashes`);
  console.log(
    `node ${process.version} (V8 ${process.versions.v8})  last hash ${nodeHashes.at(-1)}`,
  );
  console.log(`chromium ${version}  last hash ${browserHashes.at(-1)}`);
  console.log(
    new Set(nodeHashes).size === nodeHashes.length ? 'all hashes distinct' : 'some hashes repeat',
  );
  if (!same) {
    console.error(`DIFFER at hash ${firstDifference} (tick ${(firstDifference + 1) * 60})`);
    process.exit(1);
  }
  console.log('EQUAL: every hash matches on both runtimes');
}

void main();
