// A referee that lives in the browser: the authority for play against a bot and for two players
// passing one device. The same Authority class referees rooms on the server.
import { createBot, type Bot, type BotsData } from '../ai/bot.ts';
import { Authority, type InputChange, type SeatSpec } from '../net/authority.ts';
import { serializeLog } from '../net/log.ts';
import type { Referee, RefereeNotice, SeatUpdate } from '../net/referee.ts';
import type { World } from '../sim/world.ts';
import { saveReport } from './logs.ts';

export interface LocalOptions {
  world: World;
  botsData: BotsData;
  /** The bot in seat 1 as `personality/tier`, or null for two people. */
  bot: string | null;
  pid: string;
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

  constructor(options: LocalOptions) {
    this.options = options;
    this.world = options.world;
    this.seats = options.bot === null ? [0, 1] : [0];
    this.authority = this.newMatch();
  }

  next(): Promise<Record<number, SeatUpdate>> {
    const result = this.started ? this.authority.resolve() : this.authority.takeResult();
    this.started = true;
    const updates: Record<number, SeatUpdate> = {};
    for (const slot of this.seats) {
      updates[slot] = { events: result.events[slot], view: this.authority.view(slot) };
    }
    return Promise.resolve(updates);
  }

  submit(slot: number, changes: InputChange[]): void {
    this.authority.submit(slot, changes);
  }

  report(slot: number): void {
    this.authority.marker('report', slot);
    saveReport(serializeLog(this.authority.log));
  }

  rematch(): void {
    this.authority = this.newMatch();
    this.started = false;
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

  private newMatch(): Authority {
    const seed = randomSeed();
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
