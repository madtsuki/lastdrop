// Bots are players: a bot reads its seat's view and returns an input mask, the same mask a
// person's drag makes. It never sees the other flask or the other cup during a pour. A bot plans
// a target when a round opens, misjudges it a little by its skill tier, drags its cup there at a
// hand's speed, looks at it, and sets down.
//
// A plan that only followed what the bot has been shown could be read and topped by a drop every
// round. So each personality is a leaning, not a rule: margins are drawn, the size of a pour
// wobbles, and now and then a bot does the thing it is known not to do. All of it comes from the
// bot's own seeded stream, so a match still replays.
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
  /** How far, in percent either way, a planned pour is stretched or shrunk. */
  wobblePct: number;
  /** Percent of rounds played against type: a saver pours big, a spender sits out. */
  bluffPct: number;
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
  /** An upper bound on the other flask: its start minus every shown pour, each rounded to the grain. */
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

/** A margin over a read of the other seat: anything from nothing to twice the personality's. */
function margin(read: Read, personality: Personality, rng: Rng): number {
  return rngBelow(rng, 2 * personality.marginGrains * read.grain + 1);
}

/** Everything the other seat could still put in one cup, plus a margin. */
function denyAll(read: Read, personality: Personality, rng: Rng): number {
  return Math.min(read.oppFlaskGuess, read.most) + margin(read, personality, rng);
}

function planMiser(read: Read, personality: Personality, rng: Rng): Plan {
  const budget = percent(read.fairShare, personality.sharePct);
  if (read.oppLast < 0) {
    return { target: budget, why: 'open under my share' };
  }
  const justOver = read.oppLast + margin(read, personality, rng);
  return { target: Math.min(budget, justOver), why: 'spend as little as wins' };
}

function planShark(read: Read, personality: Personality, rng: Rng): Plan {
  if (read.oppRecent < 0) {
    return { target: read.fairShare, why: 'open at my share' };
  }
  const chase = read.oppRecent + margin(read, personality, rng);
  return {
    target: Math.min(chase, percent(read.fairShare, personality.capPct)),
    why: 'beat their recent pour',
  };
}

function planCloser(read: Read, personality: Personality, rng: Rng): Plan {
  if (read.oppNeed === 1) {
    return { target: denyAll(read, personality, rng), why: 'deny their last round' };
  }
  if (read.need === 1) {
    // most of it, not always all of it: a known all-in is a round the other seat can skip
    return {
      target: percent(read.most, 70 + rngBelow(rng, 31)),
      why: 'nearly everything on my last round',
    };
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

function planWarden(view: SlotView, read: Read, personality: Personality, rng: Rng): Plan {
  if (read.oppNeed === 1) {
    // a door held with everything every time is a door the other seat learns to walk away from
    const hold = percent(denyAll(read, personality, rng), 55 + rngBelow(rng, 46));
    return { target: hold, why: 'hold the door' };
  }
  if (view.opp.wins > view.me.wins && read.oppRecent >= 0) {
    const answer = read.oppRecent + margin(read, personality, rng);
    return {
      target: Math.min(answer, percent(read.fairShare, personality.capPct)),
      why: 'answer their lead',
    };
  }
  return { target: rngBelow(rng, 3) * read.grain, why: 'a token pour while level' };
}

function planMagpie(view: SlotView, read: Read, personality: Personality, rng: Rng): Plan {
  const over = margin(read, personality, rng);
  const cap = percent(read.fairShare, personality.capPct);
  if (read.oppFlaskGuess < percent(view.me.flask + view.me.cup, 60)) {
    const theirShare = Math.trunc(read.oppFlaskGuess / read.oppNeed);
    return { target: Math.min(theirShare + over, cap), why: 'they are running low' };
  }
  if (read.oppLast >= 0 && read.oppLast < read.fairShare) {
    return { target: Math.min(read.oppLast + over, cap), why: 'a cheap round is on offer' };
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
      return planMiser(read, personality, rng);
    case 'shark':
      return planShark(read, personality, rng);
    case 'closer':
      return planCloser(read, personality, rng);
    case 'sprinter':
      return planSprinter(view, personality);
    case 'metronome':
      return planMetronome(view);
    case 'warden':
      return planWarden(view, read, personality, rng);
    case 'magpie':
      return planMagpie(view, read, personality, rng);
    case 'plunger':
      return planPlunger(read, personality, rng);
    case 'rookie':
      return planRookie(view, personality, rng);
    case 'chaos':
      return { target: 0, why: 'random buttons' };
  }
}

/**
 * Take the edge off a plan so it cannot be read: now and then play against type, otherwise
 * stretch or shrink the pour. A round that decides the match is never thrown away.
 */
function unsettle(plan: Plan, read: Read, personality: Personality, rng: Rng): Plan {
  const roll = rngBelow(rng, 100);
  const stretch = 100 - personality.wobblePct + rngBelow(rng, 2 * personality.wobblePct + 1);
  const bluffSize = 110 + rngBelow(rng, 91);
  if (roll < personality.bluffPct && read.oppNeed > 1) {
    if (plan.target * 2 < read.fairShare) {
      return { target: percent(read.fairShare, bluffSize), why: 'against type: pour big' };
    }
    if (read.need > 1) {
      return { target: 0, why: 'against type: sit out' };
    }
  }
  return { target: percent(plan.target, stretch), why: plan.why };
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
    const round = unsettle(planRound(view, personality, rng), read, personality, rng);
    const noiseSpan = percent(round.target, tier.targetNoisePct);
    const noise = rngBelow(rng, 2 * noiseSpan + 1) - noiseSpan;
    // a plan of nothing stays nothing: sitting a round out is a choice, not a misjudged pour
    // Emptying the flask loses the match unless this round wins it, so a step stays behind.
    const decider = view.me.wins === view.table.winsToWin - 1;
    const most = Math.max(view.levelUnits, read.most - (decider ? 0 : view.levelUnits));
    const units = round.target <= 0 ? 0 : clamp(round.target + noise, view.levelUnits, most);
    target = Math.max(1, Math.trunc(units / view.levelUnits));
    if (round.target <= 0) {
      target = 0;
    }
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
