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

/** Refusals that end the session. `rate` and `bad_message` cost one frame, not the room. */
const FATAL: ReadonlySet<ServerErrorCode> = new Set([
  'no_room',
  'room_full',
  'version',
  'busy',
  'challenge',
]);

/** Waits between tries to get back into the room: about fifteen seconds in all. */
const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 4000, 4000];

type Entry = { table: string; challenge?: string } | { code: string };

export class OnlineRoom {
  onNotice: ((notice: RefereeNotice) => void) | null = null;
  /** Called when the room is lost for good: a refusal that ends it, or no way back in. */
  onFailure: ((failure: OnlineFailure) => void) | null = null;
  info: RoomInfo | null = null;
  private socket: WebSocket | null = null;
  private readonly queue: RoundMessage[] = [];
  private waiter: ((message: RoundMessage) => void) | null = null;
  private lastLog: string | null = null;
  private lastView: SlotView | null = null;
  /** The pour sent for the open round, kept so it can be sent again after a reconnect. */
  private sentPour: Extract<ClientMessage, { t: 'pour' }> | null = null;
  /** True from getting a seat back until the server has said where the match stands. */
  private resuming = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly pid: string,
    private readonly tuningHash: string,
    private readonly delays: readonly number[] = RECONNECT_DELAYS_MS,
  ) {}

  /** Open the socket and create or join a room. Resolves with the room once seated. */
  enter(request: Entry): Promise<RoomInfo> {
    return new Promise((resolve, reject) => {
      this.connect(request, resolve, (failure) => reject(new Error(failure)));
    });
  }

  /** The next round or the end of the match, in the order the server sent them. */
  nextRound(): Promise<RoundMessage> {
    const queued = this.queue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    // a waiter outlives a dropped connection: the round it is waiting for arrives on the next one
    return new Promise((resolve) => {
      this.waiter = resolve;
    });
  }

  send(message: ClientMessage): void {
    if (message.t === 'pour') {
      this.sentPour = message;
    }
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

  /** The round the server last opened for this seat. */
  get round(): number {
    return this.lastView?.round ?? 0;
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
    }
    this.socket?.close();
  }

  /**
   * Open a socket and take a seat. `seated` and `refused` are for the first entry; a reconnect
   * passes neither and reports through notices and `onFailure`.
   */
  private connect(
    request: Entry,
    seated: ((info: RoomInfo) => void) | null,
    refused: ((failure: OnlineFailure) => void) | null,
  ): void {
    const socket = new WebSocket(this.url);
    this.socket = socket;
    let inSeat = false;
    socket.addEventListener('open', () => {
      const common = { pid: this.pid, sim: SIM_VERSION, tuning: this.tuningHash };
      socket.send(
        JSON.stringify(
          'code' in request
            ? { t: 'join', code: request.code, ...common }
            : { t: 'create', table: request.table, challenge: request.challenge, ...common },
        ),
      );
    });
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as ServerMessage;
      if (message.t === 'room') {
        inSeat = true;
        this.info = { code: message.code, slot: message.slot, table: message.table };
        if (seated !== null) {
          seated(this.info);
        } else {
          this.attempt = 0;
          this.resuming = true;
          this.onNotice?.('reconnected');
        }
        return;
      }
      if (message.t === 'error' && !inSeat && FATAL.has(message.code)) {
        // refused at the door: there is no seat to come back to
        this.closed = true;
        socket.close();
        (refused ?? this.onFailure)?.(message.code);
        return;
      }
      this.handle(message);
    });
    // Browsers follow a failed connection with `close`; some runtimes send only `error`. Either
    // one means this socket is gone, and it is acted on once.
    let gone = false;
    const dropped = (): void => {
      if (gone || this.closed || socket !== this.socket) {
        return;
      }
      gone = true;
      if (this.info === null) {
        refused?.('connection');
        return;
      }
      this.reconnect();
    };
    socket.addEventListener('close', dropped);
    socket.addEventListener('error', dropped);
  }

  /** The connection dropped after this device had a seat: try to take the seat back. */
  private reconnect(): void {
    const code = this.info?.code;
    if (code === undefined || this.attempt >= this.delays.length) {
      this.closed = true;
      this.onFailure?.('connection');
      return;
    }
    if (this.attempt === 0) {
      this.onNotice?.('reconnecting');
    }
    const delay = this.delays[this.attempt];
    this.attempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.closed) {
        this.connect({ code }, null, null);
      }
    }, delay);
  }

  /**
   * After a reconnect the server says again where the match stands. If that is the round this
   * device was already shown, it is not a new round: the pour is still being made, or was made
   * and is sent again.
   */
  private repeated(message: RoundMessage): boolean {
    if (!this.resuming) {
      return false;
    }
    this.resuming = false;
    if (message.t === 'end') {
      return this.lastLog !== null;
    }
    if (this.lastLog !== null || message.view.round !== this.lastView?.round) {
      return false;
    }
    if (this.sentPour !== null && this.sentPour.round === message.view.round) {
      this.send(this.sentPour);
    }
    return true;
  }

  private handle(message: ServerMessage): void {
    if (message.t === 'open' || message.t === 'end') {
      if (this.repeated(message)) {
        return;
      }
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
    } else if (message.t === 'error' && FATAL.has(message.code)) {
      this.closed = true;
      this.socket?.close();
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
    this.room.send({ t: 'pour', round: this.room.round, changes });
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
