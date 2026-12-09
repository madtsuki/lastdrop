// The room server. It referees online matches: each room has one Authority, which holds the only
// full simulation and the canonical log. A client only ever receives its own seat's view, so
// neither player's browser holds the other's flask or cup. Run: npm run server
//
// Trust model (docs/GDD.md §11): anyone may connect; nobody is trusted. Every frame is checked
// against a schema, every tick a client sends is bounded by the authority, and a handler that
// throws drops the frame, not the process.
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import sirv from 'sirv';
import { WebSocketServer, type WebSocket } from 'ws';
import tuningJson from '../../data/tuning.json' with { type: 'json' };
import { Authority } from '../../src/net/authority.ts';
import { serializeLog } from '../../src/net/log.ts';
import { parseClientMessage } from '../../src/net/protocol-schema.ts';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SOCKET_PATH,
  type ClientMessage,
  type ServerErrorCode,
  type ServerMessage,
} from '../../src/net/protocol.ts';
import { buildWorld, tuningHash, type Tuning } from '../../src/sim/world.ts';
import { SIM_VERSION } from '../../src/version.ts';
import { loadConfig, type ServerConfig } from './config.ts';

const tuning: Tuning = tuningJson;
const MAX_FRAME_BYTES = 64 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Seat {
  pid: string;
  socket: WebSocket | null;
  wantsRematch: boolean;
}

interface Room {
  code: string;
  table: string;
  seats: [Seat | null, Seat | null];
  authority: Authority | null;
  matchNumber: number;
  deadline: NodeJS.Timeout | null;
  emptyTimer: NodeJS.Timeout | null;
}

interface Connection {
  socket: WebSocket;
  address: string;
  room: Room | null;
  slot: number;
  alive: boolean;
}

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

