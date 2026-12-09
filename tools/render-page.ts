// The page side of headless rendering: the real renderer and the real sim, bundled into one
// script. The page hashes the state it was given, so the caller can check a frame is of the
// exact tick it asked for.
import { sceneForGod, sceneForSlot } from '../src/client/present.ts';
import { createStage, type Scene } from '../src/render/scene.ts';
import { viewFor } from '../src/sim/observe.ts';
import { hashState, type State } from '../src/sim/sim.ts';
import type { World } from '../src/sim/world.ts';
import type { Application } from 'pixi.js';

let stage: { app: Application; scene: Scene } | null = null;

/** Draw one state. Returns the hash of the state as this page computed it. */
export async function drawState(state: State, world: World, as: 'god' | 0 | 1): Promise<string> {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (stage === null) {
    const canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    stage = await createStage(canvas, width, height, 1);
  }
  const model =
    as === 'god' ? sceneForGod(state, world) : sceneForSlot(viewFor(state, world, as), world);
  stage.scene.draw(model, width, height, { deltaSeconds: 0, settle: true, textScale: 1 });
  stage.app.render();
  return hashState(state);
}
