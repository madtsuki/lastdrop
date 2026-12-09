import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Replayer } from '../src/net/replay.ts';
import { asciiGod, asciiSlot, godView, viewFor } from '../src/sim/observe.ts';
import { tuning } from '../tools/data.ts';
import { goldens } from './helpers.ts';

/** A mid phone against the machine running the test. */
const DEVICE_FACTOR = 10;
const STEP_BUDGET_MS = 0.5;
const ASCII_BUDGET_BYTES = 3000;

const longest = goldens().find((golden) => golden.name.startsWith('cellar'));

test('step stays inside its budget on a mid phone', () => {
  assert.ok(longest !== undefined);
  // replay a recorded match so only `step` is timed
  let ticks = 0;
  const started = performance.now();
  for (let repeat = 0; repeat < 20; repeat++) {
    const replayer = new Replayer(longest.records, tuning);
    while (replayer.state.phase !== 'over') {
      replayer.next();
      ticks += 1;
    }
  }
  const perStep = (performance.now() - started) / ticks;
  assert.ok(
    perStep * DEVICE_FACTOR < STEP_BUDGET_MS,
    `step took ${perStep.toFixed(5)} ms here, ${(perStep * DEVICE_FACTOR).toFixed(4)} ms scaled`,
  );
});

test('the ASCII observation stays under 3 KB at the end of the longest match', () => {
  assert.ok(longest !== undefined);
  const replayer = new Replayer(longest.records, tuning);
  while (replayer.state.phase !== 'over') {
    replayer.next();
  }
  const slotText = asciiSlot(viewFor(replayer.state, replayer.world, 0));
  const godText = asciiGod(godView(replayer.state, replayer.world));
  assert.ok(slotText.length < ASCII_BUDGET_BYTES, `slot view is ${slotText.length} bytes`);
  assert.ok(godText.length < ASCII_BUDGET_BYTES, `god view is ${godText.length} bytes`);
});