function send(socket: WebSocket | null, message: ServerMessage): void {
  if (socket !== null && socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function clientAddress(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = request.headers['x-forwarded-for'];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
    if (first !== undefined && first !== '') {
      return first;
    }
  }
  return request.socket.remoteAddress ?? 'unknown';
}

/** Delete saved logs older than the retention period. */
function pruneLogs(logDir: string, retentionDays: number): void {
  for (const folder of ['matches', 'reports']) {
    const directory = path.join(logDir, folder);
    if (!existsSync(directory)) {
      continue;
    }
    for (const name of readdirSync(directory)) {
      const file = path.join(directory, name);
      if (Date.now() - statSync(file).mtimeMs > retentionDays * DAY_MS) {
        unlinkSync(file);
      }
    }
  }
}

/** Start the room server. Resolves once it is listening. */
export function startServer(config: ServerConfig = loadConfig()): Promise<RunningServer> {
  const rooms = new Map<string, Room>();
  const connections = new Set<Connection>();
  const messageLimiter = new RateLimiterMemory({ points: 60, duration: 10 });
  const joinLimiter = new RateLimiterMemory({ points: 30, duration: 60 });
  const reportLimiter = new RateLimiterMemory({ points: 3, duration: 60 });
  const serverTuningHash = tuningHash(tuning);

  const serveStatic =
    config.staticDir !== '' && existsSync(config.staticDir)
      ? sirv(config.staticDir, { single: true })
      : null;
  const http: Server = createServer((request, response) => {
    if (request.url === '/healthz') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true, rooms: rooms.size, connections: connections.size }));
      return;
    }
    if (serveStatic !== null) {
      serveStatic(request, response, () => {
        response.writeHead(404);
        response.end();
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const sockets = new WebSocketServer({
    server: http,
    path: SOCKET_PATH,
    maxPayload: MAX_FRAME_BYTES,
  });

  function saveLog(folder: string, name: string, room: Room): void {
    if (room.authority === null) {
      return;
    }
    const directory = path.join(config.logDir, folder);
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, name), gzipSync(serializeLog(room.authority.log)));
  }

  function clearDeadline(room: Room): void {
    if (room.deadline !== null) {
      clearTimeout(room.deadline);
      room.deadline = null;
    }
  }

  function roundAllowanceMs(room: Room): number {
    const world = room.authority?.world;
    const windowMs = world === undefined ? 0 : (world.pourWindowTicks * 1000) / world.tickHz;
    return windowMs + config.roundExtraMs;
  }

  /** Arm the round's deadline: shorter when a seat that still owes a pour has no connection. */
  function armDeadline(room: Room): void {
    clearDeadline(room);
    const authority = room.authority;
    if (authority === null || authority.over) {
      return;
    }
    const someoneGone = room.seats.some(
      (seat, slot) => authority.needs(slot) && (seat === null || seat.socket === null),
    );
    const wait = someoneGone ? config.leaverGraceMs : roundAllowanceMs(room);
    room.deadline = setTimeout(() => onDeadline(room), wait);
  }

  /** A seat that has not poured by the deadline pours nothing: the match never waits forever. */
  function onDeadline(room: Room): void {
    room.deadline = null;
    const authority = room.authority;
    if (authority === null || authority.over) {
      return;
    }
    for (let slot = 0; slot < 2; slot++) {
      if (authority.needs(slot)) {
        authority.marker('timeout', slot);
        authority.submit(slot, []);
      }
    }
    resolveRound(room);
  }

  function sendOpen(room: Room, fresh: boolean, events: ReturnType<Authority['takeResult']>): void {
    const authority = room.authority;
    if (authority === null) {
      return;
    }
    for (let slot = 0; slot < 2; slot++) {
      send(room.seats[slot]?.socket ?? null, {
        t: 'open',
        fresh,
        events: events.events[slot],
        view: authority.view(slot),
        deadlineMs: roundAllowanceMs(room),
      });
    }
    armDeadline(room);
  }

  function resolveRound(room: Room): void {
    const authority = room.authority;
    if (authority === null || !authority.ready()) {
      return;
    }
    clearDeadline(room);
    const result = authority.resolve();
    if (!result.over) {
      sendOpen(room, false, result);
      return;
    }
    const log = serializeLog(authority.log);
    for (let slot = 0; slot < 2; slot++) {
      send(room.seats[slot]?.socket ?? null, {
        t: 'end',
        events: result.events[slot],
        view: authority.view(slot),
        log,
      });
    }
    saveLog('matches', `${room.code}-m${room.matchNumber}.ndjson.gz`, room);
  }

  function startMatch(room: Room): void {
    const [first, second] = room.seats;
    if (first === null || second === null) {
      return;
    }
    first.wantsRematch = false;
    second.wantsRematch = false;
    room.matchNumber += 1;
    room.authority = new Authority({
      world: buildWorld(tuning, room.table),
      seed: randomInt(0, 0x100000000),
      transport: 'server',
      seats: [
        { kind: 'human', pid: first.pid },
        { kind: 'human', pid: second.pid },
      ],
    });
    sendOpen(room, true, room.authority.takeResult());
  }

  function newRoomCode(): string {
    for (;;) {
      let code = '';
      for (let index = 0; index < ROOM_CODE_LENGTH; index++) {
        code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)];
      }
      if (!rooms.has(code)) {
        return code;
      }
    }
  }

  function refuse(connection: Connection, code: ServerErrorCode): void {
    send(connection.socket, { t: 'error', code });
  }

  function versionMatches(message: { sim: string; tuning: string }): boolean {
    return message.sim === SIM_VERSION && message.tuning === serverTuningHash;
  }

  function seatConnection(connection: Connection, room: Room, slot: number): void {
    connection.room = room;
    connection.slot = slot;
    if (room.emptyTimer !== null) {
      clearTimeout(room.emptyTimer);
      room.emptyTimer = null;
    }
    send(connection.socket, { t: 'room', code: room.code, slot, table: room.table });
  }

  async function onCreate(
    connection: Connection,
    message: ClientMessage & { t: 'create' },
  ): Promise<void> {
    await joinLimiter.consume(connection.address);
    if (!versionMatches(message)) {
      refuse(connection, 'version');
      return;
    }
    if (rooms.size >= config.maxRooms || !Object.hasOwn(tuning.tables, message.table)) {
      refuse(connection, rooms.size >= config.maxRooms ? 'busy' : 'bad_message');
      return;
    }
    const room: Room = {
      code: newRoomCode(),
      table: message.table,
      seats: [{ pid: message.pid, socket: connection.socket, wantsRematch: false }, null],
      authority: null,
      matchNumber: 0,
      deadline: null,
      emptyTimer: null,
    };
    rooms.set(room.code, room);
    seatConnection(connection, room, 0);
  }

  /** Put a returning player back in their seat and show them where the match stands. */
  function resume(connection: Connection, room: Room, slot: number): void {
    const seat = room.seats[slot];
    if (seat === null) {
      return;
    }
    seat.socket?.close();
    seat.socket = connection.socket;
    seatConnection(connection, room, slot);
    send(room.seats[1 - slot]?.socket ?? null, { t: 'peer', state: 'back' });
    const authority = room.authority;
    if (authority === null) {
      return;
    }
    if (authority.over) {
      send(connection.socket, {
        t: 'end',
        events: [],
        view: authority.view(slot),
        log: serializeLog(authority.log),
      });
      return;
    }
    if (authority.needs(slot)) {
      send(connection.socket, {
        t: 'open',
        fresh: true,
        events: [],
        view: authority.view(slot),
        deadlineMs: roundAllowanceMs(room),
      });
      armDeadline(room);
    }
  }

  async function onJoin(
    connection: Connection,
    message: ClientMessage & { t: 'join' },
  ): Promise<void> {
    await joinLimiter.consume(connection.address);
    if (!versionMatches(message)) {
      refuse(connection, 'version');
      return;
    }
    const room = rooms.get(message.code.toUpperCase());
    if (room === undefined) {
      refuse(connection, 'no_room');
      return;
    }
    const returning = room.seats.findIndex((seat) => seat !== null && seat.pid === message.pid);
    if (returning >= 0) {
      resume(connection, room, returning);
      return;
    }
    if (room.seats[1] !== null) {
      refuse(connection, 'room_full');
      return;
    }
    room.seats[1] = { pid: message.pid, socket: connection.socket, wantsRematch: false };
    seatConnection(connection, room, 1);
    startMatch(room);
  }

  async function onReport(
    connection: Connection,
    room: Room,
    note: string | undefined,
  ): Promise<void> {
    // a report writes to disk, so it has its own, tighter limit
    await reportLimiter.consume(connection.address);
    const authority = room.authority;
    if (authority === null) {
      return;
    }
    authority.marker('report', connection.slot, note);
    saveLog('reports', `${room.code}-m${room.matchNumber}-t${authority.tick}.ndjson.gz`, room);
  }

  function onRematch(connection: Connection, room: Room): void {
    const seat = room.seats[connection.slot];
    if (seat === null || room.authority === null || !room.authority.over) {
      return;
    }
    seat.wantsRematch = true;
    const other = room.seats[1 - connection.slot];
    if (other !== null && other.wantsRematch) {
      startMatch(room);
      return;
    }
    send(other?.socket ?? null, { t: 'peer', state: 'rematch' });
  }

  async function onMessage(connection: Connection, text: string): Promise<void> {
    await messageLimiter.consume(connection.address);
    const message = parseClientMessage(text);
    if (message === null) {
      refuse(connection, 'bad_message');
      return;
    }
    if (message.t === 'create' || message.t === 'join') {
      if (connection.room !== null) {
        refuse(connection, 'bad_message');
        return;
      }
      await (message.t === 'create' ? onCreate(connection, message) : onJoin(connection, message));
      return;
    }
    const room = connection.room;
    if (room === null) {
      refuse(connection, 'bad_message');
      return;
    }
    if (message.t === 'pour') {
      const outcome = room.authority?.submit(connection.slot, message.changes);
      if (outcome === undefined || !outcome.ok) {
        refuse(connection, 'bad_message');
        return;
      }
      resolveRound(room);
    } else if (message.t === 'report') {
      await onReport(connection, room, message.note);
    } else {
      onRematch(connection, room);
    }
  }

  function onClose(connection: Connection): void {
    connections.delete(connection);
    const room = connection.room;
    if (room === null) {
      return;
    }
    const seat = room.seats[connection.slot];
    if (seat === null || seat.socket !== connection.socket) {
      return;
    }
    seat.socket = null;
    send(room.seats[1 - connection.slot]?.socket ?? null, { t: 'peer', state: 'left' });
    armDeadline(room);
    const nobodyHere = room.seats.every((entry) => entry === null || entry.socket === null);
    if (nobodyHere) {
      room.emptyTimer = setTimeout(() => {
        clearDeadline(room);
        rooms.delete(room.code);
      }, config.emptyRoomMs);
    }
  }

  sockets.on('connection', (socket, request) => {
    if (connections.size >= config.maxConnections) {
      send(socket, { t: 'error', code: 'busy' });
      socket.close();
      return;
    }
    const connection: Connection = {
      socket,
      address: clientAddress(request, config.trustProxy),
      room: null,
      slot: -1,
      alive: true,
    };
    connections.add(connection);
    socket.on('error', () => socket.terminate());
    socket.on('pong', () => {
      connection.alive = true;
    });
    socket.on('close', () => onClose(connection));
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        refuse(connection, 'bad_message');
        return;
      }
      // no handler failure may end the process: a rate-limit rejection or a bug drops the frame
      onMessage(connection, data.toString()).catch((error: unknown) => {
        const limited = error !== null && typeof error === 'object' && 'msBeforeNext' in error;
        refuse(connection, limited ? 'rate' : 'bad_message');
        if (!limited) {
          console.error('handler error:', error instanceof Error ? error.message : 'unknown');
        }
      });
    });
  });
  sockets.on('error', () => undefined);
  http.on('clientError', (_error, socket) => socket.destroy());

  const heartbeat = setInterval(() => {
    for (const connection of connections) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      connection.socket.ping();
    }
  }, config.heartbeatMs);
  const pruner = setInterval(() => pruneLogs(config.logDir, config.logRetentionDays), DAY_MS);
  pruneLogs(config.logDir, config.logRetentionDays);

  function close(): Promise<void> {
    clearInterval(heartbeat);
    clearInterval(pruner);
    for (const room of rooms.values()) {
      clearDeadline(room);
      if (room.emptyTimer !== null) {
        clearTimeout(room.emptyTimer);
      }
    }
    rooms.clear();
    for (const connection of connections) {
      connection.socket.terminate();
    }
    return new Promise((resolve) => {
      sockets.close(() => http.close(() => resolve()));
    });
  }

  return new Promise((resolve) => {
    http.listen(config.port, () => {
      const address = http.address();
      const port = address !== null && typeof address === 'object' ? address.port : config.port;
      resolve({ port, close });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  void startServer().then((server) => {
    console.log(`lastdrop room server on :${server.port}`);
    process.on('SIGTERM', () => {
      void server.close().then(() => process.exit(0));
    });
  });
}
