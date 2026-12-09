// Headless rendering with the real renderer, in headless Chromium. One renderer for players and
// agents: there is no second debug renderer to drift.
import { fileURLToPath } from 'node:url';
import { hashState, type State } from '../src/sim/sim.ts';
import type { World } from '../src/sim/world.ts';
import { bundleForBrowser, openWithScript } from './browser.ts';

export interface RenderJob {
  state: State;
  out: string;
}

interface RenderPage {
  drawState(state: State, world: World, as: 'god' | 0 | 1): Promise<string>;
}

/**
 * Draw each state to a PNG. Before a frame is saved, the hash the page computed for its state is
 * checked against this process's, so a picture is of the exact tick.
 */
export async function renderStates(
  jobs: RenderJob[],
  world: World,
  as: 'god' | 0 | 1 = 'god',
  viewport = { width: 1280, height: 720 },
): Promise<void> {
  const script = await bundleForBrowser(
    fileURLToPath(new URL('./render-page.ts', import.meta.url)),
    'lastdropRender',
  );
  const { browser, page } = await openWithScript(script, viewport);
  try {
    for (const job of jobs) {
      const pageHash = await page.evaluate(
        ([state, worldArg, asArg]) =>
          (globalThis as unknown as { lastdropRender: RenderPage }).lastdropRender.drawState(
            state,
            worldArg,
            asArg,
          ),
        [job.state, world, as] as const,
      );
      const nodeHash = hashState(job.state);
      if (pageHash !== nodeHash) {
        throw new Error(
          `render hash mismatch at tick ${job.state.tick}: ${pageHash} vs ${nodeHash}`,
        );
      }
      await page.screenshot({ path: job.out });
    }
  } finally {
    await browser.close();
  }
}
