// Options live on the device and nowhere else: never in the sim, a header or a log. A match is
// the same match whatever is set here.

export interface Options {
  /** 0 to 1. */
  sound: number;
  /** 'auto' follows the operating system's reduced-motion setting. */
  reduceMotion: 'auto' | 'on' | 'off';
  /** Multiplier on text. */
  textScale: number;
  vibration: boolean;
  /** '' follows the device. */
  language: string;
  /** How many matches this device has finished, for first-match tips. */
  matchesPlayed: number;
}

export const TEXT_SCALES = [1, 1.25, 1.5];

const STORAGE_KEY = 'lastdrop.options';
const PID_KEY = 'lastdrop.pid';

const DEFAULTS: Options = {
  sound: 0.8,
  reduceMotion: 'auto',
  textScale: 1,
  vibration: true,
  language: '',
  matchesPlayed: 0,
};

/** The saved options, with defaults for anything missing or unreadable. */
export function loadOptions(): Options {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Options>;
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveOptions(options: Options): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    // storage can be full or blocked; the options still apply for this visit
  }
}

/** True when motion should be cut down: the option, or the operating system's setting. */
export function motionReduced(options: Options): boolean {
  if (options.reduceMotion === 'auto') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return options.reduceMotion === 'on';
}

/** This device's pseudonymous player id: random, made here, never a name. */
export function devicePid(): string {
  try {
    const saved = localStorage.getItem(PID_KEY);
    if (saved !== null && /^p_[0-9a-f]{16}$/.test(saved)) {
      return saved;
    }
  } catch {
    // fall through to a fresh id
  }
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const pid = `p_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  try {
    localStorage.setItem(PID_KEY, pid);
  } catch {
    // an id that lasts one visit is still an id
  }
  return pid;
}
