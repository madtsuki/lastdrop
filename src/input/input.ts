// Devices to an input mask. A seat's whole turn is one number, the level it holds its cup at,
// and one button, set down. A drag anywhere on the play area, the arrow keys, the wheel and a
// gamepad all move the same level; it is read once per tick as a mask. Nothing needs a thumb in
// two places.
import { LOCK, makeMask } from '../sim/bits.ts';

/** How much of the play area's height a drag from empty to full covers. */
const DRAG_SPAN = 0.5;
const MIN_DRAG_SPAN_PX = 200;
/** Millilitres per tick while an arrow key is held, after the first step. */
const KEY_RATE = 1;
const KEY_REPEAT_DELAY_TICKS = 14;
const PAGE_STEP = 25;
const WHEEL_ML_PER_PX = 0.15;
const STICK_DEADZONE = 0.2;
const STICK_RATE = 2.5;

const STEP_KEYS: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  KeyW: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
  KeyS: -1,
};
const JUMP_KEYS: Record<string, number> = { PageUp: PAGE_STEP, PageDown: -PAGE_STEP };
const LOCK_KEYS = new Set(['Enter', 'Space']);

function inside(target: EventTarget | null, selector: string): boolean {
  return target instanceof HTMLElement && target.closest(selector) !== null;
}

/** A place that takes typing or its own arrow keys: the level must not move under it. */
const TEXT_CONTROLS =
  'input, select, textarea, [role="combobox"], [role="dialog"], [role="radiogroup"]';
/** A focused control that Enter or Space already presses. */
const PRESSABLE = 'button, a, [role="button"]';

export class LevelInput {
  /** The level being held, in millilitres. Fractions are kept so a slow drag still adds up. */
  private level = 0;
  private maxLevel = 0;
  private cupLevel = 1;
  private enabled = false;
  private lockPending = false;
  private dragging = false;
  private dragPointer = -1;
  private padLockHeld = false;
  private lastY = 0;
  private readonly heldKeys = new Map<string, number>();
  private readonly detach: Array<() => void> = [];

  /** Listen for drags on `area` and for keys on `target`. */
  attach(target: Window, area: HTMLElement): void {
    const listen = <Kind extends Event>(
      node: EventTarget,
      type: string,
      handler: (event: Kind) => void,
      options?: AddEventListenerOptions,
    ): void => {
      node.addEventListener(type, handler as EventListener, options);
      this.detach.push(() => node.removeEventListener(type, handler as EventListener, options));
    };
    listen<PointerEvent>(area, 'pointerdown', (event) => {
      // one finger or the main button drags; anything else is ignored
      if (!this.enabled || this.dragging || !event.isPrimary || event.button !== 0) {
        return;
      }
      this.dragging = true;
      this.dragPointer = event.pointerId;
      this.lastY = event.clientY;
      area.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    listen<PointerEvent>(area, 'pointermove', (event) => {
      if (!this.dragging || !this.enabled || event.pointerId !== this.dragPointer) {
        return;
      }
      const span = Math.max(MIN_DRAG_SPAN_PX, area.clientHeight * DRAG_SPAN);
      this.nudge(((this.lastY - event.clientY) / span) * this.cupLevel);
      this.lastY = event.clientY;
    });
    const endDrag = (event: PointerEvent): void => {
      if (event.pointerId === this.dragPointer) {
        this.dragging = false;
      }
    };
    listen<PointerEvent>(area, 'pointerup', endDrag);
    listen<PointerEvent>(area, 'pointercancel', endDrag);
    listen<WheelEvent>(
      area,
      'wheel',
      (event) => {
        if (this.enabled) {
          this.nudge(-event.deltaY * WHEEL_ML_PER_PX);
          event.preventDefault();
        }
      },
      { passive: false },
    );
    listen<KeyboardEvent>(target, 'keydown', (event) => this.onKeyDown(event));
    listen<KeyboardEvent>(target, 'keyup', (event) => this.heldKeys.delete(event.code));
    listen(target, 'blur', () => {
      this.heldKeys.clear();
      this.dragging = false;
    });
  }

  /** Stop listening. */
  dispose(): void {
    for (const remove of this.detach) {
      remove();
    }
    this.detach.length = 0;
  }

  /** Open a turn: the cup starts empty and can hold up to `maxLevel` of its `cupLevel` ml. */
  begin(maxLevel: number, cupLevel: number): void {
    this.level = 0;
    this.maxLevel = maxLevel;
    this.cupLevel = cupLevel;
    this.lockPending = false;
    this.dragging = false;
    this.heldKeys.clear();
    this.enabled = true;
  }

  /** Close the turn: input is ignored until the next `begin`. */
  end(): void {
    this.enabled = false;
    this.dragging = false;
    this.heldKeys.clear();
  }

  /** Ask to set down on the next tick: the on-screen button. */
  pressLock(): void {
    if (this.enabled) {
      this.lockPending = true;
    }
  }

  /** True while a finger or the mouse is down on the play area. */
  get isDragging(): boolean {
    return this.dragging;
  }

  /** The mask for this tick. Held keys and sticks move the level here, once per tick. */
  tick(): number {
    if (!this.enabled) {
      return 0;
    }
    for (const [code, heldTicks] of this.heldKeys) {
      if (heldTicks > KEY_REPEAT_DELAY_TICKS) {
        this.nudge((STEP_KEYS[code] ?? 0) * KEY_RATE);
      }
      this.heldKeys.set(code, heldTicks + 1);
    }
    this.readGamepads();
    const mask = makeMask(Math.round(this.level), this.lockPending ? LOCK : 0);
    this.lockPending = false;
    return mask;
  }

  private nudge(delta: number): void {
    this.level = Math.max(0, Math.min(this.maxLevel, this.level + delta));
  }

  private onKeyDown(event: KeyboardEvent): void {
    const modified = event.metaKey || event.ctrlKey || event.altKey;
    if (!this.enabled || modified || inside(event.target, TEXT_CONTROLS)) {
      return;
    }
    const stepSize = STEP_KEYS[event.code];
    const jump = JUMP_KEYS[event.code];
    if (stepSize !== undefined) {
      if (!this.heldKeys.has(event.code)) {
        this.level = Math.round(this.level);
        this.nudge(stepSize);
        this.heldKeys.set(event.code, 0);
      }
    } else if (jump !== undefined) {
      this.nudge(jump);
    } else if (LOCK_KEYS.has(event.code)) {
      if (inside(event.target, PRESSABLE)) {
        // the focused button takes the key; it must not also set the flask down
        return;
      }
      if (!event.repeat) {
        this.lockPending = true;
      }
    } else {
      return;
    }
    event.preventDefault();
  }

  private readGamepads(): void {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }
    let lockDown = false;
    for (const pad of navigator.getGamepads()) {
      if (pad === null) {
        continue;
      }
      const stick = -(pad.axes[1] ?? 0);
      if (Math.abs(stick) > STICK_DEADZONE) {
        this.nudge(stick * STICK_RATE);
      }
      if (pad.buttons[12]?.pressed === true) {
        this.nudge(KEY_RATE);
      }
      if (pad.buttons[13]?.pressed === true) {
        this.nudge(-KEY_RATE);
      }
      lockDown = lockDown || pad.buttons[0]?.pressed === true;
    }
    // a press, not a hold: a button still down from the last turn must not set this one down
    if (lockDown && !this.padLockHeld) {
      this.lockPending = true;
    }
    this.padLockHeld = lockDown;
  }
}
