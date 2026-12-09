// Server settings from the environment. A numeric setting that is not finite and positive falls
// back to its default, so a typo cannot switch a limit off.

function positive(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface ServerConfig {
  port: number;
  /** Folder of the built client to serve, or '' to serve none. */
  staticDir: string;
  logDir: string;
  logRetentionDays: number;
  maxRooms: number;
  maxConnections: number;
  /** The most sockets one address may hold, so one visitor cannot fill the server. */
  maxConnectionsPerAddress: number;
  /**
   * Time allowed beyond the pour window. A round opens on the server the moment the last one is
   * decided, and the client then shows the reveal, any match-point alert and the round intro
   * (about 6.2 s at most) before its pour window starts; the rest is for the network.
   */
  roundExtraMs: number;
  /** A fixed allowance for every round, in place of pour window + extra. For tests. */
  roundAllowanceMs: number | null;
  /** How long a round waits for a seat whose connection is gone. Long enough to reconnect. */
  leaverGraceMs: number;
  /** How long a socket may stay open without creating or joining a room. */
  unseatedMs: number;
  /** How long a room with no match being played is kept once nothing happens in it. */
  idleRoomMs: number;
  /** The most matches one room may play; after that it takes no more rematches. */
  maxMatchesPerRoom: number;
  /** Frames one connection may send in ten seconds. */
  messagesPerTenSeconds: number;
  /** Frames one address may send in ten seconds, across all its connections. */
  addressMessagesPerTenSeconds: number;
  /** Rate-limit refusals after which a connection is closed. */
  rateStrikes: number;
  /** How long a room with nobody connected is kept for a resume. */
  emptyRoomMs: number;
  heartbeatMs: number;
  /**
   * Trust X-Forwarded-For for rate limiting. Only behind exactly one proxy that appends to it:
   * the last entry is the one that proxy wrote, and everything before it is the client's word.
   */
  trustProxy: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    port: positive(env.PORT, 3210),
    staticDir: env.STATIC_DIR ?? 'dist',
    logDir: env.LOG_DIR ?? 'logs',
    logRetentionDays: positive(env.LOG_RETENTION_DAYS, 30),
    maxRooms: positive(env.MAX_ROOMS, 200),
    maxConnections: positive(env.MAX_CONNECTIONS, 500),
    maxConnectionsPerAddress: positive(env.MAX_CONNECTIONS_PER_ADDRESS, 20),
    roundExtraMs: positive(env.ROUND_EXTRA_MS, 9_000),
    roundAllowanceMs: null,
    leaverGraceMs: positive(env.LEAVER_GRACE_MS, 8_000),
    unseatedMs: positive(env.UNSEATED_MS, 15_000),
    idleRoomMs: positive(env.IDLE_ROOM_MS, 10 * 60_000),
    maxMatchesPerRoom: positive(env.MAX_MATCHES_PER_ROOM, 50),
    messagesPerTenSeconds: positive(env.MESSAGES_PER_10S, 30),
    addressMessagesPerTenSeconds: positive(env.ADDRESS_MESSAGES_PER_10S, 120),
    rateStrikes: positive(env.RATE_STRIKES, 5),
    emptyRoomMs: positive(env.EMPTY_ROOM_MS, 60_000),
    heartbeatMs: positive(env.HEARTBEAT_MS, 15_000),
    trustProxy: env.TRUST_PROXY === '1',
  };
}
