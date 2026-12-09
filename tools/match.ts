// One bot-versus-bot match at full speed, through the same authority people play through.
import { createBot, type BotsData } from '../src/ai/bot.ts';
import { Authority } from '../src/net/authority.ts';
import type { LogRecord, Transport } from '../src/net/log.ts';
import type { WinReason } from '../src/sim/sim.ts';
import { buildWorld, type Tuning } from '../src/sim/world.ts';

export interface MatchResult {
  seed: number;
  table: string;
  bots: [string, string];
  winner: number;
  reason: WinReason;
  rounds: number;
  ticks: number;
  tieRounds: number;
  /** The slot that took the first decided round, or -1 if every round tied. */
  firstRoundWinner: number;
  /** True when the winner was behind on rounds at some point. */
  comeback: boolean;
  /** How often each event happened. */
  eventCounts: Record<string, number>;
  log: readonly LogRecord[];
}

/** Hard stop on rounds, far above any table's cap. */
const ROUND_LIMIT = 1000;

function summarise(
  log: readonly LogRecord[],
): Pick<
  MatchResult,
  | 'tieRounds'
  | 'firstRoundWinner'
  | 'comeback'
  | 'eventCounts'
  | 'rounds'
  | 'winner'
  | 'reason'
  | 'ticks'
> {
  const eventCounts: Record<string, number> = {};
  const wins = [0, 0];
  const trailed = [false, false];
  let tieRounds = 0;
  let firstRoundWinner = -1;
  let rounds = 0;
  let winner = -1;
  let reason: WinReason = 'none';
  let ticks = 0;
  for (const record of log) {
    if (record.t === 'end') {
      winner = record.winner;
      reason = record.reason;
      ticks = record.tick;
    }
    if (record.t !== 'ev') {
      continue;
    }
    eventCounts[record.e] = (eventCounts[record.e] ?? 0) + 1;
    if (record.e !== 'reveal') {
      continue;
    }
    rounds = record.round;
    if (record.winner < 0) {
      tieRounds += 1;
      continue;
    }
    wins[record.winner] += 1;
    if (firstRoundWinner < 0) {
      firstRoundWinner = record.winner;
    }
    const loser = 1 - record.winner;
    if (wins[loser] < wins[record.winner]) {
      trailed[loser] = true;
    }
  }
  const comeback = winner >= 0 && trailed[winner];
  return { tieRounds, firstRoundWinner, comeback, eventCounts, rounds, winner, reason, ticks };
}

/** Play one match between two bots and return what happened, with its log. */
export function runBotMatch(
  tuning: Tuning,
  botsData: BotsData,
  table: string,
  seed: number,
  bots: [string, string],
  transport: Transport = 'tournament',
): MatchResult {
  const world = buildWorld(tuning, table);
  const first = createBot(botsData, bots[0], seed, 0);
  const second = createBot(botsData, bots[1], seed, 1);
  const authority = new Authority({
    world,
    seed,
    transport,
    seats: [
      { kind: 'bot', bot: first.id, driver: first.act },
      { kind: 'bot', bot: second.id, driver: second.act },
    ],
  });
  let guard = 0;
  while (!authority.over && guard < ROUND_LIMIT) {
    authority.resolve();
    guard += 1;
  }
  if (!authority.over) {
    throw new Error(`match did not end: table ${table} seed ${seed} bots ${bots.join(' v ')}`);
  }
  return {
    seed,
    table,
    bots: [first.id, second.id],
    log: authority.log,
    ...summarise(authority.log),
  };
}
