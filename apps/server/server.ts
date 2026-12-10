// The room server. It referees online matches: each room has one Authority, which holds the only
// full simulation and the canonical log. A client only ever receives its own seat's view, so
// neither player's browser holds the other's flask or cup. Run: npm run server
//
// Trust model (docs/GDD.md §11): anyone may connect; nobody is trusted. Every frame is checked
// against a schema, every tick a client sends is bounded by the authority, and a handler that
// throws drops the frame, not the process.
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { getRequestListener } from '@hono/node-server';
import type { Span } from '@opentelemetry/api';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { RateLimiterMemory } from 'rate-limiter-flexible';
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
import {
  createApp,
  createChallenge,
  createLogger,
  guestsOnly,
  headersOf,
  meter,
  startTelemetry,
  stopOnSignal,
  tracer,
  watchRuntime,
  type Challenge,
  type IdentityProvider,
} from './kit/index.ts';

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
  /** The span of the match in play, and when it started. */
  span: Span | null;
  matchStartedAt: number;
  deadline: NodeJS.Timeout | null;
  /** Wall-clock time the open round is zero-filled at, whoever is connected. Never extended. */
  roundEndsAt: number;
  emptyTimer: NodeJS.Timeout | null;
  /** When something last happened here, for clearing out rooms nobody is playing in. */
  touchedAt: number;
  /** The address that opened it, for the cap on rooms per address. Never logged or saved. */
  openedFrom: string;
}

interface Connection {
  socket: WebSocket;
  address: string;
  room: Room | null;
  slot: number;
  alive: boolean;
  /** The madtsuki account behind this socket, or null for a guest. */
  account: string | null;
  /** A number of its own, for the per-connection rate limit. */
  id: string;
  /** Rate-limit refusals so far. */
  strikes: number;
  /** Closes the socket if it has not taken a seat in time. */
  seatTimer: NodeJS.Timeout | null;
}

export interface RunningServer {
  port: number;
  close(): Promise<void>;
  /**
   * Stop taking new rooms and matches, wait up to `graceMs` for the matches in play to finish,
   * then close. What a deploy calls, so a restart does not cut a match short.
   */
  drain(graceMs: number): Promise<void>;
}

export interface ServerParts {
  /** Who is signed in. Guests only until madtsuki.com issues sessions. */
  identity?: IdentityProvider;
  /** The check that a person is opening a room. From the settings unless a test stands in. */
  challenge?: Challenge;
}

