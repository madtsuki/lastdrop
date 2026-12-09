// Golden replays on the second runtime: every log in tests/golden/ is replayed inside headless
// Chromium and must reproduce each of its hash lines there. Then one frame is drawn with the real
// renderer, which checks the page's state hash against this process's.
// Usage: npm run test:browser
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tuningJson from '../data/tuning.json' with { type: 'json' };
import { parseLog } from '../src/net/log.ts';
import { readHeader, stateAt, verify, type VerifyResult } from '../src/net/replay.ts';
import { buildWorld, type Tuning } from '../src/sim/world.ts';
import { bundleForBrowser, openWithScript } from './browser.ts';
import { renderStates } from './render.ts';

const tuning: Tuning = tuningJson;
const goldenDir = fileURLToPath(new URL('../tests/golden/', import.meta.url));

interface GoldenPage {
  verifyLog(text: string, tuning: Tuning): VerifyResult;
}

async function replayInBrowser(names: string[]): Promise<number> {
  const script = await bundleForBrowser(
    fileURLToPath(new URL('./golden-page.ts', import.meta.url)),
    'lastdropGolden',
  );
  const { browser, page } = await openWithScript(script);
  let failures = 0;
  try {
    console.log(`chromium ${browser.version()}`);
    for (const name of names) {
      const text = readFileSync(path.join(goldenDir, name), 'utf8');
      // this process is the first runtime: the browser must check exactly what it checked
      const here = verify(parseLog(text), tuning);
      const result = await page.evaluate(
        ([textArg, tuningArg]) =>
          (globalThis as unknown as { lastdropGolden: GoldenPage }).lastdropGolden.verifyLog(
            textArg,
            tuningArg,
          ),
        [text, tuning] as const,
      );
      if (!result.ok) {
        failures += 1;
        console.error(`FAIL ${name}: ${result.reason}: ${result.detail}`);
      } else if (!here.ok || result.checked !== here.checked || result.endTick !== here.endTick) {
        failures += 1;
        console.error(
          `FAIL ${name}: browser ${JSON.stringify(result)}, node ${JSON.stringify(here)}`,
        );
      } else {
        console.log(`ok   ${name}: ${result.checked} hashes`);
      }
    }
  } finally {
    await browser.close();
  }
  return failures;
}

/** One frame from the middle of the first golden, drawn by the real renderer. */
async function renderOne(name: string): Promise<void> {
  const records = parseLog(readFileSync(path.join(goldenDir, name), 'utf8'));
  const header = readHeader(records);
  if (header === null) {
    throw new Error(`${name} has no header`);
  }
  const lastTick = records.reduce((tick, record) => ('tick' in record ? record.tick : tick), 0);
  const state = stateAt(records, tuning, Math.trunc(lastTick / 2));
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'lastdrop-render-')), 'frame.png');
  await renderStates([{ state, out }], buildWorld(tuning, header.table));
  const bytes = statSync(out).size;
  if (bytes < 1000) {
    throw new Error(`the rendered frame is only ${bytes} bytes`);
  }
  console.log(`ok   render of ${name} at tick ${state.tick}: ${bytes} bytes`);
}

async function main(): Promise<void> {
  const names = readdirSync(goldenDir)
    .filter((name) => name.endsWith('.ndjson'))
    .sort();
  if (names.length === 0) {
    throw new Error('no goldens found');
  }
  const failures = await replayInBrowser(names);
  await renderOne(names[0]);
  if (failures > 0) {
    console.error(`${failures} of ${names.length} goldens failed in the browser`);
    process.exit(1);
  }
  console.log(`every golden (${names.length}) reproduces its hashes in the browser`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
