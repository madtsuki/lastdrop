// A local match that survives a refresh. A match is its seed and its inputs, so the page keeps
// those for the tab and plays them again on load, landing at the start of the round that was
// open. Session storage, not local: the match belongs to this tab and goes when the tab does.
// The saved inputs hold both cups, as the page's memory already does during a local match.
import type { InputChange } from '../net/authority.ts';
import type { ResumePoint, RoundInputs } from './local.ts';

const STORAGE_KEY = 'lastdrop.resume';
/** Far above any real match; a longer list is not one this page wrote. */
const MAX_ROUNDS = 200;
const MAX_CHANGES = 10_000;

export interface SavedMatch {
  /** Sim version and tuning hash: inputs only replay on the build that recorded them. */
  build: string;
  table: string;
  /** The bot in seat 1 as `personality/tier`, or null for two people. */
  bot: string | null;
  point: ResumePoint;
}

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChange(value: unknown): value is InputChange {
  return isFields(value) && Number.isInteger(value.tick) && Number.isInteger(value.b);
}

function isChanges(value: unknown): value is InputChange[] {
  return Array.isArray(value) && value.length <= MAX_CHANGES && value.every(isChange);
}

function isRound(value: unknown): value is RoundInputs {
  return Array.isArray(value) && value.length === 2 && value.every(isChanges);
}

function isPoint(value: unknown): value is ResumePoint {
  if (!isFields(value) || !Number.isInteger(value.seed) || !Array.isArray(value.rounds)) {
    return false;
  }
  return value.rounds.length <= MAX_ROUNDS && value.rounds.every(isRound);
}

/**
 * Read a saved match, or null when the text is not one this build wrote. Checked by hand: the
 * schema library is kept out of the client's download (AGENTS.md §13), and the authority bounds
 * every tick and mask again when the inputs are replayed.
 */
export function parseSaved(text: string | null, build: string): SavedMatch | null {
  if (text === null) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isFields(value) || value.build !== build || typeof value.table !== 'string') {
    return null;
  }
  const bot = value.bot;
  if ((bot !== null && typeof bot !== 'string') || !isPoint(value.point)) {
    return null;
  }
  return { build, table: value.table, bot, point: value.point };
}

/** The match this tab was playing, if this build can pick it up. */
export function loadSaved(build: string): SavedMatch | null {
  try {
    return parseSaved(sessionStorage.getItem(STORAGE_KEY), build);
  } catch {
    return null;
  }
}

/** Keep the match for a refresh, or forget it when there is nothing to come back to. */
export function storeSaved(saved: SavedMatch | null): void {
  try {
    if (saved === null) {
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    }
  } catch {
    // storage is off or full: the match plays on, it just will not survive a refresh
  }
}
