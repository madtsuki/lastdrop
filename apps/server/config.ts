// Server settings from the environment, each one a zod schema. A value that is not allowed (a
// limit that is not a finite number above zero, say) stops the server at start, naming the setting,
// so a typo cannot switch a limit off.

import packageJson from '../../package.json' with { type: 'json' };
import { BUILD_HASH } from '../../src/version.ts';
import { z } from 'zod';
import { loadKitConfig, parseEnv, positive, text, type KitConfig } from './kit/index.ts';

export interface ServerConfig {
  /** What every madtsuki game server shares: logging, telemetry, the stop grace, the admin token. */
  kit: KitConfig;
  /** Who may show the game in a frame (CSP `frame-ancestors`). */
  frameAncestors: string;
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

/** The room server's own settings, by the names an operator sets. */
const gameEnvSchema = z.object({
  FRAME_ANCESTORS: text("'self'"),
  STATIC_DIR: text('dist'),
  LOG_DIR: text('logs'),
  LOG_RETENTION_DAYS: positive(30),
  MAX_ROOMS: positive(200),
  MAX_CONNECTIONS: positive(500),
  MAX_CONNECTIONS_PER_ADDRESS: positive(20),
  ROUND_EXTRA_MS: positive(9_000),
  LEAVER_GRACE_MS: positive(8_000),
  UNSEATED_MS: positive(15_000),
  IDLE_ROOM_MS: positive(10 * 60_000),
  MAX_MATCHES_PER_ROOM: positive(50),
  MESSAGES_PER_10S: positive(30),
  ADDRESS_MESSAGES_PER_10S: positive(120),
  RATE_STRIKES: positive(5),
  EMPTY_ROOM_MS: positive(60_000),
  HEARTBEAT_MS: positive(15_000),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const kit = loadKitConfig(env, {
    service: 'lastdrop',
    version: packageJson.version,
    commit: BUILD_HASH,
    port: 3210,
  });
  const game = parseEnv(gameEnvSchema, env);
  return {
    kit,
    frameAncestors: game.FRAME_ANCESTORS,
    port: kit.port,
    staticDir: game.STATIC_DIR,
    logDir: game.LOG_DIR,
    logRetentionDays: game.LOG_RETENTION_DAYS,
    maxRooms: game.MAX_ROOMS,
    maxConnections: game.MAX_CONNECTIONS,
    maxConnectionsPerAddress: game.MAX_CONNECTIONS_PER_ADDRESS,
    roundExtraMs: game.ROUND_EXTRA_MS,
    roundAllowanceMs: null,
    leaverGraceMs: game.LEAVER_GRACE_MS,
    unseatedMs: game.UNSEATED_MS,
    idleRoomMs: game.IDLE_ROOM_MS,
    maxMatchesPerRoom: game.MAX_MATCHES_PER_ROOM,
    messagesPerTenSeconds: game.MESSAGES_PER_10S,
    addressMessagesPerTenSeconds: game.ADDRESS_MESSAGES_PER_10S,
    rateStrikes: game.RATE_STRIKES,
    emptyRoomMs: game.EMPTY_ROOM_MS,
    heartbeatMs: game.HEARTBEAT_MS,
    trustProxy: kit.trustProxy,
  };
}
