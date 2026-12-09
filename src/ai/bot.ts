// Bots are players: a bot reads its seat's view and returns an input mask, the same mask a
// person's drag makes. It never sees the other flask or the other cup during a pour. A bot plans
// a target when a round opens, misjudges it a little by its skill tier, drags its cup there at a
// hand's speed, looks at it, and sets down.
import { LOCK, VALID_BITS, makeMask } from '../sim/bits.ts';
import type { SlotView } from '../sim/observe.ts';
import { rngBelow, rngSeed, type Rng } from '../sim/rng.ts';

export type BotStyle =
  | 'miser'
  | 'shark'
  | 'closer'
  | 'sprinter'
  | 'metronome'
  | 'warden'
  | 'magpie'
  | 'plunger'
  | 'rookie'
  | 'chaos';

export interface Personality {
  id: string;
  role: string;
  style: BotStyle;
  sharePct: number;
  marginGrains: number;
  capPct: number;
  inBalance: boolean;
}

export interface SkillTier {
  targetNoisePct: number;
  dragMlPerTick: number;
  thinkTicks: number;
}

export interface BotsData {
  skillTiers: Record<string, SkillTier>;
  personalities: Personality[];
}

export interface Bot {
  /** `personality/tier`, as written in a log header. */
  id: string;
  /** The mask for this tick. */
  act(view: SlotView): number;
  /** What the bot is trying to do, for the debug overlay. Not player-facing. */
  intent(): string;
}

const BOT_STREAM = 1000;
const CHAOS_CHANGE_ODDS = 8;

