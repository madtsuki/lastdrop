// The client's side of an online room: a referee whose authority is on the server. The socket
// carries this seat's own view and this seat's own masks, and nothing about the other seat.
import type { SlotView } from '../sim/observe.ts';
import type { World } from '../sim/world.ts';
import { SIM_VERSION } from '../version.ts';
import type { InputChange } from './authority.ts';
import {
  SOCKET_PATH,
  type ClientMessage,
  type ServerErrorCode,
  type ServerMessage,
} from './protocol.ts';
import type { Referee, RefereeNotice, SeatUpdate } from './referee.ts';

export interface RoomInfo {
  code: string;
  slot: number;
  table: string;
}

export type OnlineFailure = ServerErrorCode | 'connection';

type RoundMessage = Extract<ServerMessage, { t: 'open' | 'end' }>;

/** The WebSocket address of the room server this page came from. */
export function defaultSocketUrl(location: { protocol: string; host: string }): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}${SOCKET_PATH}`;
}

export class OnlineRoom {
  onNotice: ((notice: RefereeNotice) => void) | null = null;
  /** Called when the server refuses something or the socket closes. */
  onFailure: ((failure: OnlineFailure) => void) | null = null;
  info: RoomInfo | null = null;
  private socket: WebSocket | null = null;
  private readonly queue: RoundMessage[] = [];
  private waiter: ((message: RoundMessage) => void) | null = null;
  private lastLog: string | null = null;
  private lastView: SlotView | null = null;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly pid: string,
    private readonly tuningHash: string,
  ) {}

  /** Open the socket and create or join a room. Resolves with the room once seated. */
  enter(request: { table: string } | { code: string }): Promise<RoomInfo> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url);
      this.socket = socket;
      let seated = false;
      socket.addEventListener('open', () => {
        const common = { pid: this.pid, sim: SIM_VERSION, tuning: this.tuningHash };
        this.send(
          'code' in request
            ? { t: 'join', code: request.code, ...common }
            : { t: 'create', table: request.table, ...common },
        );
      });
      socket.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage;
        if (message.t === 'room') {
          seated = true;
          this.info = { code: message.code, slot: message.slot, table: message.table };
          resolve(this.info);
          return;
        }
        if (message.t === 'error' && !seated) {
          reject(new Error(message.code));
          return;
        }
        this.handle(message);
      });
      socket.addEventListener('close', () => {
        if (!seated) {
          reject(new Error('connection'));
          return;
        }
        if (!this.closed) {
          this.onFailure?.('connection');
        }
      });
    });
  }

  /** The next round or the end of the match, in the order the server sent them. */
  nextRound(): Promise<RoundMessage> {
    const queued = this.queue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    return new Promise((resolve) => {
      this.waiter = resolve;
    });
  }

  send(message: ClientMessage): void {
    if (this.socket !== null && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  get log(): string | null {
    return this.lastLog;
  }

  get tick(): number {
    return this.lastView?.tick ?? 0;
  }

  close(): void {
    this.closed = true;
    this.socket?.close();
  }

  private handle(message: ServerMessage): void {
    if (message.t === 'open' || message.t === 'end') {
      this.lastView = message.view;
      this.lastLog = message.t === 'end' ? message.log : null;
      if (this.waiter !== null) {
        const waiter = this.waiter;
        this.waiter = null;
        waiter(message);
      } else {
        this.queue.push(message);
      }
    } else if (message.t === 'peer') {
      const notices = { left: 'rival_left', back: 'rival_back', rematch: 'rematch_asked' } as const;
      this.onNotice?.(notices[message.state]);
    } else if (message.t === 'error') {
      this.onFailure?.(message.code);
    }
  }
}

/** A referee backed by a room on the server. */
export class OnlineReferee implements Referee {
  readonly seats: number[];

  constructor(
    private readonly room: OnlineRoom,
    readonly world: World,
    slot: number,
  ) {
    this.seats = [slot];
  }

  get onNotice(): ((notice: RefereeNotice) => void) | null {
    return this.room.onNotice;
  }

  set onNotice(handler: ((notice: RefereeNotice) => void) | null) {
    this.room.onNotice = handler;
  }

  async next(): Promise<Record<number, SeatUpdate>> {
    const message = await this.room.nextRound();
    return { [this.seats[0]]: { events: message.events, view: message.view } };
  }

  submit(_slot: number, changes: InputChange[]): void {
    this.room.send({ t: 'pour', changes });
  }

  report(): void {
    this.room.send({ t: 'report' });
  }

  rematch(): void {
    this.room.send({ t: 'rematch' });
  }

  log(): string | null {
    return this.room.log;
  }

  debug(): string {
    return `tick ${this.room.tick}  room ${this.room.info?.code ?? ''}  seat ${this.seats[0]}`;
  }

  close(): void {
    this.room.close();
  }
}
