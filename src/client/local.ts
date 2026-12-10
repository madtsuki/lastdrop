// A referee that lives in the browser: the authority for play against a bot and for two players
// passing one device. The same Authority class referees rooms on the server.
import { createBot, type Bot, type BotsData } from '../ai/bot.ts';
import { Authority, type InputChange, type RoundResult, type SeatSpec } from '../net/authority.ts';
import { serializeLog } from '../net/log.ts';
import type { Referee, RefereeNotice, SeatUpdate } from '../net/referee.ts';
import type { World } from '../sim/world.ts';
import { saveReport } from './logs.ts';

/** The masks each seat handed in for one round; an empty list for a seat that had no turn. */
export type RoundInputs = [InputChange[], InputChange[]];

/**
 * Enough to get back to the start of the open round: a match is its seed and its inputs, so the
 * rounds already played are played again and the bot, seeded the same, pours the same.
 */
export interface ResumePoint {
  seed: number;
  rounds: RoundInputs[];
}

export interface LocalOptions {
  world: World;
  botsData: BotsData;
  /** The bot in seat 1 as `personality/tier`, or null for two people. */
  bot: string | null;
  pid: string;
  /** A match to pick up where it stopped. One that cannot be replayed is dropped for a new one. */
  resume?: ResumePoint;
  /** Called when the place to resume from moves: a round ends, a match starts or is over (null). */
  onProgress?: (point: ResumePoint | null) => void;
}

function randomSeed(): number {
  // the seed is chosen outside the sim and recorded in the header, so the match still replays
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export class LocalReferee implements Referee {
  readonly world: World;
  readonly seats: number[];
  onNotice: ((notice: RefereeNotice) => void) | null = null;
  private authority: Authority;
  private bot: Bot | null = null;
  private readonly options: LocalOptions;
  private started = false;
  private seed = 0;
  private rounds: RoundInputs[] = [];
  private open: RoundInputs = [[], []];

  constructor(options: LocalOptions) {
    this.options = options;
    this.world = options.world;
    this.seats = options.bot === null ? [0, 1] : [0];
    const resumed = options.resume === undefined ? null : this.restore(options.resume);
    this.authority = resumed ?? this.newMatch(randomSeed());
    this.publish();
  }

  next(): Promise<Record<number, SeatUpdate>> {
    const result = this.started ? this.playRound() : this.authority.takeResult();
    this.started = true;
    const updates: Record<number, SeatUpdate> = {};
    for (const slot of this.seats) {
      updates[slot] = { events: result.events[slot], view: this.authority.view(slot) };
    }
    return Promise.resolve(updates);
  }

  submit(slot: number, changes: InputChange[]): void {
    if (this.authority.submit(slot, changes).ok) {
      this.open[slot] = changes;
    }
  }

  report(slot: number): void {
    this.authority.marker('report', slot);
    saveReport(serializeLog(this.authority.log));
  }

  rematch(): void {
    this.authority = this.newMatch(randomSeed());
    this.started = false;
    this.publish();
  }

  log(): string | null {
    return this.authority.over ? serializeLog(this.authority.log) : null;
  }

  debug(): string {
    const intent = this.bot === null ? '' : `  bot ${this.bot.intent()}`;
    return `tick ${this.authority.tick}  hash ${this.authority.stateHash}${intent}`;
  }

  close(): void {
    this.onNotice = null;
  }

  private playRound(): RoundResult {
    const result = this.authority.resolve();
    this.rounds.push(this.open);
    this.open = [[], []];
    this.publish();
    return result;
  }

  /** Tell the page where a refresh would land: the start of the open round, or nowhere. */
  private publish(): void {
    const point = this.authority.over ? null : { seed: this.seed, rounds: [...this.rounds] };
    this.options.onProgress?.(point);
  }

  /** Play a saved match up to its open round, or null when its inputs do not replay. */
  private restore(point: ResumePoint): Authority | null {
    const authority = this.newMatch(point.seed);
    for (const round of point.rounds) {
      for (const slot of this.seats) {
        if (authority.needs(slot) && !authority.submit(slot, round[slot]).ok) {
          return null;
        }
      }
      if (!authority.ready()) {
        return null;
      }
      authority.resolve();
    }
    if (authority.over) {
      return null;
    }
    this.rounds = [...point.rounds];
    return authority;
  }

  private newMatch(seed: number): Authority {
    this.seed = seed;
    this.rounds = [];
    this.open = [[], []];
    const first: SeatSpec = { kind: 'human', pid: this.options.pid };
    let second: SeatSpec = { kind: 'human' };
    this.bot = null;
    if (this.options.bot !== null) {
      const bot = createBot(this.options.botsData, this.options.bot, seed, 1);
      this.bot = bot;
      second = { kind: 'bot', bot: bot.id, driver: bot.act };
    }
    return new Authority({ world: this.world, seed, transport: 'local', seats: [first, second] });
  }
}