function send(socket: WebSocket | null, message: ServerMessage): void {
  if (socket !== null && socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function clientAddress(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = request.headers['x-forwarded-for'];
    // the proxy appends the address it saw; anything to the left of that came from the client
    const last = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded)
      ?.split(',')
      .at(-1)
      ?.trim();
    if (last !== undefined && last !== '') {
      return last;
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
export async function startServer(
  config: ServerConfig = loadConfig(),
  parts: ServerParts = {},
): Promise<RunningServer> {
  const identity = parts.identity ?? guestsOnly;
  // telemetry first: an instrument made before the SDK is registered records nothing
  const telemetry = await startTelemetry(config.kit);
  const root = await createLogger(config.kit);
  const log = root.child({ module: 'rooms' });
  const runtime = watchRuntime();
  const challenge = parts.challenge ?? createChallenge(config.kit, root);
  let draining = false;
  const rooms = new Map<string, Room>();
  const connections = new Set<Connection>();
  const messageLimiter = new RateLimiterMemory({
    points: config.addressMessagesPerTenSeconds,
    duration: 10,
  });
  const connectionLimiter = new RateLimiterMemory({
    points: config.messagesPerTenSeconds,
    duration: 10,
  });
  let connectionCount = 0;
  const joinLimiter = new RateLimiterMemory({ points: 30, duration: 60 });
  const reportLimiter = new RateLimiterMemory({ points: 3, duration: 60 });
  const serverTuningHash = tuningHash(tuning);

  // Attributes are small fixed sets (table, reason, code): never a room code or a player id, since
  // every distinct value is a new series.
  const matchesStarted = meter().createCounter('lastdrop.matches.started', { unit: '{match}' });
  const matchesFinished = meter().createCounter('lastdrop.matches.finished', { unit: '{match}' });
  const matchSeconds = meter().createHistogram('lastdrop.match.duration', { unit: 's' });
  const refusals = meter().createCounter('lastdrop.refusals', { unit: '{refusal}' });
  const roomGauge = meter().createObservableGauge('lastdrop.rooms', { unit: '{room}' });
  const connectionGauge = meter().createObservableGauge('lastdrop.connections', {
    unit: '{connection}',
  });
  const observeRooms = (result: { observe(value: number): void }): void =>
    result.observe(rooms.size);
  const observeConnections = (result: { observe(value: number): void }): void =>
    result.observe(connections.size);
  roomGauge.addCallback(observeRooms);
  connectionGauge.addCallback(observeConnections);

  const playing = (): number => {
    let count = 0;
    for (const room of rooms.values()) {
      count += room.authority !== null && !room.authority.over ? 1 : 0;
    }
    return count;
  };

  const app = createApp({
    config: config.kit,
    log: root,
    identity,
    challenge,
    runtime,
    staticDir: config.staticDir,
    frameAncestors: config.frameAncestors,
    notReady: () => (draining ? 'draining' : null),
    vars: () => ({ rooms: rooms.size, connections: connections.size, matchesInPlay: playing() }),
  });
  const http: Server = createServer(getRequestListener(app.fetch));
  const sockets = new WebSocketServer({
    server: http,
    path: SOCKET_PATH,
    maxPayload: MAX_FRAME_BYTES,
  });

  function saveLog(folder: string, name: string, room: Room): void {
    if (room.authority === null) {
      return;
    }
    // a full or read-only disk loses a log; it must never take the server down with it
    try {
      const directory = path.join(config.logDir, folder);
      mkdirSync(directory, { recursive: true });
      const unique = `${Date.now()}-${randomInt(0, 0x10000).toString(16)}-${name}`;
      writeFileSync(path.join(directory, unique), gzipSync(serializeLog(room.authority.log)));
    } catch (error) {
      log.error({ err: error, folder }, 'log not saved');
    }
  }

  /**
   * The log as a client gets it. A pid is what lets a player back into their seat, so the other
   * player is never sent it; a report's note stays on the server too.
   */
  function clientLog(authority: Authority): string {
    return serializeLog(
      authority.log.map((record) => {
        if (record.t === 'header') {
          return { ...record, players: record.players.map(({ pid: _pid, ...rest }) => rest) };
        }
        if (record.t === 'marker') {
          const { note: _note, ...rest } = record;
          return rest;
        }
        return record;
      }),
    );
  }

  function clearDeadline(room: Room): void {
    if (room.deadline !== null) {
      clearTimeout(room.deadline);
      room.deadline = null;
    }
  }

  function roundAllowanceMs(room: Room): number {
    if (config.roundAllowanceMs !== null) {
      return config.roundAllowanceMs;
    }
    const world = room.authority?.world;
    const windowMs = world === undefined ? 0 : (world.pourWindowTicks * 1000) / world.tickHz;
    return windowMs + config.roundExtraMs;
  }

  function absent(room: Room, slot: number): boolean {
    const seat = room.seats[slot];
    return seat === null || seat.socket === null;
  }

  /**
   * Arm the round's timer. The round has one end time, set when it opens and never moved, so
   * leaving and coming back buys nothing. A seat with no connection gets a shorter grace.
   */
  function armDeadline(room: Room): void {
    clearDeadline(room);
    const authority = room.authority;
    if (authority === null || authority.over) {
      return;
    }
    const untilEnd = Math.max(0, room.roundEndsAt - Date.now());
    const someoneGone = [0, 1].some((slot) => authority.needs(slot) && absent(room, slot));
    const wait = someoneGone ? Math.min(config.leaverGraceMs, untilEnd) : untilEnd;
    room.deadline = setTimeout(() => onDeadline(room), wait);
  }

  /**
   * A seat that has not poured in time pours nothing: the match never waits forever. Before the
   * round's own end, only a seat with no connection is filled in; a player who is still here
   * keeps the whole window.
   */
  function onDeadline(room: Room): void {
    room.deadline = null;
    const authority = room.authority;
    if (authority === null || authority.over) {
      return;
    }
    const roundOver = Date.now() >= room.roundEndsAt;
    for (let slot = 0; slot < 2; slot++) {
      if (authority.needs(slot) && (roundOver || absent(room, slot))) {
        authority.marker('timeout', slot);
        authority.submit(slot, []);
      }
    }
    if (authority.ready()) {
      resolveRound(room);
    } else {
      armDeadline(room);
    }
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
    room.roundEndsAt = Date.now() + roundAllowanceMs(room);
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
    const replay = clientLog(authority);
    for (let slot = 0; slot < 2; slot++) {
      send(room.seats[slot]?.socket ?? null, {
        t: 'end',
        events: result.events[slot],
        view: authority.view(slot),
        log: replay,
      });
    }
    saveLog('matches', `${room.code}-m${room.matchNumber}.ndjson.gz`, room);
    room.touchedAt = Date.now();
    const win = result.events[0].find((event) => event.e === 'win');
    const facts = { table: room.table, reason: win?.e === 'win' ? win.reason : 'unknown' };
    const seconds = (Date.now() - room.matchStartedAt) / 1000;
    matchesFinished.add(1, facts);
    matchSeconds.record(seconds, facts);
    room.span?.setAttributes({
      'lastdrop.reason': facts.reason,
      'lastdrop.rounds': authority.view(0).round,
    });
    room.span?.end();
    room.span = null;
    log.info({ ...facts, seconds: Math.round(seconds) }, 'match finished');
  }

  function startMatch(room: Room): void {
    const [first, second] = room.seats;
    if (first === null || second === null) {
      return;
    }
    first.wantsRematch = false;
    second.wantsRematch = false;
    room.matchNumber += 1;
    room.touchedAt = Date.now();
    room.matchStartedAt = room.touchedAt;
    room.span = tracer().startSpan('match', { attributes: { 'lastdrop.table': room.table } });
    matchesStarted.add(1, { table: room.table });
    log.info({ table: room.table, matchNumber: room.matchNumber }, 'match started');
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
    refusals.add(1, { code });
    send(connection.socket, { t: 'error', code });
  }

  function versionMatches(message: { sim: string; tuning: string }): boolean {
    return message.sim === SIM_VERSION && message.tuning === serverTuningHash;
  }

  function seatConnection(connection: Connection, room: Room, slot: number): void {
    connection.room = room;
    connection.slot = slot;
    room.touchedAt = Date.now();
    if (connection.seatTimer !== null) {
      clearTimeout(connection.seatTimer);
      connection.seatTimer = null;
    }
    if (room.emptyTimer !== null) {
      clearTimeout(room.emptyTimer);
      room.emptyTimer = null;
    }
    send(connection.socket, { t: 'room', code: room.code, slot, table: room.table });
  }

  function roomsOpenedFrom(address: string): number {
    let count = 0;
    for (const room of rooms.values()) {
      count += room.openedFrom === address ? 1 : 0;
    }
    return count;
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
    if (!(await challenge.passes(message.challenge))) {
      refuse(connection, 'challenge');
      return;
    }
    // the check above waited on the provider: the socket may have closed or taken a seat since
    if (connection.room !== null || connection.socket.readyState !== connection.socket.OPEN) {
      return;
    }
    // a server that is about to stop takes no new rooms: the player's retry lands on the next one
    const full = draining || rooms.size >= config.maxRooms;
    if (full || !Object.hasOwn(tuning.tables, message.table)) {
      refuse(connection, full ? 'busy' : 'bad_message');
      return;
    }
    // one address holds a few rooms at most, so it takes many addresses to fill the server
    if (roomsOpenedFrom(connection.address) >= config.maxRoomsPerAddress) {
      refuse(connection, 'rate');
      return;
    }
    const room: Room = {
      code: newRoomCode(),
      table: message.table,
      seats: [{ pid: message.pid, socket: connection.socket, wantsRematch: false }, null],
      authority: null,
      matchNumber: 0,
      span: null,
      matchStartedAt: 0,
      deadline: null,
      roundEndsAt: 0,
      emptyTimer: null,
      touchedAt: Date.now(),
      openedFrom: connection.address,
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
        log: clientLog(authority),
      });
      return;
    }
    if (authority.needs(slot)) {
      send(connection.socket, {
        t: 'open',
        fresh: true,
        events: [],
        view: authority.view(slot),
        deadlineMs: Math.max(0, room.roundEndsAt - Date.now()),
      });
    }
    armDeadline(room);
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
    room.touchedAt = Date.now();
    if (draining) {
      refuse(connection, 'busy');
      return;
    }
    if (room.matchNumber >= config.maxMatchesPerRoom) {
      refuse(connection, 'rate');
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
    await connectionLimiter.consume(connection.id);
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
      const authority = room.authority;
      // masks for a round that has already been played (a late or repeated frame) are refused,
      // so they can never be taken for the round now open
      const current = authority !== null && authority.view(connection.slot).round === message.round;
      const outcome = current ? authority.submit(connection.slot, message.changes) : undefined;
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
    if (connection.seatTimer !== null) {
      clearTimeout(connection.seatTimer);
    }
    void connectionLimiter.delete(connection.id);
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
    const address = clientAddress(request, config.trustProxy);
    let fromAddress = 0;
    for (const other of connections) {
      fromAddress += other.address === address ? 1 : 0;
    }
    if (
      connections.size >= config.maxConnections ||
      fromAddress >= config.maxConnectionsPerAddress
    ) {
      send(socket, { t: 'error', code: 'busy' });
      socket.close();
      return;
    }
    const connection: Connection = {
      socket,
      address,
      room: null,
      slot: -1,
      alive: true,
      account: null,
      id: String((connectionCount += 1)),
      strikes: 0,
      // a socket that never takes a seat is holding a place someone else could use
      seatTimer: setTimeout(() => socket.close(1008), config.unseatedMs),
    };
    connections.add(connection);
    // a guest plays at once; an account, when there is one, is attached as soon as it is known
    void identity.identify(headersOf(request)).then(
      (who) => {
        connection.account = who?.id ?? null;
      },
      () => undefined,
    );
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
        if (limited) {
          connection.strikes += 1;
          if (connection.strikes >= config.rateStrikes) {
            socket.close(1008);
          }
        }
        if (!limited) {
          log.error({ err: error }, 'handler threw');
        }
      });
    });
  });
  sockets.on('error', () => undefined);
  http.on('clientError', (_error, socket) => socket.destroy());

  /** Remove rooms where no match is being played and nothing has happened for a while. */
  function sweepRooms(): void {
    const now = Date.now();
    for (const room of rooms.values()) {
      const playing = room.authority !== null && !room.authority.over;
      if (playing || now - room.touchedAt < config.idleRoomMs) {
        continue;
      }
      clearDeadline(room);
      if (room.emptyTimer !== null) {
        clearTimeout(room.emptyTimer);
      }
      rooms.delete(room.code);
      for (const seat of room.seats) {
        seat?.socket?.close(1000);
      }
    }
  }

  const heartbeat = setInterval(() => {
    for (const connection of connections) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      connection.socket.ping();
    }
    sweepRooms();
  }, config.heartbeatMs);
  const prune = (): void => {
    try {
      pruneLogs(config.logDir, config.logRetentionDays);
    } catch (error) {
      log.error({ err: error }, 'logs not pruned');
    }
  };
  const pruner = setInterval(prune, DAY_MS);
  prune();

  function close(): Promise<void> {
    clearInterval(heartbeat);
    clearInterval(pruner);
    for (const room of rooms.values()) {
      clearDeadline(room);
      if (room.emptyTimer !== null) {
        clearTimeout(room.emptyTimer);
      }
      room.span?.end();
    }
    rooms.clear();
    for (const connection of connections) {
      if (connection.seatTimer !== null) {
        clearTimeout(connection.seatTimer);
      }
      connection.socket.terminate();
    }
    roomGauge.removeCallback(observeRooms);
    connectionGauge.removeCallback(observeConnections);
    runtime.stop();
    return new Promise((resolve) => {
      sockets.close(() =>
        http.close(() => {
          void telemetry.shutdown().then(() => resolve());
        }),
      );
    });
  }

  async function drain(graceMs: number): Promise<void> {
    draining = true;
    const until = Date.now() + graceMs;
    log.info({ matchesInPlay: playing() }, 'draining');
    while (playing() > 0 && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (playing() > 0) {
      log.warn({ matchesInPlay: playing() }, 'stopping with matches still in play');
    }
    await close();
  }

  return new Promise((resolve) => {
    http.listen(config.port, () => {
      const address = http.address();
      const port = address !== null && typeof address === 'object' ? address.port : config.port;
      log.info(
        { port, telemetry: telemetry.enabled, staticDir: config.staticDir !== '' },
        'listening',
      );
      resolve({ port, close, drain });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const config = loadConfig();
  void startServer(config).then(
    async (server) => {
      stopOnSignal({
        log: await createLogger(config.kit),
        graceMs: config.kit.shutdownGraceMs,
        stop: (graceMs) => server.drain(graceMs),
      });
    },
    (error: unknown) => {
      // nothing is listening yet, so there may be no logger: one plain line, then leave
      process.stderr.write(
        `could not start: ${error instanceof Error ? error.message : 'unknown'}\n`,
      );
      process.exit(1);
    },
  );
}