function percent(value: number, pct: number): number {
  return Math.trunc((value * pct) / 100);
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/** What the bot can work out from its own view. */
interface Read {
  /** Flask left divided by wins still needed: what it can afford per win. */
  fairShare: number;
  /** The most it can put in a cup this round. */
  most: number;
  grain: number;
  need: number;
  oppNeed: number;
  /** The other seat's last shown pour, or -1 before the first reveal. */
  oppLast: number;
  /** The larger of the other seat's last two shown pours, or -1. */
  oppRecent: number;
  /** An upper bound on the other flask: its start minus every shown pour. Spills are unseen. */
  oppFlaskGuess: number;
}

function readView(view: SlotView): Read {
  const need = Math.max(1, view.table.winsToWin - view.me.wins);
  const oppNeed = Math.max(1, view.table.winsToWin - view.opp.wins);
  const shown = view.history.map((round) => round.oppShown);
  const oppLast = shown.length > 0 ? shown[shown.length - 1] : -1;
  const oppRecent = shown.length > 0 ? Math.max(...shown.slice(-2)) : -1;
  const oppSpent = shown.reduce((sum, amount) => sum + amount, 0);
  return {
    fairShare: Math.trunc((view.me.flask + view.me.cup) / need),
    most: Math.min(view.table.cupUnits, view.me.flask + view.me.cup),
    grain: view.revealGrain,
    need,
    oppNeed,
    oppLast,
    oppRecent,
    oppFlaskGuess: Math.max(0, view.table.flaskUnits - oppSpent),
  };
}

interface Plan {
  target: number;
  why: string;
}

/** Everything the other seat could still put in one cup, plus a margin. */
function denyAll(read: Read, personality: Personality): number {
  return Math.min(read.oppFlaskGuess, read.most) + personality.marginGrains * read.grain;
}

function planMiser(read: Read, personality: Personality): Plan {
  const budget = percent(read.fairShare, personality.sharePct);
  if (read.oppLast < 0) {
    return { target: budget, why: 'open under my share' };
  }
  const justOver = read.oppLast + personality.marginGrains * read.grain;
  return { target: Math.min(budget, justOver), why: 'spend as little as wins' };
}

function planShark(read: Read, personality: Personality): Plan {
  if (read.oppRecent < 0) {
    return { target: read.fairShare, why: 'open at my share' };
  }
  const chase = read.oppRecent + personality.marginGrains * read.grain;
  return {
    target: Math.min(chase, percent(read.fairShare, personality.capPct)),
    why: 'beat their recent pour',
  };
}

function planCloser(read: Read, personality: Personality): Plan {
  if (read.oppNeed === 1) {
    return { target: denyAll(read, personality), why: 'deny their last round' };
  }
  if (read.need === 1) {
    return { target: read.most, why: 'everything on my last round' };
  }
  return { target: percent(read.fairShare, personality.sharePct), why: 'save for the end' };
}

function planSprinter(view: SlotView, personality: Personality): Plan {
  return {
    target: percent(view.me.flask + view.me.cup, personality.sharePct),
    why: 'race ahead early',
  };
}

function planMetronome(view: SlotView): Plan {
  const steady = Math.trunc(view.table.flaskUnits / (view.table.winsToWin + 1));
  return { target: steady, why: 'the same pour every round' };
}

function planWarden(view: SlotView, read: Read, personality: Personality): Plan {
  if (read.oppNeed === 1) {
    return { target: denyAll(read, personality), why: 'hold the door' };
  }
  if (view.opp.wins > view.me.wins && read.oppRecent >= 0) {
    const answer = read.oppRecent + personality.marginGrains * read.grain;
    return {
      target: Math.min(answer, percent(read.fairShare, personality.capPct)),
      why: 'answer their lead',
    };
  }
  return { target: read.grain, why: 'a token pour while level' };
}

function planMagpie(view: SlotView, read: Read, personality: Personality): Plan {
  const margin = personality.marginGrains * read.grain;
  const cap = percent(read.fairShare, personality.capPct);
  if (read.oppFlaskGuess < percent(view.me.flask + view.me.cup, 60)) {
    const theirShare = Math.trunc(read.oppFlaskGuess / read.oppNeed);
    return { target: Math.min(theirShare + margin, cap), why: 'they are running low' };
  }
  if (read.oppLast >= 0 && read.oppLast < read.fairShare) {
    return { target: Math.min(read.oppLast + margin, cap), why: 'a cheap round is on offer' };
  }
  if (read.oppLast < 0) {
    return { target: percent(read.fairShare, 80), why: 'feel them out' };
  }
  return { target: 0, why: 'let them overspend' };
}

function planPlunger(read: Read, personality: Personality, rng: Rng): Plan {
  if (rngBelow(rng, 2) === 0) {
    return { target: 0, why: 'sit this one out' };
  }
  const pct = personality.sharePct + rngBelow(rng, 101 - personality.sharePct);
  return { target: percent(read.most, pct), why: 'all in' };
}

function planRookie(view: SlotView, personality: Personality, rng: Rng): Plan {
  const pct = 10 + rngBelow(rng, personality.sharePct - 9);
  return { target: percent(view.table.cupUnits, pct), why: 'a guess' };
}

function planRound(view: SlotView, personality: Personality, rng: Rng): Plan {
  const read = readView(view);
  switch (personality.style) {
    case 'miser':
      return planMiser(read, personality);
    case 'shark':
      return planShark(read, personality);
    case 'closer':
      return planCloser(read, personality);
    case 'sprinter':
      return planSprinter(view, personality);
    case 'metronome':
      return planMetronome(view);
    case 'warden':
      return planWarden(view, read, personality);
    case 'magpie':
      return planMagpie(view, read, personality);
    case 'plunger':
      return planPlunger(read, personality, rng);
    case 'rookie':
      return planRookie(view, personality, rng);
    case 'chaos':
      return { target: 0, why: 'random buttons' };
  }
}

/** Look up `personality/tier` in the bots data. Throws on an unknown id. */
export function findBot(
  data: BotsData,
  id: string,
): { personality: Personality; tier: SkillTier; id: string } {
  const [personalityId, tierId = 'silver'] = id.split('/');
  const personality = data.personalities.find((entry) => entry.id === personalityId);
  const tier = Object.hasOwn(data.skillTiers, tierId) ? data.skillTiers[tierId] : undefined;
  if (personality === undefined || tier === undefined) {
    throw new Error(`unknown bot: ${id}`);
  }
  return { personality, tier, id: `${personalityId}/${tierId}` };
}

/** Make a bot for one seat of one match. The same seed and seat always give the same play. */
export function createBot(data: BotsData, botId: string, seed: number, slot: number): Bot {
  const { personality, tier, id } = findBot(data, botId);
  const rng = rngSeed(seed, BOT_STREAM + slot);
  let plannedRound = -1;
  let target = 0;
  let why = 'waiting';
  let chaosMask = 0;
  let level = 0;
  let settledTicks = 0;

  function plan(view: SlotView): void {
    const read = readView(view);
    const round = planRound(view, personality, rng);
    const noiseSpan = percent(round.target, tier.targetNoisePct);
    const noise = rngBelow(rng, 2 * noiseSpan + 1) - noiseSpan;
    // a plan of nothing stays nothing: sitting a round out is a choice, not a misjudged pour
    const units = round.target <= 0 ? 0 : clamp(round.target + noise, 1, read.most);
    target = Math.trunc(units / view.levelUnits);
    why = round.why;
    plannedRound = view.round;
    level = 0;
    settledTicks = 0;
  }

  function act(view: SlotView): number {
    if (personality.style === 'chaos') {
      if (rngBelow(rng, CHAOS_CHANGE_ODDS) === 0) {
        chaosMask = rngBelow(rng, VALID_BITS + 1);
      }
      return chaosMask;
    }
    if (view.phase !== 'pour' || view.me.locked === 1) {
      return 0;
    }
    if (plannedRound !== view.round) {
      plan(view);
    }
    if (level !== target) {
      const stepSize = Math.min(tier.dragMlPerTick, Math.abs(target - level));
      level += target > level ? stepSize : -stepSize;
      return makeMask(level);
    }
    settledTicks += 1;
    return makeMask(level, settledTicks > tier.thinkTicks ? LOCK : 0);
  }

  return {
    id,
    act,
    intent: () => `${id}: ${why}, aiming for ${target} ml`,
  };
}
