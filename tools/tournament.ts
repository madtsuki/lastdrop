// Bot tournaments and what they say about the balance targets. Every pairing is played from
// both seats on the same seeds, so a seat bias shows up as a side win rate, not as noise.
import { median } from 'simple-statistics';
import type { BotsData } from '../src/ai/bot.ts';
import type { Tuning } from '../src/sim/world.ts';
import { runBotMatch, type MatchResult } from './match.ts';

export interface TournamentOptions {
  tuning: Tuning;
  botsData: BotsData;
  table: string;
  /** Personality ids, without a tier. */
  roster: string[];
  tier: string;
  /** Matches per ordered pairing. */
  games: number;
  seed: number;
}

export interface BotRow {
  bot: string;
  matches: number;
  wins: number;
  winRate: number;
}

export interface TournamentReport {
  table: string;
  tier: string;
  matches: number;
  bots: BotRow[];
  side: { firstSeatWins: number; winRate: number; z: number };
  reasonShare: Record<string, number>;
  medianRounds: number;
  medianSeconds: number;
  comebackRate: number;
  firstRoundWinCorrelation: number;
  tieRoundShare: number;
  eventAverages: Record<string, number>;
}

export interface TargetLine {
  target: string;
  value: number;
  want: string;
  met: boolean;
  /** False when the sample is too small for the target to mean anything. */
  enoughData: boolean;
}

/** Play every ordered pairing of the roster `games` times and summarise. */
export function runTournament(options: TournamentOptions): TournamentReport {
  const results: MatchResult[] = [];
  const roster = options.roster;
  for (const first of options.roster) {
    for (const second of options.roster) {
      for (let game = 0; game < options.games; game++) {
        const bots: [string, string] = [`${first}/${options.tier}`, `${second}/${options.tier}`];
        // A v B and B v A share a seed for each game, so the seat is the only thing that changes
        const low = Math.min(roster.indexOf(first), roster.indexOf(second));
        const high = Math.max(roster.indexOf(first), roster.indexOf(second));
        const seed = options.seed + (low * roster.length + high) * options.games + game;
        results.push(runBotMatch(options.tuning, options.botsData, options.table, seed, bots));
      }
    }
  }
  return summarise(options, results);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function botRows(roster: string[], tier: string, results: MatchResult[]): BotRow[] {
  const rows = roster.map((id) => ({ bot: `${id}/${tier}`, matches: 0, wins: 0, winRate: 0 }));
  const byId = new Map(rows.map((row) => [row.bot, row]));
  for (const result of results) {
    // a bot against itself says nothing about which personality is stronger
    if (result.bots[0] === result.bots[1]) {
      continue;
    }
    result.bots.forEach((bot, slot) => {
      const row = byId.get(bot);
      if (row === undefined) {
        return;
      }
      row.matches += 1;
      if (result.winner === slot) {
        row.wins += 1;
      }
    });
  }
  for (const row of rows) {
    row.winRate = row.matches > 0 ? round3(row.wins / row.matches) : 0;
  }
  return rows.sort((left, right) => right.winRate - left.winRate);
}

function summarise(options: TournamentOptions, results: MatchResult[]): TournamentReport {
  const matches = results.length;
  const firstSeatWins = results.filter((result) => result.winner === 0).length;
  const sideRate = firstSeatWins / matches;
  const reasonShare: Record<string, number> = {};
  const eventTotals: Record<string, number> = {};
  let totalRounds = 0;
  let tieRounds = 0;
  let decidedFirst = 0;
  let firstTookMatch = 0;
  for (const result of results) {
    reasonShare[result.reason] = (reasonShare[result.reason] ?? 0) + 1;
    totalRounds += result.rounds;
    tieRounds += result.tieRounds;
    if (result.firstRoundWinner >= 0) {
      decidedFirst += 1;
      if (result.firstRoundWinner === result.winner) {
        firstTookMatch += 1;
      }
    }
    for (const [name, count] of Object.entries(result.eventCounts)) {
      eventTotals[name] = (eventTotals[name] ?? 0) + count;
    }
  }
  for (const reason of Object.keys(reasonShare)) {
    reasonShare[reason] = round3(reasonShare[reason] / matches);
  }
  const eventAverages: Record<string, number> = {};
  for (const [name, total] of Object.entries(eventTotals)) {
    eventAverages[name] = round3(total / matches);
  }
  return {
    table: options.table,
    tier: options.tier,
    matches,
    bots: botRows(options.roster, options.tier, results),
    side: {
      firstSeatWins,
      winRate: round3(sideRate),
      z: round3((sideRate - 0.5) / Math.sqrt(0.25 / matches)),
    },
    reasonShare,
    medianRounds: median(results.map((result) => result.rounds)),
    medianSeconds: round3(median(results.map((result) => result.ticks)) / options.tuning.tickHz),
    comebackRate: round3(results.filter((result) => result.comeback).length / matches),
    firstRoundWinCorrelation: decidedFirst > 0 ? round3(firstTookMatch / decidedFirst) : 0,
    tieRoundShare: totalRounds > 0 ? round3(tieRounds / totalRounds) : 0,
    eventAverages,
  };
}

export interface BalanceTargets {
  winReasonShare: Record<string, number[]>;
  medianRounds: Record<string, number[]>;
  comebackRate: { min: number };
  firstRoundWinCorrelation: { max: number };
  tieRoundShare: { max: number };
  bestBotWinRate: { max: number };
  sideWinRate: { maxZ: number; minMatches: number };
}

/** Each balance target against a report: the value, what was wanted, and whether it was met. */
export function checkTargets(report: TournamentReport, targets: BalanceTargets): TargetLine[] {
  const lines: TargetLine[] = [];
  const add = (target: string, value: number, low: number, high: number, enoughData = true) => {
    const want = `${Number.isFinite(low) ? low : ''}..${Number.isFinite(high) ? high : ''}`;
    lines.push({ target, value, want, met: value >= low && value <= high, enoughData });
  };
  for (const [reason, [low, high]] of Object.entries(targets.winReasonShare)) {
    add(`winReasonShare.${reason}`, report.reasonShare[reason] ?? 0, low, high);
  }
  const rounds = targets.medianRounds[report.table];
  if (rounds !== undefined) {
    add('medianRounds', report.medianRounds, rounds[0], rounds[1]);
  }
  add('comebackRate', report.comebackRate, targets.comebackRate.min, Infinity);
  add(
    'firstRoundWinCorrelation',
    report.firstRoundWinCorrelation,
    -Infinity,
    targets.firstRoundWinCorrelation.max,
  );
  add('tieRoundShare', report.tieRoundShare, -Infinity, targets.tieRoundShare.max);
  add('bestBotWinRate', report.bots[0]?.winRate ?? 0, -Infinity, targets.bestBotWinRate.max);
  add(
    'sideWinRate.z',
    Math.abs(report.side.z),
    -Infinity,
    targets.sideWinRate.maxZ,
    report.matches >= targets.sideWinRate.minMatches,
  );
  return lines;
}
