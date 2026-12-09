// A seat's side of a round: pour in private against a shadow of the seat's own view, in real
// time, and keep the masks pressed so the authority can play them back. Nothing here knows
// anything about the other seat.
import { cutMask } from '../sim/bits.ts';
import { eventsFor, shadowState, type SlotView, type ViewEvent } from '../sim/observe.ts';
import { step, type State } from '../sim/sim.ts';
import type { World } from '../sim/world.ts';
import type { InputChange } from './authority.ts';

export class PourRecorder {
  readonly slot: number;
  readonly changes: InputChange[] = [];
  private readonly shadow: State;
  private readonly world: World;
  private lastMask = 0;

  constructor(view: SlotView, world: World) {
    if (view.phase !== 'pour') {
      throw new Error('a pour can only be recorded from a view at the start of a pour phase');
    }
    this.slot = view.slot;
    this.world = world;
    this.shadow = shadowState(view);
  }

  /** True once this seat has locked or the pour window has closed. */
  get done(): boolean {
    return this.shadow.players[this.slot].locked === 1 || this.shadow.phase !== 'pour';
  }

  get cup(): number {
    return this.shadow.players[this.slot].cup;
  }

  get flask(): number {
    return this.shadow.players[this.slot].flask;
  }

  get tick(): number {
    return this.shadow.tick;
  }

  /** Ticks left in the pour window. */
  get ticksLeft(): number {
    return Math.max(0, this.world.pourWindowTicks - this.shadow.phaseTick);
  }

  /** Press `mask` for one tick. Returns this seat's own events for the tick. */
  press(mask: number): ViewEvent[] {
    if (this.done) {
      return [];
    }
    const cut = cutMask(mask);
    if (cut !== this.lastMask) {
      this.changes.push({ tick: this.shadow.tick, b: cut });
      this.lastMask = cut;
    }
    const inputs = this.slot === 0 ? [cut, 0] : [0, cut];
    const events = step(this.shadow, inputs, this.world);
    // only this seat's own pouring is real in a shadow; the reveal comes from the authority
    return eventsFor(events, this.world, this.slot).filter(
      (event) => event.e !== 'reveal' && event.e !== 'win' && event.e !== 'match_point',
    );
  }
}
